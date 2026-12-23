-- Paid orders, uncollected orders, pickup reminders and refund notifications.
--   * A paid order cannot be cancelled by anyone. Only an approved refund can end it.
--   * "Order ready" is announced within seconds, and again 10 minutes later if it was not collected.
--   * After closing time the canteen can mark a ready order "Uncollected". This never starts a refund.
--   * Customers are told about every refund decision and status change, in the app and by push.
-- Safe to run again. Contains no secrets. Orders and payments already saved are not changed.
-- Run it in Supabase > SQL Editor BEFORE deploying the app version that uses it.
BEGIN;

-- 1. The new status, and when an order became ready.
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('pending_payment','placed','preparing','ready','collected','uncollected','cancelled'));
ALTER TABLE public.order_print_events DROP CONSTRAINT IF EXISTS order_print_events_order_status_check;
ALTER TABLE public.order_print_events ADD CONSTRAINT order_print_events_order_status_check
  CHECK (order_status IN ('pending_payment','placed','preparing','ready','collected','uncollected','cancelled'));
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ready_at timestamptz;
CREATE INDEX IF NOT EXISTS orders_ready_at_idx ON public.orders (ready_at) WHERE status = 'ready';

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_notification_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_notification_type_check CHECK (notification_type IN (
  'order_accepted', 'order_preparing', 'order_ready', 'order_reminder', 'order_collected', 'order_uncollected',
  'order_cancelled', 'refund_update', 'new_online_order', 'faculty_event_request', 'faculty_event_update',
  'faculty_event_published', 'canteen_registration'
));

-- 2. Rules for ending an order. They apply to every writer, including the server itself.
CREATE OR REPLACE FUNCTION public.hz_guard_order_end()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled'
     AND OLD.payment_status IN ('paid', 'refund_pending', 'refunded')
     AND NOT EXISTS (SELECT 1 FROM public.refunds r WHERE r.order_id = NEW.id AND r.status IN ('processing', 'processed')) THEN
    RAISE EXCEPTION 'HUNGRY:paid_order_locked';
  END IF;
  IF NEW.status = 'uncollected' AND OLD.status NOT IN ('ready', 'uncollected') THEN
    RAISE EXCEPTION 'HUNGRY:not_ready';
  END IF;
  IF NEW.status = 'ready' AND OLD.status <> 'ready' THEN NEW.ready_at := now(); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.hz_guard_order_end() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hz_guard_order_end ON public.orders;
CREATE TRIGGER hz_guard_order_end BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.hz_guard_order_end();

-- 3. An approved refund for collected or uncollected food returns the money but keeps the order's
--    status and stock: the food was already made.
CREATE OR REPLACE FUNCTION public.hungry_release_order(p_order uuid, p_payment_status text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_order public.orders%ROWTYPE; v_line jsonb;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR v_order.status IN ('cancelled','collected','uncollected') THEN RETURN false; END IF;
  FOR v_line IN SELECT value FROM jsonb_array_elements(v_order.lines) LOOP
    UPDATE public.menu_items SET stock = stock + (v_line->>'qty')::integer WHERE id = (v_line->>'id')::uuid AND stock IS NOT NULL;
  END LOOP;
  UPDATE public.coupon_redemptions SET status = 'released' WHERE order_id = p_order AND status IN ('reserved','used');
  UPDATE public.orders SET status = 'cancelled', payment_status = coalesce(p_payment_status, payment_status) WHERE id = p_order;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.hungry_release_order(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_release_order(uuid, text) TO service_role;

-- 4. "After closing time": the canteen is closed now, or the order is from an earlier day
--    (for canteens that never close).
CREATE OR REPLACE FUNCTION public.hungry_order_past_closing(p_order uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_created timestamptz; c public.canteens%ROWTYPE; v_local timestamp; v_hours jsonb; v_now text;
BEGIN
  SELECT created_at INTO v_created FROM public.orders WHERE id = p_order;
  SELECT x.* INTO c FROM public.canteens x JOIN public.orders o ON o.canteen_id = x.id WHERE o.id = p_order;
  IF NOT FOUND THEN RETURN false; END IF;
  v_local := now() AT TIME ZONE c.timezone;
  IF (v_created AT TIME ZONE c.timezone)::date < v_local::date THEN RETURN true; END IF;
  IF c.availability_mode = 'open' THEN RETURN false; END IF;
  IF c.availability_mode = 'closed' THEN RETURN true; END IF;
  v_hours := c.operating_hours -> lower(to_char(v_local, 'Dy'));
  IF v_hours IS NULL OR v_hours = 'null'::jsonb THEN RETURN true; END IF;
  v_now := to_char(v_local, 'HH24:MI');
  RETURN v_now < (v_hours->>'open') OR v_now >= (v_hours->>'close');
END $$;
REVOKE ALL ON FUNCTION public.hungry_order_past_closing(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_order_past_closing(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.hungry_mark_order_uncollected(p_order uuid, p_owner uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = v_order.canteen_id AND c.owner_user_id = p_owner) THEN
    RAISE EXCEPTION 'HUNGRY:not_canteen_owner';
  END IF;
  IF v_order.status = 'uncollected' THEN RETURN false; END IF;
  -- Older printed-bill orders: the customer already confirmed receiving the food.
  IF v_order.status <> 'ready' OR v_order.food_received_confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'HUNGRY:not_ready'; END IF;
  IF NOT public.hungry_order_past_closing(p_order) THEN RAISE EXCEPTION 'HUNGRY:canteen_still_open'; END IF;
  UPDATE public.orders SET status = 'uncollected' WHERE id = p_order;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.hungry_mark_order_uncollected(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_mark_order_uncollected(uuid, uuid) TO service_role;

-- 5. Notifications when an order ends without collection. (Ready, collected, unpaid-cancelled and
--    new-order notifications already exist and stay as they are.)
CREATE OR REPLACE FUNCTION public.hz_notify_order_end()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'uncollected' AND OLD.status <> 'uncollected' THEN
    PERFORM public.hz_create_notification(NEW.user_id, 'order_uncollected', 'Order not collected',
      format('Order %s was not collected before the canteen closed.', NEW.order_number)
        || CASE WHEN NEW.payment_status = 'paid' THEN ' It is not refunded automatically. For an exceptional refund request, email official@flamesone.com with your Order ID.' ELSE '' END,
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':status:uncollected');
  ELSIF NEW.status = 'cancelled' AND OLD.status IN ('placed', 'preparing', 'ready') AND OLD.payment_status IN ('unpaid', 'pending', 'failed') THEN
    PERFORM public.hz_create_notification(NEW.user_id, 'order_cancelled', 'Order cancelled',
      format('The canteen cancelled order %s. Nothing was charged.', NEW.order_number),
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':status:cancelled');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.hz_notify_order_end() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hz_notify_order_end ON public.orders;
CREATE TRIGGER hz_notify_order_end AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_order_end();

-- 6. Refund decisions and progress. One notification per refund and step.
CREATE OR REPLACE FUNCTION public.hz_notify_refund_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_number text; v_title text; v_body text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  -- A refund the system starts by itself was never "requested" by the customer.
  IF NEW.status = 'requested' AND NEW.requested_by <> 'customer' THEN RETURN NEW; END IF;
  SELECT order_number INTO v_number FROM public.orders WHERE id = NEW.order_id;
  v_title := CASE NEW.status
    WHEN 'requested' THEN 'Refund request received'
    WHEN 'processing' THEN 'Refund approved'
    WHEN 'processed' THEN 'Refund completed'
    WHEN 'rejected' THEN 'Refund request declined'
    WHEN 'failed' THEN 'Refund delayed' END;
  v_body := CASE NEW.status
    WHEN 'requested' THEN format('We are reviewing the refund request of ₹%s for order %s.', NEW.amount, v_number)
    WHEN 'processing' THEN format('Your refund of ₹%s for order %s is being processed to your original payment method.', NEW.amount, v_number)
    WHEN 'processed' THEN format('₹%s for order %s has been refunded. Your bank may take a little longer to show it.', NEW.amount, v_number)
    WHEN 'rejected' THEN format('The refund request for order %s was not approved.', v_number) || coalesce(' Reason: ' || NEW.admin_note, '')
    WHEN 'failed' THEN format('The refund of ₹%s for order %s could not be completed yet. Our team is checking it.', NEW.amount, v_number) END;
  IF v_title IS NULL OR v_number IS NULL THEN RETURN NEW; END IF;
  PERFORM public.hz_create_notification(NEW.user_id, 'refund_update', v_title, v_body,
    '/app?orderId=' || NEW.order_id, 'refund:' || NEW.id || ':' || NEW.status);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.hz_notify_refund_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hz_notify_refund_change ON public.refunds;
CREATE TRIGGER hz_notify_refund_change AFTER INSERT OR UPDATE OF status ON public.refunds
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_refund_change();

-- 7. One reminder, 10 minutes after "ready", while the order is still waiting. Orders that have been
--    waiting for over 2 hours get none, so an outage never causes a burst of late reminders.
CREATE OR REPLACE FUNCTION public.hungry_send_pickup_reminders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id, o.user_id, o.order_number, o.counter, c.name AS canteen
             FROM public.orders o LEFT JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status = 'ready' AND o.food_received_confirmed_at IS NULL
              AND o.ready_at <= now() - interval '10 minutes' AND o.ready_at > now() - interval '2 hours'
              AND NOT EXISTS (SELECT 1 FROM public.notifications x WHERE x.dedupe_key = 'order:' || o.id || ':pickup-reminder') LOOP
    IF public.hz_create_notification(r.user_id, 'order_reminder', 'Your order is still waiting',
         format('Order %s has been ready for 10 minutes. Please collect it from %s at %s.', r.order_number, coalesce(nullif(r.counter, ''), 'the counter'), coalesce(r.canteen, 'your canteen')),
         '/app?orderId=' || r.id, 'order:' || r.id || ':pickup-reminder') IS NOT NULL THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.hungry_send_pickup_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_send_pickup_reminders() TO service_role;

-- 8. Every 15 seconds: announce finished orders and send due reminders, even if nobody has the app open.
--    This replaces the once-a-minute job. Once a minute if this project's pg_cron is too old for seconds.
SELECT cron.unschedule('hungry-auto-ready-orders') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-auto-ready-orders');
DO $$
BEGIN
  PERFORM cron.schedule('hungry-pickup-notices', '15 seconds', 'SELECT public.hungry_mark_due_orders_ready(), public.hungry_send_pickup_reminders();');
EXCEPTION WHEN OTHERS THEN
  PERFORM cron.schedule('hungry-pickup-notices', '* * * * *', 'SELECT public.hungry_mark_due_orders_ready(), public.hungry_send_pickup_reminders();');
END $$;
-- Keeps the scheduler's own log small.
SELECT cron.schedule('hungry-pickup-notices-log-cleanup', '40 21 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day' AND jobid IN (SELECT jobid FROM cron.job WHERE jobname = 'hungry-pickup-notices')$$);

COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Pickup reminders' AS part, CASE WHEN EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-pickup-notices') THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Push sending', CASE WHEN (SELECT count(*) FROM vault.decrypted_secrets WHERE name IN ('notification_dispatch_url', 'notification_dispatch_apikey')) = 2
  THEN 'READY' ELSE 'NOT SET UP: notifications show only inside the app until the two Vault secrets are added' END
UNION ALL
SELECT 'Devices with notifications on', 'READY: ' || count(*) || ' registered' FROM public.push_subscriptions;

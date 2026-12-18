-- Simplified online order flow:
--   Order received (placed) → canteen approves (preparing, countdown starts)
--   → countdown ends (ready, automatic, pickup notification) → canteen marks collected.
-- The database owns the approval time and the automatic "ready" switch, so the
-- countdown survives refreshes and the pickup alert is sent even if nobody has the app open.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- 1. When the canteen approved the order, and any extra minutes it added for a delay.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS preparing_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS prep_delay_minutes integer NOT NULL DEFAULT 0;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_prep_delay_minutes_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_prep_delay_minutes_check CHECK (prep_delay_minutes BETWEEN 0 AND 60);

-- Orders already being prepared keep a sensible countdown start.
UPDATE public.orders SET preparing_started_at = coalesce(paid_at, updated_at, created_at)
 WHERE status = 'preparing' AND preparing_started_at IS NULL;

-- 2. The approval time is always set by the database, never by a client.
CREATE OR REPLACE FUNCTION public.hz_stamp_order_preparing()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'preparing' AND OLD.status IS DISTINCT FROM 'preparing' THEN
    NEW.preparing_started_at := now();
    NEW.prep_delay_minutes := 0;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_stamp_order_preparing ON public.orders;
CREATE TRIGGER hz_stamp_order_preparing
  BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.hz_stamp_order_preparing();

-- 3. Switch every order whose countdown has finished to "ready".
--    Printed-bill orders keep their own customer-confirmation flow and are skipped.
CREATE OR REPLACE FUNCTION public.hungry_mark_due_orders_ready()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  WITH due AS (
    SELECT id FROM public.orders
     WHERE status = 'preparing'
       AND coalesce(completion_workflow, 'manual') <> 'printed'
       AND preparing_started_at IS NOT NULL
       AND preparing_started_at + make_interval(mins => greatest(1, prep_minutes) + prep_delay_minutes) <= now()
     FOR UPDATE SKIP LOCKED
  )
  UPDATE public.orders o SET status = 'ready'
    FROM due WHERE o.id = due.id AND o.status = 'preparing';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.hungry_mark_due_orders_ready() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_mark_due_orders_ready() TO service_role;

-- 4. Let the canteen add minutes when food is running late; the customer is told once per change.
CREATE OR REPLACE FUNCTION public.hungry_delay_order(p_order uuid, p_owner uuid, p_minutes integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.orders%ROWTYPE; v_owner uuid; v_total integer;
BEGIN
  IF p_minutes NOT IN (5, 10, 15) THEN RAISE EXCEPTION 'HUNGRY:invalid_delay'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
  SELECT owner_user_id INTO v_owner FROM public.canteens WHERE id = v_order.canteen_id;
  IF v_owner IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF v_order.status <> 'preparing' THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  v_total := least(60, v_order.prep_delay_minutes + p_minutes);
  IF v_total = v_order.prep_delay_minutes THEN RAISE EXCEPTION 'HUNGRY:delay_limit'; END IF;
  UPDATE public.orders SET prep_delay_minutes = v_total WHERE id = p_order;
  PERFORM public.hz_create_notification(
    v_order.user_id, 'order_preparing', 'Your order needs a little more time',
    format('Order %s is running about %s minutes late. We''ll notify you when it is ready.', v_order.order_number, v_total - v_order.prep_delay_minutes),
    '/app?orderId=' || v_order.id, 'order:' || v_order.id || ':delay:' || v_total
  );
  RETURN v_total;
END $$;
REVOKE ALL ON FUNCTION public.hungry_delay_order(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_delay_order(uuid, uuid, integer) TO service_role;

-- 5. Customer notification wording for the new flow (one notification per step; dedupe keys unchanged).
CREATE OR REPLACE FUNCTION public.hz_notify_order_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_canteen text;
  v_owner uuid;
  v_title text;
  v_body text;
  v_type text;
BEGIN
  SELECT name, owner_user_id INTO v_canteen, v_owner FROM public.canteens WHERE id = NEW.canteen_id;

  IF (TG_OP = 'INSERT' AND NEW.status = 'placed') OR
     (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'placed') THEN
    PERFORM public.hz_create_notification(
      NEW.user_id, 'order_accepted', 'Order received',
      format('Order %s has been sent to %s. Waiting for the canteen to approve it.', NEW.order_number, coalesce(v_canteen, 'your canteen')),
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':accepted'
    );
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('preparing','ready','collected') THEN
    v_type := CASE NEW.status WHEN 'preparing' THEN 'order_preparing' WHEN 'ready' THEN 'order_ready' ELSE 'order_collected' END;
    v_title := CASE NEW.status WHEN 'preparing' THEN 'Order approved' WHEN 'ready' THEN 'Your order is ready' ELSE 'Order collected' END;
    v_body := CASE NEW.status
      WHEN 'preparing' THEN format('%s approved order %s. It will be ready in about %s minutes.', coalesce(v_canteen, 'The canteen'), NEW.order_number, greatest(1, NEW.prep_minutes))
      WHEN 'ready' THEN format('Please collect order %s from %s at %s and show your pickup code.', NEW.order_number, coalesce(nullif(NEW.counter, ''), 'the counter'), coalesce(v_canteen, 'your canteen'))
      ELSE format('Order %s has been collected. Enjoy your meal!', NEW.order_number)
    END;
    PERFORM public.hz_create_notification(NEW.user_id, v_type, v_title, v_body,
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':status:' || NEW.status);
  END IF;

  -- Printed-bill orders are complete only after customer receipt confirmation.
  IF TG_OP = 'UPDATE' AND OLD.food_received_confirmed_at IS NULL
      AND NEW.food_received_confirmed_at IS NOT NULL AND NEW.completion_workflow = 'printed'
      AND NEW.status <> 'cancelled' THEN
    PERFORM public.hz_create_notification(NEW.user_id, 'order_collected', 'Order collected',
      format('You confirmed receipt of order %s.', NEW.order_number), '/app?orderId=' || NEW.id,
      'order:' || NEW.id || ':printed-receipt-confirmed');
  END IF;

  -- A canteen receives this only after an online payment is confirmed.
  IF NEW.status = 'placed' AND NEW.payment_method = 'razorpay' AND NEW.payment_status = 'paid'
      AND ((TG_OP = 'INSERT') OR (OLD.status IS DISTINCT FROM NEW.status OR OLD.payment_status IS DISTINCT FROM NEW.payment_status)) THEN
    PERFORM public.hz_create_notification(v_owner, 'new_online_order', 'New order received',
      format('Order %s has been paid. Approve it to start the preparation countdown.', NEW.order_number),
      '/canteen?orderId=' || NEW.id, 'order:' || NEW.id || ':owner-online-order');
  END IF;
  RETURN NEW;
END;
$$;

-- 6. Check for finished countdowns every minute, independent of app traffic.
SELECT cron.unschedule('hungry-auto-ready-orders') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-auto-ready-orders');
SELECT cron.schedule('hungry-auto-ready-orders', '* * * * *', 'SELECT public.hungry_mark_due_orders_ready();');

COMMIT;

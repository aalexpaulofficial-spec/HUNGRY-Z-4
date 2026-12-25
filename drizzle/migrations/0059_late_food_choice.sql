-- HUNGRY Z 0059: when food is late, the customer chooses. Run this BEFORE the new version goes live (after 0058).
--
-- 1. The food time ends and nobody tapped Ready: the customer sees "Your food is taking a little longer" and 10 more minutes.
--    The owner and the staff of that counter are reminded at 0, 5 and 10 minutes.
-- 2. After those 10 minutes the customer chooses: Continue Waiting (10 more minutes, and the canteen is reminded) or
--    Cancel & Request Full Refund. The request goes to an admin, like every other refund request. No money moves by itself.
-- 3. A paid order is never cancelled or marked ready by itself any more. Only a person does that.
-- Replaces the "ready by itself after 5 minutes" rule of 0058. The 10 minutes to collect after Ready stay as they are.
-- Changes no saved payment, refund or account. Deletes nothing. Safe to run again. Contains no secrets.
BEGIN;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS late_since timestamptz;
COMMENT ON COLUMN public.orders.late_since IS 'When the 10 extra minutes ended without Ready. From then on the customer may cancel and ask for a full refund.';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS wait_until timestamptz;
COMMENT ON COLUMN public.orders.wait_until IS 'The customer chose Continue Waiting and is asked again at this time.';
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_cancel_reason_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_cancel_reason_check CHECK (cancel_reason IN ('payment_timeout', 'customer', 'canteen', 'sold_out', 'canteen_late'));

-- 1. One message for the canteen: to the owner, and to the working staff of the order's counter
CREATE OR REPLACE FUNCTION public.hz_tell_canteen(p_order uuid, p_type text, p_title text, p_body text, p_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; r record;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order;
  PERFORM public.hz_create_notification(c.owner_user_id, p_type, p_title, p_body, '/canteen?orderId=' || o.id, 'order:' || o.id || ':' || p_key)
    FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id IS NOT NULL;
  FOR r IN SELECT s.id, s.auth_user_id FROM public.canteen_staff s
            WHERE s.canteen_id = o.canteen_id AND s.status = 'active' AND NOT s.must_change_code AND s.auth_user_id IS NOT NULL
              AND public.hz_counter_key(s.counter) = public.hz_counter_key(o.counter)
              AND EXISTS (SELECT 1 FROM public.canteen_staff_sessions x WHERE x.staff_id = s.id AND x.expires_at > now()) LOOP
    PERFORM public.hz_create_notification(r.auth_user_id, p_type, p_title, p_body, '/canteen', 'order:' || o.id || ':' || p_key || ':staff:' || r.id);
  END LOOP;
END $$;

-- 2. Late food: reminders for the canteen, news for the customer. Never changes the order's status.
CREATE OR REPLACE FUNCTION public.hungry_mark_due_orders_ready()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0; v_key text;
BEGIN
  FOR r IN SELECT o.id, o.user_id, o.order_number, o.late_since, c.name AS canteen,
                  o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes) AS estimate
             FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status IN ('placed', 'preparing') AND o.payment_status = 'paid' AND o.preparing_started_at IS NOT NULL
              AND o.food_received_confirmed_at IS NULL
              AND o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes) <= now()
              -- Nothing new is said about an order from many hours ago.
              AND o.preparing_started_at > now() - interval '12 hours'
              FOR UPDATE OF o SKIP LOCKED LOOP
    v_key := extract(epoch FROM r.estimate)::bigint::text;
    PERFORM public.hz_tell_canteen(r.id, 'new_online_order', 'Is this order ready?',
      format('The time for order %s is over. Tap Ready when the food is ready.', r.order_number), 'owner-ready-reminder:' || v_key);
    IF r.late_since IS NULL AND r.estimate > now() - interval '10 minutes' THEN
      PERFORM public.hz_create_notification(r.user_id, 'order_preparing', 'Your food is taking a little longer',
        format('Order %s needs a little more time. We asked the canteen, and we will tell you when it is ready.', r.order_number),
        '/app?orderId=' || r.id, 'order:' || r.id || ':late:' || v_key);
    END IF;
    IF r.estimate <= now() - interval '5 minutes' THEN
      PERFORM public.hz_tell_canteen(r.id, 'new_online_order', 'A customer is waiting',
        format('Order %s is late. Tap Ready now if the food is ready.', r.order_number), 'owner-ready-reminder-2:' || v_key);
    END IF;
    IF r.estimate <= now() - interval '10 minutes' THEN
      PERFORM public.hz_tell_canteen(r.id, 'new_online_order', 'The customer can cancel now',
        format('Order %s is more than 10 minutes late. Tap Ready now if the food is ready.', r.order_number), 'owner-ready-reminder-3:' || v_key);
      IF r.late_since IS NULL THEN
        UPDATE public.orders SET late_since = now() WHERE id = r.id;
        n := n + 1;
        PERFORM public.hz_create_notification(r.user_id, 'order_reminder', 'Sorry, your food is late',
          format('Order %s is not ready yet. You can continue waiting, or cancel it and request a full refund.', r.order_number),
          '/app?orderId=' || r.id, 'order:' || r.id || ':late-choice');
        PERFORM public.hz_log_activity('orders', 'attention', 'A paid order is more than 10 minutes late',
          format('%s · %s. Nobody tapped Ready. The customer can now wait or cancel.', r.order_number, coalesce(r.canteen, 'Canteen')), 'order-late:' || r.id);
      END IF;
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- 3. The customer's choice. Both lock the order, so a Ready tapped at the same moment always wins or loses cleanly.
CREATE OR REPLACE FUNCTION public.hz_late_order(p_order uuid, p_user uuid)
RETURNS public.orders LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order AND user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
  IF o.status = 'ready' THEN RAISE EXCEPTION 'HUNGRY:food_is_ready'; END IF;
  IF o.status NOT IN ('placed', 'preparing') OR o.payment_status <> 'paid' OR o.food_received_confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  -- Once the 10 extra minutes are over, time added later by the canteen doesn't take the choice away.
  IF o.late_since IS NULL AND (o.preparing_started_at IS NULL
     OR o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes + 10) > now()) THEN RAISE EXCEPTION 'HUNGRY:not_late_yet'; END IF;
  RETURN o;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_keep_waiting(p_order uuid, p_user uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  o := public.hz_late_order(p_order, p_user);
  -- A double tap counts once.
  IF o.wait_until > now() THEN RETURN o.wait_until; END IF;
  UPDATE public.orders SET wait_until = now() + interval '10 minutes', late_since = coalesce(late_since, now()) WHERE id = o.id RETURNING wait_until INTO o.wait_until;
  PERFORM public.hz_tell_canteen(o.id, 'new_online_order', 'The customer is still waiting',
    format('The customer chose to wait for order %s. Tap Ready when the food is ready.', o.order_number), 'keep-waiting:' || extract(epoch FROM o.wait_until)::bigint);
  RETURN o.wait_until;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_cancel_late_order(p_order uuid, p_user uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; v_refund uuid;
BEGIN
  o := public.hz_late_order(p_order, p_user);
  -- The customer may have asked for a refund already. Then that request is used.
  SELECT id INTO v_refund FROM public.refunds WHERE order_id = o.id AND status = 'requested' ORDER BY created_at DESC LIMIT 1;
  IF v_refund IS NULL THEN
    v_refund := public.hungry_open_refund(o.id, NULL, 'request', 'The food was late: nobody marked it ready within 10 minutes after the food time. The customer cancelled the order.');
    UPDATE public.refunds SET from_app = true WHERE id = v_refund;
  END IF;
  UPDATE public.orders SET cancel_reason = 'canteen_late' WHERE id = o.id;
  IF NOT public.hungry_release_order(o.id) THEN RAISE EXCEPTION 'HUNGRY:order_closed'; END IF;
  PERFORM public.hz_tell_canteen(o.id, 'order_cancelled', 'Order cancelled by the customer',
    format('Order %s was late, so the customer cancelled it. Do not make it or hand it over.', o.order_number), 'cancelled-late');
  PERFORM public.hz_log_activity('orders', 'attention', 'A customer cancelled a late order',
    format('%s · ₹%s. The refund request is waiting for a decision.', o.order_number, o.total), 'cancelled-late:' || o.id);
  RETURN v_refund;
END $$;

-- 4. A paid order can end this way too, but only together with its refund request
DO $$
DECLARE f text := pg_get_functiondef('public.hz_guard_order_end()'::regprocedure);
  a text := $a$r.order_id = NEW.id AND (r.status IN ('processing', 'processed') OR (r.source = 'canteen_cancelled' AND NEW.cancel_reason = 'sold_out'))$a$;
BEGIN
  IF position('canteen_late' IN f) = 0 THEN
    IF position(a IN f) = 0 THEN RAISE EXCEPTION 'The rule for paid orders was not found. Nothing was changed. Run file 0057 first, or send this to HUNGRY Z support.'; END IF;
    EXECUTE replace(f, a, '(' || a || $b$ OR (r.order_id = NEW.id AND r.status = 'requested' AND NEW.cancel_reason = 'canteen_late'))$b$);
  END IF;
END $$;

-- 5. Staff screens also hear when the customer chose to wait
DROP TRIGGER IF EXISTS hz_signal_staff_orders ON public.orders;
CREATE TRIGGER hz_signal_staff_orders AFTER INSERT OR UPDATE OF status, payment_status, prep_delay_minutes, counter, late_since, wait_until ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.hz_signal_staff_orders();

-- 6. Only the server can call these
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hz_tell_canteen(uuid,text,text,text,text)', 'hungry_mark_due_orders_ready()', 'hz_late_order(uuid,uuid)', 'hungry_keep_waiting(uuid,uuid)', 'hungry_cancel_late_order(uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Paid orders are never made ready by themselves' AS part, CASE WHEN prosrc LIKE '%late-choice%' AND prosrc NOT LIKE '%status = ''ready''%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM pg_proc WHERE proname = 'hungry_mark_due_orders_ready' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'Continue Waiting and Cancel & Request Full Refund', CASE WHEN count(*) = 2 THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('hungry_keep_waiting', 'hungry_cancel_late_order')
UNION ALL
SELECT 'Late orders can end with a refund request', CASE WHEN prosrc LIKE '%canteen_late%' THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE proname = 'hz_guard_order_end' AND pronamespace = 'public'::regnamespace;

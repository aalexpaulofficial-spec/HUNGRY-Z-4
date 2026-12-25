-- HUNGRY Z 0062: a paid order that nobody marks Ready is cancelled by itself. Run this BEFORE the new version goes live (after 0061).
-- Best moment: when no order is being prepared. An order that is already more than 10 minutes late is cancelled within a minute.
--
-- 1. The food time ends: 10 more minutes start for the customer, the owner and the staff. The canteen is reminded at 0 and 5 minutes.
-- 2. Ready within those 10 minutes: everything continues as normal.
-- 3. Not Ready after 10 minutes: the order is cancelled, stock and coupon go back, and everyone is told. The payment stays saved
--    as paid. No money moves: the customer taps Request Refund and an admin decides, as with every refund.
-- 4. No more time: minutes can only be added before the food time ends. Continue Waiting and the customer's own cancel are removed.
-- 5. An order that was marked Ready is never cancelled by the clock. Ready can't be undone after the 10 minutes.
-- Changes no saved payment, refund or account. Deletes no data. Safe to run again. Contains no secrets.
BEGIN;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_cancel_reason_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_cancel_reason_check
  CHECK (cancel_reason IN ('payment_timeout', 'customer', 'canteen', 'sold_out', 'canteen_late', 'ready_timeout'));

-- When the food time of an order ends. The deadline for Ready is 10 minutes later.
CREATE OR REPLACE FUNCTION public.hz_food_time_end(p_started timestamptz, p_minutes integer, p_added integer)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT p_started + make_interval(mins => greatest(1, p_minutes) + coalesce(p_added, 0))
$$;

-- 1. The rule for paid orders: this is the only new way one can end, and only when its time is really over
DO $$
DECLARE f text := pg_get_functiondef('public.hz_guard_order_end()'::regprocedure);
  a text := $a$AND OLD.payment_status IN ('paid', 'refund_pending', 'refunded')$a$;
BEGIN
  IF position('ready_timeout' IN f) = 0 THEN
    IF position(a IN f) = 0 THEN RAISE EXCEPTION 'The rule for paid orders was not found. Nothing was changed. Run file 0061 first, or send this to HUNGRY Z support.'; END IF;
    EXECUTE replace(f, a, a || $b$
     AND NOT coalesce(NEW.cancel_reason = 'ready_timeout' AND OLD.status IN ('placed', 'preparing') AND OLD.payment_status = 'paid' AND OLD.food_received_confirmed_at IS NULL
       AND public.hz_food_time_end(OLD.preparing_started_at, OLD.prep_minutes, OLD.prep_delay_minutes) <= now() - interval '10 minutes', false)$b$);
  END IF;
END $$;

-- 2. Runs every 15 seconds in the database, also when every app is closed
CREATE OR REPLACE FUNCTION public.hungry_mark_due_orders_ready()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0; v_key text;
BEGIN
  -- Locked one by one: a Ready tapped at the same moment is finished first, and then the order is no longer in this list.
  FOR r IN SELECT o.id, o.user_id, o.order_number, o.total, c.name AS canteen,
                  public.hz_food_time_end(o.preparing_started_at, o.prep_minutes, o.prep_delay_minutes) AS estimate
             FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status IN ('placed', 'preparing') AND o.payment_status = 'paid' AND o.food_received_confirmed_at IS NULL
              AND public.hz_food_time_end(o.preparing_started_at, o.prep_minutes, o.prep_delay_minutes) <= now()
              AND o.preparing_started_at > now() - interval '12 hours'
              FOR UPDATE OF o SKIP LOCKED LOOP
    IF r.estimate <= now() - interval '10 minutes' THEN
      BEGIN
        UPDATE public.orders SET cancel_reason = 'ready_timeout' WHERE id = r.id;
        IF NOT public.hungry_release_order(r.id) THEN RAISE EXCEPTION 'HUNGRY:order_closed'; END IF;
        PERFORM public.hz_create_notification(r.user_id, 'order_cancelled', 'Order Cancelled',
          format('We sincerely apologise. Order %s was automatically cancelled because the canteen could not confirm food readiness within the allotted time.', r.order_number)
            || CASE WHEN EXISTS (SELECT 1 FROM public.refunds x WHERE x.order_id = r.id) THEN ' Open the order to see your refund.'
                    WHEN r.total > 0 THEN ' Open the order to request a full refund.' ELSE '' END,
          '/app?orderId=' || r.id, 'order:' || r.id || ':status:cancelled');
        PERFORM public.hz_tell_canteen(r.id, 'order_cancelled', 'Order cancelled automatically',
          format('Order %s: Food readiness was not confirmed within the 10-minute deadline. Do not make it or hand it over.', r.order_number), 'ready-timeout');
        PERFORM public.hz_log_activity('orders', 'attention', 'A paid order was cancelled automatically',
          format('%s · ₹%s · %s. Food readiness was not confirmed within the 10-minute deadline. The customer can request a refund.', r.order_number, r.total, coalesce(r.canteen, 'Canteen')), 'ready-timeout:' || r.id);
        n := n + 1;
      EXCEPTION WHEN OTHERS THEN
        -- One problem never stops the other orders. It is tried again in 15 seconds.
        PERFORM public.hz_log_activity('orders', 'attention', 'A late order could not be cancelled', format('%s: %s', r.order_number, left(SQLERRM, 200)), 'ready-timeout-failed:' || r.id);
      END;
      CONTINUE;
    END IF;
    v_key := extract(epoch FROM r.estimate)::bigint::text;
    PERFORM public.hz_tell_canteen(r.id, 'new_online_order', 'Is this order ready?',
      format('The time for order %s is over. Tap Ready within 10 minutes, or the order is cancelled automatically.', r.order_number), 'owner-ready-reminder:' || v_key);
    PERFORM public.hz_create_notification(r.user_id, 'order_preparing', 'Your food is taking a little longer',
      format('Order %s needs a little more time. If it is not ready in 10 minutes, it is cancelled automatically and you can request a full refund.', r.order_number),
      '/app?orderId=' || r.id, 'order:' || r.id || ':late:' || v_key);
    IF r.estimate <= now() - interval '5 minutes' THEN
      PERFORM public.hz_tell_canteen(r.id, 'new_online_order', 'A customer is waiting',
        format('Order %s is cancelled in less than 5 minutes. Tap Ready now if the food is ready.', r.order_number), 'owner-ready-reminder-2:' || v_key);
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- 3. No more time once the food time is over
CREATE OR REPLACE FUNCTION public.hungry_delay_order(p_order uuid, p_owner uuid, p_minutes integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.orders%ROWTYPE; v_owner uuid; v_total integer;
BEGIN
  IF p_minutes NOT IN (5, 10, 15) THEN RAISE EXCEPTION 'HUNGRY:invalid_delay'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
  SELECT owner_user_id INTO v_owner FROM public.canteens WHERE id = v_order.canteen_id;
  IF v_owner IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF v_order.status NOT IN ('placed', 'preparing') THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  IF public.hz_food_time_end(v_order.preparing_started_at, v_order.prep_minutes, v_order.prep_delay_minutes) <= now() THEN RAISE EXCEPTION 'HUNGRY:time_over'; END IF;
  v_total := least(60, v_order.prep_delay_minutes + p_minutes);
  IF v_total = v_order.prep_delay_minutes THEN RAISE EXCEPTION 'HUNGRY:delay_limit'; END IF;
  UPDATE public.orders SET prep_delay_minutes = v_total WHERE id = p_order;
  PERFORM public.hz_create_notification(
    v_order.user_id, 'order_preparing', 'Your order needs a little more time',
    format('Order %s needs about %s more minutes. We''ll notify you when it is ready.', v_order.order_number, p_minutes),
    '/app?orderId=' || v_order.id, 'order:' || v_order.id || ':delay:' || v_total
  );
  RETURN v_total;
END $$;

-- 4. Undo Ready would cancel the order at once when the 10 minutes are over, so it is not possible any more then
CREATE OR REPLACE FUNCTION public.hungry_undo_ready(p_order uuid, p_owner uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.status IN ('placed', 'preparing') THEN RETURN false; END IF;
  IF o.status <> 'ready' OR o.ready_by IS NULL OR o.ready_at < now() - interval '1 minute'
     OR public.hz_food_time_end(o.preparing_started_at, o.prep_minutes, o.prep_delay_minutes) <= now() - interval '10 minutes' THEN RAISE EXCEPTION 'HUNGRY:undo_too_late'; END IF;
  PERFORM public.hz_undo_ready(o.id);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_staff_undo_ready(p_user uuid, p_session text, p_order uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF (r.o).status IN ('placed', 'preparing') THEN RETURN false; END IF;
  IF (r.o).status <> 'ready' OR (r.o).ready_by IS DISTINCT FROM p_user OR (r.o).ready_at < now() - interval '1 minute'
     OR public.hz_food_time_end((r.o).preparing_started_at, (r.o).prep_minutes, (r.o).prep_delay_minutes) <= now() - interval '10 minutes' THEN RAISE EXCEPTION 'STAFF:undo_too_late'; END IF;
  PERFORM public.hz_undo_ready(p_order);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES ((r.v).canteen_id, (r.v).id, 'order_not_ready', (r.o).order_number);
  RETURN true;
END $$;

-- 5. The old choice is gone
DROP FUNCTION IF EXISTS public.hungry_keep_waiting(uuid, uuid);
DROP FUNCTION IF EXISTS public.hungry_cancel_late_order(uuid, uuid);
DROP FUNCTION IF EXISTS public.hz_late_order(uuid, uuid);

-- 6. The admin's numbers for today: orders cancelled because they were not ready
DO $$
DECLARE f text := pg_get_functiondef('public.hungry_admin_today()'::regprocedure);
  a text := $a$(SELECT count(*) FROM live WHERE status <> 'ready' AND late_since IS NOT NULL)$a$;
BEGIN
  IF position('ready_timeout' IN f) = 0 THEN
    IF position(a IN f) = 0 THEN RAISE EXCEPTION 'The numbers for today were not found. Nothing was changed. Run file 0060 first, or send this to HUNGRY Z support.'; END IF;
    EXECUTE replace(f, a, $b$(SELECT count(*) FROM o WHERE status = 'cancelled' AND cancel_reason = 'ready_timeout')$b$);
  END IF;
END $$;

-- 7. Only the server can call these
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hz_food_time_end(timestamptz,integer,integer)', 'hungry_mark_due_orders_ready()', 'hungry_delay_order(uuid,uuid,integer)',
    'hungry_undo_ready(uuid,uuid)', 'hungry_staff_undo_ready(uuid,text,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Late paid orders are cancelled automatically' AS part, CASE WHEN prosrc LIKE '%ready_timeout%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM pg_proc WHERE proname = 'hungry_mark_due_orders_ready' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'It runs by itself, also when the app is closed', CASE WHEN EXISTS (SELECT 1 FROM cron.job WHERE active AND command LIKE '%hungry_mark_due_orders_ready%') THEN 'READY' ELSE 'MISSING: send this to HUNGRY Z support' END
UNION ALL
SELECT 'Ready and collected orders are protected', CASE WHEN prosrc LIKE '%ready_timeout%' THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE proname = 'hz_guard_order_end' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'No extra time and no Continue Waiting', CASE WHEN (SELECT prosrc LIKE '%time_over%' FROM pg_proc WHERE proname = 'hungry_delay_order' AND pronamespace = 'public'::regnamespace)
  AND to_regprocedure('public.hungry_keep_waiting(uuid,uuid)') IS NULL THEN 'READY' ELSE 'MISSING: run this file again' END;

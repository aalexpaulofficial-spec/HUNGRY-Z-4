-- HUNGRY Z 0061: busy hours and simpler messages. Run this BEFORE the new version goes live (after 0060).
--
-- 1. Two indexes, so order lists stay fast when there are many orders.
-- 2. Staff hand an order over only after Ready was tapped, like the canteen owner.
-- 3. A refund tells the customer twice: approved, and completed. "Refund initiated" is no longer sent.
-- 4. The Ready messages no longer say "10 minutes": the order waits until the canteen closes.
-- Changes no saved order, payment, refund or account. Deletes nothing. Safe to run again. Contains no secrets.
BEGIN;

-- 1. Order lists
CREATE INDEX IF NOT EXISTS orders_canteen_newest_idx ON public.orders (canteen_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_customer_newest_idx ON public.orders (user_id, created_at DESC);

-- 2. Ready first, then the pickup code
CREATE OR REPLACE FUNCTION public.hungry_staff_hand_over(p_user uuid, p_session text, p_order uuid, p_pickup_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; t public.order_code_tries%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF (r.o).status IN ('placed', 'preparing') AND (r.o).payment_status = 'paid' AND (r.o).food_received_confirmed_at IS NULL THEN RAISE EXCEPTION 'STAFF:not_ready'; END IF;
  IF (r.o).status IN ('placed', 'preparing', 'ready') AND (r.o).payment_status = 'paid' THEN
    SELECT * INTO t FROM public.order_code_tries WHERE order_id = p_order;
    IF t.last_try <= now() - interval '15 minutes' THEN t.tries := 0; END IF;
    IF coalesce(t.tries, 0) >= 5 THEN RETURN 'locked'; END IF;
    IF (r.o).pickup_code IS DISTINCT FROM btrim(coalesce(p_pickup_code, '')) THEN
      INSERT INTO public.order_code_tries (order_id, tries, last_try) VALUES (p_order, 1, now())
        ON CONFLICT (order_id) DO UPDATE SET tries = coalesce(t.tries, 0) + 1, last_try = now();
      RETURN 'wrong_code';
    END IF;
  END IF;
  PERFORM public.hungry_staff_collect_order(p_user, p_session, p_order, p_pickup_code, false);
  RETURN 'collected';
END $$;
REVOKE ALL ON FUNCTION public.hungry_staff_hand_over(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_staff_hand_over(uuid, text, uuid, text) TO service_role;

-- 3 and 4. Parts of existing functions. It stops with nothing changed if a part is not found.
DO $$
DECLARE
  c text[]; f text; v_new text;
  changes text[][] := ARRAY[
    ['hz_notify_order_change()', 'Collect order %s within 10 minutes from %s at %s', 'Order %s is ready. Please collect it from %s at %s'],
    ['hz_notify_order_change()', 'If you are late, it waits for you until the canteen closes.', 'It waits for you until the canteen closes.'],
    ['hungry_send_pickup_reminders()', 'Order %s is ready. Please collect it in the next 5 minutes from %s at %s.', 'Order %s is ready and waiting for you. Please collect it from %s at %s.']
  ];
BEGIN
  FOREACH c SLICE 1 IN ARRAY changes LOOP
    f := pg_get_functiondef(('public.' || c[1])::regprocedure);
    IF position(c[3] IN f) > 0 AND position(c[2] IN f) = 0 THEN CONTINUE; END IF;
    IF position(c[2] IN f) = 0 THEN RAISE EXCEPTION 'A part of % was not found. Nothing was changed. Run file 0060 first, or send this message to HUNGRY Z support: %', c[1], left(c[2], 60); END IF;
    EXECUTE replace(f, c[2], c[3]);
  END LOOP;
  f := pg_get_functiondef('public.hz_notify_refund_change()'::regprocedure);
  IF position('Refund initiated' IN f) > 0 THEN
    v_new := regexp_replace(f, $r$IF NEW\.status = 'processing' AND NEW\.user_id IS NOT NULL AND num_nonnulls\(.*?':initiated'\);\s*END IF;$r$, '');
    IF position('Refund initiated' IN v_new) > 0 OR position('Refund approved' IN v_new) = 0 THEN RAISE EXCEPTION 'The refund message was not found. Nothing was changed. Send this message to HUNGRY Z support.'; END IF;
    EXECUTE v_new;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Faster order lists' AS part, CASE WHEN to_regclass('public.orders_canteen_newest_idx') IS NOT NULL AND to_regclass('public.orders_customer_newest_idx') IS NOT NULL THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Staff tap Ready first', CASE WHEN prosrc LIKE '%STAFF:not_ready%' THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE proname = 'hungry_staff_hand_over' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'Two refund messages', CASE WHEN prosrc NOT LIKE '%Refund initiated%' AND prosrc LIKE '%Refund completed%' THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE proname = 'hz_notify_refund_change' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'Ready message without 10 minutes', CASE WHEN prosrc NOT LIKE '%Collect order \%s within 10 minutes%' AND prosrc LIKE '%It waits for you until the canteen closes.%' THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE proname = 'hz_notify_order_change' AND pronamespace = 'public'::regnamespace;

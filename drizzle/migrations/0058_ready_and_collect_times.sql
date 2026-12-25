-- HUNGRY Z 0058: a time for the canteen and a time for the customer. Run this BEFORE the new version goes live (after 0057).
--
-- 1. Canteen: 5 minutes to tap Ready after the food time ends (was 15), with a reminder at 0 and at 2 minutes.
--    Then the order becomes ready by itself, so a customer who paid can still get the food. Admins see it in Activity.
-- 2. Customer: 10 minutes to collect after the canteen tapped Ready, with a reminder at 5 minutes. Then the order closes as
--    Uncollected for everyone. No refund starts by itself. The customer can still ask for one.
-- 3. When nobody tapped Ready, that was not the customer's mistake: the order stays open until the canteen closes, and the
--    owner can still use "Can't make this".
-- Orders that are ready right now keep the old rule. Changes no payment, refund or account. Deletes nothing. Safe to run
-- again. Contains no secrets.
BEGIN;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS collect_by timestamptz;
COMMENT ON COLUMN public.orders.collect_by IS 'When an uncollected order closes. Empty when nobody tapped Ready: it then waits until the canteen closes.';

-- 1. The customer's time starts when a person taps Ready
CREATE OR REPLACE FUNCTION public.hz_start_collect_time()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'ready' AND OLD.status <> 'ready' THEN
    NEW.collect_by := CASE WHEN NEW.ready_by IS NOT NULL THEN now() + interval '10 minutes' END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_start_collect_time ON public.orders;
CREATE TRIGGER hz_start_collect_time BEFORE UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.hz_start_collect_time();

-- 2. The canteen's time
CREATE OR REPLACE FUNCTION public.hungry_mark_due_orders_ready()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id, o.order_number, o.payment_status, c.owner_user_id, c.name AS canteen,
                  o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes) AS estimate
             FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status IN ('placed', 'preparing') AND o.preparing_started_at IS NOT NULL
              AND o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes) <= now()
              FOR UPDATE OF o SKIP LOCKED LOOP
    IF r.estimate <= now() - interval '5 minutes' THEN
      UPDATE public.orders SET status = 'ready' WHERE id = r.id AND status IN ('placed', 'preparing');
      n := n + 1;
      IF r.payment_status = 'paid' THEN
        PERFORM public.hz_log_activity('orders', 'attention', 'A canteen did not tap Ready in time',
          format('%s · %s. The customer was told to go to the counter.', r.order_number, coalesce(r.canteen, 'Canteen')), 'ready-not-tapped:' || r.id);
      END IF;
    ELSIF r.payment_status = 'paid' THEN
      PERFORM public.hz_create_notification(r.owner_user_id, 'new_online_order', 'Is this order ready?',
        format('The time for order %s is over. Tap Ready when the food is ready, or add more time.', r.order_number),
        '/canteen?orderId=' || r.id, 'order:' || r.id || ':owner-ready-reminder:' || extract(epoch FROM r.estimate)::bigint);
      IF r.estimate <= now() - interval '2 minutes' THEN
        PERFORM public.hz_create_notification(r.owner_user_id, 'new_online_order', 'A customer is waiting',
          format('Order %s is late. Tap Ready now, or add more time.', r.order_number),
          '/canteen?orderId=' || r.id, 'order:' || r.id || ':owner-ready-reminder-2:' || extract(epoch FROM r.estimate)::bigint);
      END IF;
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- 3. The customer's reminder: 5 minutes before the order closes. Orders without a closing time keep the old reminder.
CREATE OR REPLACE FUNCTION public.hungry_send_pickup_reminders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id, o.user_id, o.order_number, o.collect_by, coalesce(nullif(o.counter, ''), 'the counter') AS counter, coalesce(c.name, 'your canteen') AS canteen
             FROM public.orders o LEFT JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status = 'ready' AND o.food_received_confirmed_at IS NULL
              AND o.ready_at > now() - interval '2 hours'
              AND CASE WHEN o.collect_by IS NULL THEN o.ready_at <= now() - interval '10 minutes'
                       ELSE now() BETWEEN o.collect_by - interval '5 minutes' AND o.collect_by END
              AND NOT EXISTS (SELECT 1 FROM public.notifications x WHERE x.dedupe_key = 'order:' || o.id || ':pickup-reminder') LOOP
    IF public.hz_create_notification(r.user_id, 'order_reminder',
         CASE WHEN r.collect_by IS NULL THEN 'Your order is still waiting' ELSE 'Collect your order now' END,
         CASE WHEN r.collect_by IS NULL THEN format('Order %s has been ready for 10 minutes. Please collect it from %s at %s.', r.order_number, r.counter, r.canteen)
              ELSE format('Order %s closes in 5 minutes. Please collect it from %s at %s.', r.order_number, r.counter, r.canteen) END,
         '/app?orderId=' || r.id, 'order:' || r.id || ':pickup-reminder') IS NOT NULL THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;

-- 4. The customer's time is over: the order closes. The canteen, its staff and the customer can no longer change it.
CREATE OR REPLACE FUNCTION public.hungry_close_late_orders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id FROM public.orders o
            WHERE o.status = 'ready' AND o.payment_status = 'paid' AND o.food_received_confirmed_at IS NULL AND o.collect_by <= now()
            FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.orders SET status = 'uncollected' WHERE id = r.id AND status = 'ready';
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
SELECT cron.schedule('hungry-late-orders', '* * * * *', 'SELECT public.hungry_close_late_orders();');
SELECT cron.schedule('hungry-late-orders-log-cleanup', '45 21 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day' AND jobid IN (SELECT jobid FROM cron.job WHERE jobname = 'hungry-late-orders')$$);

-- 5. Sentences and one rule inside existing functions. It stops with nothing changed if a part is not found.
DO $$
DECLARE
  c text[]; f text;
  changes text[][] := ARRAY[
    ['hz_notify_order_end()', $a$format('Order %s was not collected before the canteen closed.', NEW.order_number)$a$,
      $b$format(CASE WHEN NEW.collect_by IS NULL THEN 'Order %s was not collected before the canteen closed.' ELSE 'Order %s was closed because it was not collected within 10 minutes.' END, NEW.order_number)$b$],
    ['hungry_cannot_make_order(uuid,uuid,uuid[])', $a$IF o.status NOT IN ('placed', 'preparing') THEN$a$,
      $b$IF o.status NOT IN ('placed', 'preparing') AND NOT (o.status = 'ready' AND o.ready_by IS NULL) THEN$b$]
  ];
BEGIN
  FOREACH c SLICE 1 IN ARRAY changes LOOP
    f := pg_get_functiondef(('public.' || c[1])::regprocedure);
    IF position(c[3] IN f) > 0 THEN CONTINUE; END IF;
    IF position(c[2] IN f) = 0 THEN RAISE EXCEPTION 'A part of % was not found. Nothing was changed. Send this message to HUNGRY Z support: %', c[1], left(c[2], 60); END IF;
    EXECUTE replace(f, c[2], c[3]);
  END LOOP;
  -- The "time to collect" message. Its wording can differ between databases, so it is found by its start and end.
  f := pg_get_functiondef('public.hz_notify_order_change()'::regprocedure);
  IF position('without an automatic refund' IN f) = 0 THEN
    IF f !~ $r$format\('Please collect order [^']*?'.*?NEW\.pickup_code\)$r$ THEN
      RAISE EXCEPTION 'The collect message was not found. Nothing was changed. Send this to HUNGRY Z support: %', substr(f, greatest(1, position('order_ready' IN f) - 60), 700);
    END IF;
    EXECUTE regexp_replace(f, $r$format\('Please collect order [^']*?'.*?NEW\.pickup_code\)$r$, $b$CASE WHEN NEW.collect_by IS NULL
        THEN format('Please go to %s at %s for order %s and show your pickup code %s. If your food is not there, ask for a refund in the order.', coalesce(nullif(NEW.counter, ''), 'the counter'), coalesce(v_canteen, 'your canteen'), NEW.order_number, NEW.pickup_code)
        ELSE format('Collect order %s within 10 minutes from %s at %s and show your pickup code %s. After that the order closes, without an automatic refund.', NEW.order_number, coalesce(nullif(NEW.counter, ''), 'the counter'), coalesce(v_canteen, 'your canteen'), NEW.pickup_code) END$b$);
  END IF;
END $$;

-- 6. Only the server can call these
REVOKE ALL ON FUNCTION public.hz_start_collect_time(), public.hungry_mark_due_orders_ready(), public.hungry_send_pickup_reminders(), public.hungry_close_late_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hz_start_collect_time(), public.hungry_mark_due_orders_ready(), public.hungry_send_pickup_reminders(), public.hungry_close_late_orders() TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Canteen: 5 minutes to tap Ready' AS part, CASE WHEN prosrc LIKE '%owner-ready-reminder-2%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM pg_proc WHERE proname = 'hungry_mark_due_orders_ready' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'Customer: 10 minutes to collect', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_start_collect_time') AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-late-orders') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'New messages', CASE WHEN prosrc LIKE '%without an automatic refund%' THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE proname = 'hz_notify_order_change' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'Forgotten orders end at closing time', CASE WHEN EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-uncollected-orders') THEN 'READY' ELSE 'MISSING: file 0053 was not run. Tell HUNGRY Z support' END;

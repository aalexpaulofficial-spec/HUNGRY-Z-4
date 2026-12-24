-- HUNGRY Z: students are told to collect within 10 minutes, and a paid order nobody collected ends by itself after closing time.
-- Safe to run more than once. No money moves and no refund starts here.
BEGIN;

-- 1. The "time to collect" notice now says how long. Only this sentence changes; the rest of the function stays as it is.
DO $$
DECLARE f text := pg_get_functiondef('public.hz_notify_order_change()'::regprocedure);
BEGIN
  IF f NOT LIKE '%within 10 minutes from%' THEN
    EXECUTE replace(f, 'Please collect order %s from %s at %s and show your pickup code %s.', 'Please collect order %s within 10 minutes from %s at %s and show your pickup code %s.');
  END IF;
END $$;

-- 2. After closing time, orders that are still waiting become Uncollected.
--    It follows the saved opening hours. A canteen that is only switched to Closed for a while keeps its waiting orders,
--    and food is never written off within 30 minutes of being ready. A canteen without a closing time: the next day.
CREATE OR REPLACE FUNCTION public.hungry_end_uncollected_orders() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0; v_local timestamp; v_hours jsonb; v_now text;
BEGIN
  FOR r IN SELECT o.id, o.created_at, c.timezone, c.availability_mode, c.operating_hours
             FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status = 'ready' AND o.payment_status = 'paid' AND o.food_received_confirmed_at IS NULL
              AND coalesce(o.ready_at, o.created_at) <= now() - interval '30 minutes'
            FOR UPDATE OF o SKIP LOCKED LOOP
    v_local := now() AT TIME ZONE r.timezone;
    IF (r.created_at AT TIME ZONE r.timezone)::date >= v_local::date THEN
      CONTINUE WHEN r.availability_mode = 'open';
      v_hours := r.operating_hours -> lower(to_char(v_local, 'Dy'));
      v_now := to_char(v_local, 'HH24:MI');
      CONTINUE WHEN v_hours IS NOT NULL AND v_hours <> 'null'::jsonb AND v_now < (v_hours->>'close');
    END IF;
    UPDATE public.orders SET status = 'uncollected' WHERE id = r.id AND status = 'ready';
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.hungry_end_uncollected_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_end_uncollected_orders() TO service_role;

SELECT cron.schedule('hungry-uncollected-orders', '* * * * *', 'SELECT public.hungry_end_uncollected_orders();');
SELECT cron.schedule('hungry-uncollected-orders-log-cleanup', '50 21 * * *', $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day' AND jobid IN (SELECT jobid FROM cron.job WHERE jobname = 'hungry-uncollected-orders')$$);

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Collect within 10 minutes' AS part, CASE WHEN prosrc LIKE '%within 10 minutes from%' THEN 'READY' ELSE 'MISSING: tell me' END AS result FROM pg_proc WHERE proname = 'hz_notify_order_change'
UNION ALL
SELECT 'Uncollected at closing time', CASE WHEN EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-uncollected-orders') THEN 'READY: checked every minute' ELSE 'MISSING: run this file again' END;

-- HUNGRY Z 0063: a Pay at Counter order is held for 10 minutes instead of 30. Run this after 0062.
-- If the canteen does not confirm the payment in that time, the order is cancelled and nothing is charged, as before.
-- Orders that are already waiting keep the time they were shown. Changes no payment, refund or account. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.hz_hold_counter_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.payment_method = 'counter' AND NEW.status = 'pending_payment' THEN NEW.payment_due_at := now() + interval '10 minutes'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.hz_hold_counter_order() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hz_hold_counter_order() TO service_role;

COMMIT;

-- Result: the line should say READY. It shows no secrets.
SELECT 'Pay at Counter orders are held for 10 minutes' AS part,
  CASE WHEN prosrc LIKE '%10 minutes%' AND prosrc NOT LIKE '%30 minutes%' AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_hold_counter_order' AND tgenabled <> 'D')
    THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM pg_proc WHERE proname = 'hz_hold_counter_order' AND pronamespace = 'public'::regnamespace;

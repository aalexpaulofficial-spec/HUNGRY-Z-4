-- Cancels unpaid online orders 60 seconds after they were placed, even if the customer closed the app.
--   Every 5 seconds the database looks for orders that are due. If there are any, it calls the HUNGRY Z
--   server, which asks Razorpay whether the order was paid and cancels it only if it was not.
--   A payment that arrives after the cancellation puts the order back, or is refunded automatically.
-- Pay at Counter orders and paid orders are never touched. Safe to run again. Contains no secrets.
-- Run it in Supabase > SQL Editor BEFORE deploying the app version that uses it.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 1. One private row per order that reached its time limit (server only).
CREATE TABLE IF NOT EXISTS public.order_payment_expiry (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  restorable boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS order_payment_expiry_cancelled ON public.order_payment_expiry (cancelled_at) WHERE cancelled_at IS NOT NULL;
ALTER TABLE public.order_payment_expiry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_payment_expiry FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_payment_expiry TO service_role;

-- 2. Orders to look at now: unpaid ones reaching 60 seconds (a few seconds early, so the server can be
--    on time), and recently cancelled ones whose payment might still arrive.
CREATE OR REPLACE FUNCTION public.hungry_unpaid_orders_due()
RETURNS TABLE (order_id uuid, placed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT o.id, o.created_at
    FROM public.orders o LEFT JOIN public.order_payment_expiry e ON e.order_id = o.id
   WHERE o.status = 'pending_payment' AND o.payment_method = 'razorpay' AND o.payment_status IN ('pending', 'failed')
     AND o.created_at <= now() - interval '55 seconds'
     AND (e.checked_at IS NULL OR e.checked_at <= now() - interval '10 seconds')
  UNION ALL
  SELECT o.id, o.created_at
    FROM public.order_payment_expiry e JOIN public.orders o ON o.id = e.order_id
   WHERE e.cancelled_at > now() - interval '20 minutes' AND e.checked_at <= now() - interval '2 minutes'
     AND o.status = 'cancelled' AND o.payment_status IN ('pending', 'failed') AND o.razorpay_order_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.hungry_unpaid_orders_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_unpaid_orders_due() TO service_role;

-- 3. The server takes due orders from here. Each order is handed out once per check, never twice at a time.
CREATE OR REPLACE FUNCTION public.hungry_claim_unpaid_orders(p_limit integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_result jsonb;
BEGIN
  WITH due AS (
    SELECT d.order_id, d.placed_at FROM public.hungry_unpaid_orders_due() d
     ORDER BY d.placed_at DESC LIMIT greatest(1, least(coalesce(p_limit, 25), 100))
  ), claimed AS (
    INSERT INTO public.order_payment_expiry AS e (order_id, checked_at)
    SELECT due.order_id, now() FROM due
    ON CONFLICT (order_id) DO UPDATE SET checked_at = now() WHERE e.checked_at <= now() - interval '10 seconds'
    RETURNING e.order_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', due.order_id,
           'wait_ms', greatest(0, ceil(extract(epoch FROM (due.placed_at + interval '60 seconds' - now())) * 1000))::integer
         )), '[]'::jsonb)
    INTO v_result FROM due JOIN claimed ON claimed.order_id = due.order_id;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.hungry_claim_unpaid_orders(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_claim_unpaid_orders(integer) TO service_role;

-- 4. Cancels an online order only if it is still unpaid at this very moment.
CREATE OR REPLACE FUNCTION public.hungry_cancel_unpaid_order(p_order uuid, p_expired boolean DEFAULT true)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'pending_payment' OR v_order.payment_method <> 'razorpay'
     OR v_order.payment_status NOT IN ('pending', 'failed') THEN RETURN false; END IF;
  IF p_expired AND clock_timestamp() < v_order.created_at + interval '60 seconds' THEN RETURN false; END IF;
  INSERT INTO public.order_payment_expiry (order_id, checked_at, cancelled_at, restorable)
  VALUES (p_order, now(), now(), p_expired)
  ON CONFLICT (order_id) DO UPDATE SET checked_at = now(), cancelled_at = now(), restorable = p_expired;
  RETURN public.hungry_release_order(p_order, NULL);
END $$;
REVOKE ALL ON FUNCTION public.hungry_cancel_unpaid_order(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_cancel_unpaid_order(uuid, boolean) TO service_role;

-- 5. A verified payment arrived after the time limit. Puts the order back if that is still right for
--    everyone, otherwise answers 'refund' and the server returns the money.
CREATE OR REPLACE FUNCTION public.hungry_restore_paid_order(p_order uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.orders%ROWTYPE; v_ok boolean; r record;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.status <> 'cancelled' OR v_order.payment_status NOT IN ('pending', 'failed') THEN
    RETURN public.hungry_mark_order_paid(p_order);
  END IF;
  -- Only orders cancelled by the time limit, within 10 minutes, and not ordered again since.
  SELECT EXISTS (SELECT 1 FROM public.order_payment_expiry e
                  WHERE e.order_id = p_order AND e.restorable AND e.cancelled_at > now() - interval '10 minutes')
     AND EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = v_order.canteen_id AND c.is_active)
     AND NOT EXISTS (SELECT 1 FROM public.refunds f WHERE f.order_id = p_order)
     AND NOT EXISTS (SELECT 1 FROM public.orders n WHERE n.user_id = v_order.user_id AND n.id <> p_order
                      AND n.created_at > v_order.created_at AND n.status <> 'cancelled')
    INTO v_ok;
  IF v_ok THEN
    FOR r IN SELECT (l->>'id')::uuid AS id, sum((l->>'qty')::integer)::integer AS qty
               FROM jsonb_array_elements(v_order.lines) l GROUP BY 1 ORDER BY 1 LOOP
      PERFORM 1 FROM public.menu_items m
        WHERE m.id = r.id AND m.available AND (m.stock IS NULL OR m.stock >= r.qty) FOR UPDATE;
      IF NOT FOUND THEN v_ok := false; EXIT; END IF;
    END LOOP;
  END IF;
  IF NOT v_ok THEN
    UPDATE public.order_payment_expiry SET restorable = false WHERE order_id = p_order;
    RETURN 'refund';
  END IF;
  FOR r IN SELECT (l->>'id')::uuid AS id, (l->>'qty')::integer AS qty FROM jsonb_array_elements(v_order.lines) l LOOP
    UPDATE public.menu_items SET stock = stock - r.qty WHERE id = r.id AND stock IS NOT NULL;
  END LOOP;
  UPDATE public.coupon_redemptions SET status = 'reserved' WHERE order_id = p_order AND status = 'released';
  UPDATE public.orders SET status = 'pending_payment' WHERE id = p_order;
  UPDATE public.order_payment_expiry SET cancelled_at = NULL, restorable = false WHERE order_id = p_order;
  RETURN public.hungry_mark_order_paid(p_order);
END $$;
REVOKE ALL ON FUNCTION public.hungry_restore_paid_order(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_restore_paid_order(uuid) TO service_role;

-- 6. The earlier 30-minute job stays only as a safety net for when the server or Razorpay cannot be
--    reached. It now goes through the same guarded cancellation, so late payments are handled too.
CREATE OR REPLACE FUNCTION public.hungry_expire_stale_orders(p_minutes integer DEFAULT 30)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n integer := 0;
BEGIN
  IF p_minutes < 1 OR p_minutes > 1440 THEN
    RAISE EXCEPTION 'HUNGRY:invalid_expiry_minutes';
  END IF;
  FOR r IN SELECT o.id FROM public.orders o
            WHERE o.status = 'pending_payment'
              AND o.payment_status IN ('pending','failed')
              AND o.created_at < now() - make_interval(mins => p_minutes)
            FOR UPDATE SKIP LOCKED LOOP
    IF public.hungry_cancel_unpaid_order(r.id, true) THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.hungry_expire_stale_orders(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_expire_stale_orders(integer) TO service_role;

-- 7. Customer notification wording (one per order, as before).
CREATE OR REPLACE FUNCTION public.hz_notify_expired_payment_order()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.status = 'pending_payment' AND NEW.status = 'cancelled' THEN
    PERFORM public.hz_create_notification(
      NEW.user_id,
      'order_cancelled',
      'Unpaid order cancelled',
      CASE WHEN EXISTS (SELECT 1 FROM public.order_payment_expiry e WHERE e.order_id = NEW.id AND e.restorable)
        THEN format('Order %s was cancelled because payment was not completed within 1 minute.', NEW.order_number)
        ELSE format('Order %s was cancelled before payment.', NEW.order_number) END,
      '/app?orderId=' || NEW.id,
      'order:' || NEW.id || ':pending-payment-cancelled'
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.hz_notify_expired_payment_order() FROM PUBLIC, anon, authenticated;

-- 8. Wakes the server, only when an order is due.
CREATE OR REPLACE FUNCTION public.hungry_request_payment_expiry()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.hungry_unpaid_orders_due()) THEN RETURN false; END IF;
  PERFORM net.http_post(
    url := 'https://www.hungryz.in/api/public/expire-unpaid-orders',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 25000
  );
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.hungry_request_payment_expiry() FROM PUBLIC, anon, authenticated;

-- Every 5 seconds; once a minute if this project's pg_cron is too old for seconds.
DO $$
BEGIN
  PERFORM cron.schedule('hungry-unpaid-orders', '5 seconds', 'SELECT public.hungry_request_payment_expiry();');
EXCEPTION WHEN OTHERS THEN
  PERFORM cron.schedule('hungry-unpaid-orders', '* * * * *', 'SELECT public.hungry_request_payment_expiry();');
END $$;
-- Keeps the scheduler's own log small.
SELECT cron.schedule('hungry-unpaid-orders-log-cleanup', '30 21 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day' AND jobid IN (SELECT jobid FROM cron.job WHERE jobname = 'hungry-unpaid-orders')$$);

COMMIT;

-- Result: should say READY.
SELECT CASE WHEN schedule = '5 seconds' THEN 'READY: unpaid online orders are checked every 5 seconds'
            ELSE 'READY, but only once a minute: update Postgres in Supabase > Settings > Infrastructure, then run this again' END AS result
FROM cron.job WHERE jobname = 'hungry-unpaid-orders';

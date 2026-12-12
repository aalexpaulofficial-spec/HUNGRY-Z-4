-- Automatically release unpaid Razorpay orders after 30 minutes and notify the customer.
-- The existing order release function restores stock/coupon reservations atomically.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- Keep the existing notification table and extend its accepted event types.
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check CHECK (notification_type IN (
    'order_accepted', 'order_preparing', 'order_ready', 'order_collected', 'order_cancelled',
    'new_online_order', 'faculty_event_request', 'faculty_event_update',
    'faculty_event_published', 'canteen_registration'
  ));

-- Only expire unpaid or failed Razorpay checkouts; a paid order is never expired by this job.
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
    IF public.hungry_release_order(r.id, NULL) THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.hungry_expire_stale_orders(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_expire_stale_orders(integer) TO service_role;

-- The order status trigger creates one durable notification on the first pending_payment → cancelled transition.
CREATE OR REPLACE FUNCTION public.hz_notify_expired_payment_order()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.status = 'pending_payment' AND NEW.status = 'cancelled' THEN
    PERFORM public.hz_create_notification(
      NEW.user_id,
      'order_cancelled',
      'Unpaid order cancelled',
      format('Order %s was cancelled because payment was not completed within 30 minutes.', NEW.order_number),
      '/app?orderId=' || NEW.id,
      'order:' || NEW.id || ':pending-payment-cancelled'
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.hz_notify_expired_payment_order() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hz_notify_expired_payment_order ON public.orders;
CREATE TRIGGER hz_notify_expired_payment_order
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status AND OLD.status = 'pending_payment' AND NEW.status = 'cancelled')
  EXECUTE FUNCTION public.hz_notify_expired_payment_order();

-- A one-minute database schedule makes the 30-minute cutoff independent of app traffic or Vercel plan.
SELECT cron.schedule(
  'hungry-expire-stale-payment-orders',
  '* * * * *',
  'SELECT public.hungry_expire_stale_orders(30);'
);

COMMIT;

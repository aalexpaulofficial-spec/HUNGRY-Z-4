-- Fully automatic online order flow (replaces the approval step from 0032):
--   Payment verified → order appears for the canteen and the countdown starts at once
--   → countdown ends: "Time to collect" + pickup notification (automatic)
--   → canteen prints the bill (optional, never completes the order)
--   → canteen taps Mark Collected → Order Completed.
-- Printing and the countdown never count as collection; only Mark Collected does.
BEGIN;

-- 1. Start the countdown when an order becomes active (paid online, or placed for counter payment).
CREATE OR REPLACE FUNCTION public.hz_stamp_order_preparing()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('placed', 'preparing') AND NEW.preparing_started_at IS NULL THEN
      NEW.preparing_started_at := now();
    END IF;
  ELSIF NEW.status IN ('placed', 'preparing') AND OLD.status NOT IN ('placed', 'preparing') THEN
    NEW.preparing_started_at := now();
    NEW.prep_delay_minutes := 0;
  ELSIF NEW.status IN ('placed', 'preparing') AND NEW.preparing_started_at IS NULL THEN
    NEW.preparing_started_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_stamp_order_preparing ON public.orders;
CREATE TRIGGER hz_stamp_order_preparing
  BEFORE INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.hz_stamp_order_preparing();

-- Orders already waiting keep a countdown from when they were paid/placed.
UPDATE public.orders SET preparing_started_at = coalesce(paid_at, created_at)
 WHERE status IN ('placed', 'preparing') AND preparing_started_at IS NULL;

-- 2. When the countdown ends, switch the order to "ready" (= time to collect). Applies to every
--    active order, printed or not. It never marks anything collected.
CREATE OR REPLACE FUNCTION public.hungry_mark_due_orders_ready()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  WITH due AS (
    SELECT id FROM public.orders
     WHERE status IN ('placed', 'preparing')
       AND preparing_started_at IS NOT NULL
       AND preparing_started_at + make_interval(mins => greatest(1, prep_minutes) + prep_delay_minutes) <= now()
     FOR UPDATE SKIP LOCKED
  )
  UPDATE public.orders o SET status = 'ready'
    FROM due WHERE o.id = due.id AND o.status IN ('placed', 'preparing');
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.hungry_mark_due_orders_ready() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_mark_due_orders_ready() TO service_role;

-- 3. Delays can be added to any order whose countdown is still running.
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
  v_total := least(60, v_order.prep_delay_minutes + p_minutes);
  IF v_total = v_order.prep_delay_minutes THEN RAISE EXCEPTION 'HUNGRY:delay_limit'; END IF;
  UPDATE public.orders SET prep_delay_minutes = v_total WHERE id = p_order;
  PERFORM public.hz_create_notification(
    v_order.user_id, 'order_preparing', 'Your order needs a little more time',
    format('Order %s is running about %s minutes late. We''ll notify you when it is time to collect.', v_order.order_number, v_total - v_order.prep_delay_minutes),
    '/app?orderId=' || v_order.id, 'order:' || v_order.id || ':delay:' || v_total
  );
  RETURN v_total;
END $$;
REVOKE ALL ON FUNCTION public.hungry_delay_order(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_delay_order(uuid, uuid, integer) TO service_role;

-- 4. Printing only records "Bill Printed" (one audit row). It no longer switches the order into the
--    customer-confirms-receipt workflow, and it works at any point before cancellation.
CREATE OR REPLACE FUNCTION public.hungry_confirm_order_bill_print(
  p_order_id uuid,
  p_owner_user_id uuid,
  p_paper_width text
) RETURNS TABLE (confirmed_at timestamptz, already_confirmed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_confirmed_at timestamptz;
BEGIN
  IF p_paper_width NOT IN ('auto', '58', '80') THEN
    RAISE EXCEPTION 'PRINT:invalid_paper_width';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRINT:order_not_found'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.canteens c
    WHERE c.id = v_order.canteen_id AND c.owner_user_id = p_owner_user_id AND c.is_active
  ) THEN RAISE EXCEPTION 'PRINT:not_canteen_owner'; END IF;
  IF v_order.status IN ('cancelled', 'pending_payment') THEN RAISE EXCEPTION 'PRINT:cancelled_order'; END IF;

  IF v_order.bill_print_confirmed_at IS NOT NULL THEN
    RETURN QUERY SELECT v_order.bill_print_confirmed_at, true;
    RETURN;
  END IF;

  v_confirmed_at := now();
  INSERT INTO public.order_print_events (
    order_id, canteen_id, owner_user_id, order_number, order_type,
    payment_method, payment_status, order_status, paper_width, bill_snapshot,
    confirmed_at
  ) VALUES (
    v_order.id, v_order.canteen_id, p_owner_user_id, v_order.order_number,
    v_order.order_type, v_order.payment_method, v_order.payment_status,
    v_order.status, p_paper_width,
    jsonb_build_object(
      'customer_name', v_order.customer_name,
      'lines', v_order.lines,
      'subtotal', v_order.subtotal,
      'discount', v_order.discount,
      'total', v_order.total,
      'pickup_code', v_order.pickup_code,
      'counter', v_order.counter,
      'created_at', v_order.created_at
    ),
    v_confirmed_at
  );

  UPDATE public.orders SET bill_print_confirmed_at = v_confirmed_at WHERE id = v_order.id;
  RETURN QUERY SELECT v_confirmed_at, false;
END;
$$;
REVOKE ALL ON FUNCTION public.hungry_confirm_order_bill_print(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_confirm_order_bill_print(uuid, uuid, text) TO service_role;

-- 5. Customer notification wording for the automatic flow (dedupe keys unchanged, so no duplicates).
CREATE OR REPLACE FUNCTION public.hz_notify_order_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_canteen text;
  v_owner uuid;
BEGIN
  SELECT name, owner_user_id INTO v_canteen, v_owner FROM public.canteens WHERE id = NEW.canteen_id;

  IF (TG_OP = 'INSERT' AND NEW.status = 'placed') OR
     (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'placed') THEN
    PERFORM public.hz_create_notification(
      NEW.user_id, 'order_accepted', 'Order received!',
      format('%s is preparing order %s. It will be ready in about %s minutes.', coalesce(v_canteen, 'The canteen'), NEW.order_number, greatest(1, NEW.prep_minutes)),
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':accepted'
    );
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'ready' THEN
    PERFORM public.hz_create_notification(NEW.user_id, 'order_ready', 'Time to collect your order',
      format('Please collect order %s from %s at %s and show your pickup code %s.', NEW.order_number, coalesce(nullif(NEW.counter, ''), 'the counter'), coalesce(v_canteen, 'your canteen'), NEW.pickup_code),
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':status:ready');
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'collected' THEN
    PERFORM public.hz_create_notification(NEW.user_id, 'order_collected', 'Order completed!',
      format('Order %s has been collected. Enjoy your meal!', NEW.order_number),
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':status:collected');
  END IF;

  -- The canteen hears about an online order only after its payment is verified.
  IF NEW.status = 'placed' AND NEW.payment_method = 'razorpay' AND NEW.payment_status = 'paid'
      AND ((TG_OP = 'INSERT') OR (OLD.status IS DISTINCT FROM NEW.status OR OLD.payment_status IS DISTINCT FROM NEW.payment_status)) THEN
    PERFORM public.hz_create_notification(v_owner, 'new_online_order', 'New order',
      format('Order %s has been paid. Its %s-minute countdown has started.', NEW.order_number, greatest(1, NEW.prep_minutes)),
      '/canteen?orderId=' || NEW.id, 'order:' || NEW.id || ':owner-online-order');
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;

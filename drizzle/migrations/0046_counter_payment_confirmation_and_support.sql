-- Pay at Counter waits for the canteen, counter refunds, parcel charge, support messages.
--   * A Pay at Counter order waits under "Awaiting Payment". Nothing is prepared and there is no pickup code until
--     the canteen owner confirms the payment. After 10 minutes without it the order is cancelled and its stock returned.
--   * Staff see and hand over paid orders only. A staff login lasts 30 days, or until it is ended.
--   * A canteen can add a packaging charge for parcel orders (0 until its owner sets one).
--   * A counter payment is refunded at the counter: an admin approves, the canteen gives the money back and confirms it.
--   * Support messages get a status and a reply, and reach every admin at once.
-- Orders, payments and refunds already saved are not changed or removed. The app version that is live now keeps
-- working after this. Safe to run again. Contains no secrets.
-- Run it in Supabase > SQL Editor AFTER 0045, before deploying the app version that uses it.
BEGIN;

-- 1. New details
ALTER TABLE public.canteens ADD COLUMN IF NOT EXISTS parcel_charge integer NOT NULL DEFAULT 0;
ALTER TABLE public.canteens DROP CONSTRAINT IF EXISTS canteens_parcel_charge_check;
ALTER TABLE public.canteens ADD CONSTRAINT canteens_parcel_charge_check CHECK (parcel_charge BETWEEN 0 AND 200);
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS parcel_charge integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_confirmed_by uuid,
  ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_total_math;
ALTER TABLE public.orders ADD CONSTRAINT orders_total_math CHECK (total = subtotal - discount + parcel_charge AND total >= 0 AND parcel_charge >= 0);
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_cancel_reason_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_cancel_reason_check CHECK (cancel_reason IN ('payment_timeout', 'customer', 'canteen'));
CREATE INDEX IF NOT EXISTS orders_payment_due_idx ON public.orders (payment_due_at) WHERE status = 'pending_payment' AND payment_method = 'counter';
COMMENT ON COLUMN public.orders.payment_due_at IS 'Pay at Counter: the canteen must confirm the payment before this time.';

ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'razorpay',
  ADD COLUMN IF NOT EXISTS returned_by uuid;
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_channel_check;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_channel_check CHECK (channel IN ('razorpay', 'counter'));

ALTER TABLE public.support_requests
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS reply text,
  ADD COLUMN IF NOT EXISTS replied_at timestamptz,
  ADD COLUMN IF NOT EXISTS replied_by uuid;
ALTER TABLE public.support_requests DROP CONSTRAINT IF EXISTS support_requests_status_check;
ALTER TABLE public.support_requests ADD CONSTRAINT support_requests_status_check CHECK (status IN ('open', 'answered', 'closed'));
-- A message to HUNGRY Z is private. Until now a canteen owner's login could also read what customers wrote about the canteen.
DROP POLICY IF EXISTS "Users read own support requests" ON public.support_requests;
CREATE POLICY "Users read own support requests" ON public.support_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Adds two kinds of notification and keeps every kind that is already allowed.
DO $$
DECLARE v text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v FROM pg_constraint WHERE conrelid = 'public.notifications'::regclass AND conname = 'notifications_notification_type_check';
  IF v IS NOT NULL AND v NOT LIKE '%support_message%' THEN
    ALTER TABLE public.notifications DROP CONSTRAINT notifications_notification_type_check;
    EXECUTE 'ALTER TABLE public.notifications ADD CONSTRAINT notifications_notification_type_check ' || replace(v, $x$'refund_update'::text$x$, $x$'refund_update'::text, 'support_message'::text, 'support_reply'::text$x$);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'support_requests') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.support_requests;
  END IF;
END $$;

-- 2. Placing an order. Both payment methods now wait for their payment. The earlier function stays for the app version that is live now.
CREATE OR REPLACE FUNCTION public.hungry_checkout_order(
  p_user uuid, p_canteen uuid, p_customer_name text, p_lines jsonb, p_order_type text, p_payment_method text,
  p_expected_subtotal integer, p_coupon_id uuid, p_discount integer, p_idempotency_key text, p_order_number text, p_pickup_code text, p_expected_parcel_charge integer
) RETURNS TABLE (order_id uuid, already_existed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_existing uuid; v_line jsonb; v_qty integer; v_item public.menu_items%ROWTYPE; v_lines jsonb := '[]'::jsonb;
  v_subtotal integer := 0; v_prep integer := 0; v_counter text; v_coupon public.coupons%ROWTYPE;
  v_total_uses integer; v_user_uses integer; v_order uuid; v_parcel integer := 0;
BEGIN
  IF p_order_type NOT IN ('dine_in','parcel') THEN RAISE EXCEPTION 'HUNGRY:invalid_order_type'; END IF;
  IF p_payment_method NOT IN ('counter','razorpay') THEN RAISE EXCEPTION 'HUNGRY:invalid_payment_method'; END IF;
  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 OR jsonb_array_length(p_lines) > 30 THEN
    RAISE EXCEPTION 'HUNGRY:invalid_cart';
  END IF;
  SELECT o.id INTO v_existing FROM public.orders o WHERE o.user_id = p_user AND o.idempotency_key = p_idempotency_key;
  IF FOUND THEN RETURN QUERY SELECT v_existing, true; RETURN; END IF;
  SELECT CASE WHEN p_order_type = 'parcel' THEN c.parcel_charge ELSE 0 END INTO v_parcel FROM public.canteens c WHERE c.id = p_canteen AND c.is_active AND c.visibility IN ('public','private');
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:canteen_closed'; END IF;
  IF p_expected_parcel_charge IS DISTINCT FROM v_parcel THEN RAISE EXCEPTION 'HUNGRY:prices_changed'; END IF;
  -- Unpaid counter orders hold stock, so one customer can only have a few at a time.
  IF p_payment_method = 'counter' AND (SELECT count(*) FROM public.orders o WHERE o.user_id = p_user AND o.status = 'pending_payment' AND o.payment_method = 'counter') >= 3 THEN
    RAISE EXCEPTION 'HUNGRY:too_many_unpaid';
  END IF;
  BEGIN
    FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) ORDER BY value->>'id' LOOP
      v_qty := (v_line->>'qty')::integer;
      IF v_qty IS NULL OR v_qty < 1 OR v_qty > 20 THEN RAISE EXCEPTION 'HUNGRY:invalid_quantity'; END IF;
      SELECT * INTO v_item FROM public.menu_items m WHERE m.id = (v_line->>'id')::uuid AND m.canteen_id = p_canteen FOR UPDATE;
      IF NOT FOUND OR NOT v_item.available THEN RAISE EXCEPTION 'HUNGRY:item_unavailable'; END IF;
      IF v_item.stock IS NOT NULL THEN
        IF v_item.stock < v_qty THEN RAISE EXCEPTION 'HUNGRY:out_of_stock'; END IF;
        UPDATE public.menu_items SET stock = stock - v_qty WHERE id = v_item.id;
      END IF;
      v_lines := v_lines || jsonb_build_object('id', v_item.id, 'name', v_item.name, 'price', v_item.price, 'qty', v_qty);
      v_subtotal := v_subtotal + v_item.price * v_qty;
      v_prep := greatest(v_prep, v_item.prep_minutes);
      v_counter := coalesce(v_counter, v_item.counter);
    END LOOP;
    IF p_expected_subtotal IS DISTINCT FROM v_subtotal THEN RAISE EXCEPTION 'HUNGRY:prices_changed'; END IF;
    IF p_coupon_id IS NOT NULL THEN
      SELECT * INTO v_coupon FROM public.coupons cp WHERE cp.id = p_coupon_id FOR UPDATE;
      IF NOT FOUND OR NOT v_coupon.active
         OR (v_coupon.starts_at IS NOT NULL AND v_coupon.starts_at > now())
         OR (v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at <= now())
         OR (v_coupon.canteen_id IS NOT NULL AND v_coupon.canteen_id <> p_canteen) THEN
        RAISE EXCEPTION 'HUNGRY:coupon_invalid';
      END IF;
      IF v_subtotal < v_coupon.min_order_value THEN RAISE EXCEPTION 'HUNGRY:coupon_min_order'; END IF;
      SELECT count(*), count(*) FILTER (WHERE r.user_id = p_user) INTO v_total_uses, v_user_uses
        FROM public.coupon_redemptions r WHERE r.coupon_id = p_coupon_id AND r.status IN ('reserved','used');
      IF v_coupon.usage_limit IS NOT NULL AND v_total_uses >= v_coupon.usage_limit THEN RAISE EXCEPTION 'HUNGRY:coupon_exhausted'; END IF;
      IF v_user_uses >= v_coupon.per_user_limit THEN RAISE EXCEPTION 'HUNGRY:coupon_already_used'; END IF;
      IF p_discount IS NULL OR p_discount < 0 OR p_discount > v_subtotal THEN RAISE EXCEPTION 'HUNGRY:coupon_invalid'; END IF;
    ELSIF coalesce(p_discount, 0) <> 0 THEN
      RAISE EXCEPTION 'HUNGRY:coupon_invalid';
    END IF;
    INSERT INTO public.orders (
      order_number, canteen_id, user_id, customer_name, lines, subtotal, discount, total,
      payment, payment_method, payment_status, order_type, pickup_code, counter, prep_minutes,
      status, coupon_id, coupon_code, idempotency_key, parcel_charge, payment_due_at
    ) VALUES (
      p_order_number, p_canteen, p_user, p_customer_name, v_lines, v_subtotal, coalesce(p_discount, 0),
      v_subtotal - coalesce(p_discount, 0) + v_parcel,
      CASE WHEN p_payment_method = 'razorpay' THEN 'Paid online (Razorpay)' ELSE 'Pay at counter' END,
      p_payment_method,
      CASE WHEN p_payment_method = 'razorpay' THEN 'pending' ELSE 'unpaid' END,
      p_order_type,
      -- A counter order gets its pickup code when the canteen confirms the payment.
      CASE WHEN p_payment_method = 'counter' THEN '' ELSE p_pickup_code END, coalesce(v_counter, 'Counter 1'), greatest(v_prep, 1),
      'pending_payment',
      p_coupon_id, CASE WHEN p_coupon_id IS NULL THEN NULL ELSE v_coupon.code END, p_idempotency_key,
      v_parcel, CASE WHEN p_payment_method = 'counter' THEN now() + interval '10 minutes' END
    ) RETURNING id INTO v_order;
    IF p_coupon_id IS NOT NULL THEN
      INSERT INTO public.coupon_redemptions (coupon_id, user_id, order_id, discount, status)
      VALUES (p_coupon_id, p_user, v_order, p_discount, 'reserved');
    END IF;
  EXCEPTION WHEN unique_violation THEN
    SELECT o.id INTO v_existing FROM public.orders o WHERE o.user_id = p_user AND o.idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN QUERY SELECT v_existing, true; RETURN; END IF;
    RAISE;
  END;
  RETURN QUERY SELECT v_order, false;
END $$;

-- 3. The canteen owner confirms a counter payment. The row lock lets either this or the automatic cancellation win, never both.
CREATE OR REPLACE FUNCTION public.hungry_confirm_counter_payment(p_order uuid, p_owner uuid, p_pickup_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.payment_method <> 'counter' THEN RAISE EXCEPTION 'HUNGRY:not_counter_order'; END IF;
  IF o.payment_status IN ('paid', 'refund_pending', 'refunded') THEN RETURN 'already_paid'; END IF;
  IF o.status = 'pending_payment' THEN
    IF coalesce(p_pickup_code, '') !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'HUNGRY:invalid_pickup_code'; END IF;
    -- Starting the order starts its countdown, tells the customer and shows it to the counter's staff.
    UPDATE public.orders SET status = 'placed', payment_status = 'paid', paid_at = now(), payment_confirmed_by = p_owner,
      pickup_code = CASE WHEN pickup_code = '' THEN p_pickup_code ELSE pickup_code END WHERE id = o.id;
    UPDATE public.coupon_redemptions SET status = 'used' WHERE order_id = o.id AND status = 'reserved';
  ELSIF o.status IN ('placed', 'preparing', 'ready') THEN
    -- An order from before this file was run: it was already being prepared.
    UPDATE public.orders SET payment_status = 'paid', paid_at = now(), payment_confirmed_by = p_owner WHERE id = o.id;
  ELSE RAISE EXCEPTION 'HUNGRY:order_closed';
  END IF;
  PERFORM public.hz_log_activity('payments', 'info', 'Counter payment confirmed',
    format('%s · ₹%s · %s', o.order_number, o.total, (SELECT name FROM public.canteens WHERE id = o.canteen_id)), 'counter-paid:' || o.id);
  RETURN 'paid';
END $$;

-- 4. Ending a counter order that was never paid. Stock and coupon go back.
CREATE OR REPLACE FUNCTION public.hungry_cancel_counter_order(p_order uuid, p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR o.status <> 'pending_payment' OR o.payment_method <> 'counter' OR o.payment_status <> 'unpaid' THEN RETURN false; END IF;
  IF p_reason = 'payment_timeout' AND clock_timestamp() < coalesce(o.payment_due_at, o.created_at + interval '10 minutes') THEN RETURN false; END IF;
  UPDATE public.orders SET cancel_reason = p_reason WHERE id = o.id;
  RETURN public.hungry_release_order(o.id);
END $$;
CREATE OR REPLACE FUNCTION public.hungry_cancel_overdue_counter_orders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id FROM public.orders o WHERE o.status = 'pending_payment' AND o.payment_method = 'counter' AND o.payment_status = 'unpaid'
            AND coalesce(o.payment_due_at, o.created_at + interval '10 minutes') <= clock_timestamp() FOR UPDATE SKIP LOCKED LOOP
    IF public.hungry_cancel_counter_order(r.id, 'payment_timeout') THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;

-- 5. Nothing starts and nothing is handed over before the payment is confirmed. This applies to every writer.
CREATE OR REPLACE FUNCTION public.hz_guard_order_end()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled'
     AND OLD.payment_status IN ('paid', 'refund_pending', 'refunded')
     AND NOT EXISTS (SELECT 1 FROM public.refunds r WHERE r.order_id = NEW.id AND r.status IN ('processing', 'processed')) THEN
    RAISE EXCEPTION 'HUNGRY:paid_order_locked';
  END IF;
  -- No food is started or handed over before the payment is confirmed.
  IF NEW.payment_status IS DISTINCT FROM 'paid' AND ((OLD.status = 'pending_payment' AND NEW.status IN ('placed', 'preparing', 'ready')) OR (NEW.status = 'collected' AND OLD.status <> 'collected')) THEN
    RAISE EXCEPTION 'HUNGRY:payment_needed';
  END IF;
  IF NEW.status = 'uncollected' AND OLD.status NOT IN ('ready', 'uncollected') THEN
    RAISE EXCEPTION 'HUNGRY:not_ready';
  END IF;
  IF NEW.status = 'ready' AND OLD.status <> 'ready' THEN NEW.ready_at := now(); END IF;
  RETURN NEW;
END $$;

-- 6. Notifications (one per order and step)
CREATE OR REPLACE FUNCTION public.hz_notify_order_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_canteen text;
  v_owner uuid;
BEGIN
  SELECT name, owner_user_id INTO v_canteen, v_owner FROM public.canteens WHERE id = NEW.canteen_id;

  -- Pay at Counter: the customer hears where and until when to pay, the canteen that somebody is coming to pay.
  IF TG_OP = 'INSERT' AND NEW.status = 'pending_payment' AND NEW.payment_method = 'counter' THEN
    PERFORM public.hz_create_notification(NEW.user_id, 'order_accepted', 'Pay at the counter',
      format('Pay ₹%s for order %s at %s within 10 minutes. Your food is prepared after the canteen confirms your payment.', NEW.total, NEW.order_number, coalesce(nullif(NEW.counter, ''), 'the counter')),
      '/app?orderId=' || NEW.id, 'order:' || NEW.id || ':pay-at-counter');
    PERFORM public.hz_create_notification(v_owner, 'new_online_order', 'Order awaiting payment',
      format('Order %s: ₹%s to be paid at %s. Confirm the payment to start preparing.', NEW.order_number, NEW.total, coalesce(nullif(NEW.counter, ''), 'the counter')),
      '/canteen?orderId=' || NEW.id, 'order:' || NEW.id || ':owner-online-order');
  END IF;

  IF (TG_OP = 'INSERT' AND NEW.status = 'placed') OR
     (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'placed') THEN
    PERFORM public.hz_create_notification(
      NEW.user_id, 'order_accepted', CASE WHEN NEW.payment_method = 'counter' AND NEW.payment_status = 'paid' THEN 'Payment confirmed!' ELSE 'Order received!' END,
      format('%s is preparing order %s. It will be ready in about %s.', coalesce(v_canteen, 'The canteen'), NEW.order_number, CASE WHEN NEW.prep_minutes > 1 THEN NEW.prep_minutes || ' minutes' ELSE '1 minute' END)
        || CASE WHEN NEW.payment_status = 'paid' AND NEW.pickup_code <> '' THEN format(' Your pickup code is %s.', NEW.pickup_code) ELSE '' END,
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

CREATE OR REPLACE FUNCTION public.hz_notify_expired_payment_order()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.status = 'pending_payment' AND NEW.status = 'cancelled' THEN
    PERFORM public.hz_create_notification(
      NEW.user_id,
      'order_cancelled',
      CASE WHEN NEW.payment_method = 'counter' AND NEW.cancel_reason IN ('canteen', 'customer') THEN 'Order cancelled' ELSE 'Unpaid order cancelled' END,
      CASE WHEN NEW.payment_method = 'counter' THEN CASE NEW.cancel_reason
          WHEN 'canteen' THEN format('The canteen cancelled order %s. Nothing was charged.', NEW.order_number)
          WHEN 'customer' THEN format('You cancelled order %s. Nothing was charged.', NEW.order_number)
          ELSE format('Order %s was cancelled because the canteen did not confirm your payment within 10 minutes. Nothing was charged.', NEW.order_number) END
        WHEN EXISTS (SELECT 1 FROM public.order_payment_expiry e WHERE e.order_id = NEW.id AND e.restorable)
        THEN format('Order %s was cancelled because payment was not completed within 1 minute.', NEW.order_number)
        ELSE format('Order %s was cancelled before payment.', NEW.order_number) END,
      '/app?orderId=' || NEW.id,
      'order:' || NEW.id || ':pending-payment-cancelled'
    );
  END IF;
  RETURN NEW;
END;
$$;

-- 7. Who sees what: owners also see counter orders that wait for payment, staff see paid orders only.
DROP POLICY IF EXISTS "Owners read canteen orders" ON public.orders;
CREATE POLICY "Owners read canteen orders" ON public.orders FOR SELECT TO authenticated USING (
  public.owns_canteen(canteen_id) AND (status <> 'pending_payment' OR payment_method = 'counter')
);
DROP POLICY IF EXISTS "Staff read their counter orders" ON public.orders;
CREATE POLICY "Staff read their counter orders" ON public.orders FOR SELECT TO authenticated USING (
  canteen_id = (SELECT public.hz_staff_canteen())
  AND lower(btrim(counter)) = (SELECT public.hz_staff_counter())
  AND status <> 'pending_payment'
  AND payment_status IN ('paid', 'refund_pending', 'refunded')
  AND created_at > now() - interval '7 days'
);

CREATE OR REPLACE FUNCTION public.hungry_staff_collect_order(p_user uuid, p_session text, p_order uuid, p_pickup_code text, p_payment_taken boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE; o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.hz_working_staff(p_user, p_session);
  IF NOT FOUND OR v.must_change_code THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  -- Waits for a deactivation or counter change that is being saved right now, then uses its result.
  SELECT * INTO v FROM public.canteen_staff WHERE id = v.id AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR o.canteen_id <> v.canteen_id OR lower(btrim(o.counter)) <> lower(btrim(v.counter)) THEN RAISE EXCEPTION 'STAFF:not_your_counter'; END IF;
  IF o.status = 'collected' OR (o.completion_workflow = 'printed' AND o.food_received_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'STAFF:already_collected'; END IF;
  IF o.status NOT IN ('placed', 'preparing', 'ready') THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF o.pickup_code IS DISTINCT FROM btrim(coalesce(p_pickup_code, '')) THEN RAISE EXCEPTION 'STAFF:wrong_code'; END IF;
  -- Only the canteen owner confirms counter payments. p_payment_taken is no longer used.
  IF o.payment_status IN ('refund_pending', 'refunded') THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF o.payment_status <> 'paid' THEN RAISE EXCEPTION 'STAFF:payment_needed'; END IF;
  UPDATE public.orders SET status = 'collected', completion_workflow = 'manual'
   WHERE id = o.id;
  INSERT INTO public.canteen_order_collections (order_id, canteen_id, staff_id, staff_code, staff_name, counter, order_number, payment_taken)
    VALUES (o.id, o.canteen_id, v.id, v.staff_code, v.full_name, o.counter, o.order_number, false);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES (v.canteen_id, v.id, 'order_collected', o.order_number);
END $$;

CREATE OR REPLACE FUNCTION public.hungry_start_staff_session(p_staff uuid, p_user uuid, p_session text, p_staff_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.canteen_staff WHERE id = p_staff FOR UPDATE;
  IF NOT FOUND OR v.status <> 'active' OR NOT public.hz_canteen_is_approved(v.canteen_id) THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  DELETE FROM public.canteen_staff_sessions WHERE expires_at < now();
  -- The worker stays signed in for 30 days, or until they log out, their code changes or the owner ends their access.
  INSERT INTO public.canteen_staff_sessions (session_id, staff_id, expires_at) VALUES (p_session, v.id, now() + interval '30 days');
  UPDATE public.canteen_staff SET auth_user_id = p_user, last_sign_in_at = now() WHERE id = v.id;
  UPDATE public.canteen_owner_login_limits SET attempts = 0, blocked_until = NULL WHERE key_hash = p_staff_key;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action) VALUES (v.canteen_id, v.id, 'signed_in');
END $$;

-- 8. Refunds of counter payments
CREATE OR REPLACE FUNCTION public.hz_guard_refund()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'requested' AND NOT (NEW.source = 'razorpay' AND NEW.status = 'processed' AND NEW.razorpay_refund_id IS NOT NULL) THEN
      RAISE EXCEPTION 'HUNGRY:refund_needs_approval';
    END IF;
    RETURN NEW;
  END IF;
  -- An approved amount never changes, except to what Razorpay confirms it really refunded.
  IF OLD.status IN ('processing', 'failed') AND NEW.status = 'processed' AND NEW.razorpay_refund_id IS NOT NULL THEN OLD.amount := NEW.amount; END IF;
  IF OLD.status <> 'requested' AND (NEW.amount, NEW.order_id, NEW.subscription_id, NEW.source, NEW.channel) IS DISTINCT FROM (OLD.amount, OLD.order_id, OLD.subscription_id, OLD.source, OLD.channel) THEN
    RAISE EXCEPTION 'HUNGRY:refund_locked';
  END IF;
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NOT ((OLD.status = 'requested' AND NEW.status IN ('processing', 'rejected', 'processed'))
       OR (OLD.status = 'processing' AND NEW.status IN ('processed', 'failed'))
       OR (OLD.status = 'failed' AND NEW.status = 'processed')) THEN
    RAISE EXCEPTION 'HUNGRY:refund_locked';
  END IF;
  IF NEW.status IN ('processing', 'rejected') AND (NEW.decided_by IS NULL OR NOT public.has_role(NEW.decided_by, 'admin')) THEN
    RAISE EXCEPTION 'HUNGRY:refund_needs_approval';
  END IF;
  IF NEW.status = 'rejected' AND NEW.source <> 'request' THEN RAISE EXCEPTION 'HUNGRY:refund_owed'; END IF;
  IF NEW.status = 'rejected' AND coalesce(btrim(NEW.admin_note), '') = '' THEN RAISE EXCEPTION 'HUNGRY:refund_reason_needed'; END IF;
  IF NEW.status = 'processed' AND NOT (NEW.razorpay_refund_id IS NOT NULL OR (NEW.channel = 'counter' AND NEW.returned_by IS NOT NULL AND OLD.status = 'processing')) THEN RAISE EXCEPTION 'HUNGRY:refund_not_confirmed'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_open_refund(
  p_order uuid, p_subscription uuid, p_source text, p_reason text, p_payment_id text DEFAULT NULL, p_reference text DEFAULT NULL, p_invoice boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; s public.subscriptions%ROWTYPE; p public.payments%ROWTYPE; v_user uuid; v_amount integer; v_payment text; v_id uuid; v_channel text := 'razorpay';
BEGIN
  IF p_order IS NOT NULL THEN
    SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
    IF o.payment_method = 'counter' THEN
      -- Paid in person: the canteen gives the money back at the counter after an admin approves.
      IF p_source <> 'request' OR o.payment_status NOT IN ('paid', 'refunded') THEN RAISE EXCEPTION 'HUNGRY:refund_no_payment'; END IF;
      v_channel := 'counter';
    ELSE
      SELECT * INTO p FROM public.payments x WHERE x.order_id = o.id AND x.status IN ('captured', 'refunded', 'partially_refunded')
        AND (p_payment_id IS NULL OR x.razorpay_payment_id = p_payment_id) ORDER BY x.created_at DESC LIMIT 1;
      IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:refund_no_payment'; END IF;
    END IF;
    IF (SELECT coalesce(sum(r.amount), 0) FROM public.refunds r WHERE r.order_id = o.id AND r.status = 'processed') > 0 OR o.payment_status = 'refunded' THEN
      RAISE EXCEPTION 'HUNGRY:already_refunded';
    END IF;
    v_user := o.user_id; v_amount := o.total; v_payment := p.razorpay_payment_id;
    -- The money did arrive, although this order was never made.
    IF p_source = 'late_payment' THEN UPDATE public.orders SET payment_status = 'paid' WHERE id = o.id AND status = 'cancelled' AND payment_status IN ('pending', 'failed'); END IF;
  ELSE
    SELECT * INTO s FROM public.subscriptions WHERE id = p_subscription FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
    v_payment := coalesce(p_payment_id, s.razorpay_payment_id);
    IF p_source <> 'duplicate_payment' AND s.status <> 'paid' THEN RAISE EXCEPTION 'HUNGRY:already_refunded'; END IF;
    IF EXISTS (SELECT 1 FROM public.refunds r WHERE r.razorpay_payment_id = v_payment AND r.status = 'processed') THEN RAISE EXCEPTION 'HUNGRY:already_refunded'; END IF;
    v_user := s.user_id; v_amount := s.amount;
  END IF;
  -- A failed refund is retried from its own card, not opened a second time.
  IF EXISTS (SELECT 1 FROM public.refunds r WHERE (r.order_id = p_order OR r.razorpay_payment_id = v_payment) AND r.status IN ('requested', 'processing', 'failed')) THEN
    RAISE EXCEPTION 'HUNGRY:refund_open';
  END IF;
  INSERT INTO public.refunds (order_id, subscription_id, payment_id, user_id, amount, reason, requested_by, source, razorpay_payment_id, payment_reference, invoice_received, channel)
  VALUES (p_order, p_subscription, p.id, v_user, v_amount, p_reason, CASE WHEN p_source = 'request' THEN 'customer' ELSE 'system' END, p_source, v_payment, p_reference, p_invoice, v_channel)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_approve_refund(p_refund uuid, p_admin uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.refunds%ROWTYPE; n public.refunds%ROWTYPE; p public.payments%ROWTYPE; s public.subscriptions%ROWTYPE;
BEGIN
  IF NOT public.has_role(p_admin, 'admin') THEN RAISE EXCEPTION 'HUNGRY:refund_needs_approval'; END IF;
  SELECT * INTO r FROM public.refunds WHERE id = p_refund FOR UPDATE;
  IF NOT FOUND OR r.status NOT IN ('requested', 'failed') THEN RAISE EXCEPTION 'HUNGRY:refund_not_waiting'; END IF;
  IF r.channel = 'counter' THEN
    PERFORM 1 FROM public.orders WHERE id = r.order_id AND payment_status = 'paid' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:already_refunded'; END IF;
  ELSIF r.order_id IS NOT NULL THEN
    PERFORM 1 FROM public.orders WHERE id = r.order_id FOR UPDATE;
    SELECT * INTO p FROM public.payments x WHERE x.order_id = r.order_id AND x.status IN ('captured', 'partially_refunded')
      AND (r.razorpay_payment_id IS NULL OR x.razorpay_payment_id = r.razorpay_payment_id) ORDER BY x.created_at DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:refund_no_payment'; END IF;
    IF ((SELECT coalesce(sum(x.amount), 0) FROM public.refunds x WHERE x.order_id = r.order_id AND x.status = 'processed') + r.amount) * 100 > p.amount_paise THEN
      RAISE EXCEPTION 'HUNGRY:already_refunded';
    END IF;
    r.razorpay_payment_id := p.razorpay_payment_id;
  ELSIF EXISTS (SELECT 1 FROM public.refunds x WHERE x.razorpay_payment_id = r.razorpay_payment_id AND x.status = 'processed') THEN
    RAISE EXCEPTION 'HUNGRY:already_refunded';
  END IF;
  -- A failed attempt stays in the history. Its retry is a new attempt.
  IF r.status = 'failed' THEN
    IF EXISTS (SELECT 1 FROM public.refunds x WHERE x.retry_of = r.id OR (x.razorpay_payment_id = r.razorpay_payment_id AND x.id <> r.id AND x.status IN ('requested', 'processing'))) THEN RAISE EXCEPTION 'HUNGRY:refund_not_waiting'; END IF;
    INSERT INTO public.refunds (order_id, subscription_id, payment_id, user_id, amount, reason, requested_by, source, razorpay_payment_id, payment_reference, invoice_received, retry_of)
    VALUES (r.order_id, r.subscription_id, r.payment_id, r.user_id, r.amount, r.reason, r.requested_by, r.source, r.razorpay_payment_id, r.payment_reference, r.invoice_received, r.id)
    RETURNING * INTO n;
    r := n;
  END IF;
  IF r.subscription_id IS NOT NULL THEN
    SELECT * INTO s FROM public.subscriptions WHERE id = r.subscription_id;
    -- A second payment for the same plan leaves the plan itself alone.
    IF s.razorpay_payment_id = r.razorpay_payment_id AND NOT public.hungry_refund_subscription(s.id, 'refund_pending') THEN RAISE EXCEPTION 'HUNGRY:already_refunded'; END IF;
  END IF;
  UPDATE public.refunds SET status = 'processing', decided_by = p_admin, decided_at = now(), admin_note = NULL, razorpay_payment_id = r.razorpay_payment_id, payment_id = coalesce(p.id, payment_id),
    due_on = public.hz_business_days_after((now() AT TIME ZONE 'Asia/Kolkata')::date, 5) WHERE id = r.id RETURNING * INTO r;
  RETURN to_jsonb(r);
END $$;

-- The canteen (or an admin) confirms that the money was given back. Only after an admin's approval, and only once.
CREATE OR REPLACE FUNCTION public.hungry_finish_counter_refund(p_order uuid, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.refunds%ROWTYPE; o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT (public.has_role(p_actor, 'admin') OR EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_actor)) THEN
    RAISE EXCEPTION 'HUNGRY:not_canteen_owner';
  END IF;
  SELECT * INTO r FROM public.refunds WHERE order_id = o.id AND channel = 'counter' AND status = 'processing' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.refunds SET status = 'processed', processed_at = now(), returned_by = p_actor WHERE id = r.id RETURNING * INTO r;
  PERFORM public.hungry_release_order(o.id);
  UPDATE public.orders SET payment_status = 'refunded' WHERE id = o.id;
  RETURN to_jsonb(r);
END $$;

CREATE OR REPLACE FUNCTION public.hz_notify_refund_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_admin record; v_who text; v_for text; v_title text; v_body text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN
    -- The refund now exists in Razorpay. Said once, also when a failed refund is made again.
    IF NEW.status = 'processing' AND NEW.user_id IS NOT NULL AND num_nonnulls(OLD.razorpay_refund_id, OLD.initiated_at) = 0 AND num_nonnulls(NEW.razorpay_refund_id, NEW.initiated_at) > 0 THEN
      PERFORM public.hz_create_notification(NEW.user_id, 'refund_update', 'Refund initiated',
        format('Your refund of ₹%s for %s has been started in Razorpay. We will tell you when Razorpay confirms it.', NEW.amount, public.hz_refund_subject(NEW)),
        CASE WHEN NEW.order_id IS NOT NULL THEN '/app?orderId=' || NEW.order_id ELSE '/app?subscription=1' END, 'refund:' || NEW.id || ':initiated');
    END IF;
    RETURN NEW;
  END IF;
  v_for := public.hz_refund_subject(NEW);
  -- Every admin is told at once, in the dashboard and by push, about anything that needs them.
  IF (NEW.status = 'requested' AND NEW.retry_of IS NULL) OR NEW.status = 'failed' THEN
    v_who := coalesce((SELECT o.customer_name FROM public.orders o WHERE o.id = NEW.order_id), (SELECT p.full_name FROM public.profiles p WHERE p.id = NEW.user_id), 'A customer');
    -- An alert that cannot be saved must never stop a refund.
    BEGIN
    FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
      PERFORM public.hz_create_notification(v_admin.user_id, 'refund_request',
        CASE WHEN NEW.status = 'failed' THEN 'Refund failed' WHEN NEW.source = 'request' THEN 'New refund request' ELSE 'Payment to refund' END,
        format('%s · ₹%s · %s. ', v_who, NEW.amount, v_for)
          || CASE WHEN NEW.status = 'failed' THEN 'Open Refunds to approve it again.' ELSE 'Reason: ' || NEW.reason END || coalesce(' Payment: ' || NEW.razorpay_payment_id, ''),
        '/admin?tab=refunds', 'refund:' || NEW.id || ':' || NEW.status || ':admin:' || v_admin.user_id);
    END LOOP;
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Refund alert for admins was not saved: %', SQLERRM;
    END;
  END IF;
  -- The canteen gives counter money back, so its owner is told as soon as an admin approves.
  IF NEW.channel = 'counter' AND NEW.status = 'processing' THEN
    PERFORM public.hz_create_notification(c.owner_user_id, 'refund_update', 'Give a refund at the counter',
      format('HUNGRY Z approved a refund of ₹%s for %s. Give the money to the customer, then confirm it in Online Orders.', NEW.amount, v_for),
      '/canteen?orderId=' || NEW.order_id, 'refund:' || NEW.id || ':owner')
      FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id WHERE o.id = NEW.order_id AND c.owner_user_id IS NOT NULL;
  END IF;
  -- The customer hears about a retry only when it succeeds.
  IF NEW.user_id IS NULL OR (NEW.retry_of IS NOT NULL AND NEW.status <> 'processed') THEN RETURN NEW; END IF;
  v_title := CASE NEW.status
    WHEN 'requested' THEN CASE WHEN NEW.source = 'request' THEN 'Refund request received' ELSE 'Refund under review' END
    WHEN 'processing' THEN 'Refund approved'
    WHEN 'processed' THEN 'Refund completed'
    WHEN 'rejected' THEN 'Refund request rejected'
    WHEN 'failed' THEN 'Refund delayed' END;
  v_body := CASE NEW.status
    WHEN 'requested' THEN CASE NEW.source
      WHEN 'late_payment' THEN format('Your payment of ₹%s for %s arrived after the order was cancelled. Our team will approve its refund. Please don''t pay again.', NEW.amount, v_for)
      WHEN 'duplicate_payment' THEN format('We received a second payment of ₹%s for %s. Our team will approve its refund.', NEW.amount, v_for)
      ELSE format('We are reviewing the refund request of ₹%s for %s.', NEW.amount, v_for) END
    WHEN 'processing' THEN CASE WHEN NEW.channel = 'counter' THEN format('Your refund of ₹%s for %s has been approved. Collect it at the canteen counter and show your Order ID.', NEW.amount, v_for) ELSE format('Your refund of ₹%s for %s has been approved. We aim to complete it within 1–5 business days. Your bank and Razorpay can take longer.', NEW.amount, v_for) END
    WHEN 'processed' THEN CASE WHEN NEW.channel = 'counter' THEN format('The canteen returned ₹%s for %s at the counter.', NEW.amount, v_for) ELSE format('₹%s for %s has been refunded. Your bank may take a little longer to show it.', NEW.amount, v_for) END
    WHEN 'rejected' THEN format('The refund request for %s was not approved.', v_for) || coalesce(' Reason: ' || NEW.admin_note, '')
    WHEN 'failed' THEN format('The refund of ₹%s for %s could not be completed yet. Our team is checking it.', NEW.amount, v_for) END;
  IF v_title IS NULL OR v_for IS NULL THEN RETURN NEW; END IF;
  PERFORM public.hz_create_notification(NEW.user_id, 'refund_update', v_title, v_body,
    CASE WHEN NEW.order_id IS NOT NULL THEN '/app?orderId=' || NEW.order_id ELSE '/app?subscription=1' END, 'refund:' || NEW.id || ':' || NEW.status);
  RETURN NEW;
END $$;

-- 9. The revenue report: counter payments and their refunds are counted apart from Razorpay's
CREATE OR REPLACE FUNCTION public.hungry_business_report(p_from timestamptz, p_to timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
WITH food AS (
  SELECT coalesce(sum(p.amount_paise), 0)::bigint AS collected, count(*) AS payments,
    coalesce(sum(p.fee_paise), 0)::bigint AS fee_known,
    coalesce(sum(p.amount_paise) FILTER (WHERE p.fee_paise IS NULL), 0)::bigint AS fee_unknown_on
  FROM public.payments p WHERE p.status IN ('captured', 'refunded', 'partially_refunded') AND p.created_at >= p_from AND p.created_at < p_to
), food_back AS (
  SELECT coalesce(sum(r.amount), 0)::bigint * 100 AS amount FROM public.refunds r WHERE r.order_id IS NOT NULL AND r.channel = 'razorpay' AND r.status = 'processed'
    AND coalesce(r.processed_at, r.updated_at) >= p_from AND coalesce(r.processed_at, r.updated_at) < p_to
), counter AS (
  -- Paid in person and confirmed by the canteen. No Razorpay fee and never part of a settlement.
  SELECT coalesce(sum(o.total), 0)::bigint * 100 AS amount, count(*) AS payments FROM public.orders o
  WHERE o.payment_method = 'counter' AND o.payment_status IN ('paid', 'refund_pending', 'refunded') AND coalesce(o.paid_at, o.created_at) >= p_from AND coalesce(o.paid_at, o.created_at) < p_to
), counter_back AS (
  SELECT coalesce(sum(r.amount), 0)::bigint * 100 AS amount FROM public.refunds r WHERE r.channel = 'counter' AND r.status = 'processed' AND r.processed_at >= p_from AND r.processed_at < p_to
), subs AS (
  SELECT coalesce(sum(s.amount), 0)::bigint * 100 AS collected, count(*) AS payments, coalesce(sum(s.gst_paise), 0)::bigint AS gst,
    coalesce(sum(s.fee_paise), 0)::bigint AS fee_known,
    coalesce(sum(s.amount) FILTER (WHERE s.fee_paise IS NULL), 0)::bigint * 100 AS fee_unknown_on
  FROM public.subscriptions s WHERE s.paid_at >= p_from AND s.paid_at < p_to
), subs_back AS (
  SELECT coalesce(sum(s.amount), 0)::bigint * 100 AS amount, coalesce(sum(s.gst_paise), 0)::bigint AS gst
  FROM public.subscriptions s WHERE s.status = 'refunded' AND s.refunded_at >= p_from AND s.refunded_at < p_to
), spent AS (
  SELECT coalesce(sum(e.amount), 0)::bigint * 100 AS amount FROM public.operating_expenses e
  WHERE e.spent_on >= (p_from AT TIME ZONE 'Asia/Kolkata')::date AND e.spent_on < (p_to AT TIME ZONE 'Asia/Kolkata')::date
), settled AS (
  SELECT coalesce(sum(c.amount), 0)::bigint * 100 AS amount FROM public.canteen_settlements c
  WHERE c.paid_on >= (p_from AT TIME ZONE 'Asia/Kolkata')::date AND c.paid_on < (p_to AT TIME ZONE 'Asia/Kolkata')::date
)
SELECT jsonb_build_object(
  'food', jsonb_build_object('collected', food.collected, 'payments', food.payments, 'refunded', food_back.amount, 'counter', counter.amount, 'counter_payments', counter.payments, 'counter_refunded', counter_back.amount, 'settled', settled.amount),
  'subscriptions', jsonb_build_object('collected', subs.collected, 'payments', subs.payments, 'refunded', subs_back.amount, 'gst', subs.gst - subs_back.gst,
    'active', (SELECT count(DISTINCT s.user_id) FROM public.subscriptions s WHERE s.status = 'paid' AND s.starts_at <= now() AND s.ends_at > now()),
    'plans', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.plan_id, 'payments', x.n, 'amount', x.amount) ORDER BY x.amount DESC), '[]'::jsonb)
      FROM (SELECT s.plan_id, count(*) AS n, sum(s.amount)::bigint * 100 AS amount FROM public.subscriptions s WHERE s.paid_at >= p_from AND s.paid_at < p_to GROUP BY 1) x)),
  -- Razorpay tells the server its exact fee. Older payments without one are estimated at 2% + 18% GST.
  'fees', jsonb_build_object('food', food.fee_known + round(food.fee_unknown_on * 0.0236)::bigint, 'subscriptions', subs.fee_known + round(subs.fee_unknown_on * 0.0236)::bigint,
    'estimated', food.fee_unknown_on + subs.fee_unknown_on > 0),
  'expenses', spent.amount,
  -- Every payment since the start, less refunds, money under refund and money already sent. Not limited to the period.
  'canteens', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'collected', c.collected, 'refunded', c.refunded, 'held', c.held, 'settled', c.settled, 'due', c.collected - c.refunded - c.held - c.settled) ORDER BY c.collected - c.refunded - c.held - c.settled DESC), '[]'::jsonb)
    FROM (SELECT k.id, k.name,
      coalesce((SELECT sum(p.amount_paise) FROM public.payments p JOIN public.orders o ON o.id = p.order_id WHERE o.canteen_id = k.id AND p.status IN ('captured', 'refunded', 'partially_refunded')), 0)::bigint AS collected,
      coalesce((SELECT sum(r.amount) FROM public.refunds r JOIN public.orders o ON o.id = r.order_id WHERE o.canteen_id = k.id AND r.channel = 'razorpay' AND r.status = 'processed'), 0)::bigint * 100 AS refunded,
      -- The newest refund of each order decides: requested, approved or failed money may still go back to the customer.
      coalesce((SELECT sum(x.amount) FROM (SELECT DISTINCT ON (r.order_id) r.amount, r.status FROM public.refunds r JOIN public.orders o ON o.id = r.order_id
        WHERE o.canteen_id = k.id AND r.channel = 'razorpay' ORDER BY r.order_id, r.created_at DESC, r.id DESC) x WHERE x.status IN ('requested', 'processing', 'failed')), 0)::bigint * 100 AS held,
      coalesce((SELECT sum(t.amount) FROM public.canteen_settlements t WHERE t.canteen_id = k.id), 0)::bigint * 100 AS settled
      FROM public.canteens k) c WHERE c.collected > 0 OR c.settled > 0))
FROM food, food_back, counter, counter_back, subs, subs_back, spent, settled;
$$;

-- 10. Every admin hears about a message that needs an answer. Ratings and feedback are only listed.
CREATE OR REPLACE FUNCTION public.hz_notify_support() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_admin record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.category IN ('Rate Us', 'Feedback') THEN RETURN NEW; END IF;
    -- An alert that cannot be saved must never lose the message itself.
    BEGIN
      FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
        PERFORM public.hz_create_notification(v_admin.user_id, 'support_message', 'New message: ' || NEW.category,
          concat_ws(' · ', NEW.sender_name, NEW.sender_role, nullif(NEW.order_number, ''), left(NEW.description, 160)), '/admin?tab=support', 'support:' || NEW.id || ':admin:' || v_admin.user_id);
      END LOOP;
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Support alert was not saved: %', SQLERRM;
    END;
  ELSIF NEW.reply IS NOT NULL AND NEW.reply IS DISTINCT FROM OLD.reply THEN
    PERFORM public.hz_create_notification(NEW.user_id, 'support_reply', 'HUNGRY Z replied to your message', left(NEW.reply, 300),
      CASE WHEN lower(NEW.sender_role) LIKE 'canteen%' THEN '/canteen' ELSE '/app' END, 'support:' || NEW.id || ':reply:' || md5(NEW.reply));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_notify_support ON public.support_requests;
CREATE TRIGGER hz_notify_support AFTER INSERT OR UPDATE OF reply ON public.support_requests FOR EACH ROW EXECUTE FUNCTION public.hz_notify_support();

-- 11. Only the server can call these.
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'hungry_checkout_order(uuid,uuid,text,jsonb,text,text,integer,uuid,integer,text,text,text,integer)', 'hungry_confirm_counter_payment(uuid,uuid,text)',
    'hungry_cancel_counter_order(uuid,text)', 'hungry_cancel_overdue_counter_orders()', 'hungry_finish_counter_refund(uuid,uuid)', 'hz_guard_order_end()',
    'hz_notify_order_change()', 'hz_notify_expired_payment_order()', 'hz_notify_refund_change()', 'hz_guard_refund()', 'hz_notify_support()',
    'hungry_staff_collect_order(uuid,text,uuid,text,boolean)', 'hungry_start_staff_session(uuid,uuid,text,text)',
    'hungry_open_refund(uuid,uuid,text,text,text,text,boolean)', 'hungry_approve_refund(uuid,uuid)', 'hungry_business_report(timestamptz,timestamptz)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- 12. Every 10 seconds, even if nobody has the app open. Once a minute if this project's pg_cron is too old for seconds.
DO $$
BEGIN
  PERFORM cron.schedule('hungry-counter-payments', '10 seconds', 'SELECT public.hungry_cancel_overdue_counter_orders();');
EXCEPTION WHEN OTHERS THEN
  PERFORM cron.schedule('hungry-counter-payments', '* * * * *', 'SELECT public.hungry_cancel_overdue_counter_orders();');
END $$;
SELECT cron.schedule('hungry-counter-payments-log-cleanup', '45 21 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day' AND jobid IN (SELECT jobid FROM cron.job WHERE jobname = 'hungry-counter-payments')$$);

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Order details' AS part, CASE WHEN count(*) = 4 THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'orders' AND column_name IN ('parcel_charge', 'payment_due_at', 'payment_confirmed_by', 'cancel_reason')
UNION ALL
SELECT 'Counter payment functions', CASE WHEN count(*) = 5 THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('hungry_checkout_order', 'hungry_confirm_counter_payment', 'hungry_cancel_counter_order', 'hungry_cancel_overdue_counter_orders', 'hungry_finish_counter_refund')
UNION ALL
SELECT 'Automatic cancellation', coalesce((SELECT 'READY: checked every ' || CASE WHEN schedule = '10 seconds' THEN '10 seconds' ELSE 'minute' END FROM cron.job WHERE jobname = 'hungry-counter-payments'), 'MISSING: run this file again')
UNION ALL
SELECT 'Staff see paid orders only', CASE WHEN EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Staff read their counter orders' AND qual LIKE '%refund_pending%') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Support messages', CASE WHEN EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'support_requests') AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_notify_support') THEN 'READY: live' ELSE 'MISSING: run this file again' END;

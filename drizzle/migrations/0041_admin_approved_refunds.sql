-- Refunds only after a HUNGRY Z admin approves them.
--   * Every refund, for food or a subscription, is a request that an admin approves or declines. The database
--     refuses to send, finish or decline one without the admin's name on it.
--   * Money taken after an order was cancelled, or twice for one subscription, is no longer refunded by itself.
--     It waits for an admin, who can approve it but not decline it, because it is owed to the customer.
--   * Razorpay's confirmation decides when a refund is complete. A refund made directly in Razorpay is recorded too.
--   * One payment can never be refunded twice, and a canteen's balance leaves out money that is under refund.
-- Refunds already saved are not changed or removed. Safe to run again. Contains no secrets.
-- Run it in Supabase > SQL Editor AFTER 0040, just before deploying the app version that uses it.
BEGIN;

-- 1. What the admin checked, who decided and when. Older refunds keep these empty.
ALTER TABLE public.refunds ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE public.refunds ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS subscription_id uuid REFERENCES public.subscriptions(id),
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'request',
  ADD COLUMN IF NOT EXISTS razorpay_payment_id text,
  ADD COLUMN IF NOT EXISTS payment_reference text,
  ADD COLUMN IF NOT EXISTS invoice_received boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS retry_of uuid REFERENCES public.refunds(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS decided_by uuid,
  ADD COLUMN IF NOT EXISTS decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS due_on date,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_reference text;
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_one_purchase;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_one_purchase CHECK (num_nonnulls(order_id, subscription_id) = 1);
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_source_check;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_source_check CHECK (source IN ('request', 'late_payment', 'duplicate_payment', 'razorpay'));
COMMENT ON COLUMN public.refunds.source IS 'request: emailed by the customer. late_payment / duplicate_payment: money that is owed back. razorpay: made directly in Razorpay.';

-- One open refund per order and per payment. How much has been refunded in total is checked when a refund is opened and approved.
DROP INDEX IF EXISTS public.refunds_one_active_per_order;
CREATE UNIQUE INDEX refunds_one_active_per_order ON public.refunds (order_id) WHERE status IN ('requested', 'processing');
CREATE UNIQUE INDEX IF NOT EXISTS refunds_one_active_per_payment ON public.refunds (razorpay_payment_id) WHERE status IN ('requested', 'processing');
CREATE INDEX IF NOT EXISTS refunds_order ON public.refunds (order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS refunds_subscription ON public.refunds (subscription_id);

-- 2. The rules, for every writer including the server.
CREATE OR REPLACE FUNCTION public.hz_guard_refund()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'requested' AND NOT (NEW.source = 'razorpay' AND NEW.status = 'processed' AND NEW.razorpay_refund_id IS NOT NULL) THEN
      RAISE EXCEPTION 'HUNGRY:refund_needs_approval';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'requested' AND (NEW.amount, NEW.order_id, NEW.subscription_id, NEW.source) IS DISTINCT FROM (OLD.amount, OLD.order_id, OLD.subscription_id, OLD.source) THEN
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
  IF NEW.status = 'processed' AND NEW.razorpay_refund_id IS NULL THEN RAISE EXCEPTION 'HUNGRY:refund_not_confirmed'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_guard_refund ON public.refunds;
CREATE TRIGGER hz_guard_refund BEFORE INSERT OR UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.hz_guard_refund();

-- Monday to Friday. Bank holidays are not known here.
CREATE OR REPLACE FUNCTION public.hz_business_days_after(p_from date, p_days integer)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT d::date FROM generate_series(p_from + 1, p_from + p_days * 2 + 4, interval '1 day') d WHERE extract(isodow FROM d) < 6 ORDER BY d OFFSET p_days - 1 LIMIT 1;
$$;

-- 3. Opens a request. Nothing is sent to Razorpay.
CREATE OR REPLACE FUNCTION public.hungry_open_refund(
  p_order uuid, p_subscription uuid, p_source text, p_reason text, p_payment_id text DEFAULT NULL, p_reference text DEFAULT NULL, p_invoice boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; s public.subscriptions%ROWTYPE; p public.payments%ROWTYPE; v_user uuid; v_amount integer; v_payment text; v_id uuid;
BEGIN
  IF p_order IS NOT NULL THEN
    SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
    SELECT * INTO p FROM public.payments x WHERE x.order_id = o.id AND x.status IN ('captured', 'refunded', 'partially_refunded')
      AND (p_payment_id IS NULL OR x.razorpay_payment_id = p_payment_id) ORDER BY x.created_at DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:refund_no_payment'; END IF;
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
  INSERT INTO public.refunds (order_id, subscription_id, payment_id, user_id, amount, reason, requested_by, source, razorpay_payment_id, payment_reference, invoice_received)
  VALUES (p_order, p_subscription, p.id, v_user, v_amount, p_reason, CASE WHEN p_source = 'request' THEN 'customer' ELSE 'system' END, p_source, v_payment, p_reference, p_invoice)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- 4. An admin's approval. Only one approval can win, and it reserves the refund before Razorpay is called.
CREATE OR REPLACE FUNCTION public.hungry_approve_refund(p_refund uuid, p_admin uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.refunds%ROWTYPE; n public.refunds%ROWTYPE; p public.payments%ROWTYPE; s public.subscriptions%ROWTYPE;
BEGIN
  IF NOT public.has_role(p_admin, 'admin') THEN RAISE EXCEPTION 'HUNGRY:refund_needs_approval'; END IF;
  SELECT * INTO r FROM public.refunds WHERE id = p_refund FOR UPDATE;
  IF NOT FOUND OR r.status NOT IN ('requested', 'failed') THEN RAISE EXCEPTION 'HUNGRY:refund_not_waiting'; END IF;
  IF r.order_id IS NOT NULL THEN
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

-- 5. Razorpay's answer: the refund, the order, the payment and the subscription change together or not at all.
--    Returns the refund when something changed, or null.
CREATE OR REPLACE FUNCTION public.hungry_finish_refund(
  p_razorpay_refund_id text, p_outcome text, p_payment_id text DEFAULT NULL, p_refund uuid DEFAULT NULL, p_amount_paise integer DEFAULT NULL, p_reference text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.refunds%ROWTYPE; o public.orders%ROWTYPE; s public.subscriptions%ROWTYPE; p public.payments%ROWTYPE; v_rupees integer; v_full boolean;
BEGIN
  IF p_outcome NOT IN ('processed', 'failed') THEN RAISE EXCEPTION 'HUNGRY:invalid_refund_state'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hungry-refund:' || coalesce(p_payment_id, p_razorpay_refund_id), 0));
  SELECT * INTO r FROM public.refunds WHERE razorpay_refund_id = p_razorpay_refund_id FOR UPDATE;
  IF NOT FOUND AND p_refund IS NOT NULL THEN
    -- Razorpay can answer before its refund ID has been saved here.
    SELECT * INTO r FROM public.refunds WHERE id = p_refund AND razorpay_refund_id IS NULL AND status IN ('processing', 'failed') FOR UPDATE;
  END IF;
  IF r.id IS NULL THEN
    SELECT * INTO p FROM public.payments WHERE razorpay_payment_id = p_payment_id;
    IF p.id IS NULL THEN SELECT * INTO s FROM public.subscriptions WHERE razorpay_refund_id = p_razorpay_refund_id OR razorpay_payment_id = p_payment_id LIMIT 1; END IF;
    IF p.id IS NULL AND s.id IS NULL THEN RETURN NULL; END IF;
    IF p_outcome = 'failed' THEN
      -- A subscription refund that was started before this file was run.
      IF s.razorpay_refund_id = p_razorpay_refund_id THEN PERFORM public.hungry_refund_subscription(s.id, 'paid'); END IF;
      RETURN NULL;
    END IF;
    -- Made directly in Razorpay. Paise are rounded up, so a canteen is never credited too much.
    v_rupees := ceil(coalesce(p_amount_paise, CASE WHEN p.id IS NOT NULL THEN p.amount_paise ELSE s.amount * 100 END) / 100.0);
    SELECT * INTO r FROM public.refunds x WHERE x.status = 'requested' AND (x.order_id = p.order_id OR x.razorpay_payment_id = p_payment_id) FOR UPDATE;
    IF r.id IS NULL THEN
      INSERT INTO public.refunds (order_id, subscription_id, payment_id, user_id, amount, reason, status, requested_by, source, razorpay_payment_id, razorpay_refund_id, refund_reference, processed_at)
      VALUES (p.order_id, s.id, p.id, coalesce(p.user_id, s.user_id), v_rupees, 'Refund made directly in Razorpay', 'processed', 'admin', 'razorpay', p_payment_id, p_razorpay_refund_id, p_reference, now())
      RETURNING * INTO r;
    ELSE
      UPDATE public.refunds SET amount = v_rupees WHERE id = r.id;
      UPDATE public.refunds SET status = 'processed', processed_at = now(), razorpay_refund_id = p_razorpay_refund_id, refund_reference = p_reference, admin_note = 'Refund made directly in Razorpay' WHERE id = r.id RETURNING * INTO r;
    END IF;
  ELSE
    IF r.status = 'processed' OR (r.status = 'failed' AND p_outcome = 'failed') OR r.status NOT IN ('processing', 'failed') THEN RETURN NULL; END IF;
    UPDATE public.refunds SET status = p_outcome, razorpay_refund_id = p_razorpay_refund_id, refund_reference = coalesce(p_reference, refund_reference),
      processed_at = CASE WHEN p_outcome = 'processed' THEN now() END WHERE id = r.id RETURNING * INTO r;
  END IF;

  IF r.order_id IS NOT NULL THEN
    SELECT * INTO o FROM public.orders WHERE id = r.order_id FOR UPDATE;
    IF p_outcome = 'processed' THEN
      v_full := (SELECT sum(x.amount) FROM public.refunds x WHERE x.order_id = o.id AND x.status = 'processed') >= o.total;
      UPDATE public.payments SET status = CASE WHEN v_full THEN 'refunded' ELSE 'partially_refunded' END
       WHERE (r.payment_id IS NOT NULL AND id = r.payment_id) OR (r.payment_id IS NULL AND razorpay_payment_id = coalesce(r.razorpay_payment_id, p_payment_id));
      IF v_full THEN
        PERFORM public.hungry_release_order(o.id);
        UPDATE public.orders SET payment_status = 'refunded' WHERE id = o.id;
      ELSE UPDATE public.orders SET payment_status = 'paid' WHERE id = o.id AND payment_status = 'refund_pending';
      END IF;
    ELSE UPDATE public.orders SET payment_status = 'paid' WHERE id = o.id AND payment_status = 'refund_pending';
    END IF;
  ELSE
    SELECT * INTO s FROM public.subscriptions WHERE id = r.subscription_id;
    IF s.razorpay_payment_id = r.razorpay_payment_id THEN
      IF p_outcome = 'failed' THEN PERFORM public.hungry_refund_subscription(s.id, 'paid');
      ELSIF r.amount >= s.amount THEN PERFORM public.hungry_refund_subscription(s.id, 'refunded', p_razorpay_refund_id);
      END IF;
    END IF;
  END IF;
  RETURN to_jsonb(r);
END $$;

-- 6. Subscriptions keep their rules. The customer is now told by the refund itself, for both kinds of purchase.
CREATE OR REPLACE FUNCTION public.hungry_refund_subscription(p_subscription uuid, p_state text, p_refund_id text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.subscriptions%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.subscriptions WHERE id = p_subscription FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_state = 'refund_pending' THEN
    IF v.status <> 'paid' THEN RETURN false; END IF;
    IF EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.user_id = v.user_id AND s.status = 'paid' AND s.starts_at > v.starts_at) THEN
      RAISE EXCEPTION 'HUNGRY:refund_latest_first';
    END IF;
    UPDATE public.subscriptions SET status = 'refund_pending' WHERE id = v.id;
  ELSIF p_state = 'refunded' THEN
    IF v.status NOT IN ('paid', 'refund_pending') THEN RETURN false; END IF;
    UPDATE public.subscriptions SET status = 'refunded', refunded_at = now(), razorpay_refund_id = coalesce(p_refund_id, razorpay_refund_id) WHERE id = v.id;
  ELSIF p_state = 'paid' THEN
    -- Razorpay refused the refund: the subscription continues.
    IF v.status <> 'refund_pending' THEN RETURN false; END IF;
    UPDATE public.subscriptions SET status = 'paid' WHERE id = v.id;
  ELSE RAISE EXCEPTION 'HUNGRY:invalid_refund_state';
  END IF;
  RETURN true;
END $$;

-- 7. One notification per step, in the app and by push.
CREATE OR REPLACE FUNCTION public.hz_refund_subject(r public.refunds)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN r.order_id IS NOT NULL THEN (SELECT 'order ' || o.order_number FROM public.orders o WHERE o.id = r.order_id)
    ELSE (SELECT 'your ' || s.plan_name || ' subscription (' || s.invoice_number || ')' FROM public.subscriptions s WHERE s.id = r.subscription_id) END;
$$;
CREATE OR REPLACE FUNCTION public.hz_notify_refund_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_for text; v_title text; v_body text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  IF NEW.user_id IS NULL OR (NEW.status = 'requested' AND NEW.retry_of IS NOT NULL) THEN RETURN NEW; END IF;
  v_for := public.hz_refund_subject(NEW);
  v_title := CASE NEW.status
    WHEN 'requested' THEN CASE WHEN NEW.source = 'request' THEN 'Refund request received' ELSE 'Refund under review' END
    WHEN 'processing' THEN 'Refund approved'
    WHEN 'processed' THEN 'Refund completed'
    WHEN 'rejected' THEN 'Refund request declined'
    WHEN 'failed' THEN 'Refund delayed' END;
  v_body := CASE NEW.status
    WHEN 'requested' THEN CASE NEW.source
      WHEN 'late_payment' THEN format('Your payment of ₹%s for %s arrived after the order was cancelled. Our team will approve its refund. Please don''t pay again.', NEW.amount, v_for)
      WHEN 'duplicate_payment' THEN format('We received a second payment of ₹%s for %s. Our team will approve its refund.', NEW.amount, v_for)
      ELSE format('We are reviewing the refund request of ₹%s for %s.', NEW.amount, v_for) END
    WHEN 'processing' THEN format('Your refund of ₹%s for %s has been approved. We aim to complete it within 1–5 business days. Your bank and Razorpay can take longer.', NEW.amount, v_for)
    WHEN 'processed' THEN format('₹%s for %s has been refunded. Your bank may take a little longer to show it.', NEW.amount, v_for)
    WHEN 'rejected' THEN format('The refund request for %s was not approved.', v_for) || coalesce(' Reason: ' || NEW.admin_note, '')
    WHEN 'failed' THEN format('The refund of ₹%s for %s could not be completed yet. Our team is checking it.', NEW.amount, v_for) END;
  IF v_title IS NULL OR v_for IS NULL THEN RETURN NEW; END IF;
  PERFORM public.hz_create_notification(NEW.user_id, 'refund_update', v_title, v_body,
    CASE WHEN NEW.order_id IS NOT NULL THEN '/app?orderId=' || NEW.order_id ELSE '/app?subscription=1' END, 'refund:' || NEW.id || ':' || NEW.status);
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.hz_activity_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) AND NOT (NEW.status = 'requested' AND NEW.retry_of IS NOT NULL) THEN
    PERFORM public.hz_log_activity('refunds', CASE WHEN NEW.status IN ('requested', 'failed') THEN 'attention' ELSE 'info' END,
      CASE NEW.status WHEN 'requested' THEN CASE NEW.source WHEN 'late_payment' THEN 'Late payment waiting for a refund' WHEN 'duplicate_payment' THEN 'Double payment waiting for a refund' ELSE 'Refund requested' END
        WHEN 'processing' THEN 'Refund approved and sent' WHEN 'processed' THEN CASE WHEN NEW.source = 'razorpay' THEN 'Refund made in Razorpay' ELSE 'Refund completed' END
        WHEN 'rejected' THEN 'Refund declined' ELSE 'Refund failed' END,
      format('%s · ₹%s', upper(left(public.hz_refund_subject(NEW), 1)) || substr(public.hz_refund_subject(NEW), 2), NEW.amount)
        || coalesce(' · by ' || (SELECT u.email FROM auth.users u WHERE u.id = NEW.decided_by AND NEW.status IN ('processing', 'rejected')), ''),
      'refund:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;

-- 8. The accounts. Money under refund is held back from a canteen's balance, and subscription refunds never touch food money.
CREATE OR REPLACE FUNCTION public.hungry_business_report(p_from timestamptz, p_to timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
WITH food AS (
  SELECT coalesce(sum(p.amount_paise), 0)::bigint AS collected, count(*) AS payments,
    coalesce(sum(p.fee_paise), 0)::bigint AS fee_known,
    coalesce(sum(p.amount_paise) FILTER (WHERE p.fee_paise IS NULL), 0)::bigint AS fee_unknown_on
  FROM public.payments p WHERE p.status IN ('captured', 'refunded', 'partially_refunded') AND p.created_at >= p_from AND p.created_at < p_to
), food_back AS (
  SELECT coalesce(sum(r.amount), 0)::bigint * 100 AS amount FROM public.refunds r WHERE r.order_id IS NOT NULL AND r.status = 'processed'
    AND coalesce(r.processed_at, r.updated_at) >= p_from AND coalesce(r.processed_at, r.updated_at) < p_to
), counter AS (
  SELECT coalesce(sum(o.total), 0)::bigint * 100 AS amount FROM public.orders o
  WHERE o.payment_method = 'counter' AND o.payment_status = 'paid' AND o.created_at >= p_from AND o.created_at < p_to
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
  'food', jsonb_build_object('collected', food.collected, 'payments', food.payments, 'refunded', food_back.amount, 'counter', counter.amount, 'settled', settled.amount),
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
      coalesce((SELECT sum(r.amount) FROM public.refunds r JOIN public.orders o ON o.id = r.order_id WHERE o.canteen_id = k.id AND r.status = 'processed'), 0)::bigint * 100 AS refunded,
      -- The newest refund of each order decides: requested, approved or failed money may still go back to the customer.
      coalesce((SELECT sum(x.amount) FROM (SELECT DISTINCT ON (r.order_id) r.amount, r.status FROM public.refunds r JOIN public.orders o ON o.id = r.order_id
        WHERE o.canteen_id = k.id ORDER BY r.order_id, r.created_at DESC, r.id DESC) x WHERE x.status IN ('requested', 'processing', 'failed')), 0)::bigint * 100 AS held,
      coalesce((SELECT sum(t.amount) FROM public.canteen_settlements t WHERE t.canteen_id = k.id), 0)::bigint * 100 AS settled
      FROM public.canteens k) c WHERE c.collected > 0 OR c.settled > 0))
FROM food, food_back, counter, subs, subs_back, spent, settled;
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hz_guard_refund()', 'hz_refund_subject(public.refunds)', 'hz_notify_refund_change()', 'hz_activity_refund()', 'hungry_open_refund(uuid,uuid,text,text,text,text,boolean)',
    'hungry_approve_refund(uuid,uuid)', 'hungry_finish_refund(text,text,text,uuid,integer,text)', 'hungry_refund_subscription(uuid,text,text)', 'hungry_business_report(timestamptz,timestamptz)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Admin approval rule' AS part, CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_guard_refund') THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Refund records kept', 'READY: ' || count(*) || ' in total, ' || count(*) FILTER (WHERE status = 'requested') || ' waiting for a decision' FROM public.refunds
UNION ALL
SELECT 'Admins who can approve', CASE WHEN count(*) > 0 THEN 'READY: ' || count(*) ELSE 'NONE: no admin account exists' END FROM public.user_roles WHERE role = 'admin';

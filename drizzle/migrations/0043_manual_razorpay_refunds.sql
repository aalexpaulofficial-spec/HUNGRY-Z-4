-- Refunds made by hand in the Razorpay Dashboard.
--   * The customer is also told when an approved refund has been started in Razorpay.
--   * The records always show the amount Razorpay really refunded, also when it differs from the approved amount.
--   * A failed Dashboard refund is recognised even if Razorpay's first message about it was lost.
-- No refund is changed or removed by running this. Safe to run again. Contains no secrets.
-- Run it in Supabase > SQL Editor AFTER 0042, before deploying the app version that uses it.
BEGIN;

-- 1. The rules, for every writer including the server.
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

-- 2. Razorpay's answer: the refund, the order, the payment and the subscription change together or not at all.
CREATE OR REPLACE FUNCTION public.hungry_finish_refund(
  p_razorpay_refund_id text, p_outcome text, p_payment_id text DEFAULT NULL, p_refund uuid DEFAULT NULL, p_amount_paise integer DEFAULT NULL, p_reference text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.refunds%ROWTYPE; o public.orders%ROWTYPE; s public.subscriptions%ROWTYPE; p public.payments%ROWTYPE; v_rupees integer; v_approved integer; v_full boolean;
BEGIN
  IF p_outcome NOT IN ('processed', 'failed') THEN RAISE EXCEPTION 'HUNGRY:invalid_refund_state'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hungry-refund:' || coalesce(p_payment_id, p_razorpay_refund_id), 0));
  SELECT * INTO r FROM public.refunds WHERE razorpay_refund_id = p_razorpay_refund_id FOR UPDATE;
  IF NOT FOUND AND p_refund IS NOT NULL THEN
    -- Razorpay can answer before its refund ID has been saved here.
    SELECT * INTO r FROM public.refunds WHERE id = p_refund AND razorpay_refund_id IS NULL AND status IN ('processing', 'failed') FOR UPDATE;
  END IF;
  IF r.id IS NULL AND p_refund IS NULL AND p_outcome = 'failed' THEN
    -- An approved refund that was tried in the Razorpay Dashboard, if "refund.created" never reached us.
    SELECT * INTO r FROM public.refunds WHERE razorpay_payment_id = p_payment_id AND razorpay_refund_id IS NULL AND status = 'processing' FOR UPDATE;
  END IF;
  v_approved := r.amount;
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
    --    It settles whatever was still open for this payment: a request, a refund Razorpay had refused, or one it never answered.
    SELECT * INTO r FROM public.refunds x WHERE (x.order_id = p.order_id OR x.razorpay_payment_id = p_payment_id)
      AND (x.status IN ('requested', 'failed') OR (x.status = 'processing' AND x.razorpay_refund_id IS NULL))
      ORDER BY x.created_at DESC, x.id DESC LIMIT 1 FOR UPDATE;
    IF r.id IS NULL THEN
      INSERT INTO public.refunds (order_id, subscription_id, payment_id, user_id, amount, reason, status, requested_by, source, razorpay_payment_id, razorpay_refund_id, refund_reference, processed_at)
      VALUES (p.order_id, s.id, p.id, coalesce(p.user_id, s.user_id), v_rupees, 'Refund made directly in Razorpay', 'processed', 'admin', 'razorpay', p_payment_id, p_razorpay_refund_id, p_reference, now())
      RETURNING * INTO r;
    ELSE
      v_approved := r.amount;
      UPDATE public.refunds SET amount = v_rupees, status = 'processed', processed_at = now(), razorpay_refund_id = p_razorpay_refund_id, refund_reference = p_reference, admin_note = CASE WHEN r.amount <> v_rupees THEN format('₹%s was asked for. Razorpay refunded ₹%s.', r.amount, v_rupees) ELSE 'Refund made directly in Razorpay' END, failure_reason = NULL WHERE id = r.id RETURNING * INTO r;
    END IF;
  ELSE
    IF r.status = 'processed' OR (r.status = 'failed' AND p_outcome = 'failed') OR r.status NOT IN ('processing', 'failed') THEN RETURN NULL; END IF;
    v_rupees := CASE WHEN p_outcome = 'processed' THEN coalesce(ceil(p_amount_paise / 100.0)::integer, r.amount) ELSE r.amount END;
    UPDATE public.refunds SET amount = v_rupees, admin_note = CASE WHEN r.amount <> v_rupees THEN format('₹%s was asked for. Razorpay refunded ₹%s.', r.amount, v_rupees) ELSE admin_note END,
      status = p_outcome, razorpay_refund_id = p_razorpay_refund_id, refund_reference = coalesce(p_reference, refund_reference),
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
      ELSIF (SELECT sum(x.amount) FROM public.refunds x WHERE x.razorpay_payment_id = r.razorpay_payment_id AND x.status = 'processed') >= s.amount THEN PERFORM public.hungry_refund_subscription(s.id, 'refunded', p_razorpay_refund_id);
      ELSE PERFORM public.hungry_refund_subscription(s.id, 'paid'); -- Only a part was returned, so the plan continues.
      END IF;
    END IF;
  END IF;
  RETURN to_jsonb(r) || jsonb_build_object('approved_amount', coalesce(v_approved, r.amount));
END $$;

-- 3. One notification per step, in the app and by push.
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
    WHEN 'processing' THEN format('Your refund of ₹%s for %s has been approved. We aim to complete it within 1–5 business days. Your bank and Razorpay can take longer.', NEW.amount, v_for)
    WHEN 'processed' THEN format('₹%s for %s has been refunded. Your bank may take a little longer to show it.', NEW.amount, v_for)
    WHEN 'rejected' THEN format('The refund request for %s was not approved.', v_for) || coalesce(' Reason: ' || NEW.admin_note, '')
    WHEN 'failed' THEN format('The refund of ₹%s for %s could not be completed yet. Our team is checking it.', NEW.amount, v_for) END;
  IF v_title IS NULL OR v_for IS NULL THEN RETURN NEW; END IF;
  PERFORM public.hz_create_notification(NEW.user_id, 'refund_update', v_title, v_body,
    CASE WHEN NEW.order_id IS NOT NULL THEN '/app?orderId=' || NEW.order_id ELSE '/app?subscription=1' END, 'refund:' || NEW.id || ':' || NEW.status);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_notify_refund_change ON public.refunds;
CREATE TRIGGER hz_notify_refund_change AFTER INSERT OR UPDATE OF status, razorpay_refund_id, initiated_at ON public.refunds
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_refund_change();

-- 4. The admin's activity list. An approval no longer means that money was sent.
CREATE OR REPLACE FUNCTION public.hz_activity_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) AND NOT (NEW.status = 'requested' AND NEW.retry_of IS NOT NULL) THEN
    PERFORM public.hz_log_activity('refunds', CASE WHEN NEW.status IN ('requested', 'failed') THEN 'attention' ELSE 'info' END,
      CASE NEW.status WHEN 'requested' THEN CASE NEW.source WHEN 'late_payment' THEN 'Late payment waiting for a refund' WHEN 'duplicate_payment' THEN 'Double payment waiting for a refund' ELSE 'Refund requested' END
        WHEN 'processing' THEN 'Refund approved' WHEN 'processed' THEN CASE WHEN NEW.source = 'razorpay' THEN 'Refund made in Razorpay' ELSE 'Refund completed' END
        WHEN 'rejected' THEN 'Refund rejected' ELSE 'Refund failed' END,
      format('%s · ₹%s', upper(left(public.hz_refund_subject(NEW), 1)) || substr(public.hz_refund_subject(NEW), 2), NEW.amount)
        || coalesce(' · by ' || (SELECT u.email FROM auth.users u WHERE u.id = NEW.decided_by AND NEW.status IN ('processing', 'rejected')), ''),
      'refund:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hz_guard_refund()', 'hungry_finish_refund(text,text,text,uuid,integer,text)', 'hz_notify_refund_change()', 'hz_activity_refund()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Refund initiated message' AS part, CASE WHEN (SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname = 'hz_notify_refund_change' AND tgrelid = 'public.refunds'::regclass) LIKE '%initiated_at%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Exact refund amounts', CASE WHEN pg_get_functiondef('public.hungry_finish_refund(text,text,text,uuid,integer,text)'::regprocedure) LIKE '%approved_amount%' THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Approved refunds to make in Razorpay', 'READY: ' || count(*) FROM public.refunds WHERE status = 'processing' AND razorpay_refund_id IS NULL
UNION ALL
SELECT 'Failed refunds to approve again', 'READY: ' || count(*) FROM public.refunds r WHERE r.status = 'failed' AND NOT EXISTS (SELECT 1 FROM public.refunds n WHERE n.retry_of = r.id);

-- Refund requests from the app, instant admin alerts and exact refund stages.
--   * Every admin is told at once, in the dashboard and by push, about a new request, money that is owed and a failed refund.
--   * A refund shows as Requested, Approved, Initiated, Processing, Completed, Failed or Rejected, each from a saved fact.
--   * A refund made by hand in Razorpay settles the request it belongs to, also after the automatic one was refused.
-- Refunds already saved are not removed. Safe to run again. Contains no secrets.
-- Run it in Supabase > SQL Editor AFTER 0041, before deploying the app version that uses it.
BEGIN;

ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS from_app boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS initiated_at timestamptz,
  ADD COLUMN IF NOT EXISTS processing_at timestamptz,
  ADD COLUMN IF NOT EXISTS failure_reason text;
COMMENT ON COLUMN public.refunds.initiated_at IS 'Razorpay accepted the refund and gave it an ID.';
COMMENT ON COLUMN public.refunds.processing_at IS 'Razorpay confirmed that it is working on the refund.';
UPDATE public.refunds SET initiated_at = coalesce(decided_at, updated_at) WHERE initiated_at IS NULL AND razorpay_refund_id IS NOT NULL AND status = 'processing';

-- Adds one kind of notification and keeps every kind that is already allowed.
DO $$
DECLARE v text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v FROM pg_constraint WHERE conrelid = 'public.notifications'::regclass AND conname = 'notifications_notification_type_check';
  IF v IS NOT NULL AND v NOT LIKE '%refund_request%' THEN
    ALTER TABLE public.notifications DROP CONSTRAINT notifications_notification_type_check;
    EXECUTE 'ALTER TABLE public.notifications ADD CONSTRAINT notifications_notification_type_check ' || replace(v, $x$'refund_update'::text$x$, $x$'refund_update'::text, 'refund_request'::text$x$);
  END IF;
END $$;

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
    --    It settles whatever was still open for this payment: a request, a refund Razorpay had refused, or one it never answered.
    SELECT * INTO r FROM public.refunds x WHERE (x.order_id = p.order_id OR x.razorpay_payment_id = p_payment_id)
      AND (x.status IN ('requested', 'failed') OR (x.status = 'processing' AND x.razorpay_refund_id IS NULL))
      ORDER BY x.created_at DESC, x.id DESC LIMIT 1 FOR UPDATE;
    IF r.id IS NULL THEN
      INSERT INTO public.refunds (order_id, subscription_id, payment_id, user_id, amount, reason, status, requested_by, source, razorpay_payment_id, razorpay_refund_id, refund_reference, processed_at)
      VALUES (p.order_id, s.id, p.id, coalesce(p.user_id, s.user_id), v_rupees, 'Refund made directly in Razorpay', 'processed', 'admin', 'razorpay', p_payment_id, p_razorpay_refund_id, p_reference, now())
      RETURNING * INTO r;
    ELSE
      IF r.status = 'requested' THEN UPDATE public.refunds SET amount = v_rupees WHERE id = r.id;
      ELSIF r.amount <> v_rupees THEN RAISE EXCEPTION 'HUNGRY:refund_amount_differs';
      END IF;
      UPDATE public.refunds SET status = 'processed', processed_at = now(), razorpay_refund_id = p_razorpay_refund_id, refund_reference = p_reference, admin_note = 'Refund made directly in Razorpay', failure_reason = NULL WHERE id = r.id RETURNING * INTO r;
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

CREATE OR REPLACE FUNCTION public.hz_notify_refund_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_admin record; v_who text; v_for text; v_title text; v_body text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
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
          || CASE WHEN NEW.status = 'failed' THEN 'Open Refunds to retry it.' ELSE 'Reason: ' || NEW.reason END || coalesce(' Payment: ' || NEW.razorpay_payment_id, ''),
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

REVOKE ALL ON FUNCTION public.hungry_finish_refund(text,text,text,uuid,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_finish_refund(text,text,text,uuid,integer,text) TO service_role;
REVOKE ALL ON FUNCTION public.hz_notify_refund_change() FROM PUBLIC, anon, authenticated;

-- The admin and customer screens update by themselves when a refund changes.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'refunds') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.refunds;
  END IF;
END $$;

COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Refund stages' AS part, CASE WHEN count(*) = 4 THEN 'READY' ELSE 'MISSING: run this file again' END AS result FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'refunds' AND column_name IN ('from_app', 'initiated_at', 'processing_at', 'failure_reason')
UNION ALL
SELECT 'Admin alerts', CASE WHEN (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'notifications_notification_type_check') LIKE '%refund_request%' THEN 'READY' ELSE 'MISSING: run 0041 first, then this file again' END
UNION ALL
SELECT 'Live updates', CASE WHEN EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'refunds') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Admin phones with notifications on', 'READY: ' || count(DISTINCT s.id) FROM public.push_subscriptions s JOIN public.user_roles u ON u.user_id = s.user_id AND u.role = 'admin'
UNION ALL
SELECT 'Failed refunds waiting for a retry', 'READY: ' || count(*) FROM public.refunds r WHERE r.status = 'failed' AND NOT EXISTS (SELECT 1 FROM public.refunds n WHERE n.retry_of = r.id);

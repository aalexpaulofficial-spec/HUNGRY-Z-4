-- Live activity for the Admin Dashboard, and one grouped email for repeated serious problems.
--   * Registrations, canteen decisions, orders, payments, refunds, support messages, webhooks and
--     system problems are written to one admin-only list that updates in real time.
--   * Webhook contents are never copied here. Entries are cleared after 180 days.
--   * hungry_raise_alert decides when a serious problem is worth an email: at most one per problem in 12 hours.
-- Safe to run again. Contains no secrets. Run it in Supabase > SQL Editor AFTER 0038 and BEFORE deploying.
BEGIN;

CREATE TABLE IF NOT EXISTS public.admin_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('accounts','canteens','orders','payments','refunds','support','events','system')),
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','attention','critical')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  detail text NOT NULL DEFAULT '' CHECK (char_length(detail) <= 500),
  user_id uuid,
  dedupe_key text UNIQUE,
  alert_key text,
  repeats integer NOT NULL DEFAULT 1,
  emailed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_activity_recent ON public.admin_activity (last_at DESC);
CREATE INDEX IF NOT EXISTS admin_activity_category ON public.admin_activity (category, last_at DESC);
CREATE INDEX IF NOT EXISTS admin_activity_alert ON public.admin_activity (alert_key, created_at DESC) WHERE alert_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS admin_activity_user ON public.admin_activity (user_id) WHERE user_id IS NOT NULL;
ALTER TABLE public.admin_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_activity TO authenticated;
GRANT ALL ON public.admin_activity TO service_role;
DROP POLICY IF EXISTS "Admins read activity" ON public.admin_activity;
CREATE POLICY "Admins read activity" ON public.admin_activity
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Writes one entry. The same key again only raises the entry's counter. A problem here can never stop
-- an order, payment, refund or sign-up.
CREATE OR REPLACE FUNCTION public.hz_log_activity(
  p_category text, p_severity text, p_title text, p_detail text, p_key text DEFAULT NULL, p_user uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.admin_activity AS a (category, severity, title, detail, dedupe_key, user_id)
  VALUES (p_category, p_severity, left(p_title, 160), left(coalesce(p_detail, ''), 500), p_key, p_user)
  ON CONFLICT (dedupe_key) DO UPDATE SET repeats = a.repeats + 1, last_at = now(), detail = EXCLUDED.detail;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'admin activity not recorded: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.hz_log_activity(text,text,text,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hz_log_activity(text,text,text,text,text,uuid) TO service_role;

-- Serious problems found by the server. Returns the entry's id only when an email is due now.
CREATE OR REPLACE FUNCTION public.hungry_raise_alert(
  p_key text, p_category text, p_title text, p_detail text, p_email_after integer DEFAULT 1
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.admin_activity%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('hungry-alert:' || p_key, 0));
  SELECT * INTO v FROM public.admin_activity
   WHERE alert_key = p_key AND created_at > now() - interval '12 hours' ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    UPDATE public.admin_activity SET repeats = repeats + 1, last_at = now(), detail = left(coalesce(p_detail, ''), 500)
     WHERE id = v.id RETURNING * INTO v;
  ELSE
    INSERT INTO public.admin_activity (category, severity, title, detail, alert_key)
    VALUES (p_category, 'critical', left(p_title, 160), left(coalesce(p_detail, ''), 500), p_key) RETURNING * INTO v;
  END IF;
  IF v.emailed_at IS NOT NULL OR v.repeats < p_email_after THEN RETURN NULL; END IF;
  UPDATE public.admin_activity SET emailed_at = now() WHERE id = v.id;
  RETURN v.id;
END $$;
REVOKE ALL ON FUNCTION public.hungry_raise_alert(text,text,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_raise_alert(text,text,text,text,integer) TO service_role;

-- Accounts. When a customer deletes their account, their entries here go too.
CREATE OR REPLACE FUNCTION public.hz_activity_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.hz_log_activity('accounts', 'info', 'New ' || NEW.role || ' account', NEW.full_name, 'account:' || NEW.id, NEW.id);
    RETURN NEW;
  END IF;
  BEGIN
    DELETE FROM public.admin_activity WHERE user_id = OLD.id;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'admin activity not cleared: %', SQLERRM;
  END;
  PERFORM public.hz_log_activity('accounts', 'info', 'A ' || OLD.role || ' account was deleted', 'Order and payment records are kept without the name.', 'account-deleted:' || OLD.id);
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS hz_activity_profile ON public.profiles;
CREATE TRIGGER hz_activity_profile AFTER INSERT OR DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.hz_activity_profile();

-- Canteen registrations, approvals and rejections, visibility and location changes.
CREATE OR REPLACE FUNCTION public.hz_activity_application() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.hz_log_activity('canteens', 'attention', 'New canteen registration', NEW.canteen_name || ', ' || NEW.university_name, 'application:' || NEW.id);
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'rejected') THEN
    PERFORM public.hz_log_activity('canteens', 'info', 'Canteen ' || NEW.status, NEW.canteen_name || ', ' || NEW.university_name, 'application:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_application ON public.canteen_applications;
CREATE TRIGGER hz_activity_application AFTER INSERT OR UPDATE OF status ON public.canteen_applications FOR EACH ROW EXECUTE FUNCTION public.hz_activity_application();

CREATE OR REPLACE FUNCTION public.hz_activity_canteen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.visibility IS DISTINCT FROM OLD.visibility THEN
    PERFORM public.hz_log_activity('canteens', 'info', 'Canteen set to ' || NEW.visibility, NEW.name);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_canteen ON public.canteens;
CREATE TRIGGER hz_activity_canteen AFTER UPDATE OF visibility ON public.canteens FOR EACH ROW EXECUTE FUNCTION public.hz_activity_canteen();

CREATE OR REPLACE FUNCTION public.hz_activity_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'rejected')) THEN
    PERFORM public.hz_log_activity('canteens', CASE WHEN TG_OP = 'INSERT' THEN 'attention' ELSE 'info' END,
      CASE WHEN TG_OP = 'INSERT' THEN 'Location change requested' ELSE 'Location change ' || NEW.status END,
      (SELECT name FROM public.canteens WHERE id = NEW.canteen_id), 'location:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;
DO $$ BEGIN
  IF to_regclass('public.canteen_location_requests') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS hz_activity_location ON public.canteen_location_requests;
    CREATE TRIGGER hz_activity_location AFTER INSERT OR UPDATE OF status ON public.canteen_location_requests FOR EACH ROW EXECUTE FUNCTION public.hz_activity_location();
  END IF;
END $$;

-- Orders: placed, ready, collected, uncollected, cancelled.
CREATE OR REPLACE FUNCTION public.hz_activity_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status IN ('placed', 'ready', 'collected', 'uncollected', 'cancelled') AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    PERFORM public.hz_log_activity('orders', 'info', 'Order ' || NEW.status,
      format('%s · ₹%s · %s · %s', NEW.order_number, NEW.total, CASE NEW.payment_method WHEN 'razorpay' THEN 'online' ELSE 'counter' END,
        coalesce((SELECT name FROM public.canteens WHERE id = NEW.canteen_id), 'canteen')),
      'order:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_order ON public.orders;
CREATE TRIGGER hz_activity_order AFTER INSERT OR UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.hz_activity_order();

CREATE OR REPLACE FUNCTION public.hz_activity_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status IN ('captured', 'failed', 'refunded', 'partially_refunded') AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    PERFORM public.hz_log_activity('payments', 'info',
      CASE NEW.status WHEN 'captured' THEN 'Payment received' WHEN 'failed' THEN 'Payment failed' ELSE 'Payment refunded' END,
      concat_ws(' · ', (SELECT order_number FROM public.orders WHERE id = NEW.order_id), '₹' || round(NEW.amount_paise / 100.0, 2), NEW.razorpay_payment_id,
        CASE WHEN NEW.status = 'failed' THEN left(coalesce(NEW.error_description, NEW.error_code), 200) END),
      'payment:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_payment ON public.payments;
CREATE TRIGGER hz_activity_payment AFTER INSERT OR UPDATE OF status ON public.payments FOR EACH ROW EXECUTE FUNCTION public.hz_activity_payment();

CREATE OR REPLACE FUNCTION public.hz_activity_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.hz_log_activity('refunds', CASE WHEN NEW.status IN ('requested', 'failed') THEN 'attention' ELSE 'info' END,
      CASE NEW.status WHEN 'requested' THEN 'Refund requested' WHEN 'processing' THEN 'Refund approved and sent' WHEN 'processed' THEN 'Refund completed'
        WHEN 'rejected' THEN 'Refund declined' ELSE 'Refund failed' END,
      format('%s · ₹%s', (SELECT order_number FROM public.orders WHERE id = NEW.order_id), NEW.amount), 'refund:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_refund ON public.refunds;
CREATE TRIGGER hz_activity_refund AFTER INSERT OR UPDATE OF status ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.hz_activity_refund();

-- Queries, feedback, complaints and support requests (also emailed to official@flamesone.com).
CREATE OR REPLACE FUNCTION public.hz_activity_support() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.email_status = 'sent' THEN UPDATE public.admin_activity SET emailed_at = coalesce(emailed_at, now()) WHERE dedupe_key = 'support:' || NEW.id; END IF;
    RETURN NEW;
  END IF;
  PERFORM public.hz_log_activity('support', CASE WHEN NEW.category IN ('Rate Us', 'Feedback') THEN 'info' ELSE 'attention' END,
    NEW.category || CASE WHEN NEW.rating IS NOT NULL THEN ': ' || NEW.rating || '/5' ELSE '' END,
    concat_ws(' · ', NEW.sender_name, NEW.sender_role, nullif(NEW.order_number, ''), left(NEW.description, 300)), 'support:' || NEW.id, NEW.user_id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_support ON public.support_requests;
CREATE TRIGGER hz_activity_support AFTER INSERT OR UPDATE OF email_status ON public.support_requests FOR EACH ROW EXECUTE FUNCTION public.hz_activity_support();

CREATE OR REPLACE FUNCTION public.hz_activity_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.hz_log_activity('events', 'info', 'Faculty event ' || replace(NEW.status, '_', ' '), NEW.name, 'event:' || NEW.id || ':' || NEW.status);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_event ON public.faculty_events;
CREATE TRIGGER hz_activity_event AFTER INSERT OR UPDATE OF status ON public.faculty_events FOR EACH ROW EXECUTE FUNCTION public.hz_activity_event();

-- Razorpay webhooks: only the event's name and result, never its contents. Successes are counted per hour.
CREATE OR REPLACE FUNCTION public.hz_activity_webhook() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.error IS NOT NULL AND NEW.error IS DISTINCT FROM OLD.error THEN
    PERFORM public.hz_log_activity('system', 'attention', 'Webhook ' || NEW.event_type || ' failed', NEW.error, 'webhook-error:' || NEW.event_id);
  ELSIF NEW.processed_at IS NOT NULL AND OLD.processed_at IS NULL THEN
    PERFORM public.hz_log_activity('system', 'info', 'Webhook ' || NEW.event_type || ' processed', 'Counted once an hour',
      'webhook-ok:' || NEW.event_type || ':' || to_char(now(), 'YYYYMMDDHH24'));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_webhook ON public.payment_events;
CREATE TRIGGER hz_activity_webhook AFTER UPDATE OF processed_at, error ON public.payment_events FOR EACH ROW EXECUTE FUNCTION public.hz_activity_webhook();

-- Emails that could not be sent, counted per kind and hour. Sent emails are in the Email log.
CREATE OR REPLACE FUNCTION public.hz_activity_email() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status <> 'sent' THEN
    PERFORM public.hz_log_activity('system', 'attention', 'Email not sent: ' || replace(NEW.kind, '_', ' '), left(NEW.error, 300),
      'email-failed:' || NEW.kind || ':' || to_char(now(), 'YYYYMMDDHH24'));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_email ON public.email_logs;
CREATE TRIGGER hz_activity_email AFTER INSERT ON public.email_logs FOR EACH ROW EXECUTE FUNCTION public.hz_activity_email();

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['profile','application','canteen','location','order','payment','refund','support','event','webhook','email'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.hz_activity_%s() FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  -- Real-time updates. Row security still applies: only admins receive these rows.
  FOREACH f IN ARRAY ARRAY['admin_activity', 'email_logs'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = f) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', f);
    END IF;
  END LOOP;
END $$;

SELECT cron.schedule('hungry-admin-activity-cleanup', '50 21 * * *', $$DELETE FROM public.admin_activity WHERE last_at < now() - interval '180 days'$$);

COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Activity list' AS part, CASE WHEN to_regclass('public.admin_activity') IS NOT NULL THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Live updates', CASE WHEN (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename IN ('admin_activity', 'email_logs')) = 2 THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Activity recorders', CASE WHEN count(*) >= 10 THEN 'READY: ' || count(*) ELSE 'MISSING: run this file again' END FROM pg_trigger WHERE tgname LIKE 'hz_activity_%' AND NOT tgisinternal;

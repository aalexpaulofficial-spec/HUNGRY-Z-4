-- HUNGRY Z: every rating, feedback, message and refund request is emailed to the admin inbox, once, and retried until it arrives.
-- Safe to run more than once. It changes no existing message, refund, order or payment.
BEGIN;

-- 1. New subjects in the message form.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.support_requests'::regclass AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%Operational issue%' LOOP
    EXECUTE format('ALTER TABLE public.support_requests DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.support_requests ADD CONSTRAINT support_requests_category_check
  CHECK (category IN ('Rate Us','Feedback','Suggestion','Enquiry','Complaint','Report an issue','Order issue','Payment issue','Operational issue','Other'));

-- 2. What still has to be emailed. It holds no message text and no address: the server reads the saved record when it sends.
CREATE TABLE IF NOT EXISTS public.admin_mail_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('support','refund')),
  ref_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','sent','failed')),
  attempts integer NOT NULL DEFAULT 0,
  -- The app sends at once. The schedule only steps in when that did not work.
  next_try_at timestamptz NOT NULL DEFAULT now() + interval '1 minute',
  last_error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, ref_id)
);
CREATE INDEX IF NOT EXISTS admin_mail_queue_waiting ON public.admin_mail_queue (next_try_at) WHERE status = 'waiting';
ALTER TABLE public.admin_mail_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_mail_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_mail_queue TO service_role;

-- 3. Queued together with the message or refund request itself, so neither can be saved without the other being tried.
CREATE OR REPLACE FUNCTION public.hz_queue_admin_mail() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  BEGIN
    INSERT INTO public.admin_mail_queue (kind, ref_id) VALUES (TG_ARGV[0], NEW.id) ON CONFLICT (kind, ref_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Admin email was not queued: %', SQLERRM; -- Never lose the message itself.
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_queue_support_mail ON public.support_requests;
CREATE TRIGGER hz_queue_support_mail AFTER INSERT ON public.support_requests FOR EACH ROW EXECUTE FUNCTION public.hz_queue_admin_mail('support');
DROP TRIGGER IF EXISTS hz_queue_refund_mail ON public.refunds;
CREATE TRIGGER hz_queue_refund_mail AFTER INSERT OR UPDATE OF from_app ON public.refunds FOR EACH ROW WHEN (NEW.from_app) EXECUTE FUNCTION public.hz_queue_admin_mail('refund');

-- 4. Hands each email to one sender at a time. If that sender disappears, the email is due again later.
CREATE OR REPLACE FUNCTION public.hungry_claim_admin_mail(p_kind text DEFAULT NULL, p_ref uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH due AS (
    SELECT id FROM public.admin_mail_queue
     WHERE status = 'waiting' AND attempts < 10
       AND CASE WHEN p_ref IS NULL THEN next_try_at <= now() ELSE kind = p_kind AND ref_id = p_ref AND (attempts = 0 OR next_try_at <= now()) END
     ORDER BY next_try_at LIMIT 4 FOR UPDATE SKIP LOCKED
  ), taken AS (
    UPDATE public.admin_mail_queue m SET attempts = m.attempts + 1,
      next_try_at = now() + make_interval(mins => (ARRAY[3, 5, 15, 60, 180, 360, 360, 360, 360, 360])[m.attempts + 1])
      FROM due WHERE m.id = due.id RETURNING m.id, m.kind, m.ref_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'ref_id', ref_id)), '[]'::jsonb) FROM taken;
$$;

CREATE OR REPLACE FUNCTION public.hungry_finish_admin_mail(p_id uuid, p_sent boolean, p_error text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE m public.admin_mail_queue%ROWTYPE;
BEGIN
  UPDATE public.admin_mail_queue SET
    status = CASE WHEN p_sent THEN 'sent' WHEN attempts >= 10 THEN 'failed' ELSE 'waiting' END,
    sent_at = CASE WHEN p_sent THEN now() END, last_error = CASE WHEN p_sent THEN NULL ELSE left(p_error, 300) END
   WHERE id = p_id AND status = 'waiting' RETURNING * INTO m;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF m.kind = 'support' THEN
    UPDATE public.support_requests SET email_status = CASE m.status WHEN 'sent' THEN 'sent' WHEN 'failed' THEN 'failed' ELSE 'pending' END, email_sent_at = m.sent_at WHERE id = m.ref_id;
  END IF;
  RETURN m.status;
END $$;

-- 5. Once a minute, and only when an email is due, the server is asked to try again.
CREATE OR REPLACE FUNCTION public.hungry_request_admin_mail() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_mail_queue WHERE status = 'waiting' AND attempts < 10 AND next_try_at <= now()) THEN RETURN false; END IF;
  PERFORM net.http_post(
    url := 'https://www.hungryz.in/api/public/send-admin-mail',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 60000
  );
  RETURN true;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hz_queue_admin_mail()', 'hungry_claim_admin_mail(text,uuid)', 'hungry_finish_admin_mail(uuid,boolean,text)', 'hungry_request_admin_mail()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

SELECT cron.schedule('hungry-admin-mail', '* * * * *', 'SELECT public.hungry_request_admin_mail();');
SELECT cron.schedule('hungry-admin-mail-cleanup', '55 21 * * *', $$DELETE FROM public.admin_mail_queue WHERE status = 'sent' AND sent_at < now() - interval '60 days'$$);

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Email list' AS part, CASE WHEN to_regclass('public.admin_mail_queue') IS NOT NULL THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Messages and refund requests are queued', CASE WHEN count(*) = 2 THEN 'READY' ELSE 'MISSING: run this file again' END FROM pg_trigger WHERE tgname IN ('hz_queue_support_mail', 'hz_queue_refund_mail')
UNION ALL
SELECT 'Automatic retry', CASE WHEN EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-admin-mail') THEN 'READY: every minute' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Suggestion, Enquiry and Complaint', CASE WHEN EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_requests_category_check' AND pg_get_constraintdef(oid) LIKE '%Enquiry%') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Older ratings and feedback that were never emailed', count(*)::text FROM public.support_requests WHERE category IN ('Rate Us', 'Feedback') AND email_sent_at IS NULL;

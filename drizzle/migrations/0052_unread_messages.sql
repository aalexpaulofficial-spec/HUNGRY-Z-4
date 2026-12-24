-- HUNGRY Z: every rating, feedback and message alerts the admins and stays unread until an admin has read it.
-- Safe to run more than once. It deletes nothing and changes no message.
BEGIN;

-- 1. When an admin read the message. Messages that were already answered or closed count as read.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'support_requests' AND column_name = 'seen_at') THEN
    ALTER TABLE public.support_requests ADD COLUMN seen_at timestamptz;
    UPDATE public.support_requests SET seen_at = now() WHERE status <> 'open';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS support_requests_unread ON public.support_requests (created_at DESC) WHERE seen_at IS NULL;

-- 2. The admin bell now rings for ratings and feedback too.
CREATE OR REPLACE FUNCTION public.hz_notify_support() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_admin record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- An alert that cannot be saved must never lose the message itself.
    BEGIN
      FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
        PERFORM public.hz_create_notification(v_admin.user_id, 'support_message',
          CASE WHEN NEW.rating IS NOT NULL THEN 'New rating: ' || NEW.rating || ' out of 5' ELSE 'New message: ' || NEW.category END,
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

-- 3. Marks messages as read, and the matching alerts in the bell with them.
CREATE OR REPLACE FUNCTION public.hungry_mark_support_seen(p_ids uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  UPDATE public.support_requests SET seen_at = now() WHERE id = ANY(p_ids) AND seen_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.notifications SET read_at = now()
   WHERE notification_type = 'support_message' AND read_at IS NULL AND split_part(dedupe_key, ':', 2) = ANY(p_ids::text[]);
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.hz_notify_support() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_mark_support_seen(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_mark_support_seen(uuid[]) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: the first three lines should say READY. It shows no secrets.
SELECT 'Unread messages' AS part, CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'support_requests' AND column_name = 'seen_at') THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Alerts for ratings and feedback', CASE WHEN EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'hz_notify_support' AND prosrc LIKE '%New rating%') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Live updates', CASE WHEN (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename IN ('support_requests', 'notifications')) = 2 THEN 'READY' ELSE 'MISSING: tell me' END
UNION ALL
SELECT 'Admin accounts that get the alerts', count(*)::text FROM public.user_roles WHERE role = 'admin'
UNION ALL
SELECT 'Unread now', count(*)::text FROM public.support_requests WHERE seen_at IS NULL;

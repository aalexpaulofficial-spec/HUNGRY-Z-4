-- HUNGRY Z: Canteen staff can verify event food tokens, and admins see what happens with events. Run this BEFORE the new version goes live (after 0055).
--
-- 1. Any active, signed-in worker of the canteen can mark a token of its published event as collected, once.
-- 2. The owner sees which worker served each token. Customers and the event organizer do not see staff names.
-- 3. Staff screens hear at once when events or tokens change. They never see codes, quotations or budgets.
-- 4. Admins see every event, its progress and its tokens. Never access codes, quotations, budgets or notes.
-- Changes no saved event, token or staff account. Deletes nothing. Safe to run again.

BEGIN;

-- 1. Who served which token. The name and counter are kept as they were then.
CREATE TABLE IF NOT EXISTS public.faculty_event_collections (
  token_id uuid PRIMARY KEY REFERENCES public.faculty_event_tokens(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.faculty_events(id) ON DELETE CASCADE,
  canteen_id uuid NOT NULL REFERENCES public.canteens(id) ON DELETE CASCADE,
  staff_id uuid REFERENCES public.canteen_staff(id) ON DELETE SET NULL,
  staff_code text NOT NULL,
  staff_name text NOT NULL,
  counter text NOT NULL,
  token_number text NOT NULL,
  collected_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS faculty_event_collections_event ON public.faculty_event_collections (event_id, collected_at DESC);
ALTER TABLE public.faculty_event_collections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.faculty_event_collections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.faculty_event_collections TO service_role;
GRANT SELECT ON public.faculty_event_collections TO authenticated;
DROP POLICY IF EXISTS "Owners read who served event tokens" ON public.faculty_event_collections;
CREATE POLICY "Owners read who served event tokens" ON public.faculty_event_collections
  FOR SELECT TO authenticated USING (public.owns_canteen(canteen_id));
DROP POLICY IF EXISTS "Admins read who served event tokens" ON public.faculty_event_collections;
CREATE POLICY "Admins read who served event tokens" ON public.faculty_event_collections
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

ALTER TABLE public.canteen_staff_activity DROP CONSTRAINT IF EXISTS canteen_staff_activity_action_check;
ALTER TABLE public.canteen_staff_activity ADD CONSTRAINT canteen_staff_activity_action_check
  CHECK (action IN ('created', 'details_changed', 'code_reset', 'code_changed', 'activated', 'deactivated', 'revoked', 'signed_in', 'signed_out', 'order_collected', 'event_token_collected'));

-- 2. Mark Collected. The number is looked up inside one event of the worker's own canteen.
CREATE OR REPLACE FUNCTION public.hungry_staff_collect_event_token(p_user uuid, p_session text, p_event uuid, p_token_number text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE; t public.faculty_event_tokens%ROWTYPE; v_event text; v_number text := upper(btrim(coalesce(p_token_number, '')));
BEGIN
  SELECT * INTO v FROM public.hz_working_staff(p_user, p_session);
  IF NOT FOUND OR v.must_change_code THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  -- Waits for a deactivation that is being saved right now, then uses its result.
  SELECT * INTO v FROM public.canteen_staff WHERE id = v.id AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  -- The event is locked first, in the same order as giving out tokens and completing the event.
  SELECT e.name INTO v_event FROM public.faculty_events e
    WHERE e.id = p_event AND e.canteen_id = v.canteen_id AND e.status = 'published' AND e.archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF:event_closed'; END IF;
  -- "7" is token 0007.
  IF v_number ~ '^[0-9]{1,3}$' THEN v_number := lpad(v_number, 4, '0'); END IF;
  SELECT * INTO t FROM public.faculty_event_tokens WHERE event_id = p_event AND upper(token_number) = v_number FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF:token_unknown'; END IF;
  IF t.status = 'collected' THEN RAISE EXCEPTION 'STAFF:token_served'; END IF;
  IF t.status <> 'issued' THEN RAISE EXCEPTION 'STAFF:token_cancelled'; END IF;
  UPDATE public.faculty_event_tokens SET status = 'collected', collected_at = now() WHERE id = t.id;
  INSERT INTO public.faculty_event_collections (token_id, event_id, canteen_id, staff_id, staff_code, staff_name, counter, token_number)
    VALUES (t.id, t.event_id, v.canteen_id, v.id, v.staff_code, v.full_name, v.counter, t.token_number);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail)
    VALUES (v.canteen_id, v.id, 'event_token_collected', v_event || ' · ' || t.token_number);
  RETURN t.token_number;
END $$;
REVOKE ALL ON FUNCTION public.hungry_staff_collect_event_token(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_staff_collect_event_token(uuid, text, uuid, text) TO service_role;

-- 3. The signal says only that something about the canteen's events changed.
DROP POLICY IF EXISTS "Staff see that their canteen's events changed" ON public.faculty_event_signals;
CREATE POLICY "Staff see that their canteen's events changed" ON public.faculty_event_signals
  FOR SELECT TO authenticated USING (canteen_id = (SELECT public.hz_staff_canteen()));

-- 4. What admins see. Only the server can call this, after it has checked the admin role.
CREATE OR REPLACE FUNCTION public.hungry_admin_events()
RETURNS TABLE(id uuid, name text, organizer text, organizer_name text, status text, archived boolean, event_date date, event_time time, venue text,
  canteen_name text, university_name text, places integer, given integer, served integer, served_by_staff integer, created_at timestamptz, completed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT e.id, e.name, e.organizer, coalesce(p.full_name, ''), e.status, e.archived_at IS NOT NULL, e.event_date, e.event_time, e.venue,
         c.name, c.university_name, e.approved_capacity, t.given, t.served, s.n, e.created_at, e.completed_at
    FROM (SELECT * FROM public.faculty_events ORDER BY created_at DESC LIMIT 300) e
    JOIN public.canteens c ON c.id = e.canteen_id
    LEFT JOIN public.profiles p ON p.id = e.faculty_user_id
    CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE x.status <> 'cancelled')::integer AS given, count(*) FILTER (WHERE x.status = 'collected')::integer AS served
                          FROM public.faculty_event_tokens x WHERE x.event_id = e.id) t
    CROSS JOIN LATERAL (SELECT count(*)::integer AS n FROM public.faculty_event_collections y WHERE y.event_id = e.id) s
   ORDER BY e.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.hungry_admin_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_admin_events() TO service_role;

-- The admin activity list now names the canteen, says when an event is cancelled, and counts served tokens in one line per event.
CREATE OR REPLACE FUNCTION public.hz_activity_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_detail text := NEW.name || ' · ' || coalesce((SELECT c.name FROM public.canteens c WHERE c.id = NEW.canteen_id), 'canteen');
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.hz_log_activity('events', 'info', 'Faculty event ' || CASE NEW.status WHEN 'closed' THEN 'completed' WHEN 'rejected' THEN 'declined' WHEN 'quotation_received' THEN 'quotation sent' ELSE replace(NEW.status, '_', ' ') END,
      v_detail, 'event:' || NEW.id || ':' || NEW.status);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    PERFORM public.hz_log_activity('events', 'info', 'Faculty event cancelled', v_detail, 'event:' || NEW.id || ':archived');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_event ON public.faculty_events;
CREATE TRIGGER hz_activity_event AFTER INSERT OR UPDATE OF status, archived_at ON public.faculty_events FOR EACH ROW EXECUTE FUNCTION public.hz_activity_event();

CREATE OR REPLACE FUNCTION public.hz_activity_event_token() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'collected' AND OLD.status <> 'collected' THEN
    PERFORM public.hz_log_activity('events', 'info', 'Event tokens served',
      (SELECT e.name || ' · ' || c.name FROM public.faculty_events e JOIN public.canteens c ON c.id = e.canteen_id WHERE e.id = NEW.event_id), 'event-tokens:' || NEW.event_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_activity_event_token ON public.faculty_event_tokens;
CREATE TRIGGER hz_activity_event_token AFTER UPDATE OF status ON public.faculty_event_tokens FOR EACH ROW EXECUTE FUNCTION public.hz_activity_event_token();
REVOKE ALL ON FUNCTION public.hz_activity_event(), public.hz_activity_event_token() FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Result: every line should say READY. It shows no secrets.
SELECT 'Record of who served' AS part, CASE WHEN EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'faculty_event_collections' AND rowsecurity) THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Staff can collect event tokens', CASE WHEN EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'hungry_staff_collect_event_token') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Live updates for staff', CASE WHEN EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'faculty_event_signals' AND policyname LIKE 'Staff see%') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Events for admins', CASE WHEN EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'hungry_admin_events') AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_activity_event_token') THEN 'READY' ELSE 'MISSING: run this file again' END;

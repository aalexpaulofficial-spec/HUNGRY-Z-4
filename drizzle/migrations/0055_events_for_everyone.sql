-- HUNGRY Z: Published events for students, faculty and guests. Run this BEFORE the new version goes live (after 0054).
--
-- 1. Students and guests of the canteen can take part in its published events. Everyone still needs the access code.
-- 2. Only a Faculty account can request an event, and only a canteen owner can hold one for the canteen.
-- 3. Students and guests get live updates, and a notice when an event is published.
-- Requests, quotations, budgets and access codes stay private to the organizer and the canteen.
-- Changes no saved event or token. Deletes nothing. Safe to run again.

BEGIN;

-- 1. Taking part ----------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hungry_issue_faculty_event_token(
  p_event_id uuid, p_event_code text, p_customer_user_id uuid, p_canteen_id uuid
) RETURNS TABLE(token_number text, approved_capacity integer, issued_tokens integer, tokens_remaining integer, already_issued boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event public.faculty_events%ROWTYPE;
  v_token public.faculty_event_tokens%ROWTYPE;
  v_sequence integer;
  v_issued integer;
  v_reserved integer;
BEGIN
  SELECT * INTO v_event FROM public.faculty_events
    WHERE id = p_event_id AND event_code = p_event_code AND status = 'published' AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EVENT:invalid_or_closed'; END IF;
  IF v_event.canteen_id <> p_canteen_id OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_customer_user_id AND p.current_canteen_id = v_event.canteen_id AND p.role IN ('student', 'faculty', 'guest')
  ) THEN RAISE EXCEPTION 'EVENT:not_participant'; END IF;
  SELECT count(*) FILTER (WHERE t.status <> 'cancelled')::integer INTO v_issued
    FROM public.faculty_event_tokens t WHERE t.event_id = p_event_id;
  SELECT coalesce(sum(r.requested_count), 0)::integer INTO v_reserved
    FROM public.faculty_event_token_requests r WHERE r.event_id = p_event_id AND r.status = 'pending';
  SELECT * INTO v_token FROM public.faculty_event_tokens t
    WHERE t.event_id = p_event_id AND t.customer_id = p_customer_user_id AND t.status <> 'cancelled' AND NOT t.distributed
    ORDER BY t.sequence_number LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT v_token.token_number, v_event.approved_capacity, v_issued,
      greatest(0, v_event.approved_capacity - v_issued - v_reserved), true;
    RETURN;
  END IF;
  IF v_issued + v_reserved >= v_event.approved_capacity THEN RAISE EXCEPTION 'EVENT:full'; END IF;
  v_sequence := v_event.next_token_sequence;
  IF v_sequence > 9999 THEN RAISE EXCEPTION 'EVENT:four_digit_capacity_limit'; END IF;
  INSERT INTO public.faculty_event_tokens(event_id, sequence_number, token_number, customer_id, canteen_id, order_id)
    VALUES (p_event_id, v_sequence, lpad(v_sequence::text, 4, '0'), p_customer_user_id, v_event.canteen_id, NULL)
    RETURNING * INTO v_token;
  UPDATE public.faculty_events SET next_token_sequence = v_sequence + 1, updated_at = now() WHERE id = p_event_id;
  v_issued := v_issued + 1;
  RETURN QUERY SELECT v_token.token_number, v_event.approved_capacity, v_issued,
    greatest(0, v_event.approved_capacity - v_issued - v_reserved), false;
END;
$$;
REVOKE ALL ON FUNCTION public.hungry_issue_faculty_event_token(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_issue_faculty_event_token(uuid, text, uuid, uuid) TO service_role;

-- 2. Creating an event ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hz_check_event_organizer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.organizer = 'canteen' THEN
    IF NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = NEW.canteen_id AND c.owner_user_id = NEW.faculty_user_id)
      THEN RAISE EXCEPTION 'EVENT:not_canteen_owner'; END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = NEW.faculty_user_id AND p.role = 'faculty' AND p.current_canteen_id = NEW.canteen_id
  ) THEN RAISE EXCEPTION 'EVENT:not_faculty'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS hz_check_event_organizer ON public.faculty_events;
CREATE TRIGGER hz_check_event_organizer BEFORE INSERT ON public.faculty_events
  FOR EACH ROW EXECUTE FUNCTION public.hz_check_event_organizer();
REVOKE ALL ON FUNCTION public.hz_check_event_organizer() FROM PUBLIC, anon, authenticated;

-- 3. Live updates and notices ---------------------------------------------------------------------
-- The signal says only that something changed. Never which event, and never its code.
DROP POLICY IF EXISTS "Faculty of the canteen see that its events changed" ON public.faculty_event_signals;
DROP POLICY IF EXISTS "Members of the canteen see that its events changed" ON public.faculty_event_signals;
CREATE POLICY "Members of the canteen see that its events changed" ON public.faculty_event_signals
  FOR SELECT TO authenticated USING (
    canteen_id = public.current_canteen()
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('student', 'faculty', 'guest'))
  );

-- Faculty already get this notice from hz_notify_faculty_event.
CREATE OR REPLACE FUNCTION public.hz_notify_event_participants()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status <> 'published' OR NEW.archived_at IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN RETURN NEW; END IF;
  PERFORM public.hz_create_notification(p.id, 'faculty_event_published', 'New event at your canteen',
      format('%s is open. Enter its access code to get your food token.', NEW.name), '/app?eventId=' || NEW.id, 'faculty-event:' || NEW.id || ':published:' || p.id)
    FROM public.profiles p WHERE p.current_canteen_id = NEW.canteen_id AND p.role IN ('student', 'guest');
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS hz_notify_event_participants ON public.faculty_events;
CREATE TRIGGER hz_notify_event_participants AFTER INSERT OR UPDATE OF status ON public.faculty_events
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_event_participants();
REVOKE ALL ON FUNCTION public.hz_notify_event_participants() FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Result: every line should say READY. It shows no secrets.
SELECT 'Students and guests can take part' AS part, CASE WHEN prosrc LIKE '%''student'', ''faculty'', ''guest''%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result FROM pg_proc WHERE proname = 'hungry_issue_faculty_event_token'
UNION ALL
SELECT 'Only faculty and the canteen create events', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_check_event_organizer') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Live updates for all three roles', CASE WHEN EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Members of the canteen see that its events changed') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Notices for students and guests', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_notify_event_participants') THEN 'READY' ELSE 'MISSING: run this file again' END;

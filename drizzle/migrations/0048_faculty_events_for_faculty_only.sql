-- HUNGRY Z: Faculty Events. Run this BEFORE the new version goes live (after 0046).
--
-- 1. Only Faculty accounts can take part in an event. Tokens already given to anyone stay valid.
-- 2. A canteen owner can create an event for faculty, and can mark an event completed.
-- 3. Each event notice goes to the right person: quotation answers to the canteen, new events to faculty only.
-- 4. Approving extra places keeps the agreed food and prices, and updates the budget.
-- 5. Faculty dashboards are told at once when an event changes, without being shown its access code.
-- Deletes nothing. Safe to run again.

BEGIN;

ALTER TABLE public.faculty_events
  ADD COLUMN IF NOT EXISTS organizer text NOT NULL DEFAULT 'faculty',
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.faculty_events DROP CONSTRAINT IF EXISTS faculty_events_organizer_check;
ALTER TABLE public.faculty_events ADD CONSTRAINT faculty_events_organizer_check CHECK (organizer IN ('faculty', 'canteen'));

-- The server gives each new event its number.
GRANT USAGE, SELECT ON SEQUENCE public.faculty_event_serial_number_seq TO service_role;

-- 1. Tokens ---------------------------------------------------------------------------------------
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
    WHERE p.id = p_customer_user_id AND p.current_canteen_id = v_event.canteen_id AND p.role = 'faculty'
  ) THEN RAISE EXCEPTION 'EVENT:not_participant'; END IF;
  SELECT count(*) FILTER (WHERE t.status <> 'cancelled')::integer INTO v_issued
    FROM public.faculty_event_tokens t WHERE t.event_id = p_event_id;
  SELECT coalesce(sum(r.requested_count), 0)::integer INTO v_reserved
    FROM public.faculty_event_token_requests r WHERE r.event_id = p_event_id AND r.status = 'pending';
  SELECT * INTO v_token FROM public.faculty_event_tokens t
    WHERE t.event_id = p_event_id AND t.customer_id = p_customer_user_id AND t.status <> 'cancelled'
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

CREATE OR REPLACE FUNCTION public.hungry_request_faculty_event_tokens(
  p_event_id uuid, p_requester_user_id uuid, p_requested_count integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event public.faculty_events%ROWTYPE;
  v_issued integer;
  v_reserved integer;
  v_remaining integer;
  v_request public.faculty_event_token_requests%ROWTYPE;
BEGIN
  IF p_requested_count IS NULL OR p_requested_count < 1 OR p_requested_count > 9999 THEN
    RAISE EXCEPTION 'EVENT:invalid_token_count';
  END IF;
  SELECT * INTO v_event FROM public.faculty_events
    WHERE id = p_event_id AND status = 'published' AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EVENT:invalid_or_closed'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_requester_user_id AND p.current_canteen_id = v_event.canteen_id AND p.role = 'faculty'
  ) THEN RAISE EXCEPTION 'EVENT:not_participant'; END IF;
  SELECT count(*) FILTER (WHERE status <> 'cancelled')::integer INTO v_issued
    FROM public.faculty_event_tokens WHERE event_id = p_event_id;
  SELECT coalesce(sum(requested_count), 0)::integer INTO v_reserved
    FROM public.faculty_event_token_requests WHERE event_id = p_event_id AND status = 'pending';
  v_remaining := greatest(0, v_event.approved_capacity - v_issued - v_reserved);
  IF p_requested_count > v_remaining THEN RAISE EXCEPTION 'EVENT:insufficient_capacity'; END IF;
  INSERT INTO public.faculty_event_token_requests(event_id, requester_user_id, requested_count)
    VALUES (p_event_id, p_requester_user_id, p_requested_count) RETURNING * INTO v_request;
  RETURN jsonb_build_object('request_id', v_request.id, 'status', v_request.status,
    'requested_count', v_request.requested_count, 'tokens_remaining', v_remaining - p_requested_count);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'EVENT:request_pending';
END;
$$;

-- A token is served only while its event is running.
CREATE OR REPLACE FUNCTION public.hungry_collect_faculty_event_token(p_token_id uuid, p_canteen_owner_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_token public.faculty_event_tokens%ROWTYPE;
BEGIN
  SELECT * INTO v_token FROM public.faculty_event_tokens WHERE id = p_token_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.canteens c WHERE c.id = v_token.canteen_id AND c.owner_user_id = p_canteen_owner_id AND c.is_active
  ) THEN RAISE EXCEPTION 'EVENT:not_canteen_owner'; END IF;
  IF v_token.status <> 'issued' OR NOT EXISTS (
    SELECT 1 FROM public.faculty_events e WHERE e.id = v_token.event_id AND e.status = 'published' AND e.archived_at IS NULL
  ) THEN RAISE EXCEPTION 'EVENT:token_not_issued'; END IF;
  UPDATE public.faculty_event_tokens SET status = 'collected', collected_at = now() WHERE id = p_token_id;
  RETURN 'collected';
END;
$$;

-- 2. Completion -----------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hungry_complete_faculty_event(p_event_id uuid, p_canteen_owner_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_event public.faculty_events%ROWTYPE;
BEGIN
  SELECT * INTO v_event FROM public.faculty_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.canteens c WHERE c.id = v_event.canteen_id AND c.owner_user_id = p_canteen_owner_id AND c.is_active
  ) THEN RAISE EXCEPTION 'EVENT:not_canteen_owner'; END IF;
  IF v_event.status = 'closed' AND v_event.archived_at IS NULL THEN RETURN 'closed'; END IF;
  IF v_event.status <> 'published' OR v_event.archived_at IS NOT NULL THEN RAISE EXCEPTION 'EVENT:not_published'; END IF;
  UPDATE public.faculty_event_capacity_requests SET status = 'rejected', canteen_note = 'The event is completed.', responded_by = p_canteen_owner_id, responded_at = now()
    WHERE event_id = p_event_id AND status = 'pending';
  UPDATE public.faculty_event_token_requests SET status = 'rejected', canteen_note = 'The event is completed.', responded_by = p_canteen_owner_id, responded_at = now()
    WHERE event_id = p_event_id AND status = 'pending';
  UPDATE public.faculty_events SET status = 'closed', completed_at = now(), updated_at = now() WHERE id = p_event_id;
  RETURN 'closed';
END;
$$;

-- 4. Extra places ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hungry_resolve_faculty_event_capacity_request(
  p_request_id uuid,
  p_canteen_owner_id uuid,
  p_approve boolean,
  p_confirmed_food_quantities jsonb DEFAULT '{}'::jsonb,
  p_confirmed_food_prices jsonb DEFAULT '{}'::jsonb,
  p_note text DEFAULT ''
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_request public.faculty_event_capacity_requests%ROWTYPE; v_event public.faculty_events%ROWTYPE; v_budget numeric;
BEGIN
  SELECT * INTO v_request FROM public.faculty_event_capacity_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'pending' THEN RAISE EXCEPTION 'EVENT:request_not_pending'; END IF;
  SELECT * INTO v_event FROM public.faculty_events WHERE id = v_request.event_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.canteens c WHERE c.id = v_event.canteen_id AND c.owner_user_id = p_canteen_owner_id AND c.is_active
  ) THEN RAISE EXCEPTION 'EVENT:not_canteen_owner'; END IF;
  IF p_approve THEN
    IF v_event.status <> 'published' OR v_event.archived_at IS NOT NULL THEN RAISE EXCEPTION 'EVENT:request_not_pending'; END IF;
    IF jsonb_typeof(p_confirmed_food_quantities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_confirmed_food_prices) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'EVENT:invalid_food_confirmation';
    END IF;
    IF p_confirmed_food_quantities = '{}'::jsonb THEN
      -- Nothing about the food was changed: the agreed quotation stays as it is.
      p_confirmed_food_quantities := coalesce(v_event.food_confirmation->'quantities', '{}'::jsonb);
      p_confirmed_food_prices := coalesce(v_event.food_confirmation->'prices', '{}'::jsonb);
    END IF;
    IF EXISTS (SELECT key FROM jsonb_object_keys(p_confirmed_food_quantities) AS q(key) EXCEPT SELECT key FROM jsonb_object_keys(p_confirmed_food_prices) AS p(key))
      OR EXISTS (SELECT key FROM jsonb_object_keys(p_confirmed_food_prices) AS p(key) EXCEPT SELECT key FROM jsonb_object_keys(p_confirmed_food_quantities) AS q(key))
      OR EXISTS (SELECT 1 FROM jsonb_each_text(p_confirmed_food_quantities) q WHERE q.value !~ '^([1-9][0-9]{0,4}|100000)$')
      OR EXISTS (SELECT 1 FROM jsonb_each_text(p_confirmed_food_prices) p WHERE p.value !~ '^(0|[1-9][0-9]{0,6}|10000000)$')
      -- Only dishes on this menu, or ones already agreed in the quotation.
      OR EXISTS (
        SELECT 1 FROM jsonb_object_keys(p_confirmed_food_quantities) AS q(key)
        WHERE NOT coalesce(v_event.food_confirmation->'quantities' ? q.key, false)
          AND NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.canteen_id = v_event.canteen_id AND m.name = q.key AND m.available)
      ) THEN RAISE EXCEPTION 'EVENT:invalid_food_prices'; END IF;
    SELECT coalesce(sum((p_confirmed_food_prices->>q.key)::numeric * q.value::numeric), 0) INTO v_budget FROM jsonb_each_text(p_confirmed_food_quantities) q;
    IF v_budget > 2147483647 THEN RAISE EXCEPTION 'EVENT:quotation_too_large'; END IF;
    UPDATE public.faculty_events
      SET approved_capacity = v_request.proposed_capacity,
          food_confirmation = jsonb_build_object('quantities', p_confirmed_food_quantities, 'prices', p_confirmed_food_prices),
          estimated_budget = v_budget::integer,
          canteen_note = left(coalesce(p_note, ''), 500), updated_at = now()
      WHERE id = v_event.id;
    UPDATE public.faculty_event_capacity_requests
      SET status = 'approved', confirmed_food_quantities = p_confirmed_food_quantities,
          confirmed_food_prices = p_confirmed_food_prices, canteen_note = left(coalesce(p_note, ''), 500),
          responded_by = p_canteen_owner_id, responded_at = now()
      WHERE id = p_request_id;
    RETURN 'approved';
  END IF;
  UPDATE public.faculty_event_capacity_requests
    SET status = 'rejected', canteen_note = left(coalesce(p_note, ''), 500), responded_by = p_canteen_owner_id, responded_at = now()
    WHERE id = p_request_id;
  RETURN 'rejected';
END;
$$;

-- 3. Notices --------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hz_notify_faculty_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_owner uuid; v_stamp text := NEW.status || ':' || NEW.updated_at; v_title text; v_body text;
  v_app text := '/app?eventId=' || NEW.id; v_canteen text := '/canteen?eventId=' || NEW.id; v_key text := 'faculty-event:' || NEW.id;
BEGIN
  SELECT owner_user_id INTO v_owner FROM public.canteens WHERE id = NEW.canteen_id;

  IF TG_OP = 'INSERT' AND NEW.status = 'requested' THEN
    PERFORM public.hz_create_notification(v_owner, 'faculty_event_request', 'New faculty event request',
      format('%s requested food for %s.', coalesce((SELECT full_name FROM public.profiles WHERE id = NEW.faculty_user_id), 'Faculty'), NEW.name),
      v_canteen, v_key || ':owner-request');
    RETURN NEW;
  END IF;

  -- Deleted while people held tokens for it, or while the canteen was preparing it.
  IF TG_OP = 'UPDATE' AND OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    IF OLD.status = 'published' THEN
      PERFORM public.hz_create_notification(t.customer_id, 'faculty_event_update', 'Event cancelled',
          format('%s has been cancelled. Your token is no longer needed.', NEW.name), '/app', v_key || ':cancelled:' || t.customer_id)
        FROM (SELECT DISTINCT customer_id FROM public.faculty_event_tokens WHERE event_id = NEW.id AND status = 'issued' AND customer_id <> NEW.faculty_user_id) t;
    END IF;
    IF NEW.organizer = 'faculty' AND OLD.status IN ('requested','accepted','quotation_received','changes_requested','approved','published') THEN
      PERFORM public.hz_create_notification(v_owner, 'faculty_event_update', 'Faculty event cancelled',
        format('%s was cancelled by its organizer.', NEW.name), '/canteen', v_key || ':owner-cancelled');
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

  -- The faculty member's answer goes to the canteen.
  IF NEW.status IN ('approved','changes_requested') THEN
    PERFORM public.hz_create_notification(v_owner, 'faculty_event_update',
      CASE NEW.status WHEN 'approved' THEN 'Event quotation approved' ELSE 'Event quotation needs changes' END,
      CASE NEW.status WHEN 'approved' THEN format('Faculty approved the quotation for %s. You can publish it now.', NEW.name)
        ELSE format('Faculty asked for changes to the quotation for %s.', NEW.name) END,
      v_canteen, v_key || ':owner-status:' || v_stamp);
    RETURN NEW;
  END IF;

  -- The canteen's answer goes to the faculty member who asked.
  IF NEW.organizer = 'faculty' AND NEW.status IN ('accepted','quotation_received','rejected','published','closed') THEN
    v_title := CASE NEW.status WHEN 'accepted' THEN 'Event request accepted' WHEN 'quotation_received' THEN 'Event quotation ready'
      WHEN 'rejected' THEN 'Event request declined' WHEN 'published' THEN 'Faculty event published' ELSE 'Event completed' END;
    v_body := CASE NEW.status
      WHEN 'accepted' THEN format('The canteen accepted your request for %s.', NEW.name)
      WHEN 'quotation_received' THEN format('The canteen sent a quotation for %s.', NEW.name)
      WHEN 'rejected' THEN format('The canteen declined your request for %s.', NEW.name)
      WHEN 'published' THEN format('%s is now available to participants.', NEW.name)
      ELSE format('The canteen marked %s as completed. See what was served in Events.', NEW.name) END;
    PERFORM public.hz_create_notification(NEW.faculty_user_id, CASE WHEN NEW.status = 'published' THEN 'faculty_event_published' ELSE 'faculty_event_update' END,
      v_title, v_body, v_app, v_key || ':faculty-status:' || v_stamp);
  END IF;

  IF NEW.status = 'published' THEN
    PERFORM public.hz_create_notification(p.id, 'faculty_event_published', 'New faculty event',
        format('%s is now available at your canteen.', NEW.name), v_app, v_key || ':published:' || p.id)
      FROM public.profiles p WHERE p.current_canteen_id = NEW.canteen_id AND p.role = 'faculty' AND p.id <> NEW.faculty_user_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS hz_faculty_event_notification ON public.faculty_events;
CREATE TRIGGER hz_faculty_event_notification
  AFTER INSERT OR UPDATE OF status, archived_at ON public.faculty_events
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_faculty_event();

-- A request for more places used to reach the canteen only if the page was open.
CREATE OR REPLACE FUNCTION public.hz_notify_faculty_event_more_places()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_owner uuid; v_name text;
BEGIN
  SELECT c.owner_user_id, e.name INTO v_owner, v_name FROM public.faculty_events e JOIN public.canteens c ON c.id = e.canteen_id WHERE e.id = NEW.event_id;
  PERFORM public.hz_create_notification(v_owner, 'faculty_event_request', 'More event places requested',
    format('Faculty asked for %s more places at %s.', CASE WHEN TG_TABLE_NAME = 'faculty_event_token_requests' THEN to_jsonb(NEW)->>'requested_count' ELSE to_jsonb(NEW)->>'additional_tokens' END, v_name),
    '/canteen?eventId=' || NEW.event_id, 'faculty-event-places:' || NEW.id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS hz_faculty_event_more_places ON public.faculty_event_capacity_requests;
CREATE TRIGGER hz_faculty_event_more_places AFTER INSERT ON public.faculty_event_capacity_requests
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_faculty_event_more_places();
DROP TRIGGER IF EXISTS hz_faculty_event_more_places ON public.faculty_event_token_requests;
CREATE TRIGGER hz_faculty_event_more_places AFTER INSERT ON public.faculty_event_token_requests
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_faculty_event_more_places();

-- 5. Live updates ---------------------------------------------------------------------------------
-- Says only that something about a canteen's events changed. Never which event, and never its code.
CREATE TABLE IF NOT EXISTS public.faculty_event_signals (
  canteen_id uuid PRIMARY KEY REFERENCES public.canteens(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.faculty_event_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.faculty_event_signals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.faculty_event_signals TO authenticated;
GRANT ALL ON public.faculty_event_signals TO service_role;
DROP POLICY IF EXISTS "Faculty of the canteen see that its events changed" ON public.faculty_event_signals;
CREATE POLICY "Faculty of the canteen see that its events changed" ON public.faculty_event_signals
  FOR SELECT TO authenticated USING (
    canteen_id = public.current_canteen()
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'faculty')
  );
CREATE OR REPLACE FUNCTION public.hz_signal_faculty_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.faculty_event_signals AS s (canteen_id, changed_at) VALUES (NEW.canteen_id, clock_timestamp())
    ON CONFLICT (canteen_id) DO UPDATE SET changed_at = excluded.changed_at;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS hz_signal_faculty_event ON public.faculty_events;
CREATE TRIGGER hz_signal_faculty_event AFTER INSERT OR UPDATE ON public.faculty_events
  FOR EACH ROW EXECUTE FUNCTION public.hz_signal_faculty_events();
DROP TRIGGER IF EXISTS hz_signal_faculty_event_token ON public.faculty_event_tokens;
CREATE TRIGGER hz_signal_faculty_event_token AFTER UPDATE OF status ON public.faculty_event_tokens
  FOR EACH ROW EXECUTE FUNCTION public.hz_signal_faculty_events();
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'faculty_event_signals') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.faculty_event_signals;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.hungry_issue_faculty_event_token(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_request_faculty_event_tokens(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_collect_faculty_event_token(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_complete_faculty_event(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_resolve_faculty_event_capacity_request(uuid, uuid, boolean, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hz_notify_faculty_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hz_notify_faculty_event_more_places() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hz_signal_faculty_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_issue_faculty_event_token(uuid, text, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_request_faculty_event_tokens(uuid, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_collect_faculty_event_token(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_complete_faculty_event(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_resolve_faculty_event_capacity_request(uuid, uuid, boolean, jsonb, jsonb, text) TO service_role;

COMMIT;

-- Expected result: READY
SELECT CASE WHEN
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'faculty_events' AND column_name = 'organizer')
    AND to_regprocedure('public.hungry_complete_faculty_event(uuid,uuid)') IS NOT NULL
    AND to_regclass('public.faculty_event_signals') IS NOT NULL
  THEN 'READY' ELSE 'NOT READY' END AS faculty_events;

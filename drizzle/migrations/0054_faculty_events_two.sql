-- HUNGRY Z: Faculty Events 2.0. Run this BEFORE the new version goes live (after 0053).
--
-- 1. An event has a category, a start time, dishes that are not on the menu, and an optional budget from faculty.
-- 2. The canteen sends its quotation straight from the request. There is no separate acceptance.
-- 3. When faculty confirm the quotation, the event is published at once and gets a unique 7-digit access code.
-- 4. The organizer can give out tokens within the approved places, and cancel ones that are not used.
-- 5. Both sides are told when an event is confirmed, revised or cancelled.
-- Every event, token, code and amount already saved stays exactly as it is. Deletes nothing. Safe to run again.

BEGIN;

-- 1. New details ----------------------------------------------------------------------------------
ALTER TABLE public.faculty_events
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS event_time time,
  ADD COLUMN IF NOT EXISTS faculty_budget integer,
  ADD COLUMN IF NOT EXISTS custom_food_request text NOT NULL DEFAULT '';
ALTER TABLE public.faculty_events DROP CONSTRAINT IF EXISTS faculty_events_category_check;
ALTER TABLE public.faculty_events ADD CONSTRAINT faculty_events_category_check
  CHECK (category IN ('seminar','workshop','meeting','cultural','festival','department','celebration','other'));
ALTER TABLE public.faculty_events DROP CONSTRAINT IF EXISTS faculty_events_faculty_budget_check;
ALTER TABLE public.faculty_events ADD CONSTRAINT faculty_events_faculty_budget_check
  CHECK (faculty_budget IS NULL OR faculty_budget BETWEEN 1 AND 100000000);
ALTER TABLE public.faculty_events DROP CONSTRAINT IF EXISTS faculty_events_custom_food_check;
ALTER TABLE public.faculty_events ADD CONSTRAINT faculty_events_custom_food_check CHECK (char_length(custom_food_request) <= 500);

-- Tokens the organizer hands out. They belong to the event, not to the organizer's own place.
ALTER TABLE public.faculty_event_tokens
  ADD COLUMN IF NOT EXISTS distributed boolean NOT NULL DEFAULT false;

-- 3a. The access code is made when the event is confirmed --------------------------------------------
ALTER TABLE public.faculty_events ALTER COLUMN event_code DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.hz_faculty_event_code()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status <> 'published' OR NEW.event_code IS NOT NULL THEN RETURN NEW; END IF;
  -- One event at a time, so that two can never get the same code.
  PERFORM pg_advisory_xact_lock(hashtext('hungry-faculty-event-code'));
  LOOP
    NEW.event_code := (1000000 + ('x' || left(replace(gen_random_uuid()::text, '-', ''), 8))::bit(32)::bigint % 9000000)::text;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.faculty_events e WHERE e.event_code = NEW.event_code);
  END LOOP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS hz_faculty_event_code ON public.faculty_events;
CREATE TRIGGER hz_faculty_event_code BEFORE INSERT OR UPDATE OF status ON public.faculty_events
  FOR EACH ROW EXECUTE FUNCTION public.hz_faculty_event_code();

-- 2. Quotation ------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hungry_submit_faculty_event_quotation(
  p_event_id uuid,
  p_canteen_owner_id uuid,
  p_quantities jsonb,
  p_prices jsonb,
  p_note text DEFAULT ''
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event public.faculty_events%ROWTYPE;
  v_budget numeric;
BEGIN
  SELECT * INTO v_event
  FROM public.faculty_events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND OR v_event.status NOT IN ('requested', 'accepted', 'changes_requested') OR v_event.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'EVENT:quotation_not_allowed';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.canteens c
    WHERE c.id = v_event.canteen_id
      AND c.owner_user_id = p_canteen_owner_id
      AND c.is_active
  ) THEN
    RAISE EXCEPTION 'EVENT:not_canteen_owner';
  END IF;

  IF jsonb_typeof(p_quantities) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_prices) IS DISTINCT FROM 'object'
    OR p_quantities = '{}'::jsonb
    OR EXISTS (
      SELECT key FROM jsonb_object_keys(p_quantities) q(key)
      EXCEPT
      SELECT key FROM jsonb_object_keys(p_prices) p(key)
    )
    OR EXISTS (
      SELECT key FROM jsonb_object_keys(p_prices) p(key)
      EXCEPT
      SELECT key FROM jsonb_object_keys(p_quantities) q(key)
    ) THEN
    RAISE EXCEPTION 'EVENT:invalid_quotation';
  END IF;

  -- Quantity and price keys must be clean, valid values. Names can be existing
  -- menu dishes or free-text additions supplied by the canteen owner.
  IF EXISTS (
    SELECT 1
    FROM jsonb_each_text(p_quantities) q
    WHERE char_length(btrim(q.key)) NOT BETWEEN 1 AND 120
      OR q.key <> btrim(q.key)
      OR q.value !~ '^([1-9][0-9]{0,4}|100000)$'
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_each_text(p_prices) p
    WHERE p.value !~ '^(0|[1-9][0-9]{0,6}|10000000)$'
  ) OR EXISTS (
    SELECT lower(btrim(key))
    FROM jsonb_object_keys(p_quantities) AS q(key)
    GROUP BY lower(btrim(key))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'EVENT:invalid_quotation';
  END IF;

  SELECT sum((p_prices->>q.key)::numeric * q.value::numeric)
  INTO v_budget
  FROM jsonb_each_text(p_quantities) q;

  IF v_budget > 2147483647 THEN
    RAISE EXCEPTION 'EVENT:quotation_too_large';
  END IF;

  UPDATE public.faculty_events
  SET food_confirmation = jsonb_build_object('quantities', p_quantities, 'prices', p_prices),
      estimated_budget = v_budget::integer,
      canteen_note = left(coalesce(p_note, ''), 500),
      status = 'quotation_received',
      updated_at = now()
  WHERE id = p_event_id;

  RETURN v_budget::integer;
END;
$$;

-- The canteen can decline until its quotation is confirmed. Accepting without a quotation is only kept for
-- a dashboard that is still open in the earlier version.
CREATE OR REPLACE FUNCTION public.hungry_review_faculty_event_request(
  p_event_id uuid, p_canteen_owner_id uuid, p_accept boolean, p_note text DEFAULT ''
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_event public.faculty_events%ROWTYPE;
BEGIN
  SELECT * INTO v_event FROM public.faculty_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_event.archived_at IS NOT NULL
    OR NOT (v_event.status = 'requested' OR (NOT p_accept AND v_event.status IN ('accepted', 'changes_requested')))
    THEN RAISE EXCEPTION 'EVENT:request_not_pending'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = v_event.canteen_id AND c.owner_user_id = p_canteen_owner_id AND c.is_active)
    THEN RAISE EXCEPTION 'EVENT:not_canteen_owner'; END IF;
  UPDATE public.faculty_events SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END,
    canteen_note = left(coalesce(p_note, ''), 500), updated_at = now() WHERE id = p_event_id;
  RETURN CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END;
END;
$$;

-- 3b. Confirming the quotation publishes the event ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.hungry_review_faculty_event_quotation(
  p_event_id uuid, p_faculty_user_id uuid, p_approve boolean, p_note text DEFAULT ''
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_event public.faculty_events%ROWTYPE; v_status text;
BEGIN
  SELECT * INTO v_event FROM public.faculty_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_event.status <> 'quotation_received' OR v_event.archived_at IS NOT NULL THEN RAISE EXCEPTION 'EVENT:quotation_not_pending'; END IF;
  IF v_event.faculty_user_id <> p_faculty_user_id OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = p_faculty_user_id AND p.role = 'faculty'
  ) THEN RAISE EXCEPTION 'EVENT:not_faculty_owner'; END IF;
  v_status := CASE WHEN p_approve THEN 'published' ELSE 'changes_requested' END;
  UPDATE public.faculty_events SET status = v_status, faculty_note = left(coalesce(p_note, ''), 500), updated_at = now() WHERE id = p_event_id;
  RETURN v_status;
END;
$$;

-- 4. Tokens ---------------------------------------------------------------------------------------
-- As before, but the tokens an organizer hands out are not counted as the organizer's own token.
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

CREATE OR REPLACE FUNCTION public.hungry_distribute_faculty_event_tokens(p_event_id uuid, p_organizer_user_id uuid, p_count integer)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_event public.faculty_events%ROWTYPE; v_issued integer; v_reserved integer;
BEGIN
  IF p_count IS NULL OR p_count NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'EVENT:invalid_token_count'; END IF;
  SELECT * INTO v_event FROM public.faculty_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_event.faculty_user_id <> p_organizer_user_id THEN RAISE EXCEPTION 'EVENT:not_organizer'; END IF;
  IF v_event.status <> 'published' OR v_event.archived_at IS NOT NULL THEN RAISE EXCEPTION 'EVENT:invalid_or_closed'; END IF;
  SELECT count(*)::integer INTO v_issued FROM public.faculty_event_tokens t WHERE t.event_id = p_event_id AND t.status <> 'cancelled';
  SELECT coalesce(sum(r.requested_count), 0)::integer INTO v_reserved
    FROM public.faculty_event_token_requests r WHERE r.event_id = p_event_id AND r.status = 'pending';
  IF v_issued + v_reserved + p_count > v_event.approved_capacity THEN RAISE EXCEPTION 'EVENT:full'; END IF;
  IF v_event.next_token_sequence + p_count - 1 > 9999 THEN RAISE EXCEPTION 'EVENT:four_digit_capacity_limit'; END IF;
  INSERT INTO public.faculty_event_tokens(event_id, sequence_number, token_number, customer_id, canteen_id, order_id, distributed)
    SELECT p_event_id, n, lpad(n::text, 4, '0'), p_organizer_user_id, v_event.canteen_id, NULL, true
    FROM generate_series(v_event.next_token_sequence, v_event.next_token_sequence + p_count - 1) AS n;
  UPDATE public.faculty_events SET next_token_sequence = next_token_sequence + p_count, updated_at = now() WHERE id = p_event_id;
  RETURN p_count;
END;
$$;

-- Frees the place of a token the organizer handed out. A served token can never be cancelled.
CREATE OR REPLACE FUNCTION public.hungry_cancel_faculty_event_token(p_token_id uuid, p_organizer_user_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_token public.faculty_event_tokens%ROWTYPE; v_event uuid;
BEGIN
  -- The event is locked first, in the same order as giving out tokens.
  SELECT t.event_id INTO v_event FROM public.faculty_event_tokens t WHERE t.id = p_token_id;
  PERFORM 1 FROM public.faculty_events e WHERE e.id = v_event AND e.faculty_user_id = p_organizer_user_id AND e.status = 'published' AND e.archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EVENT:not_organizer'; END IF;
  SELECT * INTO v_token FROM public.faculty_event_tokens WHERE id = p_token_id FOR UPDATE;
  IF v_token.status <> 'issued' OR NOT v_token.distributed THEN RAISE EXCEPTION 'EVENT:token_not_issued'; END IF;
  UPDATE public.faculty_event_tokens SET status = 'cancelled', cancelled_at = now() WHERE id = p_token_id;
  UPDATE public.faculty_events SET updated_at = now() WHERE id = v_event;
  RETURN 'cancelled';
END;
$$;

CREATE OR REPLACE FUNCTION public.hungry_audit_faculty_event_token_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_action text; v_actor uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'token_issued';
    v_actor := NEW.customer_id;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    v_action := CASE NEW.status WHEN 'collected' THEN 'token_collected' WHEN 'cancelled' THEN 'token_cancelled' ELSE NULL END;
    IF v_action IS NULL THEN RETURN NEW; END IF;
    SELECT c.owner_user_id INTO v_actor FROM public.canteens c WHERE c.id = NEW.canteen_id;
    -- Only the organizer can cancel a token the organizer handed out.
    IF NEW.status = 'cancelled' AND NEW.distributed THEN v_actor := NEW.customer_id; END IF;
  ELSE
    RETURN NEW;
  END IF;
  INSERT INTO public.faculty_event_audit(event_id, actor_id, action, details)
    VALUES (NEW.event_id, coalesce(auth.uid(), v_actor), v_action, jsonb_build_object('token_number', NEW.token_number, 'order_id', NEW.order_id, 'customer_id', NEW.customer_id, 'canteen_id', NEW.canteen_id));
  RETURN NEW;
END;
$$;

-- 5. Notices --------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hz_notify_faculty_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_owner uuid; v_stamp text := NEW.status || ':' || NEW.updated_at; v_title text; v_body text;
  v_app text := '/app?eventId=' || NEW.id; v_canteen text := '/canteen?eventId=' || NEW.id; v_key text := 'faculty-event:' || NEW.id;
  v_when text := coalesce(to_char(NEW.event_date, 'FMDD Mon YYYY'), 'its date');
BEGIN
  SELECT owner_user_id INTO v_owner FROM public.canteens WHERE id = NEW.canteen_id;

  IF TG_OP = 'INSERT' AND NEW.status = 'requested' THEN
    PERFORM public.hz_create_notification(v_owner, 'faculty_event_request', 'New faculty event request',
      format('%s requested food for %s.', coalesce((SELECT full_name FROM public.profiles WHERE id = NEW.faculty_user_id), 'Faculty'), NEW.name),
      v_canteen, v_key || ':owner-request');
    RETURN NEW;
  END IF;

  -- Cancelled by its organizer: everyone who was counting on it is told.
  IF TG_OP = 'UPDATE' AND OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    IF OLD.status = 'published' THEN
      PERFORM public.hz_create_notification(t.customer_id, 'faculty_event_update', 'Event cancelled',
          format('%s has been cancelled. Your token is no longer needed.', NEW.name), '/app', v_key || ':cancelled:' || t.customer_id)
        FROM (SELECT DISTINCT customer_id FROM public.faculty_event_tokens WHERE event_id = NEW.id AND status = 'issued' AND customer_id <> NEW.faculty_user_id) t;
    END IF;
    IF NEW.organizer = 'faculty' AND OLD.status IN ('requested','accepted','quotation_received','changes_requested','approved','published') THEN
      PERFORM public.hz_create_notification(v_owner, 'faculty_event_update', 'Faculty event cancelled',
        format('%s was cancelled by its organizer.', NEW.name), '/canteen', v_key || ':owner-cancelled');
      PERFORM public.hz_create_notification(NEW.faculty_user_id, 'faculty_event_update', 'Event cancelled',
        format('You cancelled %s. The canteen has been told.', NEW.name), '/app', v_key || ':organizer-cancelled');
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    -- A request that changed before it was confirmed.
    IF NEW.organizer = 'faculty' AND NEW.status IN ('requested','accepted','changes_requested')
      AND (NEW.name, NEW.description, NEW.event_date, NEW.event_time, NEW.venue, NEW.food_requirements, NEW.food_request_message, NEW.custom_food_request, NEW.faculty_budget, NEW.initial_capacity)
        IS DISTINCT FROM (OLD.name, OLD.description, OLD.event_date, OLD.event_time, OLD.venue, OLD.food_requirements, OLD.food_request_message, OLD.custom_food_request, OLD.faculty_budget, OLD.initial_capacity) THEN
      PERFORM public.hz_create_notification(v_owner, 'faculty_event_update', 'Event details changed',
        format('Faculty changed the details of %s.', NEW.name), v_canteen, v_key || ':owner-details:' || NEW.updated_at);
    ELSIF NEW.status = 'published' AND (NEW.event_date, NEW.event_time, NEW.venue) IS DISTINCT FROM (OLD.event_date, OLD.event_time, OLD.venue) THEN
      PERFORM public.hz_create_notification(t.customer_id, 'faculty_event_update', 'Event details changed',
          format('%s is now on %s%s at %s.', NEW.name, v_when, coalesce(', ' || to_char(NEW.event_time, 'FMHH12:MI AM'), ''), NEW.venue), v_app, v_key || ':details:' || NEW.updated_at || ':' || t.customer_id)
        FROM (SELECT DISTINCT customer_id FROM public.faculty_event_tokens WHERE event_id = NEW.id AND status = 'issued' AND customer_id <> NEW.faculty_user_id) t;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'changes_requested' THEN
    PERFORM public.hz_create_notification(v_owner, 'faculty_event_update', 'Event quotation needs changes',
      format('Faculty asked for changes to the quotation for %s.', NEW.name), v_canteen, v_key || ':owner-status:' || v_stamp);
    PERFORM public.hz_create_notification(NEW.faculty_user_id, 'faculty_event_update', 'Quotation change requested',
      format('Your canteen will send a new quotation for %s.', NEW.name), v_app, v_key || ':faculty-status:' || v_stamp);
    RETURN NEW;
  END IF;

  IF NEW.organizer = 'faculty' AND NEW.status IN ('accepted','quotation_received','rejected','published','closed') THEN
    v_title := CASE NEW.status WHEN 'accepted' THEN 'Event request accepted'
      WHEN 'quotation_received' THEN CASE WHEN TG_OP = 'UPDATE' AND OLD.status = 'changes_requested' THEN 'Revised quotation ready' ELSE 'Event quotation ready' END
      WHEN 'rejected' THEN 'Event request declined' WHEN 'published' THEN 'Event confirmed' ELSE 'Event completed' END;
    v_body := CASE NEW.status
      WHEN 'accepted' THEN format('The canteen accepted your request for %s.', NEW.name)
      WHEN 'quotation_received' THEN format('The canteen sent a quotation for %s.', NEW.name)
      WHEN 'rejected' THEN format('The canteen declined your request for %s.', NEW.name)
      WHEN 'published' THEN format('%s is confirmed. Its access code and tokens are in My Events.', NEW.name)
      ELSE format('The canteen marked %s as completed. See what was served in Events.', NEW.name) END;
    PERFORM public.hz_create_notification(NEW.faculty_user_id, CASE WHEN NEW.status = 'published' THEN 'faculty_event_published' ELSE 'faculty_event_update' END,
      v_title, v_body, v_app, v_key || ':faculty-status:' || v_stamp);
    IF NEW.status = 'published' THEN
      PERFORM public.hz_create_notification(v_owner, 'faculty_event_update', 'Event confirmed',
        format('%s is confirmed for %s.', NEW.name, v_when), v_canteen, v_key || ':owner-status:' || v_stamp);
    END IF;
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
CREATE TRIGGER hz_faculty_event_notification AFTER INSERT OR UPDATE ON public.faculty_events
  FOR EACH ROW EXECUTE FUNCTION public.hz_notify_faculty_event();

-- Only the server may call these.
REVOKE ALL ON FUNCTION public.hz_faculty_event_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_submit_faculty_event_quotation(uuid, uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_review_faculty_event_request(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_review_faculty_event_quotation(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_issue_faculty_event_token(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_distribute_faculty_event_tokens(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_cancel_faculty_event_token(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hungry_audit_faculty_event_token_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hz_notify_faculty_event() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_submit_faculty_event_quotation(uuid, uuid, jsonb, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_review_faculty_event_request(uuid, uuid, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_review_faculty_event_quotation(uuid, uuid, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_issue_faculty_event_token(uuid, text, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_distribute_faculty_event_tokens(uuid, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.hungry_cancel_faculty_event_token(uuid, uuid) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Result: every line should say READY. It shows no secrets.
SELECT 'Event category, time, budget and special dishes' AS part, CASE WHEN count(*) = 4 THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'faculty_events' AND column_name IN ('category', 'event_time', 'faculty_budget', 'custom_food_request')
UNION ALL
SELECT 'Automatic 7-digit access code', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_faculty_event_code') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Published as soon as faculty confirm', CASE WHEN prosrc LIKE '%THEN ''published'' ELSE ''changes_requested''%' THEN 'READY' ELSE 'MISSING: run this file again' END FROM pg_proc WHERE proname = 'hungry_review_faculty_event_quotation'
UNION ALL
SELECT 'Token sharing for organizers', CASE WHEN count(*) = 2 THEN 'READY' ELSE 'MISSING: run this file again' END FROM pg_proc WHERE proname IN ('hungry_distribute_faculty_event_tokens', 'hungry_cancel_faculty_event_token');

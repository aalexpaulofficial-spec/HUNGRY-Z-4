-- HUNGRY Z 0064: launch improvements. Run this BEFORE the new version goes live (after 0063).
--
-- 1. A paid order that is cancelled because nobody tapped Ready opens its own full refund request. An admin still decides.
--    Until then its money is held out of the canteen's settlement. Rejecting needs a written reason.
-- 2. A counter payment that was received but not confirmed in time can be saved for 30 more minutes, once.
-- 3. Cancellations are also emailed to the customer, once.
-- 4. Orders from several counters: every counter sees its own dishes. The canteen chooses one common collection counter,
--    or collection at each counter. One cart, one payment, one pickup code. The order completes when everything is collected.
-- 5. Five wrong event codes pause that person for 15 minutes. All members of a canteen hear about a new event.
-- Changes no saved payment. Opens the missing refund request of orders that were already cancelled this way.
-- Deletes no data. Safe to run again. Contains no secrets. The two-step admin login is in file 0065, for later.
BEGIN;

-- Changes one exact piece of an existing function, once. Stops without changing anything when that piece is not there.
CREATE OR REPLACE FUNCTION pg_temp.hz_patch(p_fn text, p_done text, p_old text, p_new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE f text := pg_get_functiondef(('public.' || p_fn)::regprocedure);
BEGIN
  IF position(p_done IN f) > 0 THEN RETURN; END IF;
  IF position(p_old IN f) = 0 THEN RAISE EXCEPTION 'A part of % was not found. Nothing was changed. Run the files up to 0063 first, or send this to HUNGRY Z support.', p_fn; END IF;
  EXECUTE replace(f, p_old, p_new);
END $$;

-- ---------------------------------------------------------------- 4. Several counters
ALTER TABLE public.canteens ADD COLUMN IF NOT EXISTS collection_mode text NOT NULL DEFAULT 'common';
ALTER TABLE public.canteens DROP CONSTRAINT IF EXISTS canteens_collection_mode_check;
ALTER TABLE public.canteens ADD CONSTRAINT canteens_collection_mode_check CHECK (collection_mode IN ('common', 'individual'));
-- Only on orders with dishes from more than one counter: one entry for each counter, with its dishes and how far it is.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS counter_parts jsonb;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS collection_mode text;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_counter_parts_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_counter_parts_check
  CHECK ((counter_parts IS NULL AND collection_mode IS NULL) OR (jsonb_typeof(counter_parts) = 'array' AND collection_mode IN ('common', 'individual')));
-- Each counter that hands food over is recorded.
ALTER TABLE public.canteen_order_collections DROP CONSTRAINT IF EXISTS canteen_order_collections_pkey;
ALTER TABLE public.canteen_order_collections ADD CONSTRAINT canteen_order_collections_pkey PRIMARY KEY (order_id, counter);

-- The counter with the most items is the order's counter: it takes the payment, and in common mode hands everything over.
CREATE OR REPLACE FUNCTION public.hz_route_order_counter()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_parts jsonb;
BEGIN
  NEW.counter_parts := NULL; NEW.collection_mode := NULL;
  IF jsonb_typeof(NEW.lines) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
  SELECT jsonb_agg(jsonb_build_object('counter', t.counter, 'items', t.items, 'ready_at', NULL, 'ready_by', NULL, 'collected_at', NULL) ORDER BY t.qty DESC, t.k) INTO v_parts
    FROM (SELECT public.hz_counter_key(m.counter) AS k, coalesce(nullif(btrim(min(m.counter)), ''), 'Counter 1') AS counter, jsonb_agg(DISTINCT m.id) AS items,
                 sum(CASE WHEN l.value ->> 'qty' ~ '^[0-9]{1,4}$' THEN (l.value ->> 'qty')::integer ELSE 1 END) AS qty
            FROM jsonb_array_elements(NEW.lines) l
            JOIN public.menu_items m ON m.id::text = l.value ->> 'id' AND m.canteen_id = NEW.canteen_id
           GROUP BY 1) t;
  IF v_parts IS NULL THEN RETURN NEW; END IF;
  NEW.counter := v_parts -> 0 ->> 'counter';
  IF jsonb_array_length(v_parts) > 1 THEN
    NEW.counter_parts := v_parts;
    NEW.collection_mode := coalesce((SELECT c.collection_mode FROM public.canteens c WHERE c.id = NEW.canteen_id), 'common');
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.hz_order_has_counter(o public.orders, p_counter text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT public.hz_counter_key(o.counter) = public.hz_counter_key(p_counter)
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(o.counter_parts, '[]'::jsonb)) p WHERE public.hz_counter_key(p.value ->> 'counter') = public.hz_counter_key(p_counter))
$$;

-- Where the customer has to go now. Counters that already gave their food are left out.
CREATE OR REPLACE FUNCTION public.hz_collect_at(o public.orders)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(CASE WHEN o.collection_mode = 'individual' THEN
    (SELECT string_agg(p.value ->> 'counter', ' and ' ORDER BY p.ordinality) FROM jsonb_array_elements(o.counter_parts) WITH ORDINALITY p WHERE p.value ->> 'collected_at' IS NULL) END,
    nullif(o.counter, ''), 'the counter')
$$;

-- Saves something about some counters of an order. p_keys NULL means all of them.
CREATE OR REPLACE FUNCTION public.hz_mark_parts(p_parts jsonb, p_keys text[], p_change jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_agg(CASE WHEN p_keys IS NULL OR public.hz_counter_key(p.value ->> 'counter') = ANY (p_keys) THEN p.value || p_change ELSE p.value END ORDER BY p.ordinality)
    FROM jsonb_array_elements(p_parts) WITH ORDINALITY p
$$;
CREATE OR REPLACE FUNCTION public.hz_parts_open(p_parts jsonb, p_field text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(array_agg(public.hz_counter_key(p.value ->> 'counter')), '{}') FROM jsonb_array_elements(coalesce(p_parts, '[]'::jsonb)) p WHERE p.value ->> p_field IS NULL
$$;

-- Staff work on an order when it has dishes of their counter.
SELECT pg_temp.hz_patch('hz_staff_order(uuid,text,uuid)', 'hz_order_has_counter', $a$public.hz_counter_key(o.counter) <> public.hz_counter_key(v.counter)$a$, $b$NOT public.hz_order_has_counter(o, v.counter)$b$);
SELECT pg_temp.hz_patch('hz_tell_staff(uuid,text,text,text,text)', 'hz_order_has_counter', $a$public.hz_counter_key(s.counter) = public.hz_counter_key(o.counter)$a$, $b$public.hz_order_has_counter(o, s.counter)$b$);
SELECT pg_temp.hz_patch('hungry_staff_confirm_payment(uuid,text,uuid,text)', 'hz_counter_key', $a$RAISE EXCEPTION 'STAFF:payments_not_allowed'; END IF;$a$,
  $b$RAISE EXCEPTION 'STAFF:payments_not_allowed'; END IF;
  -- One counter takes the money, so it is never taken twice.
  IF public.hz_counter_key((r.o).counter) <> public.hz_counter_key((r.v).counter) THEN RAISE EXCEPTION 'STAFF:not_your_counter'; END IF;$b$);
SELECT pg_temp.hz_patch('hz_notify_order_change()', 'hz_collect_at', $a$coalesce(nullif(NEW.counter, ''), 'the counter'), coalesce(v_canteen, 'your canteen')$a$, $b$public.hz_collect_at(NEW), coalesce(v_canteen, 'your canteen')$b$);
SELECT pg_temp.hz_patch('hungry_send_pickup_reminders()', 'hz_collect_at', $a$coalesce(nullif(o.counter, ''), 'the counter') AS counter$a$, $b$public.hz_collect_at(o) AS counter$b$);
SELECT pg_temp.hz_patch('hungry_close_late_orders()', 'hz_collect_at', $a$coalesce(nullif(o.counter, ''), 'the counter') AS counter$a$, $b$public.hz_collect_at(o) AS counter$b$);

-- The owner's Ready is for the whole order.
CREATE OR REPLACE FUNCTION public.hungry_mark_order_ready(p_order uuid, p_owner uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.status = 'ready' THEN RETURN false; END IF;
  IF o.status NOT IN ('placed', 'preparing') OR o.payment_status <> 'paid' THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  UPDATE public.orders SET status = 'ready', ready_by = p_owner,
    counter_parts = CASE WHEN o.counter_parts IS NOT NULL THEN public.hz_mark_parts(o.counter_parts, public.hz_parts_open(o.counter_parts, 'ready_at'), jsonb_build_object('ready_at', now(), 'ready_by', p_owner)) END WHERE id = o.id;
  RETURN true;
END $$;

-- True only when the whole order became ready now. A counter that finishes its own dishes first is only saved.
CREATE OR REPLACE FUNCTION public.hungry_staff_mark_ready(p_user uuid, p_session text, p_order uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_parts jsonb; v_key text; v_all boolean := true;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF (r.o).status = 'ready' THEN RETURN false; END IF;
  IF (r.o).status NOT IN ('placed', 'preparing') OR (r.o).payment_status <> 'paid' THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  v_parts := (r.o).counter_parts; v_key := public.hz_counter_key((r.v).counter);
  IF v_parts IS NOT NULL THEN
    IF v_key = ANY (public.hz_parts_open(v_parts, 'ready_at')) THEN v_parts := public.hz_mark_parts(v_parts, ARRAY[v_key], jsonb_build_object('ready_at', now(), 'ready_by', p_user)); END IF;
    -- Common: the collection counter says when it has everything. Individual: the last counter makes the order ready.
    v_all := CASE WHEN (r.o).collection_mode = 'common' THEN v_key = public.hz_counter_key((r.o).counter) ELSE cardinality(public.hz_parts_open(v_parts, 'ready_at')) = 0 END;
  END IF;
  IF v_all THEN UPDATE public.orders SET counter_parts = v_parts, status = 'ready', ready_by = p_user WHERE id = p_order;
  ELSIF v_parts IS NOT DISTINCT FROM (r.o).counter_parts THEN RETURN false;
  ELSE UPDATE public.orders SET counter_parts = v_parts WHERE id = p_order;
  END IF;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES ((r.v).canteen_id, (r.v).id, 'order_ready', (r.o).order_number);
  RETURN v_all;
END $$;

CREATE OR REPLACE FUNCTION public.hz_undo_ready(p_order uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; v_keys text[];
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order;
  IF o.counter_parts IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(o.counter_parts) p WHERE p.value ->> 'collected_at' IS NOT NULL) THEN RAISE EXCEPTION 'HUNGRY:undo_too_late STAFF:undo_too_late'; END IF;
    -- Only what the same person said. Other counters keep their own answer.
    SELECT array_agg(public.hz_counter_key(p.value ->> 'counter')) INTO v_keys FROM jsonb_array_elements(o.counter_parts) p WHERE p.value ->> 'ready_by' = o.ready_by::text;
  END IF;
  UPDATE public.orders SET status = 'preparing', ready_at = NULL, ready_by = NULL, collect_by = NULL,
    counter_parts = CASE WHEN o.counter_parts IS NOT NULL THEN public.hz_mark_parts(o.counter_parts, coalesce(v_keys, '{}'), '{"ready_at": null, "ready_by": null}') END WHERE id = o.id;
  -- The next Ready must be able to tell the customer again.
  DELETE FROM public.notifications WHERE dedupe_key IN ('order:' || o.id || ':status:ready', 'order:' || o.id || ':pickup-reminder', 'order:' || o.id || ':collect-late');
  PERFORM public.hz_create_notification(o.user_id, 'order_preparing', 'Sorry, your food is not ready yet',
    format('The canteen tapped Ready for order %s by mistake. We will tell you when it is really ready.', o.order_number),
    '/app?orderId=' || o.id, 'order:' || o.id || ':not-ready:' || extract(epoch FROM clock_timestamp())::text);
END $$;

-- A counter's own Done can also be taken back for a moment. The customer was not told anything yet.
SELECT pg_temp.hz_patch('hungry_staff_undo_ready(uuid,text,uuid)', 'hz_mark_parts', $a$IF (r.o).status IN ('placed', 'preparing') THEN RETURN false; END IF;$a$,
  $b$IF (r.o).status IN ('placed', 'preparing') THEN
    UPDATE public.orders SET counter_parts = public.hz_mark_parts(counter_parts, ARRAY[public.hz_counter_key((r.v).counter)], '{"ready_at": null, "ready_by": null}')
     WHERE id = p_order AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(counter_parts, '[]'::jsonb)) p WHERE public.hz_counter_key(p.value ->> 'counter') = public.hz_counter_key((r.v).counter)
       AND p.value ->> 'ready_by' = p_user::text AND (p.value ->> 'ready_at')::timestamptz > now() - interval '1 minute');
    RETURN FOUND;
  END IF;$b$);

-- Hands food over at the worker's counter. The order completes when every counter has given its dishes.
CREATE OR REPLACE FUNCTION public.hungry_staff_collect_order(p_user uuid, p_session text, p_order uuid, p_pickup_code text, p_payment_taken boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; o public.orders%ROWTYPE; v_parts jsonb; v_key text; v_last boolean := true; v_counter text;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  o := r.o; v_parts := o.counter_parts; v_key := public.hz_counter_key((r.v).counter); v_counter := o.counter;
  IF o.collection_mode = 'common' AND v_key <> public.hz_counter_key(o.counter) THEN RAISE EXCEPTION 'STAFF:not_your_counter'; END IF;
  IF o.status = 'collected' OR (o.completion_workflow = 'printed' AND o.food_received_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'STAFF:already_collected'; END IF;
  IF o.status NOT IN ('placed', 'preparing', 'ready') THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF o.pickup_code IS DISTINCT FROM btrim(coalesce(p_pickup_code, '')) THEN RAISE EXCEPTION 'STAFF:wrong_code'; END IF;
  -- Counter payments are confirmed first, in their own step. p_payment_taken is no longer used.
  IF o.payment_status IN ('refund_pending', 'refunded') THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF o.payment_status <> 'paid' THEN RAISE EXCEPTION 'STAFF:payment_needed'; END IF;
  IF o.collection_mode = 'individual' THEN
    IF o.status <> 'ready' THEN RAISE EXCEPTION 'STAFF:not_ready'; END IF;
    IF NOT v_key = ANY (public.hz_parts_open(v_parts, 'collected_at')) THEN RAISE EXCEPTION 'STAFF:already_collected'; END IF;
    v_parts := public.hz_mark_parts(v_parts, ARRAY[v_key], jsonb_build_object('collected_at', now()));
    v_last := cardinality(public.hz_parts_open(v_parts, 'collected_at')) = 0;
    v_counter := (r.v).counter;
  END IF;
  UPDATE public.orders SET counter_parts = v_parts, status = CASE WHEN v_last THEN 'collected' ELSE status END,
    completion_workflow = CASE WHEN v_last THEN 'manual' ELSE completion_workflow END WHERE id = o.id;
  INSERT INTO public.canteen_order_collections (order_id, canteen_id, staff_id, staff_code, staff_name, counter, order_number, payment_taken)
    VALUES (o.id, o.canteen_id, (r.v).id, (r.v).staff_code, (r.v).full_name, v_counter, o.order_number, false);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES ((r.v).canteen_id, (r.v).id, 'order_collected', o.order_number);
END $$;

-- The owner hands over the dishes of one or more counters of an order that is collected at each counter.
CREATE OR REPLACE FUNCTION public.hungry_owner_hand_over(p_order uuid, p_owner uuid, p_pickup_code text, p_counters text[])
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; v_keys text[]; v_parts jsonb; v_last boolean;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.status = 'collected' THEN RETURN 'done'; END IF;
  IF o.payment_status <> 'paid' THEN RAISE EXCEPTION 'HUNGRY:payment_needed'; END IF;
  IF o.status <> 'ready' OR o.collection_mode IS DISTINCT FROM 'individual' THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  IF o.pickup_code = '' OR o.pickup_code IS DISTINCT FROM btrim(coalesce(p_pickup_code, '')) THEN RAISE EXCEPTION 'HUNGRY:wrong_code'; END IF;
  SELECT coalesce(array_agg(k), '{}') INTO v_keys FROM unnest(public.hz_parts_open(o.counter_parts, 'collected_at')) k WHERE k IN (SELECT public.hz_counter_key(c) FROM unnest(p_counters) c);
  IF cardinality(v_keys) = 0 THEN RAISE EXCEPTION 'HUNGRY:choose_counter'; END IF;
  v_parts := public.hz_mark_parts(o.counter_parts, v_keys, jsonb_build_object('collected_at', now()));
  v_last := cardinality(public.hz_parts_open(v_parts, 'collected_at')) = 0;
  UPDATE public.orders SET counter_parts = v_parts, status = CASE WHEN v_last THEN 'collected' ELSE status END,
    completion_workflow = CASE WHEN v_last THEN 'manual' ELSE completion_workflow END WHERE id = o.id;
  RETURN CASE WHEN v_last THEN 'collected' ELSE 'partly' END;
END $$;

-- An order that is collected at each counter can't complete while a counter still has food.
SELECT pg_temp.hz_patch('hz_guard_order_end()', 'hz_parts_open', $a$IF NEW.status = 'uncollected' AND OLD.status NOT IN$a$,
  $b$IF NEW.status = 'collected' AND OLD.status <> 'collected' AND NEW.collection_mode = 'individual' AND cardinality(public.hz_parts_open(NEW.counter_parts, 'collected_at')) > 0 THEN
    RAISE EXCEPTION 'HUNGRY:not_all_collected';
  END IF;
  IF NEW.status = 'uncollected' AND OLD.status NOT IN$b$);

DROP TRIGGER IF EXISTS hz_signal_staff_orders ON public.orders;
CREATE TRIGGER hz_signal_staff_orders AFTER INSERT OR UPDATE OF status, payment_status, prep_delay_minutes, counter, late_since, wait_until, counter_parts ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.hz_signal_staff_orders();

-- ---------------------------------------------------------------- 1. Refunds after a readiness timeout
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_source_check;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_source_check CHECK (source IN ('request', 'late_payment', 'duplicate_payment', 'razorpay', 'canteen_cancelled', 'ready_timeout'));
SELECT pg_temp.hz_patch('hungry_open_refund(uuid,uuid,text,text,text,text,boolean)', 'ready_timeout', $a$('request', 'canteen_cancelled')$a$, $b$('request', 'canteen_cancelled', 'ready_timeout')$b$);
-- An admin may reject it, for example when the food was handed over, but only with a real reason.
SELECT pg_temp.hz_patch('hz_guard_refund()', 'ready_timeout', $a$NEW.source <> 'request'$a$, $b$NEW.source NOT IN ('request', 'ready_timeout')$b$);
SELECT pg_temp.hz_patch('hz_guard_refund()', 'char_length', $a$coalesce(btrim(NEW.admin_note), '') = ''$a$, $b$char_length(coalesce(btrim(NEW.admin_note), '')) < 10$b$);
SELECT pg_temp.hz_patch('hz_activity_refund()', 'NEW.admin_note', $a$NEW.status IN ('processing', 'rejected')), ''),$a$, $b$NEW.status IN ('processing', 'rejected')), '') || CASE WHEN NEW.status = 'rejected' THEN coalesce(' · Reason: ' || NEW.admin_note, '') ELSE '' END,$b$);
-- The customer reads about it in the cancellation itself, so there is no second message.
SELECT pg_temp.hz_patch('hz_notify_refund_change()', 'ready_timeout', $a$  v_title := CASE NEW.status$a$, $b$  IF NEW.source = 'ready_timeout' AND NEW.status = 'requested' THEN RETURN NEW; END IF;
  v_title := CASE NEW.status$b$);

CREATE OR REPLACE FUNCTION public.hz_open_timeout_refund(p_order uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_refund uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = p_order AND payment_status = 'paid' AND total > 0)
     OR EXISTS (SELECT 1 FROM public.refunds WHERE order_id = p_order AND status <> 'rejected') THEN RETURN NULL; END IF;
  v_refund := public.hungry_open_refund(p_order, NULL, 'ready_timeout', 'The canteen did not confirm that the food was ready within the 10-minute deadline.');
  -- This also emails the admins, once.
  UPDATE public.refunds SET from_app = true WHERE id = v_refund;
  RETURN v_refund;
EXCEPTION WHEN OTHERS THEN
  -- The order still ends. Its money stays held, and the request is tried again every 5 minutes.
  PERFORM public.hz_log_activity('refunds', 'attention', 'A refund request could not be opened', format('Order %s: %s', (SELECT order_number FROM public.orders WHERE id = p_order), left(SQLERRM, 200)), 'timeout-refund-failed:' || p_order);
  RETURN NULL;
END $$;

SELECT pg_temp.hz_patch('hungry_mark_due_orders_ready()', 'hz_open_timeout_refund', $a$IF NOT public.hungry_release_order(r.id) THEN$a$, $b$PERFORM public.hz_open_timeout_refund(r.id);
        IF NOT public.hungry_release_order(r.id) THEN$b$);
SELECT pg_temp.hz_patch('hungry_mark_due_orders_ready()', 'You don''''t need to do anything', $a$' Open the order to see your refund.'$a$, $b$format(' A full refund request of ₹%s is open. You don''t need to do anything.', r.total)$b$);
SELECT pg_temp.hz_patch('hungry_mark_due_orders_ready()', 'Our team will check your refund', $a$' Open the order to request a full refund.'$a$, $b$' Our team will check your refund.'$b$);
SELECT pg_temp.hz_patch('hungry_mark_due_orders_ready()', 'full refund request is opened for you', $a$it is cancelled automatically and you can request a full refund.$a$, $b$it is cancelled automatically and a full refund request is opened for you.$b$);
SELECT pg_temp.hz_patch('hungry_mark_due_orders_ready()', 'The refund is waiting for your decision', $a$The customer can request a refund.$a$, $b$The refund is waiting for your decision.$b$);

-- Also finds cancelled orders whose request is missing, including those from before this file.
SELECT pg_temp.hz_patch('hungry_request_forgotten_refunds()', 'hz_open_timeout_refund', $a$  RETURN n;$a$, $b$  FOR r IN SELECT o.id, o.user_id, o.order_number, o.total FROM public.orders o
            WHERE o.status = 'cancelled' AND o.cancel_reason = 'ready_timeout' AND o.payment_status = 'paid' AND o.total > 0
              AND NOT EXISTS (SELECT 1 FROM public.refunds x WHERE x.order_id = o.id)
            FOR UPDATE OF o SKIP LOCKED LOOP
    v_refund := public.hz_open_timeout_refund(r.id);
    IF v_refund IS NOT NULL THEN
      PERFORM public.hz_create_notification(r.user_id, 'refund_update', 'Refund under review',
        format('We opened a full refund request of ₹%s for order %s, which was cancelled because the food was not ready in time. You don''t need to do anything.', r.total, r.order_number),
        '/app?orderId=' || r.id, 'refund:' || v_refund || ':requested');
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;$b$);

-- Money of a cancelled order is never due to the canteen before its refund is decided.
SELECT pg_temp.hz_patch('hungry_business_report(timestamptz,timestamptz)', 'without a refund request yet', $a$x.status IN ('requested', 'processing', 'failed')), 0)::bigint * 100 AS held,$a$,
  $b$x.status IN ('requested', 'processing', 'failed')), 0)::bigint * 100
        -- and a cancelled paid order without a refund request yet
        + coalesce((SELECT sum(o.total) FROM public.orders o WHERE o.canteen_id = k.id AND o.payment_method = 'razorpay' AND o.status = 'cancelled' AND o.payment_status = 'paid'
            AND NOT EXISTS (SELECT 1 FROM public.refunds r WHERE r.order_id = o.id)), 0)::bigint * 100 AS held,$b$);

-- ---------------------------------------------------------------- 2. A counter payment that was not confirmed in time
-- p_refund false: the order goes on, if the food can still be made. True: the food can't be made, so the payment is recorded
-- together with a refund request that is followed until the canteen has given the money back.
CREATE OR REPLACE FUNCTION public.hungry_recover_counter_order(p_order uuid, p_owner uuid, p_actor uuid, p_pickup_code text, p_refund boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; r record;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.payment_method <> 'counter' THEN RAISE EXCEPTION 'HUNGRY:not_counter_order'; END IF;
  -- A second tap, or another person, a moment later.
  IF o.payment_status IN ('paid', 'refund_pending', 'refunded') THEN RETURN 'already_paid'; END IF;
  IF o.status <> 'cancelled' OR o.cancel_reason IS DISTINCT FROM 'payment_timeout' THEN RAISE EXCEPTION 'HUNGRY:not_recoverable'; END IF;
  IF now() > coalesce(o.payment_due_at, o.created_at + interval '10 minutes') + interval '30 minutes' THEN RAISE EXCEPTION 'HUNGRY:recovery_over'; END IF;

  IF p_refund THEN
    UPDATE public.orders SET payment_status = 'paid', paid_at = now(), payment_confirmed_by = p_actor WHERE id = o.id;
    PERFORM public.hungry_open_refund(o.id, NULL, 'canteen_cancelled', 'The canteen received this counter payment after the order was cancelled and could not make the food.');
    PERFORM public.hz_log_activity('payments', 'attention', 'Counter payment to give back', format('%s · ₹%s. The canteen received the money late and could not make the food. The refund is waiting for approval.', o.order_number, o.total), 'counter-late-refund:' || o.id);
    RETURN 'refund';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.is_active AND c.visibility IN ('public', 'private')) OR public.hungry_order_past_closing(o.id) THEN RETURN 'closed'; END IF;
  -- The customer may have ordered again. That order is the one to confirm.
  IF EXISTS (SELECT 1 FROM public.orders n WHERE n.user_id = o.user_id AND n.canteen_id = o.canteen_id AND n.id <> o.id AND n.created_at > o.created_at AND n.status <> 'cancelled') THEN RETURN 'ordered_again'; END IF;
  FOR r IN SELECT (l->>'id')::uuid AS id, sum((l->>'qty')::integer)::integer AS qty FROM jsonb_array_elements(o.lines) l GROUP BY 1 ORDER BY 1 LOOP
    PERFORM 1 FROM public.menu_items m WHERE m.id = r.id AND m.available AND (m.stock IS NULL OR m.stock >= r.qty) FOR UPDATE;
    IF NOT FOUND THEN RETURN 'sold_out'; END IF;
  END LOOP;
  FOR r IN SELECT (l->>'id')::uuid AS id, (l->>'qty')::integer AS qty FROM jsonb_array_elements(o.lines) l LOOP
    UPDATE public.menu_items SET stock = stock - r.qty WHERE id = r.id AND stock IS NOT NULL;
  END LOOP;
  IF coalesce(p_pickup_code, '') !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'HUNGRY:invalid_pickup_code'; END IF;
  UPDATE public.coupon_redemptions SET status = 'used' WHERE order_id = o.id AND status = 'released';
  -- Starting the order starts a fresh countdown, tells the customer and shows it to the staff.
  UPDATE public.orders SET status = 'placed', payment_status = 'paid', paid_at = now(), payment_confirmed_by = p_actor, cancel_reason = NULL,
    pickup_code = CASE WHEN pickup_code = '' THEN p_pickup_code ELSE pickup_code END WHERE id = o.id;
  PERFORM public.hz_log_activity('payments', 'info', 'Counter payment recovered',
    format('%s · ₹%s · %s', o.order_number, o.total, (SELECT name FROM public.canteens WHERE id = o.canteen_id)), 'counter-recovered:' || o.id);
  RETURN 'paid';
END $$;

CREATE OR REPLACE FUNCTION public.hungry_staff_recover_order(p_user uuid, p_session text, p_order uuid, p_pickup_code text, p_refund boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_result text;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF NOT (r.v).can_take_payments THEN RAISE EXCEPTION 'STAFF:payments_not_allowed'; END IF;
  IF public.hz_counter_key((r.o).counter) <> public.hz_counter_key((r.v).counter) THEN RAISE EXCEPTION 'STAFF:not_your_counter'; END IF;
  v_result := public.hungry_recover_counter_order(p_order, (SELECT owner_user_id FROM public.canteens WHERE id = (r.o).canteen_id), p_user, p_pickup_code, p_refund);
  IF v_result IN ('paid', 'refund') THEN
    INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES ((r.v).canteen_id, (r.v).id, 'payment_confirmed', format('%s · ₹%s', (r.o).order_number, (r.o).total));
  END IF;
  RETURN v_result;
END $$;
SELECT pg_temp.hz_patch('hz_notify_expired_payment_order()', 'within 30 minutes', $a$because it was not paid at the counter in time. Nothing was charged.$a$, $b$because its payment was not confirmed at the counter in time. If you already paid, show this order at the counter within 30 minutes.$b$);

-- ---------------------------------------------------------------- 3. Cancellation emails
ALTER TABLE public.admin_mail_queue DROP CONSTRAINT IF EXISTS admin_mail_queue_kind_check;
ALTER TABLE public.admin_mail_queue ADD CONSTRAINT admin_mail_queue_kind_check CHECK (kind IN ('support', 'refund', 'order_cancelled', 'order_cancelled_paid'));
-- Not for an order the customer cancelled, or an online checkout that was never paid. "Can't make this" has its own refund email.
CREATE OR REPLACE FUNCTION public.hz_queue_cancel_mail()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' AND (NEW.cancel_reason IN ('ready_timeout', 'canteen') OR (NEW.cancel_reason = 'payment_timeout' AND NEW.payment_method = 'counter')) THEN
    BEGIN
      INSERT INTO public.admin_mail_queue (kind, ref_id, next_try_at) VALUES (CASE WHEN NEW.payment_status = 'paid' THEN 'order_cancelled_paid' ELSE 'order_cancelled' END, NEW.id, now()) ON CONFLICT (kind, ref_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Cancellation email was not queued: %', SQLERRM; -- An email never stops an order change.
    END;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS hz_queue_cancel_mail ON public.orders;
CREATE TRIGGER hz_queue_cancel_mail AFTER UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.hz_queue_cancel_mail();
SELECT pg_temp.hz_patch('hungry_claim_admin_mail(text,uuid)', 'LIMIT 12', 'LIMIT 4 FOR', 'LIMIT 12 FOR');

-- ---------------------------------------------------------------- 5. Events
CREATE TABLE IF NOT EXISTS public.event_code_tries (user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, tries integer NOT NULL DEFAULT 0, last_try timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.event_code_tries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_code_tries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.event_code_tries TO service_role;
CREATE OR REPLACE FUNCTION public.hungry_check_event_code(p_user uuid, p_event uuid, p_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t public.event_code_tries%ROWTYPE;
BEGIN
  INSERT INTO public.event_code_tries (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO t FROM public.event_code_tries WHERE user_id = p_user FOR UPDATE;
  IF t.last_try <= now() - interval '15 minutes' THEN t.tries := 0; END IF;
  IF t.tries >= 5 THEN RETURN 'locked'; END IF;
  IF EXISTS (SELECT 1 FROM public.faculty_events WHERE id = p_event AND event_code = p_code AND status = 'published' AND archived_at IS NULL) THEN
    UPDATE public.event_code_tries SET tries = 0 WHERE user_id = p_user;
    RETURN 'ok';
  END IF;
  UPDATE public.event_code_tries SET tries = t.tries + 1, last_try = now() WHERE user_id = p_user;
  IF t.tries + 1 < 5 THEN RETURN 'wrong'; END IF;
  PERFORM public.hz_log_activity('system', 'attention', 'Someone tried several wrong event codes', format('Event: %s. The account is paused for 15 minutes.', coalesce((SELECT name FROM public.faculty_events WHERE id = p_event), 'unknown')), 'event-code-guess:' || p_event || ':' || current_date);
  RETURN 'locked';
END $$;

CREATE OR REPLACE FUNCTION public.hz_notify_event_participants()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status <> 'published' OR NEW.archived_at IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN RETURN NEW; END IF;
  -- The organiser has their own message.
  PERFORM public.hz_create_notification(p.id, 'faculty_event_published', 'New event at your canteen',
      format('%s is open. Enter its access code to get your food token.', NEW.name), '/app?eventId=' || NEW.id, 'faculty-event:' || NEW.id || ':published:' || p.id)
    FROM public.profiles p WHERE p.current_canteen_id = NEW.canteen_id AND p.role IN ('student', 'faculty', 'guest') AND p.id IS DISTINCT FROM NEW.faculty_user_id;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------- Only the server can call these
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hz_route_order_counter()', 'hz_order_has_counter(orders,text)', 'hz_collect_at(orders)', 'hz_mark_parts(jsonb,text[],jsonb)', 'hz_parts_open(jsonb,text)', 'hungry_mark_order_ready(uuid,uuid)',
    'hungry_staff_mark_ready(uuid,text,uuid)', 'hz_undo_ready(uuid)', 'hungry_staff_collect_order(uuid,text,uuid,text,boolean)', 'hungry_owner_hand_over(uuid,uuid,text,text[])', 'hz_open_timeout_refund(uuid)',
    'hungry_recover_counter_order(uuid,uuid,uuid,text,boolean)', 'hungry_staff_recover_order(uuid,text,uuid,text,boolean)', 'hz_queue_cancel_mail()', 'hungry_check_event_code(uuid,uuid,text)', 'hz_notify_event_participants()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- The missing refund requests of orders that were already cancelled this way
SELECT public.hungry_request_forgotten_refunds();

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
WITH f AS (SELECT proname, prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
SELECT 'Automatic refund requests' AS part, CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'hungry_mark_due_orders_ready' AND prosrc LIKE '%hz_open_timeout_refund%')
  AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.status = 'cancelled' AND o.cancel_reason = 'ready_timeout' AND o.payment_status = 'paid' AND o.total > 0 AND NOT EXISTS (SELECT 1 FROM public.refunds r WHERE r.order_id = o.id)) THEN 'READY' ELSE 'CHECK: send this to HUNGRY Z support' END AS result
UNION ALL SELECT 'Money of cancelled orders is held', CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'hungry_business_report' AND prosrc LIKE '%without a refund request yet%') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL SELECT 'Counter payment recovery', CASE WHEN (SELECT count(*) FROM f WHERE proname IN ('hungry_recover_counter_order', 'hungry_staff_recover_order')) = 2 THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL SELECT 'Cancellation emails', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_queue_cancel_mail' AND tgenabled <> 'D') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL SELECT 'Orders from several counters', CASE WHEN (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'orders' AND column_name = 'counter_parts') OR (table_name = 'canteens' AND column_name = 'collection_mode'))) = 2
  AND EXISTS (SELECT 1 FROM f WHERE proname = 'hungry_owner_hand_over') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL SELECT 'Event codes and event notices', CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'hungry_check_event_code') AND EXISTS (SELECT 1 FROM f WHERE proname = 'hz_notify_event_participants' AND prosrc LIKE '%''faculty''%') THEN 'READY' ELSE 'MISSING: run this file again' END;

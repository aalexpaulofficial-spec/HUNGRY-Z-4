-- HUNGRY Z 0060: late collection, Undo Ready, forgotten orders, new-order notices for staff, faculty approval.
-- Run this BEFORE the new version goes live (after 0059).
--
-- 1. A paid order that is collected late is no longer closed after 10 minutes. It waits at the counter until the canteen closes.
-- 2. Ready can be undone for one minute by the person who tapped it (the owner can always do it in that minute).
-- 3. A paid order that nobody marked Ready gets a refund REQUEST when the canteen closes. No money moves and nothing is
--    cancelled until an admin decides.
-- 4. Signed-in staff of the counter hear about every new paid order.
-- 5. A faculty member is approved once by an admin before asking a canteen for an event. Faculty who already have events are approved.
-- Changes no payment or account. Deletes no order, event or refund. Safe to run again. Contains no secrets.
BEGIN;

-- 1a. Is the canteen's day over for an order from this time?
CREATE OR REPLACE FUNCTION public.hz_canteen_day_over(p_created timestamptz, p_timezone text, p_mode text, p_hours jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE v_local timestamp := now() AT TIME ZONE p_timezone; v_day jsonb;
BEGIN
  IF (p_created AT TIME ZONE p_timezone)::date < v_local::date THEN RETURN true; END IF;
  IF p_mode = 'open' THEN RETURN false; END IF;
  v_day := p_hours -> lower(to_char(v_local, 'Dy'));
  RETURN v_day IS NULL OR v_day = 'null'::jsonb OR to_char(v_local, 'HH24:MI') >= (v_day->>'close');
END $$;

-- 1b. The only thing that closes an uncollected order: the canteen has closed, and the food was ready for 30 minutes.
CREATE OR REPLACE FUNCTION public.hungry_end_uncollected_orders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status = 'ready' AND o.payment_status = 'paid' AND o.food_received_confirmed_at IS NULL
              AND coalesce(o.ready_at, o.created_at) <= now() - interval '30 minutes'
              AND public.hz_canteen_day_over(o.created_at, c.timezone, c.availability_mode, c.operating_hours)
            FOR UPDATE OF o SKIP LOCKED LOOP
    UPDATE public.orders SET status = 'uncollected' WHERE id = r.id AND status = 'ready';
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- 1c. After the 10 minutes the customer is told once more. The order stays open.
CREATE OR REPLACE FUNCTION public.hungry_close_late_orders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id, o.user_id, o.order_number, coalesce(nullif(o.counter, ''), 'the counter') AS counter, c.name AS canteen
             FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status = 'ready' AND o.payment_status = 'paid' AND o.food_received_confirmed_at IS NULL
              AND o.collect_by <= now() AND o.collect_by > now() - interval '2 hours'
              AND NOT EXISTS (SELECT 1 FROM public.notifications x WHERE x.dedupe_key = 'order:' || o.id || ':collect-late') LOOP
    IF public.hz_create_notification(r.user_id, 'order_reminder', 'Your order is still waiting',
         format('Please collect order %s from %s at %s before the canteen closes.', r.order_number, r.counter, r.canteen),
         '/app?orderId=' || r.id, 'order:' || r.id || ':collect-late') IS NOT NULL THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;

-- 1d. Sentences inside existing functions. It stops with nothing changed if a part is not found.
DO $$
DECLARE
  c text[]; f text;
  changes text[][] := ARRAY[
    ['hz_notify_order_change()', 'After that the order closes, without an automatic refund.', 'If you are late, it waits for you until the canteen closes.'],
    ['hz_notify_order_end()', $a$format(CASE WHEN NEW.collect_by IS NULL THEN 'Order %s was not collected before the canteen closed.' ELSE 'Order %s was closed because it was not collected within 10 minutes.' END, NEW.order_number)$a$,
      $b$format('Order %s was not collected before the canteen closed.', NEW.order_number)$b$],
    ['hungry_send_pickup_reminders()', 'Order %s closes in 5 minutes. Please collect it from %s at %s.', 'Order %s is ready. Please collect it in the next 5 minutes from %s at %s.']
  ];
BEGIN
  FOREACH c SLICE 1 IN ARRAY changes LOOP
    f := pg_get_functiondef(('public.' || c[1])::regprocedure);
    IF position(c[3] IN f) > 0 THEN CONTINUE; END IF;
    IF position(c[2] IN f) = 0 THEN RAISE EXCEPTION 'A part of % was not found. Nothing was changed. Run file 0058 first, or send this message to HUNGRY Z support: %', c[1], left(c[2], 60); END IF;
    EXECUTE replace(f, c[2], c[3]);
  END LOOP;
END $$;

-- 2. Undo Ready
-- Food that goes back from Ready keeps its first start and its added minutes.
CREATE OR REPLACE FUNCTION public.hz_stamp_order_preparing()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('placed', 'preparing') AND NEW.preparing_started_at IS NULL THEN NEW.preparing_started_at := now(); END IF;
  ELSIF NEW.status IN ('placed', 'preparing') AND OLD.status NOT IN ('placed', 'preparing', 'ready') THEN
    NEW.preparing_started_at := now();
    NEW.prep_delay_minutes := 0;
  ELSIF NEW.status IN ('placed', 'preparing') AND NEW.preparing_started_at IS NULL THEN
    NEW.preparing_started_at := now();
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE public.canteen_staff_activity DROP CONSTRAINT IF EXISTS canteen_staff_activity_action_check;
ALTER TABLE public.canteen_staff_activity ADD CONSTRAINT canteen_staff_activity_action_check
  CHECK (action IN ('created', 'details_changed', 'code_reset', 'code_changed', 'activated', 'deactivated', 'revoked', 'signed_in', 'signed_out', 'order_collected', 'event_token_collected',
                    'payments_on', 'payments_off', 'payment_confirmed', 'order_ready', 'order_not_ready'));

CREATE OR REPLACE FUNCTION public.hz_undo_ready(p_order uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order;
  UPDATE public.orders SET status = 'preparing', ready_at = NULL, ready_by = NULL, collect_by = NULL WHERE id = o.id;
  -- The next Ready must be able to tell the customer again.
  DELETE FROM public.notifications WHERE dedupe_key IN ('order:' || o.id || ':status:ready', 'order:' || o.id || ':pickup-reminder', 'order:' || o.id || ':collect-late');
  PERFORM public.hz_create_notification(o.user_id, 'order_preparing', 'Sorry, your food is not ready yet',
    format('The canteen tapped Ready for order %s by mistake. We will tell you when it is really ready.', o.order_number),
    '/app?orderId=' || o.id, 'order:' || o.id || ':not-ready:' || extract(epoch FROM clock_timestamp())::text);
END $$;

CREATE OR REPLACE FUNCTION public.hungry_undo_ready(p_order uuid, p_owner uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.status IN ('placed', 'preparing') THEN RETURN false; END IF;
  IF o.status <> 'ready' OR o.ready_by IS NULL OR o.ready_at < now() - interval '1 minute' THEN RAISE EXCEPTION 'HUNGRY:undo_too_late'; END IF;
  PERFORM public.hz_undo_ready(o.id);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_staff_undo_ready(p_user uuid, p_session text, p_order uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF (r.o).status IN ('placed', 'preparing') THEN RETURN false; END IF;
  IF (r.o).status <> 'ready' OR (r.o).ready_by IS DISTINCT FROM p_user OR (r.o).ready_at < now() - interval '1 minute' THEN RAISE EXCEPTION 'STAFF:undo_too_late'; END IF;
  PERFORM public.hz_undo_ready(p_order);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES ((r.v).canteen_id, (r.v).id, 'order_not_ready', (r.o).order_number);
  RETURN true;
END $$;

-- 3. Paid, never marked Ready, and the canteen has closed: an admin gets the refund request. One problem never stops the others.
CREATE OR REPLACE FUNCTION public.hungry_request_forgotten_refunds()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0; v_refund uuid;
BEGIN
  FOR r IN SELECT o.id, o.order_number, o.total FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status IN ('placed', 'preparing') AND o.payment_status = 'paid' AND o.total > 0 AND o.food_received_confirmed_at IS NULL
              AND o.created_at > now() - interval '3 days'
              AND o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes + 10) <= now()
              AND (o.wait_until IS NULL OR o.wait_until <= now())
              AND public.hz_canteen_day_over(o.created_at, c.timezone, c.availability_mode, c.operating_hours)
              AND NOT EXISTS (SELECT 1 FROM public.refunds x WHERE x.order_id = o.id)
            FOR UPDATE OF o SKIP LOCKED LOOP
    BEGIN
      v_refund := public.hungry_open_refund(r.id, NULL, 'request', 'Nobody marked this order ready before the canteen closed. HUNGRY Z opened this request for the customer.');
      UPDATE public.refunds SET from_app = true, requested_by = 'system' WHERE id = v_refund;
      UPDATE public.notifications SET title = 'We asked for your refund',
          body = format('Order %s was not marked ready before the canteen closed. We opened a refund request of ₹%s for you. If you already got your food, you don''t need to do anything.', r.order_number, r.total)
        WHERE dedupe_key = 'refund:' || v_refund || ':requested';
      PERFORM public.hz_log_activity('orders', 'attention', 'A paid order was never marked ready',
        format('%s · ₹%s. The canteen closed. Ask the canteen if the food was given, then decide the refund.', r.order_number, r.total), 'never-ready:' || r.id);
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.hz_log_activity('orders', 'attention', 'A refund request could not be opened',
        format('%s: %s', r.order_number, left(SQLERRM, 200)), 'never-ready-failed:' || r.id);
    END;
  END LOOP;
  RETURN n;
END $$;
SELECT cron.schedule('hungry-forgotten-orders', '*/5 * * * *', 'SELECT public.hungry_request_forgotten_refunds();');

-- 4. Signed-in workers of the order's counter
CREATE OR REPLACE FUNCTION public.hz_tell_staff(p_order uuid, p_type text, p_title text, p_body text, p_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; r record;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order;
  FOR r IN SELECT s.id, s.auth_user_id FROM public.canteen_staff s
            WHERE s.canteen_id = o.canteen_id AND s.status = 'active' AND NOT s.must_change_code AND s.auth_user_id IS NOT NULL
              AND public.hz_counter_key(s.counter) = public.hz_counter_key(o.counter)
              AND EXISTS (SELECT 1 FROM public.canteen_staff_sessions x WHERE x.staff_id = s.id AND x.expires_at > now()) LOOP
    PERFORM public.hz_create_notification(r.auth_user_id, p_type, p_title, p_body, '/canteen', 'order:' || o.id || ':' || p_key || ':staff:' || r.id);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.hz_tell_canteen(p_order uuid, p_type text, p_title text, p_body text, p_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.hz_create_notification(c.owner_user_id, p_type, p_title, p_body, '/canteen?orderId=' || o.id, 'order:' || o.id || ':' || p_key)
    FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id WHERE o.id = p_order AND c.owner_user_id IS NOT NULL;
  PERFORM public.hz_tell_staff(p_order, p_type, p_title, p_body, p_key);
END $$;

CREATE OR REPLACE FUNCTION public.hz_tell_staff_new_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'placed' AND NEW.payment_status = 'paid' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.payment_status IS DISTINCT FROM NEW.payment_status) THEN
    BEGIN
      PERFORM public.hz_tell_staff(NEW.id, 'new_online_order', 'New order',
        format('Order %s has been paid. Start preparing it. Customers expect it in %s minutes.', NEW.order_number, greatest(1, NEW.prep_minutes)), 'new-order');
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Staff were not told about an order: %', SQLERRM; -- A notice never stops a payment.
    END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_tell_staff_new_order ON public.orders;
CREATE TRIGGER hz_tell_staff_new_order AFTER INSERT OR UPDATE OF status, payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.hz_tell_staff_new_order();

-- 5. Faculty approval
DO $$
BEGIN
  IF to_regclass('public.faculty_approvals') IS NULL THEN
    CREATE TABLE public.faculty_approvals (
      user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'rejected')),
      requested_at timestamptz NOT NULL DEFAULT now(),
      decided_at timestamptz,
      decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
    );
    -- Only when the table is new: faculty who already plan events keep working.
    INSERT INTO public.faculty_approvals (user_id, status, decided_at)
      SELECT DISTINCT p.id, 'approved', now() FROM public.faculty_events e JOIN public.profiles p ON p.id = e.faculty_user_id AND p.role = 'faculty' WHERE e.organizer = 'faculty';
  END IF;
END $$;
ALTER TABLE public.faculty_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.faculty_approvals FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.faculty_approvals TO service_role;
GRANT SELECT ON public.faculty_approvals TO authenticated;
DROP POLICY IF EXISTS "Faculty read their own approval" ON public.faculty_approvals;
CREATE POLICY "Faculty read their own approval" ON public.faculty_approvals FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.hungry_ask_faculty_approval(p_user uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p public.profiles%ROWTYPE; v_status text; v_admin record;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id = p_user AND role = 'faculty';
  IF NOT FOUND THEN RAISE EXCEPTION 'EVENT:not_faculty'; END IF;
  INSERT INTO public.faculty_approvals (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  IF FOUND THEN
    FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
      PERFORM public.hz_create_notification(v_admin.user_id, 'support_message', 'Approve a faculty member',
        format('%s wants to plan events. Check this person, then approve.', p.full_name), '/admin?tab=events', 'faculty-approval:' || p_user || ':admin:' || v_admin.user_id);
    END LOOP;
    PERFORM public.hz_log_activity('events', 'attention', 'A faculty member is waiting for approval', p.full_name, 'faculty-approval:' || p_user);
  END IF;
  SELECT status INTO v_status FROM public.faculty_approvals WHERE user_id = p_user;
  RETURN v_status;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_decide_faculty(p_user uuid, p_admin uuid, p_approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_new text := CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
BEGIN
  IF NOT public.has_role(p_admin, 'admin') THEN RAISE EXCEPTION 'EVENT:not_admin'; END IF;
  UPDATE public.faculty_approvals SET status = v_new, decided_at = now(), decided_by = p_admin WHERE user_id = p_user AND status <> v_new;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.hz_create_notification(p_user, 'support_reply', CASE WHEN p_approve THEN 'You can plan events now' ELSE 'Faculty access was not approved' END,
    CASE WHEN p_approve THEN 'HUNGRY Z approved your faculty account. Open Faculty Events to send your first request.'
         ELSE 'We could not confirm your faculty account. Email official@flamesone.com if this is a mistake.' END,
    '/app', 'faculty-approval:' || p_user || ':' || v_new || ':' || extract(epoch FROM now())::bigint);
  PERFORM public.hz_log_activity('events', 'info', 'Faculty access ' || v_new, (SELECT full_name FROM public.profiles WHERE id = p_user), 'faculty-approval:' || p_user || ':' || v_new || ':' || extract(epoch FROM now())::bigint);
END $$;

CREATE OR REPLACE FUNCTION public.hungry_admin_faculty()
RETURNS TABLE(user_id uuid, full_name text, email text, registration_number text, canteen_name text, university_name text, status text, requested_at timestamptz, decided_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.user_id, p.full_name, p.email, p.registration_number, c.name, c.university_name, a.status, a.requested_at, a.decided_at
    FROM public.faculty_approvals a JOIN public.profiles p ON p.id = a.user_id LEFT JOIN public.canteens c ON c.id = p.current_canteen_id
   ORDER BY (a.status = 'waiting') DESC, a.requested_at DESC LIMIT 300
$$;

-- Numbers for the admin's first page: today in India.
CREATE OR REPLACE FUNCTION public.hungry_admin_today()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH day AS (SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata' AS start),
  o AS (SELECT x.* FROM public.orders x, day WHERE x.created_at >= day.start AND x.payment_status IN ('paid', 'refund_pending', 'refunded')),
  live AS (SELECT x.* FROM public.orders x WHERE x.payment_status = 'paid' AND x.status IN ('placed', 'preparing', 'ready') AND x.created_at > now() - interval '3 days')
  SELECT jsonb_build_object(
    'orders', (SELECT count(*) FROM o), 'money', (SELECT coalesce(sum(total), 0) FROM o WHERE payment_status = 'paid'),
    'collected', (SELECT count(*) FROM o WHERE status = 'collected'), 'uncollected', (SELECT count(*) FROM o WHERE status = 'uncollected'),
    'preparing', (SELECT count(*) FROM live WHERE status <> 'ready'), 'ready', (SELECT count(*) FROM live WHERE status = 'ready'),
    'late', (SELECT count(*) FROM live WHERE status <> 'ready' AND late_since IS NOT NULL),
    'faculty', (SELECT count(*) FROM public.faculty_approvals WHERE status = 'waiting'))
$$;

CREATE OR REPLACE FUNCTION public.hz_check_event_organizer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.organizer = 'canteen' THEN
    IF NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = NEW.canteen_id AND c.owner_user_id = NEW.faculty_user_id)
      THEN RAISE EXCEPTION 'EVENT:not_canteen_owner'; END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = NEW.faculty_user_id AND p.role = 'faculty' AND p.current_canteen_id = NEW.canteen_id
  ) THEN RAISE EXCEPTION 'EVENT:not_faculty';
  ELSIF NOT EXISTS (SELECT 1 FROM public.faculty_approvals a WHERE a.user_id = NEW.faculty_user_id AND a.status = 'approved')
    THEN RAISE EXCEPTION 'EVENT:faculty_not_approved'; END IF;
  RETURN NEW;
END $$;

-- 6. Only the server can call these
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hz_canteen_day_over(timestamptz,text,text,jsonb)', 'hungry_end_uncollected_orders()', 'hungry_close_late_orders()', 'hz_undo_ready(uuid)',
    'hungry_undo_ready(uuid,uuid)', 'hungry_staff_undo_ready(uuid,text,uuid)', 'hungry_request_forgotten_refunds()', 'hz_tell_staff(uuid,text,text,text,text)', 'hz_tell_canteen(uuid,text,text,text,text)',
    'hz_tell_staff_new_order()', 'hungry_ask_faculty_approval(uuid)', 'hungry_decide_faculty(uuid,uuid,boolean)', 'hungry_admin_faculty()', 'hungry_admin_today()', 'hz_check_event_organizer()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Late orders wait until the canteen closes' AS part, CASE WHEN prosrc LIKE '%collect-late%' AND prosrc NOT LIKE '%uncollected%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM pg_proc WHERE proname = 'hungry_close_late_orders' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'Undo Ready', CASE WHEN count(*) = 2 THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('hungry_undo_ready', 'hungry_staff_undo_ready')
UNION ALL
SELECT 'Refund request for forgotten orders', CASE WHEN EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-forgotten-orders') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Staff hear about new orders', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_tell_staff_new_order') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Faculty approval', CASE WHEN to_regclass('public.faculty_approvals') IS NOT NULL THEN 'READY' ELSE 'MISSING: run this file again' END;

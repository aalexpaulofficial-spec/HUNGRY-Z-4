-- HUNGRY Z 0057: simpler and safer ordering. Run this BEFORE the new version goes live (after 0056).
--
-- 1. Pay with UPI: 5 minutes to pay instead of 60 seconds.
-- 2. Pay at Counter: the order is held for 30 minutes (or until closing time). The owner can let chosen staff confirm payments.
-- 3. "Ready" comes from the kitchen. The time is only an estimate. If nobody taps Ready, the owner is reminded, and
--    15 minutes after the estimate the customer is told that the order should be ready.
-- 4. "Can't make this": ends a paid order, marks the finished dishes sold out and asks an admin to approve the refund.
-- 5. Staff no longer receive pickup codes. 5 wrong codes lock an order's hand-over for 15 minutes.
-- 6. The first 3 orders of every customer need no subscription.
-- 7. An admin who set up an authenticator app needs its code. A password alone no longer opens admin data.
-- Changes no saved order, payment, refund or account. Deletes nothing. Safe to run again. Contains no secrets.
BEGIN;

-- 0. New details
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ready_by uuid;
COMMENT ON COLUMN public.orders.ready_by IS 'Who tapped Ready. Empty when the estimated time was long over and nobody did.';
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_cancel_reason_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_cancel_reason_check CHECK (cancel_reason IN ('payment_timeout', 'customer', 'canteen', 'sold_out'));
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_source_check;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_source_check CHECK (source IN ('request', 'late_payment', 'duplicate_payment', 'razorpay', 'canteen_cancelled'));
ALTER TABLE public.canteen_staff ADD COLUMN IF NOT EXISTS can_take_payments boolean NOT NULL DEFAULT false;
ALTER TABLE public.business_settings ADD COLUMN IF NOT EXISTS free_orders integer NOT NULL DEFAULT 3;
ALTER TABLE public.business_settings DROP CONSTRAINT IF EXISTS business_settings_free_orders_check;
ALTER TABLE public.business_settings ADD CONSTRAINT business_settings_free_orders_check CHECK (free_orders BETWEEN 0 AND 20);
ALTER TABLE public.canteen_staff_activity DROP CONSTRAINT IF EXISTS canteen_staff_activity_action_check;
ALTER TABLE public.canteen_staff_activity ADD CONSTRAINT canteen_staff_activity_action_check
  CHECK (action IN ('created', 'details_changed', 'code_reset', 'code_changed', 'activated', 'deactivated', 'revoked', 'signed_in', 'signed_out', 'order_collected', 'event_token_collected',
                    'payments_on', 'payments_off', 'payment_confirmed', 'order_ready'));

-- 1. Pay with UPI: 5 minutes. The server still asks Razorpay before anything is cancelled.
CREATE OR REPLACE FUNCTION public.hungry_unpaid_orders_due()
RETURNS TABLE (order_id uuid, placed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT o.id, o.created_at
    FROM public.orders o LEFT JOIN public.order_payment_expiry e ON e.order_id = o.id
   WHERE o.status = 'pending_payment' AND o.payment_method = 'razorpay' AND o.payment_status IN ('pending', 'failed')
     AND o.created_at <= now() - interval '295 seconds'
     AND (e.checked_at IS NULL OR e.checked_at <= now() - interval '10 seconds')
  UNION ALL
  SELECT o.id, o.created_at
    FROM public.order_payment_expiry e JOIN public.orders o ON o.id = e.order_id
   WHERE e.cancelled_at > now() - interval '20 minutes' AND e.checked_at <= now() - interval '2 minutes'
     AND o.status = 'cancelled' AND o.payment_status IN ('pending', 'failed') AND o.razorpay_order_id IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION public.hungry_claim_unpaid_orders(p_limit integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_result jsonb;
BEGIN
  WITH due AS (
    SELECT d.order_id, d.placed_at FROM public.hungry_unpaid_orders_due() d
     ORDER BY d.placed_at DESC LIMIT greatest(1, least(coalesce(p_limit, 25), 100))
  ), claimed AS (
    INSERT INTO public.order_payment_expiry AS e (order_id, checked_at)
    SELECT due.order_id, now() FROM due
    ON CONFLICT (order_id) DO UPDATE SET checked_at = now() WHERE e.checked_at <= now() - interval '10 seconds'
    RETURNING e.order_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', due.order_id,
           'wait_ms', greatest(0, ceil(extract(epoch FROM (due.placed_at + interval '300 seconds' - now())) * 1000))::integer
         )), '[]'::jsonb)
    INTO v_result FROM due JOIN claimed ON claimed.order_id = due.order_id;
  RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_cancel_unpaid_order(p_order uuid, p_expired boolean DEFAULT true)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'pending_payment' OR v_order.payment_method <> 'razorpay'
     OR v_order.payment_status NOT IN ('pending', 'failed') THEN RETURN false; END IF;
  IF p_expired AND clock_timestamp() < v_order.created_at + interval '300 seconds' THEN RETURN false; END IF;
  INSERT INTO public.order_payment_expiry (order_id, checked_at, cancelled_at, restorable)
  VALUES (p_order, now(), now(), p_expired)
  ON CONFLICT (order_id) DO UPDATE SET checked_at = now(), cancelled_at = now(), restorable = p_expired;
  RETURN public.hungry_release_order(p_order, NULL);
END $$;

-- 2. Pay at Counter: held for 30 minutes, or until closing time when that is sooner, but never less than 10 minutes.
CREATE OR REPLACE FUNCTION public.hz_hold_counter_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.canteens%ROWTYPE; v_local timestamp; v_close text; v_closes timestamptz;
BEGIN
  IF NEW.payment_method IS DISTINCT FROM 'counter' OR NEW.status IS DISTINCT FROM 'pending_payment' THEN RETURN NEW; END IF;
  NEW.payment_due_at := now() + interval '30 minutes';
  SELECT * INTO c FROM public.canteens WHERE id = NEW.canteen_id;
  IF FOUND AND c.availability_mode = 'schedule' THEN
    v_local := now() AT TIME ZONE c.timezone;
    v_close := c.operating_hours -> lower(to_char(v_local, 'Dy')) ->> 'close';
    IF v_close ~ '^[0-2][0-9]:[0-5][0-9]$' THEN
      v_closes := (v_local::date + v_close::interval) AT TIME ZONE c.timezone;
      IF v_closes > now() THEN NEW.payment_due_at := least(NEW.payment_due_at, greatest(v_closes, now() + interval '10 minutes')); END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_hold_counter_order ON public.orders;
CREATE TRIGGER hz_hold_counter_order BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.hz_hold_counter_order();

CREATE OR REPLACE FUNCTION public.hungry_set_staff_payments(p_owner uuid, p_staff uuid, p_allowed boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  v := public.hz_own_staff(p_owner, p_staff);
  IF v.status = 'revoked' THEN RAISE EXCEPTION 'STAFF:revoked'; END IF;
  IF p_allowed IS NULL OR v.can_take_payments = p_allowed THEN RETURN; END IF;
  UPDATE public.canteen_staff SET can_take_payments = p_allowed, updated_at = now() WHERE id = v.id;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action) VALUES (v.canteen_id, v.id, CASE WHEN p_allowed THEN 'payments_on' ELSE 'payments_off' END);
  PERFORM public.hz_log_activity('canteens', 'info', CASE WHEN p_allowed THEN 'Canteen staff may confirm counter payments' ELSE 'Canteen staff may no longer confirm counter payments' END,
    format('%s (%s) · %s', v.full_name, v.staff_code, v.counter));
END $$;

-- The worker and one order of the worker's own counter, both locked. Every staff action starts here.
CREATE OR REPLACE FUNCTION public.hz_staff_order(p_user uuid, p_session text, p_order uuid, OUT v public.canteen_staff, OUT o public.orders)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  SELECT s.id INTO v_id FROM public.hz_working_staff(p_user, p_session) s WHERE NOT s.must_change_code;
  IF v_id IS NULL THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  SELECT s.* INTO v FROM public.canteen_staff s WHERE s.id = v_id AND s.status = 'active' FOR SHARE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  SELECT x.* INTO o FROM public.orders x WHERE x.id = p_order FOR UPDATE;
  IF o.id IS NULL OR o.canteen_id <> v.canteen_id OR public.hz_counter_key(o.counter) <> public.hz_counter_key(v.counter) THEN RAISE EXCEPTION 'STAFF:not_your_counter'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_staff_confirm_payment(p_user uuid, p_session text, p_order uuid, p_pickup_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_result text;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF NOT (r.v).can_take_payments THEN RAISE EXCEPTION 'STAFF:payments_not_allowed'; END IF;
  -- The same function as for the owner, so the same rules apply and the payment counts only once.
  v_result := public.hungry_confirm_counter_payment(p_order, (SELECT owner_user_id FROM public.canteens WHERE id = (r.o).canteen_id), p_pickup_code);
  IF v_result = 'paid' THEN
    UPDATE public.orders SET payment_confirmed_by = p_user WHERE id = p_order;
    INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES ((r.v).canteen_id, (r.v).id, 'payment_confirmed', format('%s · ₹%s', (r.o).order_number, (r.o).total));
  END IF;
  RETURN v_result;
END $$;

-- 3. Ready comes from the kitchen
CREATE OR REPLACE FUNCTION public.hungry_mark_order_ready(p_order uuid, p_owner uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.status = 'ready' THEN RETURN false; END IF;
  IF o.status NOT IN ('placed', 'preparing') OR o.payment_status <> 'paid' THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  UPDATE public.orders SET status = 'ready', ready_by = p_owner WHERE id = o.id;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_staff_mark_ready(p_user uuid, p_session text, p_order uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF (r.o).status = 'ready' THEN RETURN false; END IF;
  IF (r.o).status NOT IN ('placed', 'preparing') OR (r.o).payment_status <> 'paid' THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  UPDATE public.orders SET status = 'ready', ready_by = p_user WHERE id = p_order;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES ((r.v).canteen_id, (r.v).id, 'order_ready', (r.o).order_number);
  RETURN true;
END $$;

-- The estimate is over: remind the owner once. Only 15 minutes later does the order move on by itself, so it is never stuck.
CREATE OR REPLACE FUNCTION public.hungry_mark_due_orders_ready()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT o.id, o.order_number, o.payment_status, c.owner_user_id,
                  o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes) AS estimate
             FROM public.orders o JOIN public.canteens c ON c.id = o.canteen_id
            WHERE o.status IN ('placed', 'preparing') AND o.preparing_started_at IS NOT NULL
              AND o.preparing_started_at + make_interval(mins => greatest(1, o.prep_minutes) + o.prep_delay_minutes) <= now()
              FOR UPDATE OF o SKIP LOCKED LOOP
    IF r.estimate <= now() - interval '15 minutes' THEN
      UPDATE public.orders SET status = 'ready' WHERE id = r.id AND status IN ('placed', 'preparing');
      n := n + 1;
    ELSIF r.payment_status = 'paid' THEN
      PERFORM public.hz_create_notification(r.owner_user_id, 'new_online_order', 'Is this order ready?',
        format('The time for order %s is over. Tap Ready when the food is ready, or add more time.', r.order_number),
        '/canteen?orderId=' || r.id, 'order:' || r.id || ':owner-ready-reminder:' || extract(epoch FROM r.estimate)::bigint);
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- More time can also be added after the estimate is over. It then counts from now.
CREATE OR REPLACE FUNCTION public.hungry_delay_order(p_order uuid, p_owner uuid, p_minutes integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.orders%ROWTYPE; v_owner uuid; v_total integer; v_late integer;
BEGIN
  IF p_minutes NOT IN (5, 10, 15) THEN RAISE EXCEPTION 'HUNGRY:invalid_delay'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:order_not_found'; END IF;
  SELECT owner_user_id INTO v_owner FROM public.canteens WHERE id = v_order.canteen_id;
  IF v_owner IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF v_order.status NOT IN ('placed', 'preparing') THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  v_late := greatest(0, ceil(extract(epoch FROM (now() - v_order.preparing_started_at)) / 60)::integer - greatest(1, v_order.prep_minutes) - v_order.prep_delay_minutes);
  v_total := least(60, v_order.prep_delay_minutes + coalesce(v_late, 0) + p_minutes);
  IF v_total = v_order.prep_delay_minutes THEN RAISE EXCEPTION 'HUNGRY:delay_limit'; END IF;
  UPDATE public.orders SET prep_delay_minutes = v_total WHERE id = p_order;
  PERFORM public.hz_create_notification(
    v_order.user_id, 'order_preparing', 'Your order needs a little more time',
    format('Order %s needs about %s more minutes. We''ll notify you when it is ready.', v_order.order_number, p_minutes),
    '/app?orderId=' || v_order.id, 'order:' || v_order.id || ':delay:' || v_total
  );
  RETURN v_total;
END $$;

-- 4. "Can't make this": the only way a canteen can end a paid order. The customer is owed the money, so an admin can approve
--    this refund but not reject it.
CREATE OR REPLACE FUNCTION public.hungry_cannot_make_order(p_order uuid, p_owner uuid, p_items uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.orders%ROWTYPE; v_names text; v_reason text; v_refund uuid;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.canteens c WHERE c.id = o.canteen_id AND c.owner_user_id = p_owner) THEN RAISE EXCEPTION 'HUNGRY:not_canteen_owner'; END IF;
  IF o.status NOT IN ('placed', 'preparing') THEN RAISE EXCEPTION 'HUNGRY:not_preparing'; END IF;
  IF o.payment_status <> 'paid' THEN RAISE EXCEPTION 'HUNGRY:payment_needed'; END IF;
  SELECT string_agg(l.value ->> 'name', ', ') INTO v_names FROM jsonb_array_elements(o.lines) l WHERE (l.value ->> 'id')::uuid = ANY (coalesce(p_items, '{}'));
  v_reason := left(CASE WHEN v_names IS NULL THEN 'The canteen could not make this order' ELSE 'The canteen ran out of: ' || v_names END, 480);
  -- The customer may have asked for a refund already. That request then becomes this one.
  UPDATE public.refunds SET source = 'canteen_cancelled', reason = v_reason WHERE order_id = o.id AND status = 'requested' RETURNING id INTO v_refund;
  IF v_refund IS NULL THEN v_refund := public.hungry_open_refund(o.id, NULL, 'canteen_cancelled', v_reason); END IF;
  UPDATE public.orders SET cancel_reason = 'sold_out' WHERE id = o.id;
  IF NOT public.hungry_release_order(o.id) THEN RAISE EXCEPTION 'HUNGRY:order_closed'; END IF;
  UPDATE public.menu_items m SET available = false
   WHERE m.canteen_id = o.canteen_id AND m.id = ANY (coalesce(p_items, '{}')) AND EXISTS (SELECT 1 FROM jsonb_array_elements(o.lines) l WHERE (l.value ->> 'id')::uuid = m.id);
  PERFORM public.hz_log_activity('orders', 'attention', 'A canteen could not make a paid order',
    format('%s · ₹%s · %s. The refund is waiting for approval.', o.order_number, o.total, v_reason), 'cannot-make:' || o.id);
  RETURN v_refund;
END $$;

-- 5. Pickup codes. Staff screens hear that something changed, and then ask the server, which leaves the code out.
DROP POLICY IF EXISTS "Staff read their counter orders" ON public.orders;
CREATE TABLE IF NOT EXISTS public.canteen_order_signals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  canteen_id uuid NOT NULL REFERENCES public.canteens(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS canteen_order_signals_created ON public.canteen_order_signals (created_at);
ALTER TABLE public.canteen_order_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.canteen_order_signals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.canteen_order_signals TO authenticated;
GRANT ALL ON public.canteen_order_signals TO service_role;
DROP POLICY IF EXISTS "Staff hear about their canteen's orders" ON public.canteen_order_signals;
CREATE POLICY "Staff hear about their canteen's orders" ON public.canteen_order_signals FOR SELECT TO authenticated USING (canteen_id = (SELECT public.hz_staff_canteen()));

CREATE OR REPLACE FUNCTION public.hz_signal_staff_orders()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- A signal must never hold up an order.
  BEGIN INSERT INTO public.canteen_order_signals (canteen_id) VALUES (NEW.canteen_id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Staff signal was not saved: %', SQLERRM; END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS hz_signal_staff_orders ON public.orders;
CREATE TRIGGER hz_signal_staff_orders AFTER INSERT OR UPDATE OF status, payment_status, prep_delay_minutes, counter ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.hz_signal_staff_orders();
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'canteen_order_signals') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.canteen_order_signals;
  END IF;
END $$;
SELECT cron.schedule('hungry-order-signals-cleanup', '55 21 * * *', $$DELETE FROM public.canteen_order_signals WHERE created_at < now() - interval '1 day'$$);

CREATE TABLE IF NOT EXISTS public.order_code_tries (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  tries integer NOT NULL DEFAULT 0,
  last_try timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.order_code_tries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_code_tries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_code_tries TO service_role;

-- Answers instead of failing for a wrong code, so that the wrong try is remembered.
CREATE OR REPLACE FUNCTION public.hungry_staff_hand_over(p_user uuid, p_session text, p_order uuid, p_pickup_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; t public.order_code_tries%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.hz_staff_order(p_user, p_session, p_order);
  IF (r.o).status IN ('placed', 'preparing', 'ready') AND (r.o).payment_status = 'paid' THEN
    SELECT * INTO t FROM public.order_code_tries WHERE order_id = p_order;
    IF t.last_try <= now() - interval '15 minutes' THEN t.tries := 0; END IF;
    IF coalesce(t.tries, 0) >= 5 THEN RETURN 'locked'; END IF;
    IF (r.o).pickup_code IS DISTINCT FROM btrim(coalesce(p_pickup_code, '')) THEN
      INSERT INTO public.order_code_tries (order_id, tries, last_try) VALUES (p_order, 1, now())
        ON CONFLICT (order_id) DO UPDATE SET tries = coalesce(t.tries, 0) + 1, last_try = now();
      RETURN 'wrong_code';
    END IF;
  END IF;
  PERFORM public.hungry_staff_collect_order(p_user, p_session, p_order, p_pickup_code, false);
  RETURN 'collected';
END $$;

-- 6. The first orders need no subscription. Cancelled orders don't count.
CREATE OR REPLACE FUNCTION public.hungry_free_orders_left(p_user uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT greatest(0, coalesce((SELECT free_orders FROM public.business_settings LIMIT 1), 0) - (SELECT count(*) FROM public.orders o WHERE o.user_id = p_user AND o.status <> 'cancelled'))::integer
$$;
CREATE OR REPLACE FUNCTION public.hz_require_subscription() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (SELECT subscription_required FROM public.business_settings) AND public.hungry_subscribed_until(NEW.user_id) IS NULL THEN
    -- Two orders sent at the same moment are counted one after the other.
    PERFORM pg_advisory_xact_lock(hashtextextended('free-order:' || NEW.user_id, 0));
    IF public.hungry_free_orders_left(NEW.user_id) <= 0 THEN RAISE EXCEPTION 'HUNGRY:subscription_required'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- 7. Two-step admin login. Every admin check in the app and the database asks has_role, so this covers all of them.
CREATE OR REPLACE FUNCTION public.hz_second_step_done(p_user uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
BEGIN
  -- Only a person's own login can be asked for the second step. The server's own work has no such login.
  IF c ->> 'sub' IS DISTINCT FROM p_user::text OR c ->> 'aal' = 'aal2' OR to_regclass('auth.mfa_factors') IS NULL THEN RETURN true; END IF;
  RETURN NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_user AND f.status::text = 'verified');
END $$;
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) THEN RETURN false; END IF;
  RETURN _role <> 'admin' OR public.hz_second_step_done(_user_id);
END $$;
-- Stops here, with nothing changed, if this project does not let the check read the list of authenticator apps.
DO $$ BEGIN
  IF to_regclass('auth.mfa_factors') IS NOT NULL THEN PERFORM 1 FROM auth.mfa_factors LIMIT 1; END IF;
END $$;

-- 8. Sentences and rules inside existing functions. Only the named part changes. It stops with nothing changed if a part is not found.
DO $$
DECLARE
  c text[]; f text;
  changes text[][] := ARRAY[
    ['hz_notify_order_change()', $a$format('Pay ₹%s for order %s at %s within 10 minutes. Your food is prepared after the canteen confirms your payment.', NEW.total, NEW.order_number, coalesce(nullif(NEW.counter, ''), 'the counter'))$a$,
      $b$format('Pay ₹%s for order %s at %s when you arrive. We hold it until %s. Your food is prepared after you pay.', NEW.total, NEW.order_number, coalesce(nullif(NEW.counter, ''), 'the counter'), to_char(NEW.payment_due_at AT TIME ZONE 'Asia/Kolkata', 'FMHH12:MI AM'))$b$],
    ['hz_notify_order_change()', $a$NEW.user_id, 'order_ready', 'Time to collect your order',$a$,
      $b$NEW.user_id, 'order_ready', CASE WHEN NEW.ready_by IS NULL THEN 'Your order should be ready' ELSE 'Time to collect your order' END,$b$],
    ['hz_notify_order_change()', 'Its %s-minute countdown has started.', 'Start preparing it. Customers expect it in %s minutes.'],
    ['hz_notify_expired_payment_order()', 'because the canteen did not confirm your payment within 10 minutes. Nothing was charged.', 'because it was not paid at the counter in time. Nothing was charged.'],
    ['hz_notify_expired_payment_order()', 'because payment was not completed within 1 minute.', 'because payment was not completed within 5 minutes.'],
    ['hz_guard_order_end()', $a$r.order_id = NEW.id AND r.status IN ('processing', 'processed')$a$,
      $b$r.order_id = NEW.id AND (r.status IN ('processing', 'processed') OR (r.source = 'canteen_cancelled' AND NEW.cancel_reason = 'sold_out'))$b$],
    ['hungry_open_refund(uuid,uuid,text,text,text,text,boolean)', $a$IF p_source <> 'request' OR o.payment_status NOT IN$a$, $b$IF p_source NOT IN ('request', 'canteen_cancelled') OR o.payment_status NOT IN$b$],
    ['hz_notify_refund_change()', $a$WHEN 'duplicate_payment' THEN format('We received a second payment$a$,
      $b$WHEN 'canteen_cancelled' THEN format('Sorry, the canteen could not make %s and cancelled it. Your ₹%s is returned after our team approves the refund. You don''t need to do anything.', v_for, NEW.amount)
      WHEN 'duplicate_payment' THEN format('We received a second payment$b$]
  ];
BEGIN
  FOREACH c SLICE 1 IN ARRAY changes LOOP
    f := pg_get_functiondef(('public.' || c[1])::regprocedure);
    IF position(c[3] IN f) > 0 THEN CONTINUE; END IF;
    IF position(c[2] IN f) = 0 THEN RAISE EXCEPTION 'A part of % was not found. Nothing was changed. Send this message to HUNGRY Z support: %', c[1], left(c[2], 60); END IF;
    EXECUTE replace(f, c[2], c[3]);
  END LOOP;
END $$;

-- 9. Only the server can call these. has_role stays callable, as before.
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'hungry_unpaid_orders_due()', 'hungry_claim_unpaid_orders(integer)', 'hungry_cancel_unpaid_order(uuid,boolean)', 'hz_hold_counter_order()', 'hungry_set_staff_payments(uuid,uuid,boolean)',
    'hz_staff_order(uuid,text,uuid)', 'hungry_staff_confirm_payment(uuid,text,uuid,text)', 'hungry_mark_order_ready(uuid,uuid)', 'hungry_staff_mark_ready(uuid,text,uuid)',
    'hungry_mark_due_orders_ready()', 'hungry_delay_order(uuid,uuid,integer)', 'hungry_cannot_make_order(uuid,uuid,uuid[])', 'hz_signal_staff_orders()',
    'hungry_staff_hand_over(uuid,text,uuid,text)', 'hungry_free_orders_left(uuid)', 'hz_require_subscription()', 'hz_second_step_done(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'UPI: 5 minutes to pay' AS part, CASE WHEN prosrc LIKE '%300 seconds%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result FROM pg_proc WHERE proname = 'hungry_cancel_unpaid_order' AND pronamespace = 'public'::regnamespace
UNION ALL
SELECT 'Counter orders held longer', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_hold_counter_order') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Ready, payments and Can''t make this', CASE WHEN count(*) = 5 THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('hungry_mark_order_ready', 'hungry_staff_mark_ready', 'hungry_staff_confirm_payment', 'hungry_set_staff_payments', 'hungry_cannot_make_order')
UNION ALL
SELECT 'Pickup codes hidden from staff', CASE WHEN to_regclass('public.order_code_tries') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Staff read their counter orders') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'First orders without a subscription', 'READY: ' || free_orders FROM public.business_settings
UNION ALL
SELECT 'Two-step admin login', CASE WHEN prosrc LIKE '%hz_second_step_done%' THEN 'READY' ELSE 'MISSING: run this file again' END FROM pg_proc WHERE proname = 'has_role' AND pronamespace = 'public'::regnamespace;

-- Canteen staff: separate logins that can only see and hand over the orders of their own counter.
--   * Canteen owners create, change, deactivate and revoke staff. No HUNGRY Z admin approval is needed.
--   * Staff Password Codes are stored only as salted hashes. Nobody can read them back.
--   * A signed-in worker has a staff session. Deactivating, revoking or resetting deletes it, so access ends
--     at once, even if the browser still holds a valid Supabase token.
--   * A new worker sees no orders until the temporary code has been replaced.
--   * Every hand-over is recorded once with the worker, counter, date and time.
-- Safe to run again. Contains no secrets. Existing orders, owners, customers and payments are not changed.
-- Run it in Supabase > SQL Editor BEFORE deploying the app version that uses it.
BEGIN;

-- 1. Tables.
CREATE TABLE IF NOT EXISTS public.canteen_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canteen_id uuid NOT NULL REFERENCES public.canteens(id) ON DELETE CASCADE,
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  staff_code text NOT NULL UNIQUE CHECK (staff_code ~ '^[A-Z2-9]{7}$'),
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 80),
  email text NOT NULL CHECK (char_length(email) <= 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  counter text NOT NULL CHECK (char_length(btrim(counter)) BETWEEN 1 AND 30),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'revoked')),
  must_change_code boolean NOT NULL DEFAULT true,
  last_sign_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS canteen_staff_canteen ON public.canteen_staff (canteen_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS canteen_staff_email ON public.canteen_staff (canteen_id, lower(email)) WHERE status <> 'revoked';

-- Only the server can read these two tables.
CREATE TABLE IF NOT EXISTS public.canteen_staff_credentials (
  staff_id uuid PRIMARY KEY REFERENCES public.canteen_staff(id) ON DELETE CASCADE,
  code_salt text NOT NULL CHECK (code_salt ~ '^[a-f0-9]{32}$'),
  code_hash text NOT NULL CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  set_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.canteen_staff_sessions (
  session_id text PRIMARY KEY CHECK (char_length(session_id) BETWEEN 10 AND 100),
  staff_id uuid NOT NULL REFERENCES public.canteen_staff(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS canteen_staff_sessions_staff ON public.canteen_staff_sessions (staff_id);

-- One row per order, so an order can never be handed over twice. The name and counter are kept as they were then.
CREATE TABLE IF NOT EXISTS public.canteen_order_collections (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  canteen_id uuid NOT NULL REFERENCES public.canteens(id) ON DELETE CASCADE,
  staff_id uuid REFERENCES public.canteen_staff(id) ON DELETE SET NULL,
  staff_code text NOT NULL,
  staff_name text NOT NULL,
  counter text NOT NULL,
  order_number text NOT NULL,
  payment_taken boolean NOT NULL DEFAULT false,
  collected_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS canteen_order_collections_staff ON public.canteen_order_collections (staff_id, collected_at DESC);
CREATE INDEX IF NOT EXISTS canteen_order_collections_canteen ON public.canteen_order_collections (canteen_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS public.canteen_staff_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canteen_id uuid NOT NULL REFERENCES public.canteens(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.canteen_staff(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('created', 'details_changed', 'code_reset', 'code_changed', 'activated', 'deactivated', 'revoked', 'signed_in', 'signed_out', 'order_collected')),
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS canteen_staff_activity_staff ON public.canteen_staff_activity (staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS canteen_staff_activity_canteen ON public.canteen_staff_activity (canteen_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['canteen_staff', 'canteen_staff_credentials', 'canteen_staff_sessions', 'canteen_order_collections', 'canteen_staff_activity'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
  -- Read only. Every change goes through the functions below, which only the server can call.
  FOREACH t IN ARRAY ARRAY['canteen_staff', 'canteen_order_collections', 'canteen_staff_activity'] LOOP
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Owners read their staff records" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Owners read their staff records" ON public.%I FOR SELECT TO authenticated USING (public.owns_canteen(canteen_id))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins read staff records" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Admins read staff records" ON public.%I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- A worker always sees their own row, so the browser hears at once that access has ended.
DROP POLICY IF EXISTS "Staff read their own account" ON public.canteen_staff;
CREATE POLICY "Staff read their own account" ON public.canteen_staff FOR SELECT TO authenticated USING (auth_user_id = auth.uid());

-- 2. Who may work right now: an active worker, with a live staff session, at an approved canteen.
CREATE OR REPLACE FUNCTION public.hz_canteen_is_approved(p_canteen uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.canteens c JOIN public.canteen_applications a ON a.id = c.application_id
                  WHERE c.id = p_canteen AND c.is_active AND a.status = 'approved')
$$;
CREATE OR REPLACE FUNCTION public.hz_working_staff(p_user uuid, p_session text)
RETURNS SETOF public.canteen_staff LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.* FROM public.canteen_staff s
    JOIN public.canteen_staff_sessions x ON x.staff_id = s.id AND x.session_id = p_session AND x.expires_at > now()
   WHERE s.auth_user_id = p_user AND s.status = 'active' AND public.hz_canteen_is_approved(s.canteen_id)
$$;
-- What the signed-in worker may see. Both are empty for everyone else, and until the temporary code is replaced.
CREATE OR REPLACE FUNCTION public.hz_staff_canteen()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.canteen_id FROM public.hz_working_staff(auth.uid(), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id') s WHERE NOT s.must_change_code
$$;
CREATE OR REPLACE FUNCTION public.hz_staff_counter()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT lower(btrim(s.counter)) FROM public.hz_working_staff(auth.uid(), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id') s WHERE NOT s.must_change_code
$$;

-- Orders of the worker's own canteen and counter from the last 7 days. Never a checkout that was not completed.
DROP POLICY IF EXISTS "Staff read their counter orders" ON public.orders;
CREATE POLICY "Staff read their counter orders" ON public.orders FOR SELECT TO authenticated USING (
  canteen_id = (SELECT public.hz_staff_canteen())
  AND lower(btrim(counter)) = (SELECT public.hz_staff_counter())
  AND status <> 'pending_payment'
  AND NOT (status = 'cancelled' AND payment_status IN ('pending', 'failed'))
  AND created_at > now() - interval '7 days'
);
DROP POLICY IF EXISTS "Staff read their own collections" ON public.canteen_order_collections;
CREATE POLICY "Staff read their own collections" ON public.canteen_order_collections FOR SELECT TO authenticated USING (
  canteen_id = (SELECT public.hz_staff_canteen())
  AND EXISTS (SELECT 1 FROM public.canteen_staff s WHERE s.id = staff_id AND s.auth_user_id = auth.uid())
);

-- 3. What owners do. p_owner is the signed-in owner, checked by the server.
CREATE OR REPLACE FUNCTION public.hz_own_staff(p_owner uuid, p_staff uuid)
RETURNS public.canteen_staff LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  SELECT s.* INTO v FROM public.canteen_staff s JOIN public.canteens c ON c.id = s.canteen_id
   WHERE s.id = p_staff AND c.owner_user_id = p_owner FOR UPDATE OF s;
  IF NOT FOUND OR NOT public.hz_canteen_is_approved(v.canteen_id) THEN RAISE EXCEPTION 'STAFF:not_your_staff'; END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_create_staff(p_owner uuid, p_name text, p_email text, p_counter text, p_staff_code text, p_salt text, p_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_canteen public.canteens%ROWTYPE; v_id uuid;
BEGIN
  SELECT * INTO v_canteen FROM public.canteens WHERE owner_user_id = p_owner AND is_active FOR UPDATE;
  IF NOT FOUND OR NOT public.hz_canteen_is_approved(v_canteen.id) THEN RAISE EXCEPTION 'STAFF:not_canteen_owner'; END IF;
  IF EXISTS (SELECT 1 FROM public.canteen_staff WHERE staff_code = p_staff_code)
     OR EXISTS (SELECT 1 FROM public.canteens WHERE code = p_staff_code)
     OR EXISTS (SELECT 1 FROM public.canteen_owner_credentials WHERE login_id = p_staff_code) THEN RAISE EXCEPTION 'STAFF:code_taken'; END IF;
  IF EXISTS (SELECT 1 FROM public.canteen_staff WHERE canteen_id = v_canteen.id AND lower(email) = lower(btrim(p_email)) AND status <> 'revoked') THEN RAISE EXCEPTION 'STAFF:email_taken'; END IF;
  IF (SELECT count(*) FROM public.canteen_staff WHERE canteen_id = v_canteen.id AND status <> 'revoked') >= 50 THEN RAISE EXCEPTION 'STAFF:too_many_staff'; END IF;
  -- Each of these sends an email, so there is a daily limit.
  IF (SELECT count(*) FROM public.canteen_staff_activity WHERE canteen_id = v_canteen.id AND action IN ('created', 'code_reset') AND created_at > now() - interval '1 day') >= 40 THEN RAISE EXCEPTION 'STAFF:daily_limit'; END IF;
  INSERT INTO public.canteen_staff (canteen_id, staff_code, full_name, email, counter)
    VALUES (v_canteen.id, p_staff_code, btrim(p_name), lower(btrim(p_email)), btrim(p_counter)) RETURNING id INTO v_id;
  INSERT INTO public.canteen_staff_credentials (staff_id, code_salt, code_hash) VALUES (v_id, p_salt, p_hash);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES (v_canteen.id, v_id, 'created', btrim(p_counter));
  PERFORM public.hz_log_activity('canteens', 'info', 'Canteen staff account created', format('%s (%s) · %s · %s', btrim(p_name), p_staff_code, btrim(p_counter), v_canteen.name));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_update_staff(p_owner uuid, p_staff uuid, p_name text, p_email text, p_counter text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  v := public.hz_own_staff(p_owner, p_staff);
  IF v.status = 'revoked' THEN RAISE EXCEPTION 'STAFF:revoked'; END IF;
  IF EXISTS (SELECT 1 FROM public.canteen_staff WHERE canteen_id = v.canteen_id AND id <> v.id AND lower(email) = lower(btrim(p_email)) AND status <> 'revoked') THEN RAISE EXCEPTION 'STAFF:email_taken'; END IF;
  IF (v.full_name, v.email, v.counter) IS NOT DISTINCT FROM (btrim(p_name), lower(btrim(p_email)), btrim(p_counter)) THEN RETURN; END IF;
  UPDATE public.canteen_staff SET full_name = btrim(p_name), email = lower(btrim(p_email)), counter = btrim(p_counter), updated_at = now() WHERE id = v.id;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail)
    VALUES (v.canteen_id, v.id, 'details_changed', CASE WHEN v.counter <> btrim(p_counter) THEN format('%s → %s', v.counter, btrim(p_counter)) ELSE '' END);
  PERFORM public.hz_log_activity('canteens', 'info', 'Canteen staff details changed', format('%s (%s) · %s', btrim(p_name), v.staff_code, btrim(p_counter)));
END $$;

CREATE OR REPLACE FUNCTION public.hungry_set_staff_status(p_owner uuid, p_staff uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE; v_action text;
BEGIN
  v := public.hz_own_staff(p_owner, p_staff);
  v_action := CASE p_status WHEN 'active' THEN 'activated' WHEN 'inactive' THEN 'deactivated' WHEN 'revoked' THEN 'revoked' END;
  IF v_action IS NULL THEN RAISE EXCEPTION 'STAFF:invalid_status'; END IF;
  -- Revoking is final. The person needs a new account to work here again.
  IF v.status = 'revoked' THEN RAISE EXCEPTION 'STAFF:revoked'; END IF;
  IF v.status = p_status THEN RETURN; END IF;
  UPDATE public.canteen_staff SET status = p_status, updated_at = now() WHERE id = v.id;
  IF p_status <> 'active' THEN DELETE FROM public.canteen_staff_sessions WHERE staff_id = v.id; END IF;
  IF p_status = 'revoked' THEN DELETE FROM public.canteen_staff_credentials WHERE staff_id = v.id; END IF;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action) VALUES (v.canteen_id, v.id, v_action);
  PERFORM public.hz_log_activity('canteens', 'info', 'Canteen staff account ' || v_action, format('%s (%s) · %s', v.full_name, v.staff_code, v.counter));
END $$;

CREATE OR REPLACE FUNCTION public.hungry_reset_staff_code(p_owner uuid, p_staff uuid, p_salt text, p_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  v := public.hz_own_staff(p_owner, p_staff);
  IF v.status = 'revoked' THEN RAISE EXCEPTION 'STAFF:revoked'; END IF;
  IF (SELECT count(*) FROM public.canteen_staff_activity WHERE canteen_id = v.canteen_id AND action IN ('created', 'code_reset') AND created_at > now() - interval '1 day') >= 40 THEN RAISE EXCEPTION 'STAFF:daily_limit'; END IF;
  INSERT INTO public.canteen_staff_credentials (staff_id, code_salt, code_hash) VALUES (v.id, p_salt, p_hash)
    ON CONFLICT (staff_id) DO UPDATE SET code_salt = excluded.code_salt, code_hash = excluded.code_hash, set_at = now();
  DELETE FROM public.canteen_staff_sessions WHERE staff_id = v.id;
  UPDATE public.canteen_staff SET must_change_code = true, updated_at = now() WHERE id = v.id;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action) VALUES (v.canteen_id, v.id, 'code_reset');
  PERFORM public.hz_log_activity('canteens', 'info', 'Canteen staff password code reset', format('%s (%s) · %s', v.full_name, v.staff_code, v.counter));
END $$;

-- 4. Signing in and out. Five wrong tries lock a Staff ID for 15 minutes. A whole canteen can share one
--    internet address, so the limit per address is higher. A correct login clears the worker's own count.
CREATE OR REPLACE FUNCTION public.hungry_allow_staff_login(p_ip_key text, p_staff_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_key text; v public.canteen_owner_login_limits%ROWTYPE; v_allowed boolean := true;
BEGIN
  IF p_ip_key IS NULL OR p_staff_key IS NULL OR p_ip_key !~ '^[a-f0-9]{64}$' OR p_staff_key !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
  FOR v_key IN SELECT DISTINCT k FROM unnest(ARRAY[p_ip_key, p_staff_key]) k ORDER BY k LOOP
    INSERT INTO public.canteen_owner_login_limits (key_hash) VALUES (v_key) ON CONFLICT DO NOTHING;
    SELECT * INTO v FROM public.canteen_owner_login_limits WHERE key_hash = v_key FOR UPDATE;
    IF v.blocked_until > now() THEN v_allowed := false;
    ELSIF v.window_started_at < now() - interval '15 minutes' THEN
      UPDATE public.canteen_owner_login_limits SET window_started_at = now(), attempts = 1, blocked_until = NULL WHERE key_hash = v_key;
    ELSIF v.attempts >= (CASE WHEN v_key = p_staff_key THEN 5 ELSE 40 END) THEN
      UPDATE public.canteen_owner_login_limits SET blocked_until = now() + interval '15 minutes' WHERE key_hash = v_key;
      v_allowed := false;
    ELSE UPDATE public.canteen_owner_login_limits SET attempts = attempts + 1 WHERE key_hash = v_key;
    END IF;
  END LOOP;
  RETURN v_allowed;
END $$;

CREATE OR REPLACE FUNCTION public.hungry_start_staff_session(p_staff uuid, p_user uuid, p_session text, p_staff_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.canteen_staff WHERE id = p_staff FOR UPDATE;
  IF NOT FOUND OR v.status <> 'active' OR NOT public.hz_canteen_is_approved(v.canteen_id) THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  DELETE FROM public.canteen_staff_sessions WHERE expires_at < now();
  -- One working day. After that the worker signs in again.
  INSERT INTO public.canteen_staff_sessions (session_id, staff_id, expires_at) VALUES (p_session, v.id, now() + interval '12 hours');
  UPDATE public.canteen_staff SET auth_user_id = p_user, last_sign_in_at = now() WHERE id = v.id;
  UPDATE public.canteen_owner_login_limits SET attempts = 0, blocked_until = NULL WHERE key_hash = p_staff_key;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action) VALUES (v.canteen_id, v.id, 'signed_in');
END $$;

CREATE OR REPLACE FUNCTION public.hungry_end_staff_session(p_user uuid, p_session text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  SELECT s.* INTO v FROM public.canteen_staff s JOIN public.canteen_staff_sessions x ON x.staff_id = s.id
   WHERE s.auth_user_id = p_user AND x.session_id = p_session;
  IF NOT FOUND THEN RETURN; END IF;
  DELETE FROM public.canteen_staff_sessions WHERE session_id = p_session;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action) VALUES (v.canteen_id, v.id, 'signed_out');
END $$;

-- The worker's own new code. Other devices are signed out.
CREATE OR REPLACE FUNCTION public.hungry_change_staff_code(p_user uuid, p_session text, p_salt text, p_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.hz_working_staff(p_user, p_session);
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  UPDATE public.canteen_staff_credentials SET code_salt = p_salt, code_hash = p_hash, set_at = now() WHERE staff_id = v.id;
  DELETE FROM public.canteen_staff_sessions WHERE staff_id = v.id AND session_id <> p_session;
  UPDATE public.canteen_staff SET must_change_code = false, updated_at = now() WHERE id = v.id;
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action) VALUES (v.canteen_id, v.id, 'code_changed');
END $$;

-- 5. Handing over an order. The row lock means two people can never collect the same order.
--    Changing the status starts the existing customer notification, thank-you popup and admin log.
CREATE OR REPLACE FUNCTION public.hungry_staff_collect_order(p_user uuid, p_session text, p_order uuid, p_pickup_code text, p_payment_taken boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE; o public.orders%ROWTYPE; v_unpaid boolean;
BEGIN
  SELECT * INTO v FROM public.hz_working_staff(p_user, p_session);
  IF NOT FOUND OR v.must_change_code THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  -- Waits for a deactivation or counter change that is being saved right now, then uses its result.
  SELECT * INTO v FROM public.canteen_staff WHERE id = v.id AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR o.canteen_id <> v.canteen_id OR lower(btrim(o.counter)) <> lower(btrim(v.counter)) THEN RAISE EXCEPTION 'STAFF:not_your_counter'; END IF;
  IF o.status = 'collected' OR (o.completion_workflow = 'printed' AND o.food_received_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'STAFF:already_collected'; END IF;
  IF o.status NOT IN ('placed', 'preparing', 'ready') THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF o.pickup_code IS DISTINCT FROM btrim(coalesce(p_pickup_code, '')) THEN RAISE EXCEPTION 'STAFF:wrong_code'; END IF;
  v_unpaid := o.payment_method = 'counter' AND o.payment_status = 'unpaid';
  IF o.payment_status <> 'paid' AND NOT v_unpaid THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF v_unpaid AND p_payment_taken IS NOT TRUE THEN RAISE EXCEPTION 'STAFF:payment_needed'; END IF;
  UPDATE public.orders SET status = 'collected', completion_workflow = 'manual',
      payment_status = CASE WHEN v_unpaid THEN 'paid' ELSE payment_status END,
      paid_at = CASE WHEN v_unpaid THEN now() ELSE paid_at END
   WHERE id = o.id;
  INSERT INTO public.canteen_order_collections (order_id, canteen_id, staff_id, staff_code, staff_name, counter, order_number, payment_taken)
    VALUES (o.id, o.canteen_id, v.id, v.staff_code, v.full_name, o.counter, o.order_number, v_unpaid);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES (v.canteen_id, v.id, 'order_collected', o.order_number);
END $$;

-- Only the server can call these. The two "what may I see" helpers are needed by the order rule itself.
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'hz_canteen_is_approved(uuid)', 'hz_working_staff(uuid,text)', 'hz_own_staff(uuid,uuid)', 'hz_staff_canteen()', 'hz_staff_counter()',
    'hungry_create_staff(uuid,text,text,text,text,text,text)', 'hungry_update_staff(uuid,uuid,text,text,text)', 'hungry_set_staff_status(uuid,uuid,text)',
    'hungry_reset_staff_code(uuid,uuid,text,text)', 'hungry_allow_staff_login(text,text)', 'hungry_start_staff_session(uuid,uuid,text,text)',
    'hungry_end_staff_session(uuid,text)', 'hungry_change_staff_code(uuid,text,text,text)', 'hungry_staff_collect_order(uuid,text,uuid,text,boolean)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  GRANT EXECUTE ON FUNCTION public.hz_staff_canteen(), public.hz_staff_counter() TO authenticated;
END $$;

SELECT cron.schedule('hungry-staff-activity-cleanup', '55 21 * * *', $$DELETE FROM public.canteen_staff_activity WHERE created_at < now() - interval '180 days'$$);

COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Staff tables' AS part, CASE WHEN count(*) = 5 THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM pg_tables WHERE schemaname = 'public' AND rowsecurity AND tablename IN ('canteen_staff', 'canteen_staff_credentials', 'canteen_staff_sessions', 'canteen_order_collections', 'canteen_staff_activity')
UNION ALL
SELECT 'Staff order rule', CASE WHEN EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Staff read their counter orders') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Staff functions', CASE WHEN count(*) = 9 THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('hungry_create_staff', 'hungry_update_staff', 'hungry_set_staff_status', 'hungry_reset_staff_code', 'hungry_allow_staff_login', 'hungry_start_staff_session', 'hungry_end_staff_session', 'hungry_change_staff_code', 'hungry_staff_collect_order')
UNION ALL
SELECT 'Live updates', CASE WHEN count(*) = 3 THEN 'READY' ELSE 'MISSING: run this file again' END
  FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename IN ('canteen_staff', 'canteen_order_collections', 'canteen_staff_activity');

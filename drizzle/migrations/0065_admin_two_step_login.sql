-- HUNGRY Z 0065: the admin login always needs the authenticator app.
-- Run this LAST: after the new version is live AND you logged in at /admin with the 6 digits of your authenticator app.
-- It stops by itself, and changes nothing, while no admin has an authenticator app, so you can't lock yourself out.
-- Lost phone? Remove the authenticator of the admin account in Supabase > Authentication > Users. The next login sets up a new one.
-- Changes no data. Safe to run again. Contains no secrets.
BEGIN;
DO $$
DECLARE v_ready boolean := false;
BEGIN
  IF to_regclass('auth.mfa_factors') IS NOT NULL THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM auth.mfa_factors f JOIN public.user_roles r ON r.user_id = f.user_id AND r.role = 'admin' WHERE f.status::text = 'verified')$q$ INTO v_ready;
  END IF;
  IF NOT v_ready THEN RAISE EXCEPTION 'No admin has an authenticator app yet. Nothing was changed. Open www.hungryz.in/admin, log in, set up the authenticator app, then run this file again.'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.hz_second_step_done(p_user uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
BEGIN
  -- Only a person's own login is asked for the second step. The server's own work has no such login.
  RETURN c ->> 'sub' IS DISTINCT FROM p_user::text OR coalesce(c ->> 'aal', '') = 'aal2';
END $$;
REVOKE ALL ON FUNCTION public.hz_second_step_done(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hz_second_step_done(uuid) TO service_role;
COMMIT;

-- Result: the line should say READY. It shows no secrets.
SELECT 'Two-step admin login is required' AS part, CASE WHEN prosrc LIKE '%aal2%' AND prosrc NOT LIKE '%mfa_factors%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result
  FROM pg_proc WHERE proname = 'hz_second_step_done' AND pronamespace = 'public'::regnamespace;

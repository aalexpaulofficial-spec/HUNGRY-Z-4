-- Gives the HUNGRY Z administrator account the admin role.
-- The account must already exist in Supabase Authentication with a confirmed email.
-- Contains no password: that is set only in Supabase Authentication. Safe to run again.
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM auth.users
WHERE lower(email) = 'aalexpaulofficial@gmail.com' AND email_confirmed_at IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;

-- Always returns one row saying what to do next.
SELECT
  coalesce(bool_or(u.email_confirmed_at IS NOT NULL), false) AS email_confirmed,
  coalesce(bool_or(public.has_role(u.id, 'admin')), false) AS is_admin,
  CASE
    WHEN count(u.id) = 0 THEN 'NO ACCOUNT: add this user in Authentication > Users (tick Auto Confirm User), then run this again.'
    WHEN NOT bool_or(u.email_confirmed_at IS NOT NULL) THEN 'EMAIL NOT CONFIRMED: confirm the user in Authentication > Users, then run this again.'
    WHEN bool_or(public.has_role(u.id, 'admin')) THEN 'READY: log in at https://www.hungryz.in/admin'
    ELSE 'ROLE MISSING: run this whole file again.'
  END AS result
FROM auth.users u
WHERE lower(u.email) = 'aalexpaulofficial@gmail.com';

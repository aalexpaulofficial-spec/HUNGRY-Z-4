-- Gives the HUNGRY Z administrator account the admin role.
-- The account must already exist in Supabase Authentication with a confirmed email.
-- Contains no password: that is set only in Supabase Authentication. Safe to run again.
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM auth.users
WHERE lower(email) = 'aalexpaulofficial@gmail.com' AND email_confirmed_at IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;

-- Shows the result: one row with is_admin = true means the account is ready.
-- No row means the account does not exist yet; is_admin = false means its email is not confirmed.
SELECT u.email, u.email_confirmed_at IS NOT NULL AS email_confirmed, public.has_role(u.id, 'admin') AS is_admin
FROM auth.users u
WHERE lower(u.email) = 'aalexpaulofficial@gmail.com';

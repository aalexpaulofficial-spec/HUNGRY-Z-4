-- HUNGRY Z — run on Neon AFTER: 00_supabase_compat.sql → auth users import → pg_restore of the
-- Supabase "public" schema. Re-attaches the signup triggers that live on auth.users (a pg_dump of
-- the public schema does not include them) and creates the ImageKit media registry.
-- Idempotent.
DROP TRIGGER IF EXISTS require_customer_signup_consent ON auth.users;
CREATE TRIGGER require_customer_signup_consent BEFORE INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.require_customer_signup_consent();
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

\ir 01_media_assets.sql

-- Record the two Supabase pg_cron jobs as moved (they now run as the Trigger.dev "order-sweep" task).
INSERT INTO cron.job (jobname, schedule, command) VALUES
  ('hungry-expire-stale-payment-orders', '* * * * *', 'SELECT public.hungry_expire_stale_orders(30);'),
  ('hungry-auto-ready-orders', '* * * * *', 'SELECT public.hungry_mark_due_orders_ready();')
ON CONFLICT (jobname) DO NOTHING;

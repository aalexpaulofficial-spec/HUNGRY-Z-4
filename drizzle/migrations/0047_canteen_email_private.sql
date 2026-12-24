-- HUNGRY Z: keeps each canteen owner's contact email private.
--
-- Run this AFTER the new version is live on www.hungryz.in, because the old admin page still reads
-- this column. Run 0046_counter_payment_confirmation_and_support.sql BEFORE the new version.
--
-- Before: a signed-in customer could ask the database for the contact email of the canteen they joined.
-- After: only the website's own server can read it. Admins keep seeing it in the Admin Dashboard.
-- Deletes nothing and changes no data. Safe to run again.

BEGIN;

DO $$
DECLARE v_columns text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO v_columns
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'canteens' AND column_name <> 'contact_email';
  REVOKE SELECT ON public.canteens FROM anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.canteens TO authenticated', v_columns);
END $$;

COMMIT;

-- Expected result: email_is_private = true, name_still_readable = true
SELECT NOT has_column_privilege('authenticated', 'public.canteens', 'contact_email', 'SELECT') AS email_is_private,
       has_column_privilege('authenticated', 'public.canteens', 'name', 'SELECT') AS name_still_readable;

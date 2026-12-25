-- HUNGRY Z 0066: lets a signed-in canteen owner's dashboard read the Food Collection setting added by 0064.
-- Since 0047 each canteen column has to be allowed by name. Changes no data. Safe to run again. Contains no secrets.
BEGIN;
GRANT SELECT (collection_mode) ON public.canteens TO authenticated;
COMMIT;

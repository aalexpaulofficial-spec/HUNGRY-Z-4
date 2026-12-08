-- Core menu, order, and access updates are consumed by Supabase Realtime in
-- both customer and canteen dashboards. Older projects may not have enabled
-- these tables in the publication, so add each table only when it is missing.
DO $$
DECLARE
  table_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'supabase_realtime publication is unavailable; enable Realtime for the listed tables in Supabase before using live dashboard updates.';
    RETURN;
  END IF;

  FOREACH table_name IN ARRAY ARRAY['menu_items', 'orders', 'canteens', 'profiles']
  LOOP
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = table_name
      )
    THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
    END IF;
  END LOOP;
END $$;

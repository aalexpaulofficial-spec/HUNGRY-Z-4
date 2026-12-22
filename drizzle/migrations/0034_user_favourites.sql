-- Favourite dishes, saved to the customer's account so they follow them to any phone.
-- Adds one table. Each person can only read, add and remove their own favourites.
BEGIN;

CREATE TABLE IF NOT EXISTS public.user_favourites (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, menu_item_id)
);
CREATE INDEX IF NOT EXISTS user_favourites_menu_item ON public.user_favourites (menu_item_id);

ALTER TABLE public.user_favourites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_favourites FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_favourites TO authenticated;
GRANT ALL ON public.user_favourites TO service_role;

DROP POLICY IF EXISTS "Users read own favourites" ON public.user_favourites;
CREATE POLICY "Users read own favourites" ON public.user_favourites
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "Users add own favourites" ON public.user_favourites;
CREATE POLICY "Users add own favourites" ON public.user_favourites
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Users remove own favourites" ON public.user_favourites;
CREATE POLICY "Users remove own favourites" ON public.user_favourites
  FOR DELETE TO authenticated USING (user_id = auth.uid());

COMMIT;
NOTIFY pgrst, 'reload schema';

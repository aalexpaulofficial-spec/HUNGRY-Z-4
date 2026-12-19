-- HUNGRY Z — ImageKit media registry on Neon. Every uploaded file's ImageKit fileId and path,
-- who uploaded it, and (for migrated files) where it lived in Supabase Storage.
-- Existing columns (menu_items.image, canteen_templates.banner_image_url, faculty_events.event_logo_path,
-- canteen_applications.*_path) keep working: the migration rewrites them to ImageKit file paths.
CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id text NOT NULL UNIQUE,
  file_path text NOT NULL,
  url text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('menu','banner','event-logo','avatar','document')),
  is_private boolean NOT NULL DEFAULT false,
  uploaded_by uuid,
  canteen_id uuid,
  content_type text,
  size_bytes integer CHECK (size_bytes IS NULL OR size_bytes >= 0),
  legacy_bucket text,
  legacy_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (legacy_bucket, legacy_path)
);
CREATE INDEX IF NOT EXISTS media_assets_canteen_idx ON public.media_assets (canteen_id) WHERE deleted_at IS NULL;
ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.media_assets FROM anon, authenticated;
GRANT ALL ON public.media_assets TO service_role;

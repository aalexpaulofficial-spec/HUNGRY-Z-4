-- Approved canteen map locations.
--   Owner registers with a full address + confirmed map pin (canteen_applications)
--   → Admin approves (copied to canteens, the only location customers can read)
--   → any later change is a request in canteen_location_requests until Admin approves it.
-- Only adds columns, one table and three functions. No existing data is changed or removed.
BEGIN;

-- 1. What the owner submitted at registration.
ALTER TABLE public.canteen_applications
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;
ALTER TABLE public.canteen_applications DROP CONSTRAINT IF EXISTS canteen_applications_location_valid;
ALTER TABLE public.canteen_applications ADD CONSTRAINT canteen_applications_location_valid CHECK (
  (address IS NULL AND latitude IS NULL AND longitude IS NULL)
  OR (address IS NOT NULL AND latitude IS NOT NULL AND longitude IS NOT NULL
      AND char_length(address) BETWEEN 10 AND 400
      AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);

-- 2. The location HUNGRY Z approved. Existing canteens stay empty until one is approved.
ALTER TABLE public.canteens
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS location_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS location_approved_by uuid;
ALTER TABLE public.canteens DROP CONSTRAINT IF EXISTS canteens_location_valid;
ALTER TABLE public.canteens ADD CONSTRAINT canteens_location_valid CHECK (
  (address IS NULL AND latitude IS NULL AND longitude IS NULL AND location_approved_at IS NULL)
  OR (address IS NOT NULL AND latitude IS NOT NULL AND longitude IS NOT NULL AND location_approved_at IS NOT NULL
      AND char_length(address) BETWEEN 10 AND 400
      AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);

-- 3. Address / pin changes waiting for HUNGRY Z.
CREATE TABLE IF NOT EXISTS public.canteen_location_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canteen_id uuid NOT NULL REFERENCES public.canteens(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL,
  address text NOT NULL CHECK (char_length(address) BETWEEN 10 AND 400),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'replaced')),
  review_note text CHECK (char_length(review_note) <= 300),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS canteen_location_requests_one_pending
  ON public.canteen_location_requests (canteen_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS canteen_location_requests_recent
  ON public.canteen_location_requests (canteen_id, created_at DESC);

ALTER TABLE public.canteen_location_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.canteen_location_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.canteen_location_requests TO authenticated;
GRANT ALL ON public.canteen_location_requests TO service_role;
DROP POLICY IF EXISTS "Admins read location requests" ON public.canteen_location_requests;
CREATE POLICY "Admins read location requests" ON public.canteen_location_requests
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Owners read own location requests" ON public.canteen_location_requests;
CREATE POLICY "Owners read own location requests" ON public.canteen_location_requests
  FOR SELECT TO authenticated USING (public.owns_canteen(canteen_id));

-- 4. Owner asks for a change. A newer request replaces the one still waiting.
CREATE OR REPLACE FUNCTION public.hungry_request_canteen_location(p_owner uuid, p_address text, p_latitude double precision, p_longitude double precision)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_canteen uuid; v_id uuid;
BEGIN
  SELECT id INTO v_canteen FROM public.canteens WHERE owner_user_id = p_owner AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:canteen_not_found'; END IF;
  UPDATE public.canteen_location_requests SET status = 'replaced' WHERE canteen_id = v_canteen AND status = 'pending';
  INSERT INTO public.canteen_location_requests (canteen_id, requested_by, address, latitude, longitude)
  VALUES (v_canteen, p_owner, btrim(p_address), p_latitude, p_longitude) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.hungry_request_canteen_location(uuid, text, double precision, double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_request_canteen_location(uuid, text, double precision, double precision) TO service_role;

-- 5. Admin decides. Approval and the canteen update happen together or not at all.
CREATE OR REPLACE FUNCTION public.hungry_review_canteen_location(p_request uuid, p_admin uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_request public.canteen_location_requests%ROWTYPE;
BEGIN
  IF NOT public.has_role(p_admin, 'admin') THEN RAISE EXCEPTION 'HUNGRY:not_admin'; END IF;
  SELECT * INTO v_request FROM public.canteen_location_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'pending' THEN RAISE EXCEPTION 'HUNGRY:location_already_reviewed'; END IF;
  UPDATE public.canteen_location_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         review_note = nullif(btrim(p_note), ''), reviewed_by = p_admin, reviewed_at = now()
   WHERE id = p_request;
  IF p_approve THEN
    UPDATE public.canteens
       SET address = v_request.address, latitude = v_request.latitude, longitude = v_request.longitude,
           location_approved_at = now(), location_approved_by = p_admin
     WHERE id = v_request.canteen_id;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.hungry_review_canteen_location(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_review_canteen_location(uuid, uuid, boolean, text) TO service_role;

-- 6. Keeps all servers together under the map services' limit of one request per second.
--    Stores only the service name and the time of the last call, never a location.
CREATE TABLE IF NOT EXISTS public.map_service_slots (
  service text PRIMARY KEY CHECK (service IN ('geocode', 'route')),
  last_at timestamptz NOT NULL
);
ALTER TABLE public.map_service_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.map_service_slots FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.map_service_slots TO service_role;

CREATE OR REPLACE FUNCTION public.hungry_claim_map_slot(p_service text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.map_service_slots AS s (service, last_at) VALUES (p_service, clock_timestamp())
  ON CONFLICT (service) DO UPDATE SET last_at = clock_timestamp()
    WHERE s.last_at <= clock_timestamp() - interval '1100 milliseconds';
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.hungry_claim_map_slot(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_claim_map_slot(text) TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';

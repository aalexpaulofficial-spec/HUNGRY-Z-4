import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_WALK_METRES, canteenAddressSchema, latitudeSchema, longitudeSchema, metresBetween, type CanteenLocation, type LatLng } from "@/lib/geo";

const searches = new Map<string, number[]>();
/** 12 address searches per visitor every 10 minutes, on top of the shared one-per-second limit. */
function allowSearch(visitor: string) {
  const now = Date.now();
  const recent = (searches.get(visitor) ?? []).filter((at) => now - at < 600_000);
  if (recent.length >= 12) return false;
  if (searches.size > 1000) searches.clear();
  searches.set(visitor, [...recent, now]);
  return true;
}

/** Finds a typed canteen address on the map. The owner still confirms the exact spot with the pin. */
export const locateCanteenAddress = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ address: canteenAddressSchema }).parse(input))
  .handler(async ({ data }) => {
    const headers = getRequest().headers;
    const visitor = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
    if (!allowSearch(visitor)) throw new Error("Too many address searches. Please wait a few minutes, or move the pin yourself.");
    const { findAddress } = await import("@/lib/maps.server");
    try {
      return { match: await findAddress(data.address) };
    } catch (error) {
      console.error("[maps] address search failed", error instanceof Error ? error.message : error);
      throw new Error("The address search isn't available right now. Move the map and place the pin yourself.");
    }
  });

/** The HUNGRY Z-approved location of a canteen this customer has joined or ordered from. */
async function approvedLocation(canteenId: string, userId: string): Promise<CanteenLocation | null> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const [{ data: joined }, { data: ordered }] = await Promise.all([
    db.from("profiles").select("id").eq("id", userId).eq("current_canteen_id", canteenId).maybeSingle(),
    db.from("orders").select("id").eq("user_id", userId).eq("canteen_id", canteenId).limit(1).maybeSingle(),
  ]);
  if (!joined && !ordered) throw new Error("Join this canteen to see its location.");
  const { data, error } = await db.from("canteens").select("id,name,address,latitude,longitude,location_approved_at").eq("id", canteenId).maybeSingle();
  if (error || !data?.location_approved_at || !data.address || data.latitude == null || data.longitude == null) return null;
  return { canteenId: data.id, name: data.name, address: data.address, latitude: data.latitude, longitude: data.longitude };
}

export const getCanteenLocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ canteenId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => ({ location: await approvedLocation(data.canteenId, context.userId) }));

/** Walking route from the customer to the approved canteen location. The customer's position is not stored. */
export const getWalkToCanteen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ canteenId: z.string().uuid(), latitude: latitudeSchema, longitude: longitudeSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const location = await approvedLocation(data.canteenId, context.userId);
    if (!location) return { route: null };
    const from: LatLng = [data.latitude, data.longitude], to: LatLng = [location.latitude, location.longitude];
    if (metresBetween(from, to) > MAX_WALK_METRES) return { route: null };
    const { findWalk } = await import("@/lib/maps.server");
    try {
      return { route: await findWalk(from, to) };
    } catch (error) {
      console.error("[maps] walking route failed", error instanceof Error ? error.message : error);
      return { route: null };
    }
  });

// Calls the OpenStreetMap address search (Nominatim) and the FOSSGIS walking router (OSRM).
// Both are free, shared services limited to one request per second for the whole website, with no
// guaranteed uptime. Usage policies that must be followed:
//   https://operations.osmfoundation.org/policies/nominatim/
//   https://fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/
// So: no search-as-you-type, every call takes a shared slot, answers are cached, and either service
// can be swapped with MAP_GEOCODE_URL / MAP_ROUTE_URL without a code change.
import { getRequest } from "@tanstack/react-start/server";
import { addressSearches, metresBetween, type LatLng, type WalkRoute } from "@/lib/geo";

const GEOCODE_URL = () => process.env["MAP_GEOCODE_URL"] || "https://nominatim.openstreetmap.org/search";
const ROUTE_URL = () => process.env["MAP_ROUTE_URL"] || "https://routing.openstreetmap.de/routed-foot/route/v1/foot";
const DAY = 86_400_000;
const cache = new Map<string, { at: number; value: unknown }>();
const lastCall: Record<string, number> = {};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function cached<T>(key: string, maxAge: number): T | undefined {
  const hit = cache.get(key);
  return hit && Date.now() - hit.at < maxAge ? (hit.value as T) : undefined;
}
function remember<T>(key: string, value: T) {
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function takeSlot(service: "geocode" | "route") {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = (lastCall[service] ?? 0) + 1100 - Date.now();
    if (wait > 0) { await pause(wait); continue; }
    lastCall[service] = Date.now();
    // If the shared slot can't be checked, this server still keeps itself to one call per second.
    const free = await import("@/integrations/supabase/client.server")
      .then(({ supabaseAdmin }) => supabaseAdmin.rpc("hungry_claim_map_slot", { p_service: service }))
      .then(({ data, error }) => !!error || data === true, () => true);
    if (free) return;
    await pause(300 + Math.random() * 500);
  }
  throw new Error("The map service is busy. Please try again in a moment.");
}

async function call(service: "geocode" | "route", url: string) {
  await takeSlot(service);
  // Both services require the calling website to identify itself; its public address does that.
  const origin = new URL(getRequest().url).origin;
  const response = await fetch(url, { headers: { "User-Agent": `campus-canteen-web/1.0 (+${origin})`, Referer: `${origin}/` }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Map service answered ${response.status}`);
  return response.json() as Promise<unknown>;
}

export type AddressMatch = { latitude: number; longitude: number; label: string; exact: boolean };
export async function findAddress(address: string): Promise<AddressMatch | null> {
  const key = `geo:${address.toLowerCase()}`;
  const known = cached<AddressMatch | null>(key, DAY);
  if (known !== undefined) return known;
  for (const [index, search] of addressSearches(address).entries()) {
    const url = new URL(GEOCODE_URL());
    url.search = new URLSearchParams({ q: search, format: "jsonv2", limit: "1", countrycodes: "in" }).toString();
    const found = await call("geocode", url.href) as { lat?: string; lon?: string; display_name?: string }[];
    const first = found[0];
    const latitude = Number(first?.lat), longitude = Number(first?.lon);
    if (first && Number.isFinite(latitude) && Number.isFinite(longitude)) return remember(key, { latitude, longitude, label: first.display_name ?? search, exact: index === 0 });
  }
  return remember(key, null);
}

export async function findWalk(from: LatLng, to: LatLng): Promise<WalkRoute | null> {
  // About 11 metres of rounding: enough for a walk, and people starting at one spot share an answer.
  const near = (point: LatLng) => `${point[1].toFixed(4)},${point[0].toFixed(4)}`;
  const key = `walk:${near(from)};${near(to)}`;
  const known = cached<WalkRoute | null>(key, DAY);
  if (known !== undefined) return known;
  const answer = await call("route", `${ROUTE_URL()}/${near(from)};${near(to)}?overview=full&geometries=geojson`) as { code?: string; routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] };
  const route = answer.code === "Ok" ? answer.routes?.[0] : undefined;
  const path = route?.geometry.coordinates.map(([lng, lat]) => [lat, lng] as LatLng) ?? [];
  // A route that starts or ends far from the real point is not a route to the canteen.
  const usable = route && path.length > 1 && metresBetween(path[0]!, from) < 400 && metresBetween(path[path.length - 1]!, to) < 400;
  return remember(key, usable ? { path, distance: route.distance, duration: route.duration } : null);
}

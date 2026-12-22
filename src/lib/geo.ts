import { z } from "zod";

/** Map helpers shared by the browser and the server. Points are [latitude, longitude]. */
export type LatLng = [number, number];
export type CanteenLocation = { canteenId: string; name: string; address: string; latitude: number; longitude: number };
export type WalkRoute = { path: LatLng[]; distance: number; duration: number };

export const latitudeSchema = z.number().finite().min(-90).max(90);
export const longitudeSchema = z.number().finite().min(-180).max(180);
export const canteenAddressSchema = z.string().trim().min(10, "Enter the complete address").max(400);
export const canteenLocationSchema = z.object({ address: canteenAddressSchema, latitude: latitudeSchema, longitude: longitudeSchema });
export type CanteenLocationInput = z.infer<typeof canteenLocationSchema>;

/** Beyond this, a walking route is not useful, so none is requested. */
export const MAX_WALK_METRES = 15_000;
/** Moving this far from the shown route asks for a new one. */
export const OFF_ROUTE_METRES = 60;

const RAD = Math.PI / 180;
export function metresBetween(a: LatLng, b: LatLng) {
  const h = Math.sin((b[0] - a[0]) * RAD / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Where the walker is on the route: how far off it, and how much of it is left. */
export function routeProgress(route: WalkRoute, at: LatLng) {
  const { path } = route;
  const kx = 111_320 * Math.cos(at[0] * RAD), ky = 110_574;
  let off = Infinity, nearest = 0, along = 0, total = 0;
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1]!, to = path[i]!;
    const ax = (from[1] - at[1]) * kx, ay = (from[0] - at[0]) * ky;
    const dx = (to[1] - from[1]) * kx, dy = (to[0] - from[0]) * ky;
    const length = Math.hypot(dx, dy);
    const t = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length ** 2)) : 0;
    const gap = Math.hypot(ax + t * dx, ay + t * dy);
    if (gap < off) { off = gap; nearest = i; along = total + t * length; }
    total += length;
  }
  const share = total ? Math.min(1, Math.max(0, 1 - along / total)) : 0;
  return { off, distance: route.distance * share, duration: route.duration * share, path: nearest ? [at, ...path.slice(nearest)] : path };
}

export function formatDistance(metres: number) {
  return metres < 1000 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0)} km`;
}
export function formatWalk(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}
/** Opens the phone's own maps with walking directions; used when live location is off. */
export const directionsUrl = (latitude: number, longitude: number) => `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=walking`;

/**
 * Searches to try for an Indian address, most exact first. OpenStreetMap often does not know a door or
 * building number, so the leading parts are dropped until something is found.
 */
export function addressSearches(address: string) {
  const parts = address.replace(/\s+/g, " ").split(",").map((part) => part.trim()).filter(Boolean);
  return [...new Set([0, 1, 2, Math.max(0, parts.length - 2)].filter((skip) => skip < parts.length).map((skip) => parts.slice(skip).join(", ")))].filter((text) => text.length >= 5).slice(0, 4);
}

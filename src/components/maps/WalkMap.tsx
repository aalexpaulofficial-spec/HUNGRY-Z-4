import { useCallback, useEffect, useRef, useState } from "react";
import { Footprints, LocateFixed, MapPin } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import type { LayerGroup } from "leaflet";
import { getCanteenLocation, getWalkToCanteen } from "@/lib/maps.functions";
import { MAX_WALK_METRES, OFF_ROUTE_METRES, directionsUrl, formatDistance, formatWalk, metresBetween, routeProgress, type CanteenLocation, type LatLng, type WalkRoute } from "@/lib/geo";
import { LeafletMap, pinIcon, type MapKit } from "@/components/maps/LeafletMap";
import { cn } from "@/lib/utils";

type LiveStatus = "off" | "asking" | "on" | "denied" | "unavailable";

/** The customer's own position, watched only after they allow it and only while this page is open. */
function useLiveLocation() {
  const [status, setStatus] = useState<LiveStatus>("off");
  const [at, setAt] = useState<{ point: LatLng; accuracy: number } | null>(null);
  const watch = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    setAt(null);
    setStatus("off");
  }, []);
  const start = useCallback(() => {
    if (!("geolocation" in navigator)) return setStatus("unavailable");
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    setStatus("asking");
    watch.current = navigator.geolocation.watchPosition(
      ({ coords }) => { setAt({ point: [coords.latitude, coords.longitude], accuracy: coords.accuracy }); setStatus("on"); },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) { setAt(null); setStatus("denied"); }
        else setStatus((current) => current === "on" ? "on" : "unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 },
    );
  }, []);
  useEffect(() => {
    let live = true;
    // Someone who already allowed it isn't asked to tap again.
    void navigator.permissions?.query({ name: "geolocation" }).then((permission) => { if (live && permission.state === "granted") start(); }).catch(() => undefined);
    return () => { live = false; if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); };
  }, [start]);
  return { status, at, start, stop };
}

/** Real map from the customer to the approved location of `canteenId`. */
export function WalkMap({ canteenId, canteenName, className }: { canteenId: string; canteenName: string; className?: string }) {
  const loadLocation = useServerFn(getCanteenLocation);
  const [location, setLocation] = useState<CanteenLocation | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setLocation(undefined);
    loadLocation({ data: { canteenId } })
      .then((answer) => { if (live) setLocation(answer.location?.canteenId === canteenId ? answer.location : null); })
      .catch(() => { if (live) setLocation(null); });
    return () => { live = false; };
  }, [canteenId, loadLocation]);

  if (location === undefined) return <div className={cn("oz-map is-loading", className)} role="status" aria-label="Loading map" />;
  if (!location) return (
    <div className={cn("oz-map is-empty", className)}>
      <MapPin aria-hidden="true" />
      <p><b data-no-translate>{canteenName}</b><span>The map appears here once this canteen's location is approved.</span></p>
    </div>
  );
  return <WalkMapReady key={location.canteenId} location={location} {...(className ? { className } : {})} />;
}

function WalkMapReady({ location, className }: { location: CanteenLocation; className?: string }) {
  const findRoute = useServerFn(getWalkToCanteen);
  const live = useLiveLocation();
  const [kit, setKit] = useState<MapKit | null>(null);
  const [route, setRoute] = useState<WalkRoute | null>(null);
  const [routeState, setRouteState] = useState<"idle" | "loading" | "none">("idle");
  const asked = useRef<{ time: number; point: LatLng } | null>(null);
  const loading = useRef(false);
  const layers = useRef<LayerGroup | null>(null);
  const framed = useRef("");
  const goal: LatLng = [location.latitude, location.longitude];
  const me = live.at?.point ?? null;
  const straight = me ? metresBetween(me, goal) : 0;
  const far = !!me && straight > MAX_WALK_METRES;
  const tall = !!className?.includes("is-tall");
  const arrived = !!me && straight < 25;
  const progress = me && route ? routeProgress(route, me) : null;

  // Ask for a route once, then only after leaving it. The free router allows very few requests.
  useEffect(() => {
    if (!me || far || arrived || loading.current) return;
    const last = asked.current;
    if (last) {
      const moved = metresBetween(last.point, me);
      const lost = route ? routeProgress(route, me).off > Math.max(OFF_ROUTE_METRES, live.at?.accuracy ?? 0) : moved > 100;
      if (!lost || Date.now() - last.time < 20_000) return;
    }
    asked.current = { time: Date.now(), point: me };
    loading.current = true;
    setRouteState("loading");
    findRoute({ data: { canteenId: location.canteenId, latitude: me[0], longitude: me[1] } })
      .then((answer) => { setRoute(answer.route); setRouteState(answer.route ? "idle" : "none"); })
      .catch(() => { setRoute(null); setRouteState("none"); })
      .finally(() => { loading.current = false; });
  }, [me, far, arrived, route, live.at?.accuracy, findRoute, location.canteenId]);

  useEffect(() => {
    if (live.status === "off" || live.status === "denied") { setRoute(null); setRouteState("idle"); asked.current = null; framed.current = ""; }
  }, [live.status]);

  useEffect(() => {
    if (!kit) return;
    const { L, map } = kit;
    layers.current ??= L.layerGroup().addTo(map);
    const group = layers.current.clearLayers();
    if (progress) {
      L.polyline(progress.path, { color: "#fff", weight: 9, opacity: 0.9, interactive: false }).addTo(group);
      L.polyline(progress.path, { color: "#0d0d0d", weight: 5, interactive: false }).addTo(group);
    }
    if (me) {
      const accuracy = live.at?.accuracy ?? 0;
      if (accuracy > 25 && accuracy < 1000) L.circle(me, { radius: accuracy, stroke: false, fillColor: "#0d0d0d", fillOpacity: 0.08, interactive: false }).addTo(group);
      L.marker(me, { icon: L.divIcon({ className: "hz-map-me", iconSize: [20, 20] }), alt: "Your location", keyboard: false }).addTo(group);
    }
    L.marker(goal, { icon: pinIcon(L), alt: location.name, zIndexOffset: 500 }).bindTooltip(location.name, { direction: "top" }).addTo(group);
    // Move the view only when something new appears, so the customer can look around freely.
    const frame = far ? "far" : route ? `route:${asked.current?.time}` : me ? "me" : "goal";
    if (framed.current === frame) return;
    framed.current = frame;
    if (me && !far) map.fitBounds(L.latLngBounds([me, goal, ...(route?.path ?? [])]), { paddingTopLeft: [44, tall ? 90 : 50], paddingBottomRight: [44, tall ? 140 : 26], maxZoom: 18 });
    else map.setView(goal, 17);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, me, route, far]);

  const openMaps = <a href={directionsUrl(location.latitude, location.longitude)} target="_blank" rel="noopener noreferrer">Open in Maps</a>;
  const walk = progress && progress.off < 200 ? progress : route;
  return (
    <>
      <LeafletMap className={cn("oz-map", className)} label={`Map to ${location.name}`} center={goal} zoom={17} onReady={setKit} />
      <div className="oz-walk" data-state={live.status}>
        <span className="oz-walk-icon" aria-hidden="true">{live.status === "on" ? <Footprints /> : <LocateFixed />}</span>
        <div aria-live="polite">
          {live.status === "on" && arrived ? <b>You're at the canteen</b>
            : live.status === "on" && far ? <><b>You're too far to walk</b><span data-no-translate>{formatDistance(straight)}</span></>
            : live.status === "on" && walk ? <><b><span>Walking time</span> <span data-no-translate>{formatWalk(walk.duration)}</span></b><span data-no-translate>{formatDistance(walk.distance)} · {location.name}</span></>
            : live.status === "on" && routeState === "none" ? <><b>Walking route not available</b><span><span data-no-translate>{formatDistance(straight)}</span> <span>in a straight line</span></span></>
            : live.status === "on" || live.status === "asking" ? <b>Finding your walking route…</b>
            : live.status === "denied" ? <><b>Location access is off</b><span>Allow location in your browser settings to see your walking route.</span></>
            : live.status === "unavailable" ? <><b>We can't find your location</b><span>Check that location is turned on, then try again.</span></>
            : <><b>See your walking route</b><span>Your location is used only while this page is open.</span></>}
        </div>
        {live.status === "on" ? (far || routeState === "none" ? openMaps : <button type="button" onClick={live.stop}>Stop</button>)
          : live.status === "denied" ? openMaps
          : live.status !== "asking" && <button type="button" onClick={live.start}>{live.status === "unavailable" ? "Try again" : "Show"}</button>}
      </div>
      <p className="oz-walk-address" data-no-translate>{location.address}</p>
    </>
  );
}

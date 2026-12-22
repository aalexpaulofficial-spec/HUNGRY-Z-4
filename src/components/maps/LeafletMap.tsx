import { useEffect, useRef } from "react";
import type * as Leaflet from "leaflet";
import type { LatLng } from "@/lib/geo";
import { cn } from "@/lib/utils";
import "./maps.css";

export type MapKit = { L: typeof Leaflet; map: Leaflet.Map };

const TILE_URL = import.meta.env["VITE_MAP_TILE_URL"] || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Fix the map</a>';

/** Red HUNGRY Z pin whose tip marks the exact point. */
export function pinIcon(L: typeof Leaflet) {
  return L.divIcon({
    className: "hz-map-pin",
    iconSize: [40, 50],
    iconAnchor: [20, 48],
    tooltipAnchor: [0, -44],
    html: '<svg viewBox="0 0 40 50" aria-hidden="true"><path d="M20 48C8 33 3 26 3 18a17 17 0 0 1 34 0c0 8-5 15-17 30z" fill="#d92400" stroke="#fff" stroke-width="2"/><circle cx="20" cy="18" r="6.500" fill="#fff"/></svg>',
  });
}

/**
 * A real OpenStreetMap map. Leaflet needs the browser, so it is loaded after the page appears.
 * `onReady` receives the map once; the owner component draws on it.
 */
export function LeafletMap({ className, label, center, zoom, onReady }: { className?: string; label: string; center: LatLng; zoom: number; onReady: (kit: MapKit) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const start = useRef({ center, zoom, onReady });
  start.current.onReady = onReady;
  useEffect(() => {
    let live = true;
    let map: Leaflet.Map | undefined;
    let resize: ResizeObserver | undefined;
    void import("leaflet").then((module) => {
      if (!live || !host.current) return;
      const L = (module as { default?: typeof Leaflet }).default ?? module;
      map = L.map(host.current, { scrollWheelZoom: false, zoomControl: false }).setView(start.current.center, start.current.zoom);
      map.attributionControl.setPrefix(false);
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
      L.control.zoom({ position: "topright" }).addTo(map);
      const current = map;
      if (typeof ResizeObserver !== "undefined") {
        resize = new ResizeObserver(() => current.invalidateSize());
        resize.observe(host.current);
      }
      start.current.onReady({ L, map });
    }).catch(() => undefined);
    return () => { live = false; resize?.disconnect(); map?.remove(); };
  }, []);
  return <div className={cn("hz-map", className)} data-no-translate role="region" aria-label={label}><div ref={host} className="h-full w-full" /></div>;
}

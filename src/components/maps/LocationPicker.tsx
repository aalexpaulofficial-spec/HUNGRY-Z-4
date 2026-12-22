import { useEffect, useRef, useState } from "react";
import { LocateFixed, Search } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import type { Marker } from "leaflet";
import { locateCanteenAddress } from "@/lib/maps.functions";
import type { LatLng } from "@/lib/geo";
import { LeafletMap, pinIcon, type MapKit } from "@/components/maps/LeafletMap";

export type PickedLocation = { address: string; point: LatLng | null; confirmed: boolean };
export const emptyLocation: PickedLocation = { address: "", point: null, confirmed: false };

const field = "w-full rounded-2xl border border-input bg-ink-soft px-4 py-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none transition focus:border-primary";
const action = "inline-flex min-h-11 items-center gap-2 rounded-full border border-primary/50 bg-primary/10 px-5 py-2.5 text-sm font-semibold text-foreground transition hover:border-primary disabled:opacity-60";
/** Whole-country view shown until the address is found; it is not a suggestion for the canteen. */
const COUNTRY: { center: LatLng; zoom: number } = { center: [22.8, 79.6], zoom: 4 };

/** The owner types the complete address, it is found on the map, and they drag the pin to the exact spot. */
export function LocationPicker({ value, onChange, error, disabled }: { value: PickedLocation; onChange: (value: PickedLocation) => void; error?: string | undefined; disabled?: boolean }) {
  const locate = useServerFn(locateCanteenAddress);
  const kit = useRef<MapKit | null>(null);
  const marker = useRef<Marker | null>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const searching = useRef(false);
  const searched = useRef("");
  const [busy, setBusy] = useState<"" | "address" | "device">("");
  const [note, setNote] = useState("");

  const place = (point: LatLng, zoom?: number) => {
    latest.current.onChange({ ...latest.current.value, point, confirmed: false });
    if (zoom) kit.current?.map.setView(point, zoom);
  };

  function draw() {
    const ready = kit.current;
    const point = latest.current.value.point;
    if (!ready) return;
    if (!point) { marker.current?.remove(); marker.current = null; return; }
    if (marker.current) { marker.current.setLatLng(point); return; }
    const pin = ready.L.marker(point, { icon: pinIcon(ready.L), draggable: true, autoPan: true, title: "Drag to the exact canteen entrance", alt: "Canteen pin" }).addTo(ready.map);
    pin.on("dragend", () => { const { lat, lng } = pin.getLatLng(); place([lat, lng]); });
    marker.current = pin;
  }
  useEffect(draw, [value.point]);

  async function find(automatic: boolean) {
    const address = value.address.trim();
    if (searching.current || address.length < 10 || (automatic && (value.point || searched.current === address))) return;
    searching.current = true;
    searched.current = address;
    setBusy("address");
    setNote("");
    try {
      const { match } = await locate({ data: { address } });
      if (match) {
        place([match.latitude, match.longitude], match.exact ? 18 : 16);
        setNote(match.exact ? "Address found. Drag the pin to your canteen's entrance." : "We found the area, not the exact building. Drag the pin to your canteen's entrance.");
      } else setNote("We couldn't find this address. Zoom in on the map and tap your canteen to place the pin.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The address search isn't available right now. Tap the map to place the pin.");
    } finally {
      searching.current = false;
      setBusy("");
    }
  }

  function useDevice() {
    if (!navigator.geolocation) return setNote("This device can't share its location. Tap the map to place the pin.");
    setBusy("device");
    setNote("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setBusy(""); place([coords.latitude, coords.longitude], 18); setNote("Pin placed at your current position. Drag it if your canteen is not exactly here."); },
      () => { setBusy(""); setNote("Location access is off. Tap the map to place the pin instead."); },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  return (
    <div className="grid gap-3">
      <textarea rows={3} maxLength={400} value={value.address} disabled={disabled} onChange={(event) => onChange({ ...value, address: event.currentTarget.value, confirmed: false })} onBlur={() => void find(true)} placeholder="Building, street, area, city, state, PIN code" aria-label="Complete canteen address" className={field} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled || !!busy || value.address.trim().length < 10} onClick={() => void find(false)} className={action}><Search className="h-4 w-4 text-primary-bright" aria-hidden="true" />{busy === "address" ? "Finding address…" : "Find on map"}</button>
        <button type="button" disabled={disabled || !!busy} onClick={useDevice} className={action}><LocateFixed className="h-4 w-4 text-primary-bright" aria-hidden="true" />{busy === "device" ? "Finding you…" : "I'm at the canteen now"}</button>
      </div>
      <LeafletMap className="h-72 rounded-2xl border border-border sm:h-80" label="Canteen location map" center={value.point ?? COUNTRY.center} zoom={value.point ? 17 : COUNTRY.zoom} onReady={(ready) => {
        kit.current = ready;
        marker.current = null;
        ready.map.on("click", (event) => { if (!disabled) place([event.latlng.lat, event.latlng.lng]); });
        draw();
      }} />
      <p role="status" className="text-xs text-muted-foreground">{note || "Drag the pin, or tap the map, to mark the exact canteen entrance."}</p>
      <label className="flex items-start gap-3 text-sm text-foreground">
        <input type="checkbox" checked={value.confirmed} disabled={disabled || !value.point || value.address.trim().length < 10} onChange={(event) => onChange({ ...value, confirmed: event.currentTarget.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--primary)]" />
        <span>The address is complete and the pin is on my canteen.</span>
      </label>
      {error && <p role="alert" className="text-xs text-primary-bright">{error}</p>}
    </div>
  );
}

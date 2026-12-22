import type { LatLng } from "@/lib/geo";
import { LeafletMap, pinIcon } from "@/components/maps/LeafletMap";

/** Read-only map with one pin, for checking a location before approving it. */
export function LocationPreview({ title, address, latitude, longitude }: { title: string; address: string; latitude: number; longitude: number }) {
  const point: LatLng = [latitude, longitude];
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2">
        <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">{title}</span>
        <span data-no-translate className="block whitespace-pre-line break-words text-sm text-foreground">{address}</span>
        <a data-no-translate className="text-xs text-primary-bright underline" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=18/${latitude}/${longitude}`}>{latitude.toFixed(6)}, {longitude.toFixed(6)}</a>
      </figcaption>
      <LeafletMap key={`${latitude},${longitude}`} className="h-64 rounded-2xl border border-border" label={`${title} map`} center={point} zoom={17} onReady={({ L, map }) => { L.marker(point, { icon: pinIcon(L), alt: title }).addTo(map); }} />
    </figure>
  );
}

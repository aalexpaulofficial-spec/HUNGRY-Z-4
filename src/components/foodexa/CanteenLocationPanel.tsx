import { useCallback, useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { requestCanteenLocationChange } from "@/lib/hungry.functions";
import { canteenLocationSchema } from "@/lib/geo";
import { LocationPicker, emptyLocation, type PickedLocation } from "@/components/maps/LocationPicker";
import { LocationPreview } from "@/components/maps/LocationPreview";

type Spot = { address: string; latitude: number; longitude: number };
type Request = Spot & { id: string; status: string; review_note: string | null };

/** The owner's approved location, and the only way to change it: a request HUNGRY Z must approve. */
export function CanteenLocationPanel({ canteenId }: { canteenId: string }) {
  const send = useServerFn(requestCanteenLocationChange);
  const [approved, setApproved] = useState<Spot | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<PickedLocation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    const [{ data: canteen, error: canteenError }, { data: latest, error: requestError }] = await Promise.all([
      supabase.from("canteens").select("address,latitude,longitude").eq("id", canteenId).maybeSingle(),
      supabase.from("canteen_location_requests").select("id,address,latitude,longitude,status,review_note").eq("canteen_id", canteenId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (canteenError || requestError) return;
    setApproved(canteen?.address && canteen.latitude != null && canteen.longitude != null ? { address: canteen.address, latitude: canteen.latitude, longitude: canteen.longitude } : null);
    setRequest(latest);
    setReady(true);
  }, [canteenId]);
  useEffect(() => { void load(); }, [load]);

  async function submit() {
    if (!draft) return;
    const parsed = canteenLocationSchema.safeParse({ address: draft.address, latitude: draft.point?.[0], longitude: draft.point?.[1] });
    if (!parsed.success || !draft.confirmed) return setError("Enter the complete address, place the pin and tick the box to confirm.");
    setBusy(true);
    setError("");
    try {
      await send({ data: parsed.data });
      setDraft(null);
      setSent(true);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the location for approval. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return null;
  const pending = request?.status === "pending" ? request : null;
  return (
    <section className="glass-red mt-5 rounded-3xl p-4 sm:p-5" aria-labelledby="canteen-location-title">
      <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary-bright" aria-hidden="true" /><h2 id="canteen-location-title" className="display text-lg">Canteen location</h2></div>
      <p className="mt-1 text-xs text-muted-foreground">Customers see only the address and map pin approved by HUNGRY Z.</p>
      {sent && <p role="status" className="mt-3 rounded-2xl border border-primary/40 bg-primary/10 p-3 text-sm">Location sent. Customers keep seeing the current one until HUNGRY Z approves it.</p>}
      {request?.status === "rejected" && !sent && <p role="status" className="mt-3 rounded-2xl border border-primary/40 bg-primary/10 p-3 text-sm"><span>Your last location request was not approved.</span>{request.review_note && <span data-no-translate> {request.review_note}</span>}</p>}
      {!approved && !pending && !draft && <p className="mt-3 text-sm text-muted-foreground">Your canteen has no approved map location yet. Customers can't see a map until you add one.</p>}
      {!draft && (approved || pending) && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {approved && <LocationPreview title="Approved location" {...approved} />}
          {pending && <LocationPreview title="Waiting for HUNGRY Z approval" address={pending.address} latitude={pending.latitude} longitude={pending.longitude} />}
        </div>
      )}
      {draft ? (
        <div className="mt-4 grid gap-3">
          <LocationPicker value={draft} onChange={setDraft} error={error} disabled={busy} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void submit()} className="rounded-full bg-primary px-6 py-3 text-xs font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Sending…" : "Send for approval"}</button>
            <button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }} className="rounded-full border border-border px-6 py-3 text-xs font-semibold text-muted-foreground">Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => { const from = pending ?? approved; setSent(false); setDraft(from ? { address: from.address, point: [from.latitude, from.longitude], confirmed: false } : emptyLocation); }} className="mt-4 rounded-full border border-primary/50 px-5 py-2.5 text-xs font-semibold text-primary-bright">{approved || pending ? "Request location change" : "Add canteen location"}</button>
      )}
    </section>
  );
}

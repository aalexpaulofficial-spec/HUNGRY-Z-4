import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ShoppingBag } from "lucide-react";
import { saveParcelCharge } from "@/lib/hungry.functions";

/** What each parcel order pays for packaging. Customers see it before they order. */
export function ParcelChargePanel({ charge, onSaved }: { charge: number; onSaved: (charge: number) => void }) {
  const save = useServerFn(saveParcelCharge);
  const [value, setValue] = useState(String(charge));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await save({ data: { parcelCharge: Number(value || 0) } });
      setValue(String(saved.parcel_charge));
      onSaved(saved.parcel_charge);
      setMessage({ text: saved.parcel_charge ? "Parcel charge saved." : "Parcel orders have no extra charge." });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Could not save the parcel charge. Please try again.", failed: true });
    } finally { setSaving(false); }
  }
  return (
    <section className="glass-red mt-5 rounded-3xl p-4 sm:p-5" aria-labelledby="parcel-charge-title">
      <div className="flex items-center gap-2">
        <ShoppingBag className="h-4 w-4 text-primary-bright" aria-hidden="true" />
        <h2 id="parcel-charge-title" className="display text-lg">Parcel Charge</h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Added once to each parcel order for packaging. Customers see it before they pay. Use 0 for no charge.</p>
      <form className="co-parcel" onSubmit={(event) => void submit(event)}>
        <label htmlFor="parcel-charge" className="sr-only">Parcel charge in rupees</label>
        <span><b aria-hidden="true">₹</b><input id="parcel-charge" type="number" inputMode="numeric" min={0} max={200} step={1} required value={value} onChange={(event) => setValue(event.target.value)} data-no-draft /></span>
        <button type="submit" className="co-primary" disabled={saving || Number(value || 0) === charge}>{saving ? "Saving…" : "Save"}</button>
      </form>
      {message && <p role={message.failed ? "alert" : "status"} className={message.failed ? "mt-2 text-xs text-red-500" : "mt-2 text-xs text-muted-foreground"}>{message.text}</p>}
    </section>
  );
}

import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Store } from "lucide-react";
import { saveCollectionMode } from "@/lib/hungry.functions";
import type { CollectionMode } from "@/lib/counter-parts";

const CHOICES: { id: CollectionMode; title: string; text: string }[] = [
  { id: "common", title: "Common Collection Counter", text: "Customers collect everything from one counter. The other counters bring their dishes there." },
  { id: "individual", title: "Individual Counter Collection", text: "Customers collect each dish from the counter that makes it, with the same pickup code." },
];

/** Where customers collect an order with dishes from more than one counter. They always have one cart, one payment and one order. */
export function CollectionModePanel({ mode, onSaved }: { mode: CollectionMode; onSaved: (mode: CollectionMode) => void }) {
  const save = useServerFn(saveCollectionMode);
  const [saving, setSaving] = useState<CollectionMode | null>(null);
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);
  async function choose(next: CollectionMode) {
    if (saving || next === mode) return;
    setSaving(next);
    setMessage(null);
    try {
      onSaved((await save({ data: { mode: next } })).mode);
      setMessage({ text: "Saved. Orders already placed do not change." });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Could not save this setting. Please try again.", failed: true });
    } finally { setSaving(null); }
  }
  return (
    <section className="glass-red mt-5 rounded-3xl p-4 sm:p-5" aria-labelledby="collection-mode-title">
      <div className="flex items-center gap-2">
        <Store className="h-4 w-4 text-primary-bright" aria-hidden="true" />
        <h2 id="collection-mode-title" className="display text-lg">Food Collection</h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Only for orders with dishes from more than one counter.</p>
      <div className="co-modes" role="radiogroup" aria-labelledby="collection-mode-title">
        {CHOICES.map(({ id, title, text }) => (
          <label key={id} data-chosen={(saving ?? mode) === id || undefined}>
            <input type="radio" name="collection-mode" value={id} checked={(saving ?? mode) === id} disabled={!!saving} onChange={() => void choose(id)} data-no-draft />
            <span><b>{title}</b><small>{text}</small></span>
          </label>
        ))}
      </div>
      {message && <p role={message.failed ? "alert" : "status"} className={message.failed ? "mt-2 text-xs text-red-500" : "mt-2 text-xs text-muted-foreground"}>{message.text}</p>}
    </section>
  );
}

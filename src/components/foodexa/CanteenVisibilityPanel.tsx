import { useState } from "react";
import { Eye } from "lucide-react";
import type { Visibility } from "@/lib/access";
import { cn } from "@/lib/utils";

type Props = {
  visibility: string;
  saving: boolean;
  onSave: (visibility: Visibility) => Promise<void>;
};

const options: { value: Visibility; label: string; detail: string; about: string; saved: string }[] = [
  { value: "public", label: "PUBLIC", detail: "Anyone can find it", about: "Shown in the public canteen list. New orders follow your operating hours.", saved: "Your canteen is now public." },
  { value: "private", label: "PRIVATE", detail: "Canteen code only", about: "Hidden from the public canteen list. New customers need your canteen code to join.", saved: "Your canteen is now private." },
  { value: "maintenance", label: "MAINTENANCE", detail: "Pause new orders", about: "New orders are paused. Customers see: This canteen is currently under maintenance. Please check back later. Orders already placed continue as normal.", saved: "Maintenance mode is on. New orders are paused." },
];

export function CanteenVisibilityPanel({ visibility, saving, onSave }: Props) {
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);
  const current = options.find((option) => option.value === visibility);

  async function choose(option: (typeof options)[number]) {
    if (option.value === visibility) return;
    setMessage(null);
    try {
      await onSave(option.value);
      setMessage({ text: option.saved });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Could not save canteen visibility. Please try again.", failed: true });
    }
  }

  return (
    <section className="glass-red mt-5 rounded-3xl p-4 sm:p-5" aria-labelledby="canteen-visibility-title">
      <div className="flex items-center gap-2">
        <Eye className="h-4 w-4 text-primary-bright" aria-hidden="true" />
        <h2 id="canteen-visibility-title" className="display text-lg">Canteen Visibility</h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Choose who can find your canteen, or pause new orders for maintenance.</p>
      <div className="co-choice mt-4 grid grid-cols-3 gap-2" role="group" aria-label="Canteen visibility">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={visibility === option.value}
            disabled={saving}
            onClick={() => void choose(option)}
            className={cn("min-h-11 min-w-0 rounded-2xl border px-1 py-2 text-[11px] font-bold transition disabled:opacity-60 sm:px-2 sm:text-xs", visibility === option.value ? "border-primary bg-primary/10 text-primary-bright" : "border-border text-muted-foreground hover:border-primary/50")}
          >
            {option.label}
            <span className="mt-0.5 block text-[9px] font-normal">{option.detail}</span>
          </button>
        ))}
      </div>
      {current && <p className="mt-3 text-xs text-muted-foreground">{current.about}</p>}
      {message && <p role={message.failed ? "alert" : "status"} className={cn("mt-2 text-xs", message.failed ? "text-red-500" : "text-muted-foreground")}>{message.text}</p>}
    </section>
  );
}

import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { requestRefund } from "@/lib/hungry.functions";
import { REFUND_STATUS_LABELS, refundEmail, refundMessage, refundStage } from "@/lib/order-rules";

export type Refund = { id: string; channel?: string | null; order_id: string | null; amount: number; status: string; requested_by: string; razorpay_refund_id: string | null; initiated_at?: string | null; processing_at?: string | null; admin_note: string | null; refund_reference: string | null; source?: string; created_at: string };

const Email = ({ number, reference }: { number: string; reference: string }) => <a className="font-semibold text-primary-bright underline" href={refundEmail(number, reference)}>official@flamesone.com</a>;

/** What is happening with a refund, in the same words everywhere. */
export function RefundProgress({ refund, number }: { refund: Refund; number: string }) {
  const owed = refund.source === "canteen_cancelled" ? "canteen_cancelled" : refund.source === "late_payment", stage = refundStage(refund);
  return (
    <>
      <p className="font-semibold text-primary-bright">{owed && stage === "requested" ? "Refund under review" : REFUND_STATUS_LABELS[stage] ?? stage} · ₹{refund.amount}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{refundMessage(stage, owed, refund.channel === "counter")}</p>
      {stage === "rejected" && refund.admin_note && <p className="mt-1 text-xs text-muted-foreground" data-no-translate>{refund.admin_note}</p>}
      {stage === "rejected" && <p className="mt-1 text-xs text-muted-foreground"><span>If you have new details, email</span> <Email number={number} reference="" /></p>}
      {refund.refund_reference && <p className="mt-1 break-all text-xs text-muted-foreground"><span>Bank reference (RRN/ARN/UTR)</span>: <strong className="font-mono text-foreground">{refund.refund_reference}</strong></p>}
    </>
  );
}

/** Asks for a refund. HUNGRY Z already knows the payment and amount, so the customer only explains what went wrong. With `oneTapReason` that is known too, and one tap sends the request. */
export function RefundRequest({ purchase, number, reference = "", oneTapReason = "" }: { purchase: { orderId: string } | { subscriptionId: string }; number: string; reference?: string; oneTapReason?: string }) {
  const send = useServerFn(requestRefund);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [state, setState] = useState<"" | "busy" | "sent">("");
  const [error, setError] = useState("");
  async function submit(event?: React.FormEvent) {
    event?.preventDefault();
    if (state) return;
    const why = oneTapReason || reason.trim();
    if (why.length < 10) { setError("Please describe the problem in a few more words."); return; }
    setState("busy");
    setError("");
    try {
      await send({ data: { ...purchase, reason: why } });
      setState("sent");
    } catch (e) {
      setState("");
      setError(e instanceof Error ? e.message.replace(/^\[.*?"message": "([^"]+)".*$/s, "$1") : "Could not send your request. Please try again.");
    }
  }
  if (state === "sent") return <p className="mt-2 text-xs font-semibold" role="status">{refundMessage("requested")}</p>;
  if (oneTapReason) return (
    <>
      <button type="button" className="rd-btn mt-1 w-full" disabled={state === "busy"} onClick={() => void submit()}>{state === "busy" ? "Sending…" : "Request Refund"}</button>
      {error && <p role="alert" className="rd-form-error">{error}</p>}
    </>
  );
  if (!open) return <button type="button" className="mt-2 min-h-9 text-xs font-semibold text-primary-bright underline" onClick={() => setOpen(true)}>Request a refund</button>;
  return (
    <form onSubmit={(event) => void submit(event)} className="mt-3 grid gap-2.5" aria-label="Request a refund">
      <textarea className="rd-input" rows={3} maxLength={480} autoFocus aria-label="What went wrong?" placeholder="What went wrong?" value={reason} onChange={(event) => setReason(event.target.value)} />
      {error && <p role="alert" className="rd-form-error">{error}</p>}
      <div className="flex gap-2.5">
        <button type="submit" className="rd-btn flex-1" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Send request"}</button>
        <button type="button" className="rd-btn-outline" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <p className="text-xs text-muted-foreground"><span>To send photos or other proof, email</span> <Email number={number} reference={reference} /></p>
    </form>
  );
}

/** Refunds on My Subscription: the request, then its live status. */
export function SubscriptionRefund({ row }: { row: { id: string; user_id?: string | null; status: string; invoice_number: string | null; razorpay_payment_id: string | null } }) {
  const [refund, setRefund] = useState<Refund | null | undefined>(undefined);
  const load = useCallback(async () => {
    const { data } = await supabase.from("refunds").select("*").eq("subscription_id", row.id).neq("source", "duplicate_payment").order("created_at", { ascending: false }).limit(1).maybeSingle();
    setRefund((data as Refund | null) ?? null);
  }, [row.id]);
  useEffect(() => {
    void load();
    const channel = supabase.channel(`subscription-refund-${row.id}-${Math.random().toString(36).slice(2)}`).on("postgres_changes", { event: "*", schema: "public", table: "refunds", filter: `subscription_id=eq.${row.id}` }, () => void load()).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load, row.id]);
  const number = row.invoice_number ?? "";
  if (refund) return <div className="rd-notice text-sm"><RefundProgress refund={refund} number={number} /></div>;
  if (refund === undefined || row.status !== "paid") return null;
  return <div><p className="fx-note">Could not use your plan, or charged by mistake? HUNGRY Z reviews every refund request.</p><RefundRequest purchase={{ subscriptionId: row.id }} number={number} reference={row.razorpay_payment_id ?? ""} /></div>;
}

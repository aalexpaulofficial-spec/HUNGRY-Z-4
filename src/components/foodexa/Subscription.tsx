import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, BadgeCheck, CalendarClock, Download, Loader2, LockKeyhole, ShieldCheck, X } from "lucide-react";
import { PageHead } from "@/components/foodexa/UserKit";
import { supabase } from "@/integrations/supabase/client";
import { checkSubscriptionPayment, getMySubscription, startSubscription, verifySubscriptionPayment } from "@/lib/hungry.functions";
import { closeRazorpay, openRazorpay, type CheckoutParams } from "@/lib/razorpay-checkout";
import { watchPayment } from "@/lib/payment-watch";
import { planPeriod, pricePerMonth, rupees, subscriptionDate, type PlanId, type SubscriptionPlan, type SubscriptionRow, type SubscriptionSeller } from "@/lib/subscription-plans";
import { downloadSubscriptionInvoice } from "@/lib/subscription-invoice-pdf";
import { SubscriptionRefund } from "@/components/foodexa/RefundRequest";
import { cn } from "@/lib/utils";

export type MySubscription = { required: boolean; plans: SubscriptionPlan[]; until: string | null; freeLeft: number; history: SubscriptionRow[]; seller: SubscriptionSeller };
type Result = { ok: boolean; message: string };

const UNSURE = "We're still confirming your payment with Razorpay. Please don't pay again. Your subscription will start by itself.";
const DONE: Result = { ok: true, message: "Payment received. Your subscription is active." };
const DAY = 24 * 60 * 60_000;

/** The customer's subscription, kept current while the app is open. */
export function useMySubscription(userId: string | undefined) {
  const load = useServerFn(getMySubscription);
  const [data, setData] = useState<MySubscription | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const asked = useRef(0);
  const refresh = useCallback(async (): Promise<MySubscription | null> => {
    if (!userId) return null;
    const turn = ++asked.current;
    try {
      const next = await load();
      // An older, slower answer must not replace a newer one.
      if (turn === asked.current) { setData(next); setFailed(false); setNow(Date.now()); }
      return next;
    } catch {
      if (turn === asked.current) setFailed(true);
      return null;
    }
  }, [load, userId]);
  /** After a payment: asks again until the new period is there, even on a weak connection. */
  const until = data?.until ?? null;
  const refreshPaid = useCallback(async () => {
    for (let i = 0; i < 4; i++) {
      const next = await refresh();
      if (next?.until && next.until !== until) return;
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }, [refresh, until]);
  useEffect(() => {
    if (!userId) return;
    void refresh();
    const onShow = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onShow);
    const channel = supabase.channel(`subscription-${userId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "subscriptions", filter: `user_id=eq.${userId}` }, () => void refresh()).subscribe();
    // Ordering closes on time, even when the app stays open past the end.
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => { document.removeEventListener("visibilitychange", onShow); window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [refresh, userId]);
  const active = !!data?.until && Date.parse(data.until) > now;
  // Until it has loaded nothing is blocked here: the server decides about every order anyway.
  /** First orders that need no plan. Zero once they are used, or when a plan is active. */
  const freeLeft = data?.required && !active ? data.freeLeft ?? 0 : 0;
  return { data, failed, active, freeLeft, blocked: !!data?.required && !active && !freeLeft, daysLeft: active ? Math.ceil((Date.parse(data!.until!) - now) / DAY) : 0, refresh, refreshPaid };
}
export type SubscriptionState = ReturnType<typeof useMySubscription>;

/** Opens Razorpay for a plan. The answer comes from our server, never from the payment window. */
function useSubscribe() {
  const start = useServerFn(startSubscription);
  const verify = useServerFn(verifySubscriptionPayment);
  const check = useServerFn(checkSubscriptionPayment);
  return useCallback(async (plan: SubscriptionPlan): Promise<Result> => {
    const started = await start({ data: { plan: plan.id, price: plan.price } });
    if (!started.payment) return DONE;
    const p: CheckoutParams = started.payment;
    return new Promise<Result>((resolve) => {
      let settled = false, answered = false, failure = "";
      const finish = (result: Result) => {
        if (settled) return;
        settled = true;
        watch.stop();
        closeRazorpay();
        resolve(result);
      };
      const byState = (state: string): Result => state === "paid" ? DONE : state === "refunding" ? { ok: false, message: "This payment is with our team for a refund. Please don't pay again." } : { ok: false, message: UNSURE };
      const watch = watchPayment({
        check: () => check({ data: { id: p.orderId } }),
        onResolved: (result) => finish(byState(result.state)),
        onLeave: () => finish({ ok: false, message: UNSURE }),
        words: { unpaid: "If money was deducted, don't pay again. Your subscription will start by itself.", leave: "Close" },
      });
      openRazorpay(p, {
        onSuccess: async (r) => {
          if (settled) return;
          answered = true;
          const confirmed = watch.confirm();
          try {
            const out = await verify({ data: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } });
            if (out.state === "paid" || out.state === "refunding") return finish(byState(out.state));
          } catch { /* A dropped connection: keep asking the server below. */ }
          await confirmed;
          finish({ ok: false, message: UNSURE });
        },
        onFailed: (_id, reason) => { failure = reason; },
        onDismiss: async () => {
          if (settled || answered) return;
          answered = true;
          // The customer may have paid and then closed the window, so ask before saying it wasn't paid.
          const last = await watch.confirm(6_000);
          if (!last || last.state === "processing" || last.attempt?.status === "created") return finish({ ok: false, message: UNSURE });
          finish({ ok: false, message: failure ? `Payment failed: ${failure}. You were not charged.` : "Payment not completed. You were not charged." });
        },
      }).catch((e) => finish({ ok: false, message: e instanceof Error ? e.message : "Couldn't open the payment window." }));
    });
  }, [start, verify, check]);
}

function PlanPicker({ sub, renewFrom, current, onPaid, cta }: { sub: SubscriptionState; renewFrom: string | null; current?: string | undefined; onPaid?: () => void; cta: string }) {
  const plans = sub.data?.plans ?? [];
  const subscribe = useSubscribe();
  const [chosen, setChosen] = useState<PlanId | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Result | null>(null);
  const plan = plans.find((p) => p.id === chosen) ?? plans.find((p) => p.id === (current ?? "monthly")) ?? plans[0];
  if (!plan) return <p className="fx-note">No plans are on sale at the moment.</p>;
  async function pay() {
    setBusy(true);
    setNote(null);
    try {
      const result = await subscribe(plan!);
      if (!result.ok || !onPaid) setNote(result);
      if (!result.ok) return void await sub.refresh();
      onPaid?.();
      await sub.refreshPaid();
    } catch (e) {
      setNote({ ok: false, message: e instanceof Error ? e.message : "Couldn't start the payment. Please try again." });
      await sub.refresh(); // Shows a changed price straight away.
    } finally { setBusy(false); }
  }
  return (
    <div className="sub-picker">
      <div className="sub-plans" role="radiogroup" aria-label="Subscription plans">
        {plans.map((p) => {
          const monthly = pricePerMonth(p);
          return (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === plan.id} disabled={busy} onClick={() => { setChosen(p.id); setNote(null); }} className="sub-plan">
              <i aria-hidden="true" />
              <span className="sub-plan-name">{p.name}</span>
              <strong>{rupees(p.price)}</strong>
              <small>{planPeriod(p)}</small>
              {monthly && <small>about {rupees(monthly)}/month</small>}
            </button>
          );
        })}
      </div>
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? "rd-notice" : "rd-form-error"}>{note.message}</p>}
      <button type="button" className="rd-btn sub-cta" disabled={busy} onClick={() => void pay()}>
        {busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Please wait…</> : `${cta} · ${rupees(plan.price)}`}
      </button>
      <p className="sub-fine"><ShieldCheck aria-hidden="true" /><span>{renewFrom ? `The new period starts when this one ends, on ${subscriptionDate(renewFrom)}. ` : ""}One payment through Razorpay. It never renews or charges you by itself.</span></p>
    </div>
  );
}

/** Says early, before the cart is full, what ordering needs. Nothing for members or while ordering is open to everyone. */
export function PlanNote({ sub, onOpen }: { sub: SubscriptionState; onOpen: () => void }) {
  if (!sub.data?.required || sub.active) return null;
  const left = sub.freeLeft;
  return (
    <button type="button" className="sub-note" onClick={onOpen}>
      <BadgeCheck aria-hidden="true" />
      <span>{left > 0
        ? <><b>{left === 1 ? "1 free order left" : `${left} free orders left`}</b><small>No plan needed yet. See plans for later.</small></>
        : <><b>You need a plan to order</b><small>Browsing is free. See plans and prices.</small></>}</span>
      <ArrowRight aria-hidden="true" />
    </button>
  );
}

/** Shown when someone without a subscription tries to order. */
export function SubscribeDialog({ sub, onClose, onSubscribed }: { sub: SubscriptionState; onClose: () => void; onSubscribed: () => void }) {
  const box = useRef<HTMLElement>(null);
  const had = !!sub.data?.history.some((row) => row.status === "paid");
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>(".sub-close")?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab" || !box.current) return;
      const stops = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      const first = stops[0], last = stops[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.({ preventScroll: true }); };
  }, [onClose]);
  // Paid in any way, even on another phone: ordering is open, so the popup is no longer needed.
  useEffect(() => { if (sub.active) onSubscribed(); }, [sub.active, onSubscribed]);
  return createPortal(
    <div className="hz-rd-portal sub-back" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={box} role="dialog" aria-modal="true" aria-labelledby="sub-title" aria-describedby="sub-text" className="rd-dialog sub-dialog">
        <div className="sub-hero">
          <button type="button" onClick={onClose} aria-label="Close" className="oz-round is-glass sub-close"><X aria-hidden="true" /></button>
          <span aria-hidden="true"><LockKeyhole /></span>
          <h2 id="sub-title" className="oz-display">{had ? "Your subscription has ended" : "Subscribe to order"}</h2>
          <p id="sub-text">{sub.freeLeft > 0 ? `You still have ${sub.freeLeft} free ${sub.freeLeft === 1 ? "order" : "orders"}. ` : "Browsing the menu is always free. "}Choose a plan to order food, online or at the counter. No platform fee on any order.</p>
        </div>
        <div className="sub-body">
          {sub.data ? <PlanPicker sub={sub} renewFrom={null} cta="Subscribe Now" /> : <LoadingPlans sub={sub} />}
        </div>
      </section>
    </div>,
    document.body,
  );
}

function LoadingPlans({ sub }: { sub: SubscriptionState }) {
  return sub.failed
    ? <div className="rd-empty"><p>Plans could not be loaded</p><p>Check your connection and try again.</p><button type="button" className="rd-btn mt-3" onClick={() => void sub.refresh()}>Try again</button></div>
    : <p className="fx-note" role="status">Loading plans…</p>;
}

const STATUS = { paid: "Paid", refund_pending: "Refund in progress", refunded: "Refunded", created: "Not paid" } as const;

/** Profile > My Subscription: status, renewal, invoices and payment history. */
export function SubscriptionPage({ sub, customer, paid, onPaid, onBack, onContinue }: { sub: SubscriptionState; customer: { name: string; email: string }; paid: boolean; onPaid: () => void; onBack: () => void; onContinue: () => void }) {
  const { data, active, daysLeft } = sub;
  const [message, setMessage] = useState("");
  const current = data?.history.find((row) => row.status === "paid" && row.starts_at && row.ends_at && Date.parse(row.starts_at) <= Date.now() && Date.parse(row.ends_at) > Date.now());
  const next = data?.history.filter((row) => row.status === "paid" && row.starts_at && Date.parse(row.starts_at) > Date.now()).sort((a, b) => a.starts_at!.localeCompare(b.starts_at!))[0];
  const refundable = data?.history.find((row) => row.status === "refund_pending") ?? current;
  const page = useRef<HTMLDivElement>(null);
  // A payment confirmed late, while this page is open, counts just the same.
  const seen = useRef<MySubscription | null>(null);
  useEffect(() => {
    if (seen.current && data?.until && Date.parse(data.until) > Date.parse(seen.current.until ?? "1970-01-01")) onPaid();
    seen.current = data;
  }, [data, onPaid]);
  useEffect(() => { if (paid) page.current?.closest(".rd-sheet")?.scrollTo?.({ top: 0, behavior: "smooth" }); }, [paid]);
  async function invoice(row: SubscriptionRow) {
    if (!data) return;
    setMessage(await downloadSubscriptionInvoice(row, customer, data.seller) ? "Invoice downloaded as a PDF." : "Could not download the invoice in this browser.");
  }
  return (
    <div className="fx-order" ref={page}>
      <PageHead title="My Subscription" onBack={onBack} />
      <div className="oz-order-sheet is-flat oz-stagger sub-page">
        {!data ? <LoadingPlans sub={sub} /> : (
          <>
            <section className={cn("sub-status", active && "is-active")} aria-label="Status">
              <span aria-hidden="true">{active ? <BadgeCheck /> : <CalendarClock />}</span>
              <div>
                <h3 className="oz-display">{active ? `${current?.plan_name ?? "Subscription"} active` : data.history.length ? "Subscription ended" : "No subscription yet"}</h3>
                {active ? (
                  <>
                    {paid && <p role="status">Payment received. Thank you!</p>}
                    <p>You can order until <b>{subscriptionDate(data.until!)}</b></p>
                    <p>{daysLeft} {daysLeft === 1 ? "day" : "days"} left{next && <> · {next.plan_name} starts on {subscriptionDate(next.starts_at!)}</>}</p>
                  </>
                ) : <p>{paid ? "Payment received. Updating your subscription…" : sub.freeLeft > 0 ? `You can still place ${sub.freeLeft} free ${sub.freeLeft === 1 ? "order" : "orders"}. After that, choose a plan.` : data.required ? "Choose a plan to place new orders. Browsing stays free." : "Ordering is open to everyone at the moment."}</p>}
              </div>
              {(active || paid) && <button type="button" className="sub-continue" onClick={onContinue}>Continue Ordering<ArrowRight aria-hidden="true" /></button>}
            </section>
            <h3 className="fx-h">{active ? "Renew or extend" : "Choose a plan"}</h3>
            <PlanPicker sub={sub} renewFrom={active ? data.until : null} current={active ? current?.plan_id : undefined} onPaid={onPaid} cta={active ? "Renew" : "Subscribe Now"} />
            <h3 className="fx-h">Payment history</h3>
            {message && <p className="rd-notice" role="status">{message}</p>}
            {!data.history.length ? <p className="fx-note">Your payments and invoices will appear here.</p> : (
              <ul className="sub-history">
                {data.history.map((row) => (
                  <li key={row.id}>
                    <div>
                      <p><b>{row.plan_name}</b> · {rupees(row.amount)}</p>
                      <p className="fx-note">{row.starts_at && row.ends_at && `${subscriptionDate(row.starts_at)} – ${subscriptionDate(row.ends_at)}`}</p>
                      <p className="fx-note">{row.invoice_number} · {STATUS[row.status]}</p>
                    </div>
                    <button type="button" className="oz-round" aria-label={`Download invoice ${row.invoice_number}`} title="Download invoice" onClick={() => void invoice(row)}><Download aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            )}
            {refundable && <SubscriptionRefund key={refundable.id} row={refundable} />}
          </>
        )}
      </div>
    </div>
  );
}

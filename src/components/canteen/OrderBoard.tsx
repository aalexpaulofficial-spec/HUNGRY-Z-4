import { dashboardDate } from "@/lib/dashboard-language";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Banknote, BellRing, Check, CookingPot, Clock3, MapPin, PackageX, Plus, Printer, ShoppingBag, SlidersHorizontal, Ticket, Timer, UtensilsCrossed, X } from "lucide-react";
import { LeafletMap } from "@/components/maps/LeafletMap";
import { ORDER_DELAY_STEPS, LATE_FOR_CANTEEN, UNDO_READY_SECONDS, clockText, counterPaymentDue, counterSecondsLeft, isPaymentLocked, needsCounterPayment, orderCountdownEnd, orderLane, lateFood, lateNote, canRecoverPayment, cancelReason } from "@/lib/order-rules";
import { countersOf, eachCounter, linesOfPart, openCounters, partsOf, type CounterPart } from "@/lib/counter-parts";
import { foodImage } from "@/lib/foodexa-images";
import type { MenuItem } from "@/lib/access";
import type { StaffCollection } from "@/lib/canteen-staff";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export type Order = { id: string; order_number: string; customer_name: string; customer_role: "student" | "faculty" | "guest"; lines: { id?: string; name: string; qty: number; price: number }[]; subtotal: number; total: number; discount: number; pickup_code: string; counter: string; status: string; created_at: string; order_type: string; payment_method: string; payment_status: string; bill_print_confirmed_at: string | null; completion_workflow: string | null; food_received_confirmed_at: string | null; prep_minutes?: number | null; preparing_started_at?: string | null; prep_delay_minutes?: number | null; parcel_charge?: number | null; payment_due_at?: string | null; ready_at?: string | null; ready_by?: string | null; cancel_reason?: string | null; counter_parts?: CounterPart[] | null; collection_mode?: string | null };

export type OrderActions = {
  busy: boolean; printing: boolean;
  onPrint: () => void; onComplete: () => void; onCancel: () => void; onUncollected: () => void; canMarkUncollected: boolean; onDelay: (minutes: 5 | 10 | 15) => void;
  onReady: () => void; onCannotMake: () => void;
  onConfirmPayment: () => void; onRecoverPayment: () => void; onRefundGiven: () => void;
};
export type CanteenSpot = { address: string; latitude: number; longitude: number };

const rupees = (value: number) => `\u20b9${Number(value || 0).toLocaleString("en-IN")}`;
const typeLabel = (type: string) => type === "parcel" ? "Parcel" : "Dine In";
export const orderTime = (value: string) => dashboardDate(value, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

function useSecondTicker(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/** Where an order stands right now, including its live countdown. */
function useOrderStage(order: Order) {
  const lane = orderLane(order);
  const counting = order.status === "placed" || order.status === "preparing";
  const paying = order.status === "pending_payment";
  const end = counting ? orderCountdownEnd(order) : null;
  const now = useSecondTicker(end !== null || paying);
  const remaining = end === null ? null : Math.max(0, end - now);
  /** The estimate is over. Only the kitchen knows if the food is ready. */
  const overdue = remaining === 0;
  const seconds = Math.ceil((remaining ?? 0) / 1000);
  const clock = remaining === null ? "\u2014" : `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const late = lateFood(order, now);
  const stage = order.status === "cancelled" ? "cancelled" as const : order.status === "uncollected" ? "uncollected" as const : lane === "completed" ? "completed" as const : lane === "payment" ? "payment" as const : order.status === "ready" ? "collect" as const : "cooking" as const;
  return {
    stage, clock, counting, overdue,
    /** An unpaid counter order is kept until then. */
    heldUntil: paying ? dashboardDate(new Date(counterPaymentDue(order)).toISOString(), { hour: "numeric", minute: "2-digit" }) : "",
    /** The time left to pay at the counter, the same countdown the customer sees. */
    payClock: paying ? clockText(counterSecondsLeft(order, now)) : "",
    payLabel: paying && counterSecondsLeft(order, now) === 0 ? "Time is up" : "Time left to pay",
    active: lane === "payment" || lane === "new" || lane === "awaiting",
    delayed: Number(order.prep_delay_minutes) || 0,
    /** The 10 extra minutes to tap Ready, the same countdown the customer sees. */
    lateClock: late ? clockText(late.left) : "",
    /** What the late note says, or null while nothing is late. */
    late: late && lateNote(late.left),
    /** Paid food that is not made yet, or that nobody marked Ready: the canteen can still say that it can't make it. */
    canStop: isPaymentLocked(order) && (stage === "cooking" || (stage === "collect" && !order.ready_by)),
    /** The customer still has to pay at the counter. */
    due: needsCounterPayment(order),
    /** An admin approved a refund of money that was paid at the counter. */
    /** A counter order that ended because nobody confirmed its payment. For 30 minutes the canteen can still say that it was paid. */
    recoverable: canRecoverPayment(order),
    refundDue: order.payment_method === "counter" && order.payment_status === "refund_pending",
  };
}

/** A bill that was printed while the food was cooking is not printed a second time. */
const completeLabel = (order: Order) => order.bill_print_confirmed_at ? "Complete Order" : "Print Bill & Complete Order";
const paymentText = (order: Order) => order.payment_status === "paid" ? (order.payment_method === "razorpay" ? "Paid online" : "Paid at counter")
  : order.payment_status === "refunded" ? "Refunded" : order.payment_status === "refund_pending" ? "Refund started"
  : needsCounterPayment(order) ? "Awaiting Payment" : "Not paid";

export function FoodPhoto({ image, className }: { image?: string | null | undefined; className?: string }) {
  const src = foodImage(image);
  return <span className={cn("co-photo", className)}>{src ? <img src={src} alt="" loading="lazy" /> : <UtensilsCrossed aria-hidden="true" />}</span>;
}

/** Finds the canteen's own photo for an ordered dish. */
export function useDishPhotos(menu: MenuItem[]) {
  return useMemo(() => {
    const byKey = new Map<string, string>();
    for (const item of menu) if (foodImage(item.image)) { byKey.set(item.id, item.image); byKey.set(item.name.trim().toLowerCase(), item.image); }
    return (line: { id?: string; name: string }) => (line.id && byKey.get(line.id)) || byKey.get(line.name.trim().toLowerCase()) || null;
  }, [menu]);
}

/** Less frequent actions: running late, reprint and cancel. */
function OrderMenu({ order, actions }: { order: Order; actions: OrderActions }) {
  const { active, counting, delayed, stage, canStop, overdue } = useOrderStage(order);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const run = (action: () => void) => () => { setOpen(false); action(); };
  return (
    <div className="co-order-menu" ref={ref}>
      <button type="button" aria-label={`More actions for ${order.order_number}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><SlidersHorizontal aria-hidden="true" /></button>
      {open && <div role="menu" className="co-menu-list">
        {(stage === "completed" || (order.bill_print_confirmed_at && order.status !== "cancelled" && stage !== "cooking")) && <button type="button" role="menuitem" disabled={actions.printing || actions.busy} onClick={run(actions.onPrint)}><Printer aria-hidden="true" /> {order.bill_print_confirmed_at ? "Reprint bill" : "Print Bill"}</button>}
        {counting && stage === "cooking" && !overdue && ORDER_DELAY_STEPS.map((minutes) => <button key={minutes} type="button" role="menuitem" disabled={actions.busy || delayed >= 60} onClick={run(() => actions.onDelay(minutes))}><Timer aria-hidden="true" /> Running late: +{minutes} min</button>)}
        {actions.canMarkUncollected && <button type="button" role="menuitem" disabled={actions.busy} onClick={run(actions.onUncollected)}><PackageX aria-hidden="true" /> Mark Uncollected</button>}
        {active && !isPaymentLocked(order) && <button type="button" role="menuitem" className="is-danger" disabled={actions.busy} onClick={run(actions.onCancel)}><X aria-hidden="true" /> Cancel order</button>}
        {canStop && <button type="button" role="menuitem" className="is-danger" disabled={actions.busy} onClick={run(actions.onCannotMake)}><CookingPot aria-hidden="true" /> Can't make this</button>}
        {stage === "collect" && !canStop && !actions.canMarkUncollected && <p>No more actions for this order.</p>}
        {stage === "uncollected" && !order.bill_print_confirmed_at && <p>No more actions for this order.</p>}
        {order.status === "cancelled" && <p>This order was cancelled.</p>}
      </div>}
    </div>
  );
}

/** Order type, payment method and payment status at a glance. */
function OrderTags({ order }: { order: Order }) {
  const paid = order.payment_status === "paid";
  return <p className="co-tags">
    <span className={cn(order.order_type === "parcel" && "is-parcel")}>{order.order_type === "parcel" ? <ShoppingBag aria-hidden="true" /> : <UtensilsCrossed aria-hidden="true" />}<span>{typeLabel(order.order_type)}</span></span>
    <span>{order.payment_method === "razorpay" ? "UPI" : "Pay at Counter"}</span>
    <span className={paid ? "is-paid" : "is-unpaid"}>{paid ? "Paid" : paymentText(order)}</span>
  </p>;
}

export function OrderCard({ order, photoOf, selected, highlighted, onSelect, actions }: { order: Order; photoOf: ReturnType<typeof useDishPhotos>; selected: boolean; highlighted: boolean; onSelect: () => void; actions: OrderActions }) {
  const { stage, clock, active, delayed, due, refundDue, recoverable, overdue, payClock, payLabel, lateClock, late } = useOrderStage(order);
  const items = order.lines.reduce((sum, line) => sum + line.qty, 0);
  const shown = order.lines.length > 4 ? order.lines.slice(0, 3) : order.lines;
  return (
    <article id={`order-${order.id}`} className="co-card co-order" data-stage={stage} data-selected={selected || undefined} data-highlighted={highlighted || undefined} aria-label={`Order ${order.order_number}`} onClick={(event) => { if (!(event.target as HTMLElement).closest(".co-order-foot button")) onSelect(); }}>
      <header className="co-order-head">
        <button type="button" className="co-order-id" aria-pressed={selected} data-no-translate>{order.order_number}</button>
        {order.pickup_code && <span className="co-badge" title="Pickup code"><Ticket aria-hidden="true" /><span className="sr-only">Pickup code</span><b data-no-translate>{order.pickup_code}</b></span>}
        <p className="co-order-date"><span data-no-translate>{orderTime(order.created_at)}</span></p>
      </header>
      <OrderTags order={order} />
      <ul className="co-lines">
        {shown.map((line, index) => <li key={`${line.name}-${index}`}><FoodPhoto image={photoOf(line)} /><span className="co-line-name" data-no-translate><strong>{line.name}</strong><small>x{line.qty}</small></span><b data-no-translate>{rupees(line.price * line.qty)}</b></li>)}
        {shown.length < order.lines.length && <li className="co-lines-more"><span>+{order.lines.length - shown.length} more items</span></li>}
      </ul>
      <dl className="co-band">
        <div><dt data-no-translate className="co-band-name">{order.customer_name}</dt><dd data-no-translate>{countersOf(order).join(" + ")}</dd></div>
        {stage === "payment" && payClock ? <div><dt>{payLabel}</dt><dd role="timer" aria-live="off" className="co-clock is-due" data-no-translate>{payClock}</dd></div>
          : lateClock ? <div><dt>{LATE_FOR_CANTEEN.label}</dt><dd role="timer" aria-live="off" className="co-clock is-due">{lateClock}</dd></div>
          : stage === "cooking" && overdue ? <div><dt>Time is up</dt><dd className="is-due">Is it ready?</dd></div>
          : stage === "cooking" ? <div><dt>Ready in</dt><dd role="timer" aria-live="off" className="co-clock">{delayed > 0 && <small>+{delayed} min</small>}{clock}</dd></div>
          : stage === "collect" ? <div><dt>Status</dt><dd className="is-now">Ready</dd></div>
          : <div><dt>Payment</dt><dd>{paymentText(order)}</dd></div>}
      </dl>
      {late && <p className="co-late-note"><b>{late.title}</b>{" "}<span>{late.text}</span></p>}
      {cancelReason(order) && <p className="co-late-note"><span>{cancelReason(order)}</span></p>}
      <footer className="co-order-foot">
        <div className="co-order-total"><small className={cn(active && due && "is-due")}>{active && due ? "Unpaid" : `x${items} Item`}</small><strong data-no-translate>{rupees(order.total)}</strong></div>
        {refundDue ? <button type="button" disabled={actions.busy} onClick={actions.onRefundGiven} className="co-outline is-accent"><Banknote aria-hidden="true" /><span>Refund given</span></button>
          : recoverable ? <button type="button" disabled={actions.busy} onClick={actions.onRecoverPayment} className="co-outline is-confirm"><Banknote aria-hidden="true" /><span>Payment received</span></button>
          : stage === "payment" ? <button type="button" disabled={actions.busy} onClick={actions.onConfirmPayment} className="co-outline is-confirm"><Check aria-hidden="true" /><span>Confirm Payment</span></button>
          : active ? <div className="co-order-buttons">
          {stage === "cooking" ? <>
            <button type="button" className="co-outline is-print" disabled={actions.printing || actions.busy} onClick={actions.onPrint} aria-label={order.bill_print_confirmed_at ? "Reprint bill" : "Print Bill"} title={order.bill_print_confirmed_at ? "Reprint bill" : "Print Bill"}><Printer aria-hidden="true" /></button>
            <button type="button" disabled={actions.busy} onClick={actions.onReady} className="co-outline is-confirm"><BellRing aria-hidden="true" /><span>Ready</span></button>
          </>
            : <button type="button" disabled={actions.printing || actions.busy} onClick={actions.onComplete} className="co-outline is-confirm is-complete">{order.bill_print_confirmed_at ? <Check aria-hidden="true" /> : <Printer aria-hidden="true" />}<span>{completeLabel(order)}</span></button>}
        </div> : stage === "cancelled" ? <span className="co-outline is-red"><X aria-hidden="true" /> Cancelled</span> : stage === "uncollected" ? <span className="co-outline is-red"><PackageX aria-hidden="true" /> Uncollected</span> : <span className="co-outline is-green"><Check aria-hidden="true" /> Completed</span>}
      </footer>
    </article>
  );
}

const HEADLINE = { payment: "Waiting for the customer to pay at the counter", cooking: "The order is being prepared", collect: "The order is ready to collect!", completed: "The order was collected", uncollected: "The order was not collected", cancelled: "This order was cancelled." } as const;

function PickupMap({ spot, onAddLocation }: { spot: CanteenSpot | null | undefined; onAddLocation: () => void }) {
  if (spot === undefined) return <div className="co-track-map" aria-hidden="true" />;
  if (!spot) return <div className="co-track-map is-empty"><MapPin aria-hidden="true" /><p>No approved map location yet.</p><button type="button" onClick={onAddLocation}><Plus aria-hidden="true" /> Add location</button></div>;
  return <div className="co-track-map"><LeafletMap className="h-full" label="Pickup location map" center={[spot.latitude, spot.longitude]} zoom={16} onReady={({ L, map }) => {
    L.marker([spot.latitude, spot.longitude], { icon: L.divIcon({ className: "co-map-dot", iconSize: [18, 18], html: "" }), alt: "Pickup location" }).addTo(map);
  }} /></div>;
}

/** The right-hand "Track Order" panel. On small screens it opens as a sheet. */
export function TrackOrderPanel({ order, photoOf, spot, actions, open, onClose, onAddLocation, empty }: { order: Order | null; photoOf: ReturnType<typeof useDishPhotos>; spot: CanteenSpot | null | undefined; actions: OrderActions | null; open: boolean; onClose: () => void; onAddLocation: () => void; empty?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, onClose]);
  return (
    <div className="co-track-wrap" data-open={open || undefined} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="co-card co-track" aria-label="Track Order">
        <header><h2>Track Order</h2>{order && actions && <OrderMenu key={order.id} order={order} actions={actions} />}<button type="button" className="co-track-close" aria-label="Close order details" onClick={onClose}><X aria-hidden="true" /></button></header>
        <PickupMap spot={spot} onAddLocation={onAddLocation} />
        {order && actions ? <TrackBody order={order} photoOf={photoOf} actions={actions} /> : <div className="co-track-empty">{empty ?? <p>Select an order to see its details.</p>}</div>}
      </aside>
    </div>
  );
}

/** Which staff members handed the order over, one for each counter that gave food. Nothing is shown when the owner did it. */
function CollectedBy({ orderId }: { orderId: string }) {
  const [rows, setRows] = useState<StaffCollection[]>([]);
  useEffect(() => {
    let active = true;
    setRows([]);
    void supabase.from("canteen_order_collections" as never).select("*").eq("order_id", orderId).order("collected_at").then(({ data }) => { if (active) setRows((data ?? []) as unknown as StaffCollection[]); });
    return () => { active = false; };
  }, [orderId]);
  return <>{rows.map((row) => <small key={row.counter}><span>Collected by</span> <span data-no-translate>{row.staff_name} ({row.staff_code}) · {row.counter} · {orderTime(row.collected_at)}</span></small>)}</>;
}

/** What each counter makes for one order, and how far it is. */
function CounterParts({ order }: { order: Order }) {
  const parts = partsOf(order);
  if (parts.length < 2) return null;
  const waiting = order.status === "placed" || order.status === "preparing";
  return <>
    <h3>Counters</h3>
    <p className="co-track-note">{eachCounter(order) ? "The customer collects from each counter." : <><span>The customer collects everything at</span> <b data-no-translate>{order.counter}</b></>}</p>
    <ul className="co-parts">{parts.map((part) => <li key={part.counter} data-done={part.collected_at || part.ready_at || !waiting ? true : undefined}>
      <span><b data-no-translate>{part.counter}</b><small data-no-translate>{linesOfPart(order.lines, part).map((line) => `${line.qty} × ${line.name}`).join(", ")}</small></span>
      <em>{part.collected_at ? "Collected" : order.status === "cancelled" ? "Cancelled" : part.ready_at || !waiting ? "Ready" : "Preparing"}</em>
    </li>)}</ul>
  </>;
}

function TrackBody({ order, photoOf, actions }: { order: Order; photoOf: ReturnType<typeof useDishPhotos>; actions: OrderActions }) {
  const { stage, clock, active, due, delayed, refundDue, recoverable, overdue, heldUntil, payClock, payLabel, canStop, lateClock, late } = useOrderStage(order);
  const printed = !!order.bill_print_confirmed_at;
  return <>
    <p className="co-track-headline">{cancelReason(order) || (stage === "cooking" && overdue ? "The time is up. Is it ready?" : HEADLINE[stage])}</p>
    {late && <p className="co-late-note"><b>{late.title}</b>{" "}<span>{late.text}</span></p>}
    <ol className="co-timeline" data-stage={stage}>
      <li className="is-done"><Clock3 aria-hidden="true" /><strong>{stage === "payment" && payClock ? <><span>{payLabel}</span> <span role="timer" aria-live="off" data-no-translate>{payClock}</span></> : stage === "cooking" && !overdue ? <><span>Ready in</span> <span data-no-translate>{clock}</span></> : lateClock ? <><span>{LATE_FOR_CANTEEN.label}</span> <span data-no-translate>{lateClock}</span></> : <span data-no-translate>{order.order_number}</span>}</strong><small data-no-translate>{order.customer_name} · {countersOf(order).join(" + ")}</small>{stage === "payment" && heldUntil && <small><span>Held until</span> <span data-no-translate>{heldUntil}</span></small>}{delayed > 0 && active && <small>Delayed by {delayed} min · customer told</small>}</li>
      {order.payment_method === "counter" && <li className={cn(isPaymentLocked(order) && "is-done")}><i aria-hidden="true" /><span>{isPaymentLocked(order) ? "Payment confirmed" : "Payment not confirmed"}</span></li>}
      <li className={cn(printed && "is-done")}><i aria-hidden="true" /><span>{printed ? "Bill printed" : "Bill not printed"}</span></li>
      <li className={cn(stage === "completed" && "is-done")}><MapPin aria-hidden="true" /><span>{stage === "cancelled" ? "Cancelled" : stage === "uncollected" ? "Uncollected" : stage === "completed" ? "Collected" : "Awaiting Collection"}{order.status === "collected" && <CollectedBy orderId={order.id} />}</span></li>
    </ol>
    <dl className="co-track-facts">
      {order.pickup_code && <div><dt>Pickup code</dt><dd data-no-translate>{order.pickup_code}</dd></div>}
      <div><dt>Order Type</dt><dd>{typeLabel(order.order_type)}</dd></div>
      <div><dt>Payment Method</dt><dd>{order.payment_method === "razorpay" ? "UPI" : "Pay at Counter"}</dd></div>
      <div><dt>Payment</dt><dd className={cn(active && due && "is-due")}>{paymentText(order)}</dd></div>
      {!!order.parcel_charge && <div><dt>Parcel charge</dt><dd data-no-translate>{rupees(order.parcel_charge)}</dd></div>}
      <div><dt>Total</dt><dd data-no-translate>{rupees(order.total)}</dd></div>
    </dl>
    <h3>Order Selections</h3>
    <ul className="co-selections" data-no-translate>{order.lines.map((line, index) => <li key={`${line.name}-${index}`}><FoodPhoto image={photoOf(line)} className="is-square" /><span><strong>{line.name}</strong><small>{line.qty} × {rupees(line.price)}</small></span></li>)}</ul>
    <CounterParts order={order} />
    {recoverable ? <div className="co-track-actions">
      <p className="co-track-note">Did the customer pay before the order was cancelled? For 30 minutes you can confirm it here, and the order continues.</p>
      <button type="button" className="co-primary" disabled={actions.busy} onClick={actions.onRecoverPayment}><Banknote aria-hidden="true" /> <span>Payment received</span> <span data-no-translate>{rupees(order.total)}</span></button>
    </div> : refundDue ? <div className="co-track-actions">
      <p className="co-track-note">HUNGRY Z approved a refund. Give the customer the money, then confirm it here.</p>
      <button type="button" className="co-primary" disabled={actions.busy} onClick={actions.onRefundGiven}><Banknote aria-hidden="true" /> <span>Refund given</span> <span data-no-translate>{rupees(order.total)}</span></button>
    </div> : stage === "payment" ? <div className="co-track-actions">
      <p className="co-track-note">Take the payment first. Preparation starts when you confirm it.</p>
      <button type="button" className="co-primary" disabled={actions.busy} onClick={actions.onConfirmPayment}><Check aria-hidden="true" /> <span>Confirm Payment</span> <span data-no-translate>{rupees(order.total)}</span></button>
      <button type="button" className="co-secondary" disabled={actions.busy} onClick={actions.onCancel}><X aria-hidden="true" /> Cancel order</button>
    </div> : active && <div className="co-track-actions">
      {stage === "cooking" && <button type="button" className="co-primary" disabled={actions.busy} onClick={actions.onReady}><BellRing aria-hidden="true" /> Ready</button>}
      {stage === "cooking" && <button type="button" className="co-secondary" disabled={actions.printing || actions.busy} onClick={actions.onPrint}><Printer aria-hidden="true" /> <span>{order.bill_print_confirmed_at ? "Reprint bill" : "Print Bill"}</span></button>}
      {stage === "collect" && <button type="button" className="co-primary" disabled={actions.printing || actions.busy} onClick={actions.onComplete}>{order.bill_print_confirmed_at ? <Check aria-hidden="true" /> : <Printer aria-hidden="true" />} <span>{completeLabel(order)}</span></button>}
      {canStop && <button type="button" className="co-secondary is-danger" disabled={actions.busy} onClick={actions.onCannotMake}><CookingPot aria-hidden="true" /> Can't make this</button>}
      {actions.canMarkUncollected && <button type="button" className="co-secondary" disabled={actions.busy} onClick={actions.onUncollected}><PackageX aria-hidden="true" /> Mark Uncollected</button>}
    </div>}
  </>;
}

/** `part`: only this counter's dishes are done, and the customer was not told yet. */
export type ReadyTap = { id: string; number: string; at: number; part?: boolean };
/** Says that the customer was told, and takes a mistaken Ready back for a short time. */
export function UndoReady({ tap, busy, onUndo, onOver }: { tap: ReadyTap; busy: boolean; onUndo: () => void; onOver: () => void }) {
  const now = useSecondTicker(true);
  const left = Math.max(0, Math.ceil(UNDO_READY_SECONDS - (now - tap.at) / 1000));
  const over = useRef(onOver);
  over.current = onOver;
  useEffect(() => { if (!left) over.current(); }, [left]);
  return <p className="co-notice" role="status"><span>{tap.part ? `${tap.number}: your dishes are done. The customer is told when everything is ready.` : `${tap.number} is ready. The customer has been told.`}</span>{" "}
    <button type="button" className="co-link co-undo" disabled={busy} onClick={onUndo}>Undo</button></p>;
}

/** The last step: the owner types the code the customer shows. The server checks it, completes the order, and the bill prints. */
export function CompleteOrderDialog({ order, onClose, onConfirm }: { order: Order; onClose: () => void; onConfirm: (code: string, counters?: string[]) => Promise<void> }) {
  const title = useId();
  const [code, setCode] = useState("");
  /** Counters that still have food, when the customer collects from each counter. */
  const open = eachCounter(order) ? openCounters(order, "collected_at") : [];
  const [given, setGiven] = useState<string[]>(open);
  const partly = open.length > 0 && given.length < open.length;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  useEffect(() => {
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape" && !sending.current) onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try { await onConfirm(code, open.length ? given : undefined); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again."); }
    finally { sending.current = false; setBusy(false); }
  }
  return (
    <div className="co-modal" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <form className="co-card co-staff-issued is-left" role="dialog" aria-modal="true" aria-labelledby={title} onSubmit={(event) => void submit(event)}>
        <header><h2 id={title}>Check the pickup code</h2><button type="button" className="co-round" aria-label="Close" disabled={busy} onClick={onClose}><X aria-hidden="true" /></button></header>
        <p><b data-no-translate>{order.customer_name}</b> · <span data-no-translate>{order.order_number}</span></p>
        <div className="co-code-field"><label htmlFor={`${title}-code`}>Pickup code the customer shows you</label><span><input id={`${title}-code`} className="is-pickup" required inputMode="numeric" autoComplete="off" maxLength={12} autoFocus value={code} onChange={(event) => setCode(event.target.value.replace(/\s/g, ""))} data-no-draft /></span></div>
        {open.length > 1 && <fieldset className="co-sold-out"><legend>Which counters are handing over their food now?</legend>
          {open.map((counter) => <label key={counter}><input type="checkbox" checked={given.includes(counter)} disabled={busy} onChange={(event) => setGiven((now) => event.target.checked ? [...now, counter] : now.filter((other) => other !== counter))} /><span data-no-translate>{counter}</span></label>)}
        </fieldset>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="co-primary" disabled={busy || !code || (open.length > 0 && !given.length)}>{order.bill_print_confirmed_at || partly ? <Check aria-hidden="true" /> : <Printer aria-hidden="true" />} <span>{busy ? "Checking…" : partly ? "Hand over this food" : completeLabel(order)}</span></button>
      </form>
    </div>
  );
}

/** Ends a paid order the canteen can't make. The dishes that ran out are taken off the menu, and an admin approves the refund. */
export function CannotMakeDialog({ order, onClose, onConfirm }: { order: Order; onClose: () => void; onConfirm: (soldOut: string[]) => Promise<void> }) {
  const title = useId();
  const dishes = [...new Map(order.lines.filter((line) => line.id).map((line) => [line.id!, line.name])).entries()];
  const [soldOut, setSoldOut] = useState<string[]>(() => dishes.length === 1 ? [dishes[0]![0]] : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  useEffect(() => {
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape" && !sending.current) onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  async function confirm() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try { await onConfirm(soldOut); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again."); }
    finally { sending.current = false; setBusy(false); }
  }
  return (
    <div className="co-modal" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="co-card co-staff-issued is-left" role="dialog" aria-modal="true" aria-labelledby={title}>
        <header><h2 id={title}>Can't make this order?</h2><button type="button" className="co-round" aria-label="Close" disabled={busy} onClick={onClose}><X aria-hidden="true" /></button></header>
        <p><b data-no-translate>{order.customer_name}</b> · <span data-no-translate>{order.order_number}</span> · <span data-no-translate>{rupees(order.total)}</span></p>
        {dishes.length > 0 && <fieldset className="co-sold-out"><legend>Which dishes ran out?</legend>
          {dishes.map(([id, name]) => <label key={id}><input type="checkbox" checked={soldOut.includes(id)} disabled={busy} onChange={(event) => setSoldOut((now) => event.target.checked ? [...now, id] : now.filter((other) => other !== id))} /><span data-no-translate>{name}</span></label>)}
        </fieldset>}
        <p>The whole order is cancelled and the customer is told. HUNGRY Z approves the refund. Ticked dishes are marked sold out until you turn them on again.</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" className="co-primary" disabled={busy} onClick={() => void confirm()}>{busy ? "Please wait…" : "Cancel order and ask for refund"}</button>
      </section>
    </div>
  );
}

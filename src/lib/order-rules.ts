// Client-safe order and payment rules shared by the UI and server code.
import { SUBSCRIPTION_NEEDED } from "@/lib/subscription-plans";

export const ORDER_TYPES = ["dine_in", "parcel"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const PAYMENT_METHODS = ["razorpay", "counter"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  dine_in: "Dine In",
  parcel: "Parcel",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  razorpay: "Pay with UPI",
  counter: "Pay at Counter",
};

export const ORDER_TYPE_HINTS: Record<OrderType, string> = { dine_in: "Eat at the canteen", parcel: "Takeaway food" };
export const PAYMENT_METHOD_HINTS: Record<PaymentMethod, string> = { razorpay: "Online payment through Razorpay", counter: "Direct payment at the canteen" };

export function orderPaymentMethodLabel(method: string): string {
  return method === "razorpay" ? "UPI / Online Payment" : "Pay at Counter";
}

export function orderPaymentStatusLabel(status: string, orderStatus?: string): string {
  if (status === "paid") return "Paid";
  // Nothing more will be paid for a cancelled order, so it is not "Pending".
  if (["unpaid", "pending"].includes(status)) return orderStatus === "cancelled" ? "Not paid" : "Pending";
  if (status === "failed") return "Failed";
  if (status === "refund_pending") return "Refund Pending";
  if (status === "refunded") return "Refunded";
  return "Pending";
}

/** Dine-in and parcel orders can both use online payment or pay at the counter. */
export function allowedPaymentMethods(_orderType: OrderType): PaymentMethod[] {
  return ["razorpay", "counter"];
}

export function isPaymentAllowed(orderType: OrderType, method: PaymentMethod): boolean {
  return allowedPaymentMethods(orderType).includes(method);
}

export function rupeesToPaise(rupees: number): number {
  if (!Number.isInteger(rupees) || rupees < 0) throw new Error("Amount must be a whole number of rupees");
  return rupees * 100;
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: "Pay at counter",
  pending: "Awaiting payment",
  paid: "Paid",
  failed: "Payment failed",
  refund_pending: "Refund in progress",
  refunded: "Refunded",
};

export const REFUND_STATUS_LABELS: Record<string, string> = {
  requested: "Refund requested",
  approved: "Refund approved",
  initiated: "Refund initiated",
  processing: "Refund processing",
  processed: "Refund completed",
  rejected: "Refund rejected",
  failed: "Refund failed — our team is on it",
};

export type RefundStage = "requested" | "approved" | "initiated" | "processing" | "processed" | "failed" | "rejected";
/** Where a refund really is. Between approval and completion, Razorpay's own answers decide the stage. */
export function refundStage(r: { status: string; razorpay_refund_id?: string | null; initiated_at?: string | null; processing_at?: string | null }): RefundStage {
  if (r.status !== "processing") return r.status as RefundStage;
  return r.processing_at ? "processing" : r.razorpay_refund_id || r.initiated_at ? "initiated" : "approved";
}

/** What the customer reads under a refund's status. Owed: the payment came in after the order was cancelled. */
export function refundMessage(status: string, owed: boolean | "canteen_cancelled" = false, atCounter = false): string {
  if (atCounter && status !== "requested" && status !== "rejected")
    return status === "processed" ? "The canteen has given your money back at the counter." : "Your refund is approved. Collect the money at the canteen counter. Show your Order ID.";
  if (status === "requested") return owed === "canteen_cancelled" ? "Sorry, the canteen could not make this order. Our team will approve your refund. You don't need to do anything." : owed ? "Your payment arrived after this order was cancelled. Our team will approve its refund. You don't need to do anything." : "We are reviewing your request. We'll tell you the decision here and by email.";
  if (status === "approved") return "Your refund is approved. Our team is processing it through Razorpay.";
  if (status === "initiated" || status === "processing") return "Your refund is with Razorpay. We aim to complete it within 1–5 business days. Your bank and Razorpay can take longer.";
  if (status === "processed") return "Razorpay has confirmed your refund. Your bank may take a little longer to show it.";
  if (status === "failed") return "Razorpay could not complete this refund yet. Our team is checking it. You don't need to do anything.";
  return "This request was not approved.";
}

/** A ready-made email to HUNGRY Z for a food order or a subscription invoice. */
export function refundEmail(number: string, paymentReference = ""): string {
  const body = `${number.startsWith("HZS") ? "Invoice number" : "Order ID"}: ${number}\nPayment reference: ${paymentReference}\nReason for the refund: \n\nPlease attach the invoice you downloaded from HUNGRY Z.\n`;
  return `mailto:official@flamesone.com?subject=${encodeURIComponent(`Refund request ${number}`)}&body=${encodeURIComponent(body)}`;
}

/** Shown before every online payment and repeated in the policies. */
export const PAYMENT_NOTICE = "Once payment is successful, orders cannot be cancelled directly. Uncollected orders are not eligible for automatic refunds. For exceptional refund requests, contact official@flamesone.com.";

/** A paid order can only be ended by a refund that a HUNGRY Z admin approved. The database enforces the same rule. */
export function isPaymentLocked(o: { payment_status: string }): boolean {
  return ["paid", "refund_pending", "refunded"].includes(o.payment_status);
}

/** Orders a refund can be asked for: paid through Razorpay, or paid at the counter and confirmed by the canteen. */
export function canOpenRefund(o: { payment_method: string; payment_status: string }): boolean {
  return o.payment_status === "paid";
}

/**
 * Canteen order flow. A counter order waits in "pending_payment" until the owner confirms the payment. The countdown
 * starts when an order is paid and is only an estimate: the owner or staff tap Ready (its own function, not a transition
 * here). If nobody does, the canteen is reminded and the order stays open: 10 minutes after the estimate the customer
 * chooses to wait or to cancel and ask for a refund (lateFood).
 * The canteen marks an order collected, cancels one that is not paid yet, or marks a ready order uncollected after closing
 * time. A paid order it cannot make is ended with "Can't make this", which opens a refund.
 * Printing never changes status.
 */
export const OWNER_TRANSITIONS: Record<string, string[]> = {
  pending_payment: ["cancelled"],
  placed: ["collected", "cancelled"],
  preparing: ["collected", "cancelled"],
  ready: ["collected", "cancelled", "uncollected"],
};

export type OrderLane = "payment" | "new" | "awaiting" | "completed" | "cancelled" | "uncollected";
export const ORDER_LANES: { id: OrderLane; label: string }[] = [
  { id: "payment", label: "Awaiting Payment" }, { id: "new", label: "New Paid Orders" }, { id: "awaiting", label: "Awaiting Collection" },
  { id: "completed", label: "Completed Orders" }, { id: "cancelled", label: "Cancelled Orders" }, { id: "uncollected", label: "Uncollected Orders" },
];

/** A counter order whose payment the canteen has not confirmed yet. */
export function needsCounterPayment(o: { status: string; payment_method?: string | null; payment_status?: string | null }): boolean {
  return o.payment_method === "counter" && !["paid", "refund_pending", "refunded"].includes(o.payment_status ?? "") && ["pending_payment", "placed", "preparing", "ready"].includes(o.status);
}

/** Where an online order is listed on the canteen's board. */
export function orderLane(o: { status: string; payment_method?: string | null; payment_status?: string | null; completion_workflow?: string | null; food_received_confirmed_at?: string | null }): OrderLane {
  if (o.status === "cancelled" || o.status === "uncollected") return o.status;
  if (o.status === "collected" || (o.completion_workflow === "printed" && o.food_received_confirmed_at)) return "completed";
  if (o.status === "pending_payment" || needsCounterPayment(o)) return "payment";
  return o.status === "ready" ? "awaiting" : "new";
}

/** Minutes the canteen can add when an approved order is running late. */
export const ORDER_DELAY_STEPS = [5, 10, 15] as const;

/** When an approved order's countdown ends, or null while it is still awaiting approval. */
export function orderCountdownEnd(o: { status: string; preparing_started_at?: string | null; prep_minutes?: number | null; prep_delay_minutes?: number | null }): number | null {
  if (!o.preparing_started_at) return null;
  const start = Date.parse(o.preparing_started_at);
  if (!Number.isFinite(start)) return null;
  return start + (Math.max(1, Number(o.prep_minutes) || 0) + Math.max(0, Number(o.prep_delay_minutes) || 0)) * 60_000;
}

/**
 * The customer should collect within this time after the canteen tapped Ready. After it the order is marked late, but it can
 * still be collected until the canteen closes. Then the database ends it as uncollected.
 */
export const COLLECT_SECONDS = 600;
/** Seconds left to collect food that is ready, 0 when the customer is late, or null while it is not ready. */
export function collectSecondsLeft(o: { status: string; ready_at?: string | null; preparing_started_at?: string | null; prep_minutes?: number | null; prep_delay_minutes?: number | null }, now = Date.now()): number | null {
  // Only the kitchen says that food is ready. An estimate that is over says nothing about the food.
  if (o.status !== "ready") return null;
  const ready = o.ready_at ? Date.parse(o.ready_at) : orderCountdownEnd(o);
  return ready === null || !Number.isFinite(ready) ? 0 : Math.min(COLLECT_SECONDS, Math.max(0, Math.ceil(COLLECT_SECONDS - (now - ready) / 1000)));
}
/** Extra time after the estimate. When it is over too, the customer chooses to wait or to cancel. */
export const LATE_SECONDS = 600;
/**
 * Paid food that nobody marked Ready, or null while nothing is late. "extra": the extra minutes are running. "choose": they are
 * over, so the customer waits or cancels. "more-time": the canteen added minutes after that. The customer may
 * cancel in all of them except "extra". The database decides again (hz_late_order).
 */
export function lateFood(o: { status: string; payment_status?: string | null; preparing_started_at?: string | null; prep_minutes?: number | null; prep_delay_minutes?: number | null; late_since?: string | null }, now = Date.now()): { phase: "extra" | "choose" | "more-time"; left: number } | null {
  if ((o.status !== "placed" && o.status !== "preparing") || o.payment_status !== "paid") return null;
  const end = orderCountdownEnd(o);
  if (end === null) return null;
  const seconds = (until: number) => Math.max(0, Math.ceil((until - now) / 1000));
  if (now < end) return o.late_since ? { phase: "more-time", left: seconds(end) } : null;
  const left = seconds(end + LATE_SECONDS * 1000);
  return o.late_since || !left ? { phase: "choose", left: 0 } : { phase: "extra", left };
}
export const MORE_TIME_MINUTES = 5;
/**
 * "Need 5 more minutes" on the order card: once for every paid order, and never after the extra time, when the customer may
 * already cancel. The card shows it from 5 minutes before the food time ends.
 */
export function canAskMoreTime(o: Parameters<typeof lateFood>[0], now = Date.now(), earlySeconds = 300): boolean {
  const end = orderCountdownEnd(o);
  return end !== null && ["placed", "preparing"].includes(o.status) && o.payment_status === "paid" && !Number(o.prep_delay_minutes) && !o.late_since
    && end - now <= earlySeconds * 1000 && lateFood(o, now)?.phase !== "choose";
}
/** What the canteen reads on a late order. Only the customer decides after the extra time: the canteen has no way to reject it. */
export const LATE_FOR_CANTEEN = {
  extra: { label: "Extra time left", title: "You are late.", text: "The food time is over. Tap Ready before the extra 10 minutes end." },
  choose: { label: "Is it ready?", title: "Your extra time is over.", text: "The customer can now cancel and ask for a full refund. You can't reject it." },
  "more-time": { label: "Ready in", title: "You added more time.", text: "The customer can still cancel and ask for a full refund." },
} as const;
/** Minutes and seconds, as shown on every countdown. */
export const clockText = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

export function canOwnerMove(from: string, to: string): boolean {
  return (OWNER_TRANSITIONS[from] ?? []).includes(to);
}

/** Merges duplicate cart lines so each menu item appears once. */
export function mergeLines(lines: { id: string; qty: number }[]): { id: string; qty: number }[] {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.id, (m.get(l.id) ?? 0) + l.qty);
  return [...m.entries()].map(([id, qty]) => ({ id, qty }));
}

/** Ready can be taken back this long after the tap. The database allows a little more, for slow connections. */
export const UNDO_READY_SECONDS = 30;
export const UNDO_TOO_LATE = "It is too late to undo this. Please tell the customer at the counter.";

const SQL_ERRORS: Record<string, string> = {
  invalid_order_type: "Choose dine-in or parcel.",
  invalid_payment_method: "Choose a payment method.",
  parcel_counter_only: "Parcel orders are paid at the counter.",
  invalid_cart: "Your cart is empty or too large.",
  invalid_quantity: "Each item can be ordered 1–20 times.",
  canteen_closed: "This canteen isn't accepting orders right now.",
  item_unavailable: "Some items are no longer available. Please review your cart.",
  out_of_stock: "Some items just sold out. Please review your cart.",
  prices_changed: "Prices changed while you were ordering. Please review your cart.",
  coupon_invalid: "This coupon can't be used.",
  coupon_min_order: "Your order doesn't meet this coupon's minimum value.",
  coupon_exhausted: "This coupon has reached its usage limit.",
  coupon_already_used: "You've already used this coupon.",
  subscription_required: SUBSCRIPTION_NEEDED,
  too_many_unpaid: "You already have 3 orders waiting for payment at the counter. Pay for one or cancel one first.",
  not_canteen_owner: "Only this canteen's owner can do this.",
  not_counter_order: "This order is paid online, not at the counter.",
  order_closed: "This order was already cancelled, so its payment can't be confirmed. Ask the customer to order again.",
  payment_needed: "Confirm the counter payment first.",
  undo_too_late: UNDO_TOO_LATE,
  not_preparing: "This order was just updated. Refresh and try again.",
};

/** Turns a database rule violation ("HUNGRY:code") into a friendly message. */
export function friendlyOrderError(message: string | undefined | null): string | null {
  const m = /HUNGRY(?: Z)?:([a-z_]+)/.exec(message ?? "");
  return m ? (SQL_ERRORS[m[1]!] ?? "Could not place order.") : null;
}

/** Unpaid online orders are cancelled this long after they were placed. The database enforces the same limit. */
export const ONLINE_PAYMENT_SECONDS = 300;
export function paymentSecondsLeft(createdAt: string, now = Date.now()) {
  return Math.max(0, Math.ceil(ONLINE_PAYMENT_SECONDS - (now - new Date(createdAt).getTime()) / 1000));
}

/** A counter order is held this long, or until the canteen closes. The database sets the exact time in payment_due_at. */
export const COUNTER_PAYMENT_SECONDS = 1800;
export function counterSecondsLeft(o: { created_at: string; payment_due_at?: string | null }, now = Date.now()) {
  const due = o.payment_due_at ? Date.parse(o.payment_due_at) : Date.parse(o.created_at) + COUNTER_PAYMENT_SECONDS * 1000;
  return Math.max(0, Math.ceil((due - now) / 1000));
}

/** The 4 digits a customer shows to collect an order. */
export function newPickupCode() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(1000 + (a[0]! % 9000));
}

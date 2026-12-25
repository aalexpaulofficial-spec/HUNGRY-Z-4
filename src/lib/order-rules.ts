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
export function refundMessage(status: string, owed: boolean | "canteen_cancelled" | "ready_timeout" = false, atCounter = false): string {
  if (atCounter && status !== "requested" && status !== "rejected")
    return status === "processed" ? "The canteen has given your money back at the counter." : "Your refund is approved. Collect the money at the canteen counter. Show your Order ID.";
  if (status === "requested" && owed === "ready_timeout") return "The canteen did not confirm your food in time. We opened this full refund request for you, and our team is checking it. You don't need to do anything.";
  if (status === "requested") return owed === "canteen_cancelled" ? "Sorry, the canteen could not make this order. Our team will approve your refund. You don't need to do anything." : owed ? "Your payment arrived after this order was cancelled. Our team will approve its refund. You don't need to do anything." : "We are reviewing your request. We'll tell you the decision here and by email.";
  if (status === "approved") return "Your refund is approved. Our team is processing it through Razorpay.";
  if (status === "initiated" || status === "processing") return "Your refund is with Razorpay. We aim to complete it within 1–5 business days. Your bank and Razorpay can take longer.";
  if (status === "processed") return "Razorpay has confirmed your refund. Your bank may take a little longer to show it.";
  if (status === "failed") return "Razorpay could not complete this refund yet. Our team is checking it. You don't need to do anything.";
  return "This request was not approved.";
}

/** A rejected refund always says why. The database asks for the same length. */
export const REFUND_REASON_MIN = 10;
export const REFUND_REASON_NEEDED = "Write the reason in at least 10 letters. The customer will see it.";

/** A ready-made email to HUNGRY Z for a food order or a subscription invoice. */
export function refundEmail(number: string, paymentReference = ""): string {
  const body = `${number.startsWith("HZS") ? "Invoice number" : "Order ID"}: ${number}\nPayment reference: ${paymentReference}\nReason for the refund: \n\nPlease attach the invoice you downloaded from HUNGRY Z.\n`;
  return `mailto:official@flamesone.com?subject=${encodeURIComponent(`Refund request ${number}`)}&body=${encodeURIComponent(body)}`;
}

/** Shown before every online payment and repeated in the policies. */
export const PAYMENT_NOTICE = "Once payment is successful, orders cannot be cancelled directly. If the canteen does not confirm your food in time, the order is cancelled and a full refund request opens by itself. Uncollected orders are not refunded automatically. For other refund requests, contact official@flamesone.com.";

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
 * here). If nobody does within 10 minutes after the estimate, the database cancels the order and opens a full refund
 * request (lateFood).
 * Ready stops every countdown. The owner then checks the pickup code and completes the order, which also prints the bill
 * (completionProblem). Reprinting never changes anything. The canteen cancels an order that is not paid yet, or marks a ready
 * order uncollected after closing time. A paid order it cannot make is ended with "Can't make this", which opens a refund.
 */
export const OWNER_TRANSITIONS: Record<string, string[]> = {
  pending_payment: ["cancelled"],
  placed: ["cancelled"],
  preparing: ["cancelled"],
  ready: ["cancelled", "uncollected"],
};

const WRONG_CODE = "That pickup code doesn't match this order. Ask the customer to show it again.";
/** Why the owner can't complete this order with this pickup code: "" when it can be, "done" when it already is. */
export function completionProblem(o: { status: string; payment_status?: string | null; pickup_code?: string | null }, code: string): string {
  if (o.status === "collected") return "done";
  if (["cancelled", "uncollected"].includes(o.status)) return "This order is already closed.";
  if (o.payment_status !== "paid") return ["refund_pending", "refunded"].includes(o.payment_status ?? "") ? "This order is being refunded, so it can't be collected." : "Confirm the counter payment first.";
  if (o.status !== "ready") return "Tap Ready first.";
  return o.pickup_code && o.pickup_code === code.trim() ? "" : WRONG_CODE;
}

export type OrderLane = "payment" | "new" | "awaiting" | "completed" | "cancelled" | "uncollected";
export const ORDER_LANES: { id: OrderLane; label: string }[] = [
  { id: "payment", label: "Pay at Counter" }, { id: "new", label: "Paid Orders" }, { id: "awaiting", label: "Awaiting Collection" },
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

/** Minutes the owner can add while the food time is still running. Never after it. */
export const ORDER_DELAY_STEPS = [5, 10, 15] as const;

/** When an approved order's countdown ends, or null while it is still awaiting approval. */
export function orderCountdownEnd(o: { status: string; preparing_started_at?: string | null; prep_minutes?: number | null; prep_delay_minutes?: number | null }): number | null {
  if (!o.preparing_started_at) return null;
  const start = Date.parse(o.preparing_started_at);
  if (!Number.isFinite(start)) return null;
  return start + (Math.max(1, Number(o.prep_minutes) || 0) + Math.max(0, Number(o.prep_delay_minutes) || 0)) * 60_000;
}

/** The extra minutes after the food time. When they end without Ready, the database cancels the order (0062). Nothing extends them. */
export const LATE_SECONDS = 600;
/**
 * Paid food whose time is over and that nobody marked Ready, or null while nothing is late. `left` counts the extra 10 minutes
 * down for the customer, the owner and the staff. At 0 the order is being cancelled.
 */
export function lateFood(o: { status: string; payment_status?: string | null; preparing_started_at?: string | null; prep_minutes?: number | null; prep_delay_minutes?: number | null }, now = Date.now()): { left: number } | null {
  if ((o.status !== "placed" && o.status !== "preparing") || o.payment_status !== "paid") return null;
  const end = orderCountdownEnd(o);
  return end === null || now < end ? null : { left: Math.max(0, Math.ceil((end + LATE_SECONDS * 1000 - now) / 1000)) };
}
/** What the canteen reads on a late order: while the extra minutes run, and in the seconds until it is cancelled. */
export const LATE_FOR_CANTEEN = {
  label: "Extra time left",
  running: { title: "You are late.", text: "Tap Ready before the 10 minutes end, or the order is cancelled automatically." },
  over: { title: "The 10 minutes are over.", text: "This order is being cancelled." },
} as const;
export const lateNote = (left: number) => left ? LATE_FOR_CANTEEN.running : LATE_FOR_CANTEEN.over;
/** Why a cancelled order was cancelled, for the canteen. Empty when there is nothing to add. */
export function cancelReason(o: { status: string; cancel_reason?: string | null }): string {
  if (o.status !== "cancelled") return "";
  return o.cancel_reason === "ready_timeout" ? "Food readiness was not confirmed within the 10-minute deadline."
    : o.cancel_reason === "canteen_late" ? "The customer cancelled because the food was late"
    : o.cancel_reason === "sold_out" ? "The canteen could not make this order." : "";
}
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
  not_recoverable: "This order can't be continued. Ask the customer to order again.",
  recovery_over: "More than 30 minutes have passed, so this order can't be continued. Give the money back and ask the customer to order again.",
  wrong_code: WRONG_CODE,
  choose_counter: "Choose the counters whose food you are handing over.",
  not_all_collected: "Some counters still have food for this order.",
  undo_too_late: UNDO_TOO_LATE,
  time_over: "Time can only be added before the food time ends.",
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

/** A counter order is held this long. The database sets the exact time in payment_due_at. */
export const COUNTER_PAYMENT_SECONDS = 600;
/** The exact moment an unpaid counter order stops being held. */
export function counterPaymentDue(o: { created_at: string; payment_due_at?: string | null }) {
  return o.payment_due_at ? Date.parse(o.payment_due_at) : Date.parse(o.created_at) + COUNTER_PAYMENT_SECONDS * 1000;
}
export function counterSecondsLeft(o: { created_at: string; payment_due_at?: string | null }, now = Date.now()) {
  return Math.max(0, Math.ceil((counterPaymentDue(o) - now) / 1000));
}

/** A counter order that was cancelled because its payment was not confirmed can still be saved this long after its deadline (0064). */
export const COUNTER_RECOVERY_SECONDS = 1800;
export function canRecoverPayment(o: { status: string; payment_method?: string | null; payment_status?: string | null; cancel_reason?: string | null; created_at: string; payment_due_at?: string | null }, now = Date.now()) {
  if (o.status !== "cancelled" || o.payment_method !== "counter" || o.payment_status !== "unpaid" || o.cancel_reason !== "payment_timeout") return false;
  const due = o.payment_due_at ? Date.parse(o.payment_due_at) : Date.parse(o.created_at) + COUNTER_PAYMENT_SECONDS * 1000;
  return now < due + COUNTER_RECOVERY_SECONDS * 1000;
}

/** What happened with a payment that is confirmed late. The last three change nothing: the canteen can only record the money and give it back. */
export type Recovery = "paid" | "already_paid" | "refund" | "sold_out" | "closed" | "ordered_again";
export const RECOVERY_PROBLEMS: Partial<Record<Recovery, string>> = {
  sold_out: "Some of this food is not available any more.",
  closed: "The canteen is closed.",
  ordered_again: "This customer has already ordered again. If this money is for the new order, choose Cancel and confirm it there.",
};
const REFUND_QUESTION = "Record that you received this money and ask HUNGRY Z for a refund? You give the cash back after the approval.";
/** The same steps for the owner and the staff: go on with the order, or record the money and its refund. Returns what to tell them. */
export async function recoverPayment(order: { order_number: string; total: number }, ask: (question: string) => boolean, send: (refund: boolean) => Promise<{ result: Recovery }>): Promise<string> {
  if (!ask(`Did you receive ₹${order.total} for ${order.order_number}? The order continues and preparation starts now.`)) return "";
  let { result } = await send(false);
  const problem = RECOVERY_PROBLEMS[result];
  if (problem) {
    if (!ask(problem) || !ask(REFUND_QUESTION)) return "";
    ({ result } = await send(true));
  }
  return result === "paid" ? `${order.order_number}: payment confirmed. Preparation has started.`
    : result === "refund" ? `${order.order_number}: the payment is recorded. Give the money back after HUNGRY Z approves the refund.`
    : `${order.order_number}: this payment was already confirmed.`;
}

/** The 4 digits a customer shows to collect an order. */
export function newPickupCode() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(1000 + (a[0]! % 9000));
}

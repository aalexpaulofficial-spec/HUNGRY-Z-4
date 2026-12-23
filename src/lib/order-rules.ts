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
  razorpay: "UPI / Online Payment",
  counter: "Pay at counter",
};

export function orderPaymentMethodLabel(method: string): string {
  return method === "razorpay" ? "UPI / Online Payment" : "Pay at Counter";
}

export function orderPaymentStatusLabel(status: string): string {
  if (status === "paid") return "Paid";
  if (["unpaid", "pending"].includes(status)) return "Pending";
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
export function refundMessage(status: string, owed = false): string {
  if (status === "requested") return owed ? "Your payment arrived after this order was cancelled. Our team will approve its refund. You don't need to do anything." : "We are reviewing your request. We'll tell you the decision here and by email.";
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

/** Orders an admin can open a refund request for, after the customer's email. */
export function canOpenRefund(o: { payment_method: string; payment_status: string }): boolean {
  return o.payment_method === "razorpay" && o.payment_status === "paid";
}

/**
 * Canteen order flow. The countdown starts automatically when an order is paid/placed and the
 * database switches it to "ready" (time to collect) when the countdown ends. Staff only ever
 * mark an order collected, cancel one that is not paid yet, or mark a ready order uncollected after
 * closing time. Printing never changes status.
 */
export const OWNER_TRANSITIONS: Record<string, string[]> = {
  placed: ["collected", "cancelled"],
  preparing: ["collected", "cancelled"],
  ready: ["collected", "cancelled", "uncollected"],
};

export type OrderLane = "new" | "awaiting" | "completed";

/** Online orders board columns: New → Awaiting Collection (bill printed) → Completed. */
export function orderLane(o: { status: string; bill_print_confirmed_at?: string | null; completion_workflow?: string | null; food_received_confirmed_at?: string | null }): OrderLane {
  if (["collected", "uncollected", "cancelled"].includes(o.status)) return "completed";
  if (o.completion_workflow === "printed" && o.food_received_confirmed_at) return "completed";
  return o.bill_print_confirmed_at ? "awaiting" : "new";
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

export function canOwnerMove(from: string, to: string): boolean {
  return (OWNER_TRANSITIONS[from] ?? []).includes(to);
}

/** Merges duplicate cart lines so each menu item appears once. */
export function mergeLines(lines: { id: string; qty: number }[]): { id: string; qty: number }[] {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.id, (m.get(l.id) ?? 0) + l.qty);
  return [...m.entries()].map(([id, qty]) => ({ id, qty }));
}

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
};

/** Turns a database rule violation ("HUNGRY:code") into a friendly message. */
export function friendlyOrderError(message: string | undefined | null): string | null {
  const m = /HUNGRY(?: Z)?:([a-z_]+)/.exec(message ?? "");
  return m ? (SQL_ERRORS[m[1]!] ?? "Could not place order.") : null;
}

/** Unpaid online orders are cancelled this long after they were placed. The database enforces the same limit. */
export const ONLINE_PAYMENT_SECONDS = 60;
export function paymentSecondsLeft(createdAt: string, now = Date.now()) {
  return Math.max(0, Math.ceil(ONLINE_PAYMENT_SECONDS - (now - new Date(createdAt).getTime()) / 1000));
}

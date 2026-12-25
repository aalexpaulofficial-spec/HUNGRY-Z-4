// Server-only order, payment and refund workflows shared by server functions and the
// Razorpay webhook. Every state change is idempotent so duplicate callbacks are harmless.
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { raiseAlert } from "@/lib/alerts.server";
import { sendEmail, sendEmailOnce } from "@/lib/mailer.server";
import * as T from "@/lib/email-templates";
import {
  RazorpayError,
  captureRazorpayPayment,
  createRazorpayOrder,
  fetchRazorpayOrderPayments,
  fetchRazorpayPayment,
  razorpayKeys,
  type RzpPayment,
} from "@/lib/razorpay.server";
import { openRefund, tellAboutLateCash } from "@/lib/refunds.server";
import { counterSecondsLeft, isPaymentLocked, paymentSecondsLeft, rupeesToPaise, type Recovery } from "@/lib/order-rules";

type Order = Database["public"]["Tables"]["orders"]["Row"];
type OrderLine = { id: string; name: string; price: number; qty: number };

/** A payment in our Razorpay account that no order or subscription here belongs to. Trying again never helps. */
export const UNKNOWN_PAYMENT = "No HUNGRY Z order matches this payment.";

export async function getOrder(id: string): Promise<Order | null> {
  const { data } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  return data;
}

async function customer(userId: string) {
  const { data } = await db.from("profiles").select("full_name, email").eq("id", userId).maybeSingle();
  if (data) return { name: data.full_name, email: data.email };
  const { data: u } = await db.auth.admin.getUserById(userId);
  return { name: u.user?.email ?? "there", email: u.user?.email ?? "" };
}

async function canteenName(id: string) {
  const { data } = await db.from("canteens").select("name").eq("id", id).maybeSingle();
  return data?.name ?? "your canteen";
}

/* ---------------- Order confirmation (sent once, only for confirmed orders) ---------------- */
/**
 * Routine per-order emails (order placed, payment pending, every status change) are off by
 * default: customers follow orders in the app and through push / in-app notifications.
 * Set HZ_ROUTINE_ORDER_EMAILS=on to restore them. Refund, payment-failure, account and
 * event emails are unaffected.
 */
export function routineOrderEmailsEnabled() {
  return (process.env["HZ_ROUTINE_ORDER_EMAILS"] ?? "").trim().toLowerCase() === "on";
}

export async function sendOrderConfirmation(orderId: string, opts: { essential?: boolean } = {}) {
  if (!opts.essential && !routineOrderEmailsEnabled()) return { sent: false, ownerSent: false, skipped: true as const, reason: "in_app_only" };
  const { data: claimed } = await db
    .from("orders")
    .update({ confirmation_email_sent_at: new Date().toISOString() })
    .eq("id", orderId)
    .is("confirmation_email_sent_at", null)
    .in("payment_status", ["unpaid", "paid"])
    .in("status", ["placed", "preparing", "ready", "collected"])
    .select("*")
    .maybeSingle();
  const o = claimed ?? await getOrder(orderId);
  if (!o || !["unpaid", "paid"].includes(o.payment_status) || !["placed", "preparing", "ready", "collected"].includes(o.status)) return { sent: false, ownerSent: false, reason: "not_eligible" };
  const who = await customer(o.user_id);
  const canteen = await db.from("canteens").select("name,contact_email").eq("id", o.canteen_id).maybeSingle();
  const res = who.email ? await sendEmailOnce(
    "order_confirmation",
    who.email,
    T.orderConfirmationEmail({
      customerName: o.customer_name,
      orderNumber: o.order_number,
      canteenName: canteen.data?.name ?? "your canteen",
      lines: o.lines as unknown as OrderLine[],
      subtotal: o.subtotal,
      discount: o.discount,
      parcelCharge: o.parcel_charge ?? 0,
      total: o.total,
      orderType: o.order_type,
      paymentMethod: o.payment_method,
      paymentStatus: o.payment_status,
      pickupCode: o.pickup_code,
      counter: o.counter,
      prepMinutes: o.prep_minutes,
    }),
    `order:${o.id}:confirmed`,
  ) : { sent: false, reason: "no_email" };
  let ownerSent = false;
  if (canteen.data?.contact_email) {
    const ownerResult = await sendEmailOnce("canteen_order", canteen.data.contact_email, T.canteenOrderEmail({
      customerName: o.customer_name,
      orderNumber: o.order_number,
      canteenName: canteen.data.name,
      lines: o.lines as unknown as OrderLine[],
      total: o.total,
      orderType: o.order_type,
      paymentMethod: o.payment_method,
      paymentStatus: o.payment_status,
      pickupCode: o.pickup_code,
      counter: o.counter,
    }), `order:${o.id}:received`);
    ownerSent = ownerResult.sent;
  }
  // Let a later retry (e.g. a repeated webhook) try again if delivery failed.
  if (!res.sent && claimed) await db.from("orders").update({ confirmation_email_sent_at: null }).eq("id", o.id);
  return { ...res, ownerSent, skipped: false as const };
}

export async function sendPaymentPendingNotice(orderId: string) {
  if (!routineOrderEmailsEnabled()) return { sent: false, skipped: true as const, reason: "in_app_only" } as const;
  const order = await getOrder(orderId);
  if (!order || order.payment_method !== "razorpay" || order.payment_status !== "pending") return { sent: false, reason: "not_pending" };
  const who = await customer(order.user_id);
  if (!who.email) return { sent: false, reason: "no_email" };
  const canteen = await canteenName(order.canteen_id);
  return sendEmailOnce("payment_pending", who.email, T.paymentPendingEmail({
    customerName: order.customer_name,
    orderNumber: order.order_number,
    canteenName: canteen,
    lines: order.lines as unknown as OrderLine[],
    subtotal: order.subtotal,
    discount: order.discount,
    parcelCharge: order.parcel_charge ?? 0,
    total: order.total,
    orderType: order.order_type,
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    pickupCode: order.pickup_code,
    counter: order.counter,
    prepMinutes: order.prep_minutes,
  }), `order:${order.id}:payment-pending`);
}

/** A late counter payment was saved. The money is recorded already, so a mail problem must never look like a payment problem. */
export async function afterRecovery(orderId: string, result: Recovery) {
  try {
    if (result === "paid") await sendOrderConfirmation(orderId);
    if (result === "refund") await tellAboutLateCash(orderId);
  } catch (e) { console.error("[recovery] email", e instanceof Error ? e.message : e); }
}

export async function sendOrderStatusUpdate(orderId: string, status: string) {
  // Status changes reach the customer through the order screen and push / in-app notifications.
  if (!routineOrderEmailsEnabled()) return { sent: true, skipped: true as const, results: [] as Awaited<ReturnType<typeof sendEmailOnce>>[] };
  const order = await getOrder(orderId);
  if (!order || order.status !== status) return { sent: false, results: [] as Awaited<ReturnType<typeof sendEmailOnce>>[] };
  const [who, canteen] = await Promise.all([
    customer(order.user_id),
    db.from("canteens").select("name,contact_email").eq("id", order.canteen_id).maybeSingle(),
  ]);
  const ref = `order:${order.id}:status:${status}`;
  const tasks = [];
  // A cancellation has its own email (admin-mail.server.ts).
  if (who.email && status !== "cancelled") tasks.push(sendEmailOnce("order_status", who.email, T.orderStatusEmail({
    customerName: order.customer_name,
    orderNumber: order.order_number,
    canteenName: canteen.data?.name ?? "your canteen",
    status,
    lines: order.lines as unknown as OrderLine[],
    total: order.total,
    orderType: order.order_type,
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    pickupCode: order.pickup_code,
    counter: order.counter,
  }), ref));
  if (canteen.data?.contact_email) tasks.push(sendEmailOnce("canteen_order_status", canteen.data.contact_email, T.canteenOrderEmail({
    customerName: order.customer_name,
    orderNumber: order.order_number,
    canteenName: canteen.data.name,
    lines: order.lines as unknown as OrderLine[],
    total: order.total,
    orderType: order.order_type,
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    pickupCode: order.pickup_code,
    counter: order.counter,
    status,
  }), ref));
  const results = await Promise.all(tasks);
  return { sent: results.every((result) => result.sent), results };
}

/* ---------------- Razorpay checkout ---------------- */
export async function ensureRazorpayOrder(order: Order): Promise<string> {
  if (order.razorpay_order_id) return order.razorpay_order_id;
  const rzp = await createRazorpayOrder({
    amountPaise: rupeesToPaise(order.total),
    receipt: order.order_number,
    notes: { hungry_order_id: order.id, order_number: order.order_number },
  });
  const { data } = await db
    .from("orders")
    .update({ razorpay_order_id: rzp.id })
    .eq("id", order.id)
    .is("razorpay_order_id", null)
    .select("razorpay_order_id")
    .maybeSingle();
  if (data?.razorpay_order_id) return data.razorpay_order_id;
  const fresh = await getOrder(order.id);
  if (!fresh?.razorpay_order_id) throw new Error("Could not start payment");
  return fresh.razorpay_order_id;
}

export async function checkoutParams(order: Order) {
  const razorpayOrderId = await ensureRazorpayOrder(order);
  const who = await customer(order.user_id);
  const { keyId, testMode } = razorpayKeys();
  return {
    orderId: order.id,
    orderNumber: order.order_number,
    razorpayOrderId,
    amount: rupeesToPaise(order.total),
    currency: "INR" as const,
    keyId,
    testMode,
    expiresIn: paymentSecondsLeft(order.created_at),
    prefill: { name: who.name, email: who.email },
  };
}

async function upsertPayment(order: Order, p: RzpPayment, signatureVerified: boolean) {
  const row: Database["public"]["Tables"]["payments"]["Insert"] = {
    order_id: order.id,
    user_id: order.user_id,
    razorpay_order_id: p.order_id ?? order.razorpay_order_id ?? "",
    razorpay_payment_id: p.id,
    amount_paise: p.amount,
    currency: p.currency,
    status: p.status === "refunded" ? "refunded" : p.status,
    method: p.method ?? null,
    error_code: p.error_code ?? null,
    error_description: p.error_description ?? null,
    ...(signatureVerified ? { signature_verified: true } : {}),
  };
  const { data, error } = await db.from("payments").upsert(row, { onConflict: "razorpay_payment_id" }).select("id").single();
  if (error) throw new Error(`Could not record payment: ${error.message}`);
  // For the accounts only: a problem here must never hold up an order.
  if (p.fee != null) await (db.from("payments") as unknown as { update: (row: object) => { eq: (column: string, value: string) => PromiseLike<unknown> } }).update({ fee_paise: p.fee, fee_tax_paise: p.tax ?? 0 }).eq("id", data.id);
  return data.id;
}

/** Razorpay takes one payment per order. If a second one is ever captured, an admin must know: that money is the customer's. */
async function alertDoublePayment(order: Order, paymentId: string) {
  try {
    const { data } = await db.from("payments").select("razorpay_payment_id").eq("order_id", order.id).eq("status", "captured");
    const ids = [...new Set([...(data ?? []).map((row) => row.razorpay_payment_id), paymentId])];
    if (ids.length > 1) await raiseAlert({ key: `double-payment:${order.id}`, category: "payments", title: "An order was paid twice", detail: `${order.order_number}: Razorpay captured ${ids.length} payments of ₹${order.total} (${ids.join(", ")}). Check them in the Razorpay Dashboard.` });
  } catch { /* The order itself is paid and must not be held up. */ }
}

export type PaymentOutcome = { state: "paid" | "processing" | "failed" | "refunding"; orderId: string; emailSent?: boolean; notificationsSent?: boolean };

/**
 * Confirms a payment with Razorpay itself (never trusting the browser), captures it if
 * needed, and marks the order paid exactly once. Safe to call repeatedly.
 */
export async function confirmOnlinePayment(p: { razorpayOrderId: string; razorpayPaymentId: string; signatureVerified: boolean }): Promise<PaymentOutcome> {
  const { data: order } = await db.from("orders").select("*").eq("razorpay_order_id", p.razorpayOrderId).maybeSingle();
  if (!order) throw new Error(UNKNOWN_PAYMENT);
  // Cancelled, and its money is already under refund: nothing new to confirm.
  if (order.status === "cancelled" && isPaymentLocked(order)) return { state: "refunding", orderId: order.id };
  let pay = await fetchRazorpayPayment(p.razorpayPaymentId);
  if (pay.order_id !== p.razorpayOrderId) throw new Error("This payment does not belong to the order.");

  const expected = rupeesToPaise(order.total);
  if (pay.amount !== expected || pay.currency !== "INR") {
    await upsertPayment(order, { ...pay, error_description: `Amount mismatch: expected ${expected} paise` }, p.signatureVerified);
    await raiseAlert({ key: `amount-mismatch:${pay.id}`, category: "payments", title: "Payment amount does not match the order", detail: `${order.order_number}: expected ₹${order.total}, Razorpay reports ₹${pay.amount / 100} (${pay.id}). The order was not confirmed.` });
    throw new Error("Payment amount didn't match the order. Our team has been alerted.");
  }

  if (pay.status === "authorized") {
    try {
      pay = await captureRazorpayPayment(pay.id, expected);
    } catch (e) {
      // Another request (or auto-capture) may have captured it already.
      if (!(e instanceof RazorpayError)) throw e;
      pay = await fetchRazorpayPayment(pay.id);
    }
  }

  if (pay.status === "failed") {
    await recordFailedPayment({ razorpayOrderId: p.razorpayOrderId, razorpayPaymentId: pay.id, payment: pay });
    return { state: "failed", orderId: order.id };
  }
  await upsertPayment(order, pay, p.signatureVerified);
  if (pay.status !== "captured") return { state: "processing", orderId: order.id };

  const marked = await db.rpc("hungry_mark_order_paid", { p_order: order.id });
  if (marked.error) throw new Error(`Could not update order: ${marked.error.message}`);
  let result = marked.data;
  if (result === "order_cancelled") {
    // Paid just after the time limit: put the order back if the canteen can still make it.
    const restored = await db.rpc("hungry_restore_paid_order", { p_order: order.id });
    if (restored.error) throw new Error(`Could not update order: ${restored.error.message}`);
    result = restored.data;
  }
  if (result === "paid" || result === "already_paid") {
    if (result === "already_paid") await alertDoublePayment(order, pay.id);
    const email = await sendOrderConfirmation(order.id);
    return { state: "paid", orderId: order.id, emailSent: email.skipped ? undefined : email.sent && email.ownerSent };
  }
  if (result === "refund") {
    // Paid too late, or after the customer cancelled or ordered again. An admin approves the refund.
    await openRefund({ orderId: order.id, source: "late_payment", reason: "Paid after the order was cancelled", razorpayPaymentId: pay.id });
    return { state: "refunding", orderId: order.id };
  }
  throw new Error("Order could not be confirmed.");
}

export type OrderPaymentCheck = {
  state: "paid" | "processing" | "refunding" | "cancelled" | "unpaid";
  /** The customer's latest attempt while the order is unpaid. "created" means it is still in progress. */
  attempt?: { status: string; method: string | null };
};

/**
 * Asks Razorpay whether this order has been paid and confirms it if so. It needs nothing from the
 * customer's browser, so an order is recovered even when the payment window or the app closed
 * before reporting back. Safe to call repeatedly.
 */
export async function syncOrderPayment(order: Order): Promise<OrderPaymentCheck> {
  if (order.status === "cancelled" && isPaymentLocked(order)) return { state: "refunding" };
  if (order.payment_status === "paid") return { state: "paid" };
  if (order.payment_status === "refund_pending" || order.payment_status === "refunded") return { state: "refunding" };
  const unpaid = order.status === "cancelled" ? "cancelled" as const : "unpaid" as const;
  if (order.payment_method !== "razorpay" || !order.razorpay_order_id) return { state: unpaid };
  const attempts = await fetchRazorpayOrderPayments(order.razorpay_order_id);
  const paid = attempts.find((p) => p.status === "captured") ?? attempts.find((p) => p.status === "authorized");
  if (paid) {
    const outcome = await confirmOnlinePayment({ razorpayOrderId: order.razorpay_order_id, razorpayPaymentId: paid.id, signatureVerified: false });
    if (outcome.state !== "failed") return { state: outcome.state };
  }
  const latest = attempts.find((p) => p.status === "created") ?? attempts[0];
  return { state: unpaid, ...(latest ? { attempt: { status: latest.status, method: latest.method ?? null } } : {}) };
}

/**
 * Checks an order with Razorpay and, once its time to pay is over, cancels it if it is still unpaid.
 * If Razorpay cannot be reached this throws and the order is left alone, to be checked again.
 */
export async function settleOrderPayment(order: Order, timeUp = false): Promise<OrderPaymentCheck & { secondsLeft: number }> {
  if (order.payment_method === "counter") {
    // Nothing to ask Razorpay: the canteen confirms this payment, and the database ends it at the deadline.
    const left = counterSecondsLeft(order);
    if (order.status === "pending_payment" && left <= 0) {
      await db.rpc("hungry_cancel_overdue_counter_orders");
      order = (await getOrder(order.id)) ?? order;
    }
    return { ...(await syncOrderPayment(order)), secondsLeft: left };
  }
  const check = await syncOrderPayment(order);
  const secondsLeft = paymentSecondsLeft(order.created_at);
  // With timeUp the database clock decides, so a small difference between servers never delays it.
  if (check.state !== "unpaid" || order.status !== "pending_payment" || (secondsLeft > 0 && !timeUp)) return { ...check, secondsLeft };
  const { data: cancelled, error } = await db.rpc("hungry_cancel_unpaid_order", { p_order: order.id, p_expired: true });
  if (error) throw new Error(`Could not cancel the unpaid order: ${error.message}`);
  if (cancelled) return { ...check, state: "cancelled", secondsLeft };
  // Something else settled the order first, such as the webhook marking it paid.
  const fresh = await getOrder(order.id);
  if (fresh?.payment_status === "paid") return { state: "paid", secondsLeft };
  return { ...check, state: fresh?.status === "cancelled" ? "cancelled" : "unpaid", secondsLeft };
}

/** Settles every unpaid online order that has reached its time limit. Returns how many were checked. */
export async function expireDueOrders() {
  const { data, error } = await db.rpc("hungry_claim_unpaid_orders", { p_limit: 25 });
  if (error) throw new Error(error.message);
  const due = (data ?? []) as { id: string; wait_ms: number }[];
  await Promise.all(due.map(async ({ id, wait_ms }) => {
    try {
      if (wait_ms > 0) await new Promise((done) => setTimeout(done, Math.min(wait_ms, 6_000) + 50));
      const order = await getOrder(id);
      if (order) await settleOrderPayment(order, true);
    } catch (e) {
      // Not cancelled without an answer from Razorpay; the schedule tries again in a few seconds.
      console.error("[orders] could not settle unpaid order", id, e instanceof Error ? e.message : e);
      await raiseAlert({ key: "razorpay-check-payments", category: "payments", title: "Unpaid orders can't be checked with Razorpay", detail: e instanceof Error ? e.message.slice(0, 300) : "Unknown error", emailAfter: 10 });
    }
  }));
  return due.length;
}

/** Records a failed attempt (confirmed with Razorpay) and emails the customer once. Admins see it in Activity. */
export async function recordFailedPayment(p: { razorpayOrderId: string; razorpayPaymentId: string; payment?: RzpPayment }) {
  const pay = p.payment ?? (await fetchRazorpayPayment(p.razorpayPaymentId));
  if (pay.order_id !== p.razorpayOrderId) throw new Error("This payment does not belong to the order.");
  if (pay.status === "captured" || pay.status === "authorized") {
    return confirmOnlinePayment({ razorpayOrderId: p.razorpayOrderId, razorpayPaymentId: pay.id, signatureVerified: false });
  }
  if (pay.status !== "failed") return { state: "processing" as const };
  const { data: order } = await db.from("orders").select("*").eq("razorpay_order_id", p.razorpayOrderId).maybeSingle();
  if (!order) throw new Error(UNKNOWN_PAYMENT);

  const row = {
    order_id: order.id,
    user_id: order.user_id,
    razorpay_order_id: p.razorpayOrderId,
    razorpay_payment_id: pay.id,
    amount_paise: pay.amount,
    currency: pay.currency,
    status: "failed",
    method: pay.method ?? null,
    error_code: pay.error_code ?? null,
    error_description: pay.error_description ?? null,
  };
  const ins = await db.from("payments").insert(row).select("id").maybeSingle();
  let firstTime = !ins.error;
  if (ins.error) {
    const upd = await db
      .from("payments")
      .update({ status: "failed", error_code: row.error_code, error_description: row.error_description })
      .eq("razorpay_payment_id", pay.id)
      .not("status", "in", "(failed,captured,refunded)")
      .select("id")
      .maybeSingle();
    firstTime = !!upd.data;
  }
  const reason = pay.error_description || pay.error_code || "Payment was declined";
  if (!firstTime) return { state: "failed" as const, orderId: order.id, notificationsSent: true, failureReason: reason };

  await db.from("orders").update({ payment_status: "failed" }).eq("id", order.id).eq("payment_status", "pending");
  const who = await customer(order.user_id);
  const notification = who.email
    ? await sendEmailOnce("payment_failed", who.email, T.paymentFailedEmail({ customerName: order.customer_name, orderNumber: order.order_number, total: order.total, reason }), `payment:${pay.id}:customer-failed`)
    : { sent: true };
  return { state: "failed" as const, orderId: order.id, notificationsSent: notification.sent, failureReason: reason };
}

export async function sendWelcomeOnce(userId: string) {
  const { data: p } = await db
    .from("profiles")
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("id", userId)
    .is("welcome_email_sent_at", null)
    .select("full_name, email")
    .maybeSingle();
  if (!p) return { sent: false, reason: "already_sent_or_not_customer" };
  const res = await sendEmail("welcome", p.email, T.welcomeEmail({ name: p.full_name }), userId);
  if (!res.sent) await db.from("profiles").update({ welcome_email_sent_at: null }).eq("id", userId);
  return res;
}

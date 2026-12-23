// Server-only refunds, for food orders and subscriptions. A refund is a request until an admin approves it; only then
// is Razorpay asked to send the money, and only Razorpay's own confirmation completes it. The database enforces the
// same rules, and every step can safely run again.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { raiseAlert } from "@/lib/alerts.server";
import * as T from "@/lib/email-templates";
import { sendEmailOnce } from "@/lib/mailer.server";
import { canOpenRefund, rupeesToPaise } from "@/lib/order-rules";
import {
  RazorpayError, createRazorpayRefund, fetchRazorpayPayment, fetchRazorpayPaymentRefunds, fetchRazorpayRefund, type RzpPayment, type RzpRefund,
} from "@/lib/razorpay.server";

export type RefundSource = "request" | "late_payment" | "duplicate_payment" | "razorpay";
export type RefundRecord = {
  id: string; order_id: string | null; subscription_id: string | null; user_id: string | null; payment_id: string | null; amount: number; reason: string; status: string;
  source: RefundSource; razorpay_payment_id: string | null; razorpay_refund_id: string | null; refund_reference: string | null; admin_note: string | null; failure_reason?: string | null; retry_of: string | null; due_on: string | null; decided_at: string | null;
};
type Result<T> = { data: T; error: { message: string; code?: string } | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as unknown as { from: (table: string) => any; rpc: (name: string, args: object) => PromiseLike<Result<any>>; auth: typeof supabaseAdmin.auth };

const ERRORS: Record<string, string> = {
  order_not_found: "No order or subscription has this ID.",
  refund_no_payment: "No online payment was received for this order, so there is nothing to refund.",
  already_refunded: "This payment has already been refunded.",
  refund_open: "There is already a refund for this payment. Open it in the list below.",
  refund_not_waiting: "This refund isn't waiting for a decision. It may have just been handled.",
  refund_needs_approval: "Only a HUNGRY Z admin can decide about a refund.",
  refund_owed: "This money is owed to the customer, so it can't be rejected.",
  refund_reason_needed: "Enter the reason. The customer will see it.",
  refund_latest_first: "This customer has a later renewal. Refund that one first.",
  refund_locked: "This refund has already been decided.",
};
const code = (message: string) => /HUNGRY:([a-z_]+)/.exec(message)?.[1] ?? "";
const fail = (error: { message: string }, otherwise: string) => {
  console.error("[refunds]", error.message);
  return new Error(ERRORS[code(error.message)] ?? otherwise);
};

const read = async (id: string) => ((await db.from("refunds").select("*").eq("id", id).maybeSingle()) as Result<RefundRecord | null>).data;

/** What the refund is for, and who gets it, in words for emails and alerts. */
async function describe(r: RefundRecord) {
  const [{ data: order }, { data: sub }, { data: profile }] = await Promise.all([
    r.order_id ? db.from("orders").select("order_number,customer_name").eq("id", r.order_id).maybeSingle() : { data: null },
    r.subscription_id ? db.from("subscriptions").select("plan_name,invoice_number").eq("id", r.subscription_id).maybeSingle() : { data: null },
    r.user_id ? db.from("profiles").select("full_name,email").eq("id", r.user_id).maybeSingle() : { data: null },
  ]);
  let email = (profile?.email as string | undefined) ?? "";
  if (!email && r.user_id) email = (await db.auth.admin.getUserById(r.user_id)).data.user?.email ?? "";
  const reference = (order?.order_number ?? sub?.invoice_number ?? "") as string;
  return {
    email, reference,
    data: {
      customerName: (order?.customer_name ?? profile?.full_name ?? "there") as string, amount: r.amount, reference, source: r.source,
      about: order ? `order ${reference}` : `your ${sub?.plan_name ?? ""} subscription (${reference})`,
      refundReference: r.refund_reference, note: r.admin_note ?? "",
    } satisfies T.RefundData,
  };
}

async function tell(r: RefundRecord, kind: "refund_requested" | "refund_processing" | "refund_processed" | "refund_failed" | "refund_rejected") {
  try {
    const who = await describe(r);
    if (!who.email) return false;
    const write = { refund_requested: T.refundRequestedEmail, refund_processing: T.refundApprovedEmail, refund_processed: T.refundProcessedEmail, refund_failed: T.refundFailedEmail, refund_rejected: T.refundRejectedEmail }[kind];
    return (await sendEmailOnce(kind, who.email, write(who.data), r.id)).sent;
  } catch (e) {
    // The refund itself is already recorded. A mail problem must never look like a refund problem.
    console.error("[refunds] email", e instanceof Error ? e.message : e);
    return false;
  }
}

/** A customer is waiting for money and a person has to act. */
async function needsAttention(r: RefundRecord, detail: string) {
  const { reference } = await describe(r).catch(() => ({ reference: r.id }));
  await raiseAlert({ key: `refund-failed:${r.id}`, category: "refunds", title: "A refund needs attention", detail: `${reference}, ₹${r.amount}. ${detail}` });
}

/* ---------------- Opening a request ---------------- */
export async function openRefund(p: { orderId?: string; subscriptionId?: string; source: Exclude<RefundSource, "razorpay">; reason: string; razorpayPaymentId?: string; paymentReference?: string; invoiceReceived?: boolean; fromApp?: boolean }) {
  const { data: id, error } = await db.rpc("hungry_open_refund", {
    p_order: p.orderId ?? null, p_subscription: p.subscriptionId ?? null, p_source: p.source, p_reason: p.reason,
    p_payment_id: p.razorpayPaymentId ?? null, p_reference: p.paymentReference ?? null, p_invoice: p.invoiceReceived ?? false,
  });
  if (error) {
    // The same payment can be reported several times. Its request is already there.
    if (p.source !== "request" && ["refund_open", "already_refunded"].includes(code(error.message))) return null;
    throw fail(error, "Could not open this refund request.");
  }
  if (p.fromApp) await db.from("refunds").update({ from_app: true }).eq("id", id);
  const refund = (await read(id as string))!;
  const emailed = await tell(refund, "refund_requested");
  if (p.source !== "request") {
    const { reference } = await describe(refund).catch(() => ({ reference: refund.id }));
    await raiseAlert({
      key: `refund-owed:${refund.id}`, category: "refunds", title: "A payment is waiting for your refund approval",
      detail: `${reference}, ₹${refund.amount}. ${p.source === "late_payment" ? "It was paid after the order was cancelled." : "The same subscription was paid twice."} Approve it in Admin > Refunds.`,
    });
  }
  return { refund, emailed };
}

/** A customer's own request from the app. Our records supply the payment and amount; nothing from the browser is trusted. */
export async function requestOwnRefund(userId: string, p: { orderId?: string | undefined; subscriptionId?: string | undefined; reason: string }) {
  let paymentReference: string | undefined;
  if (p.orderId) {
    const { data: order } = await db.from("orders").select("*").eq("id", p.orderId).eq("user_id", userId).maybeSingle();
    if (!order) throw new Error("Order not found");
    if (!canOpenRefund(order)) throw new Error("Only an order paid online, and not already refunded, can be refunded.");
    const { data: payment } = await db.from("payments").select("razorpay_payment_id").eq("order_id", order.id).in("status", ["captured", "partially_refunded"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
    paymentReference = payment?.razorpay_payment_id;
  } else {
    const { data: sub } = await db.from("subscriptions").select("*").eq("id", p.subscriptionId).eq("user_id", userId).maybeSingle();
    if (!sub) throw new Error("Subscription not found");
    paymentReference = sub.razorpay_payment_id;
  }
  // One request per purchase. After a rejection, new details go to a person by email.
  const { data: earlier } = await db.from("refunds").select("id").eq(p.orderId ? "order_id" : "subscription_id", p.orderId ?? p.subscriptionId).eq("status", "rejected").limit(1).maybeSingle();
  if (earlier) throw new Error("This request was already decided. If you have new details, email official@flamesone.com.");
  const opened = await openRefund({ ...(p.orderId ? { orderId: p.orderId } : { subscriptionId: p.subscriptionId! }), source: "request", reason: p.reason, fromApp: true, ...(paymentReference ? { paymentReference } : {}) });
  return opened!.refund.id;
}

/* ---------------- Decisions ---------------- */
export async function rejectRefund(id: string, adminId: string, note: string) {
  const { data, error } = await db.from("refunds").update({ status: "rejected", admin_note: note, decided_by: adminId, decided_at: new Date().toISOString() }).eq("id", id).eq("status", "requested").select("*").maybeSingle() as Result<RefundRecord | null>;
  if (error) throw fail(error, "Could not reject this refund.");
  if (!data) throw new Error(ERRORS["refund_not_waiting"]);
  return { emailed: await tell(data, "refund_rejected") };
}

async function paymentIdOf(r: RefundRecord) {
  if (r.razorpay_payment_id) return r.razorpay_payment_id;
  const { data } = await db.from("payments").select("razorpay_payment_id").eq("order_id", r.order_id).in("status", ["captured", "partially_refunded"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!data) throw new Error(ERRORS["refund_no_payment"]);
  return data.razorpay_payment_id as string;
}

/** Approves a request, or retries a failed refund, and sends it to Razorpay once. */
export async function approveRefund(id: string, adminId: string) {
  const request = await read(id);
  if (!request || !["requested", "failed"].includes(request.status)) throw new Error(ERRORS["refund_not_waiting"]);
  const paymentId = await paymentIdOf(request);
  // Razorpay knows about refunds made outside HUNGRY Z, so ask it before anything is promised to the customer.
  let payment: RzpPayment;
  try { payment = await fetchRazorpayPayment(paymentId); } catch { throw new Error("Razorpay can't be reached right now. Nothing was sent. Please try again."); }
  if ((payment.amount_refunded ?? 0) + rupeesToPaise(request.amount) > payment.amount || payment.status === "refunded") {
    for (const refund of await fetchRazorpayPaymentRefunds(paymentId).catch(() => [])) if (refund.status !== "pending") await finishRefund(refund, refund.status);
    throw new Error("Razorpay shows that this payment has already been refunded, so nothing more was sent. The list updates when Razorpay confirms it.");
  }
  if (payment.status !== "captured") throw new Error("Razorpay never collected this payment, so there is nothing to refund. The bank releases the money by itself.");

  const { data, error } = await db.rpc("hungry_approve_refund", { p_refund: id, p_admin: adminId });
  if (error) throw fail(error, "Could not approve this refund.");
  const approved = data as RefundRecord;
  // The decision is made, whatever Razorpay answers next. A retry was already announced.
  if (!approved.retry_of) await tell(approved, "refund_processing");
  return send(approved, paymentId);
}

/** Says in plain words why Razorpay said no. The admin sees it; the customer never does. */
function refusal(e: RazorpayError) {
  let text = "";
  try { text = (JSON.parse(e.body) as { error?: { description?: string } }).error?.description ?? ""; } catch { /* Not JSON. */ }
  if (e.status === 403) return "Razorpay does not allow refunds through the API on this account. Refund this payment in the Razorpay Dashboard and it is recorded here by itself, or ask Razorpay Support to switch on API refunds.";
  if (e.status === 401) return "Razorpay did not accept the API keys. Check them in Vercel.";
  if (/balance/i.test(text)) return "There is not enough balance in Razorpay for this refund. Add balance, then retry.";
  return text ? `Razorpay said: ${text.slice(0, 300)}` : "Razorpay refused this refund.";
}

const isOurs = (x: RzpRefund, id: string) => x.receipt === id || (!Array.isArray(x.notes) && x.notes?.["hungry_refund_id"] === id);

/** What Razorpay already has for this refund. `free` is false when the payment has too little left for it. */
async function lookUp(r: RefundRecord, paymentId: string): Promise<{ refund: RzpRefund | undefined; free: boolean }> {
  const [payment, list] = await Promise.all([
    fetchRazorpayPayment(paymentId),
    // Some accounts may not list refunds. The payment itself still says how much was returned.
    fetchRazorpayPaymentRefunds(paymentId).catch((e) => { if (e instanceof RazorpayError && e.status === 403) return []; throw e; }),
  ]);
  return { refund: list.find((x) => isOurs(x, r.id)), free: (payment.amount_refunded ?? 0) + rupeesToPaise(r.amount) <= payment.amount };
}

/** Only for a refund an admin has approved. The refund's own ID is Razorpay's receipt, so asking twice pays once. */
async function send(r: RefundRecord, paymentId: string): Promise<{ status: "processing" | "failed" }> {
  let refund: RzpRefund | undefined;
  try {
    refund = await createRazorpayRefund(paymentId, rupeesToPaise(r.amount), { hungry_refund_id: r.id }, r.id);
  } catch (e) {
    const refused = e instanceof RazorpayError && e.status >= 400 && e.status < 500 && ![408, 409, 429].includes(e.status);
    // A refusal can also mean "already sent". Only when Razorpay has nothing is it safe to call it failed.
    const known = refused ? await lookUp(r, paymentId).catch(() => null) : null;
    refund = known?.refund;
    if (!refund && refused && known?.free) {
      const reason = refusal(e as RazorpayError);
      await db.from("refunds").update({ failure_reason: reason }).eq("id", r.id).eq("status", "processing");
      const { error } = await db.rpc("hungry_finish_refund", { p_razorpay_refund_id: null, p_outcome: "failed", p_payment_id: paymentId, p_refund: r.id });
      if (!error && !r.retry_of) await tell(r, "refund_failed");
      await needsAttention(r, reason);
      throw new Error(`No money was sent. ${reason}`);
    }
    if (!refund) {
      // No clear answer: the money may already be on its way, so nothing is undone and nothing is sent again.
      await needsAttention(r, "Razorpay didn't answer clearly. Use “Check with Razorpay” in Admin > Refunds.");
      throw new Error("Razorpay didn't answer clearly. Use “Check with Razorpay” on this refund in a minute.");
    }
  }
  await accepted(r, refund);
  if (refund.status === "failed") {
    await finishRefund({ ...refund, notes: { hungry_refund_id: r.id } }, "failed");
    return { status: "failed" };
  }
  return { status: "processing" };
}

/** Razorpay has the refund: it is initiated. It is complete only when its webhook, or a check with Razorpay, says so. */
async function accepted(r: RefundRecord, refund: RzpRefund) {
  const { error } = await db.from("refunds").update({ razorpay_refund_id: refund.id, refund_reference: bankReference(refund), failure_reason: null, initiated_at: new Date().toISOString() }).eq("id", r.id).eq("status", "processing");
  if (error) await needsAttention(r, `Razorpay accepted refund ${refund.id}, but it could not be saved. Its confirmation will still be matched.`);
  if (!r.order_id) return;
  // Stop the kitchen and return stock and coupon, unless the food was already made and handed over.
  await db.rpc("hungry_release_order", { p_order: r.order_id });
  await db.from("orders").update({ payment_status: "refund_pending" }).eq("id", r.order_id).eq("payment_status", "paid");
}

/** Razorpay confirms that it is working on the refund (webhook refund.created, or a status check). */
export async function markProcessing(refund: { id: string; notes?: RzpRefund["notes"] }) {
  const note = Array.isArray(refund.notes) ? undefined : refund.notes?.["hungry_refund_id"];
  const now = new Date().toISOString();
  // The webhook can arrive before our own request has finished saving the refund's ID.
  if (note && /^[0-9a-f-]{36}$/i.test(note)) await db.from("refunds").update({ razorpay_refund_id: refund.id, initiated_at: now }).eq("id", note).eq("status", "processing").is("razorpay_refund_id", null);
  await db.from("refunds").update({ processing_at: now }).eq("razorpay_refund_id", refund.id).eq("status", "processing").is("processing_at", null);
}

const bankReference = (refund: Pick<RzpRefund, "acquirer_data">) => {
  const d = refund.acquirer_data;
  return d?.rrn?.trim() || d?.arn?.trim() || d?.utr?.trim() || null;
};

/* ---------------- Razorpay's answer ---------------- */
type FinalRefund = Pick<RzpRefund, "id" | "acquirer_data" | "notes"> & { payment_id?: string | undefined; amount?: number | undefined };
/** Applies Razorpay's final answer. Also records refunds made directly in Razorpay. Returns false when nothing changed. */
export async function finishRefund(refund: FinalRefund, outcome: "processed" | "failed"): Promise<boolean> {
  const note = Array.isArray(refund.notes) ? undefined : refund.notes?.["hungry_refund_id"];
  const { data, error } = await db.rpc("hungry_finish_refund", {
    p_razorpay_refund_id: refund.id, p_outcome: outcome, p_payment_id: refund.payment_id ?? null, p_refund: note && /^[0-9a-f-]{36}$/i.test(note) ? note : null,
    p_amount_paise: refund.amount ?? null, p_reference: bankReference(refund),
  });
  if (error) throw new Error(`Could not update the refund: ${error.message}`);
  const r = data as RefundRecord | null;
  if (!r?.id) return false;
  if (outcome === "processed" || !r.retry_of) await tell(r, outcome === "processed" ? "refund_processed" : "refund_failed");
  if (outcome === "failed") await needsAttention(r, `Razorpay reported that refund ${refund.id} failed.`);
  return true;
}

/** Asks Razorpay about one approved refund. If Razorpay never received it, it is sent again under the same key. */
export async function checkRefund(id: string): Promise<{ status: "processing" | "processed" | "failed" }> {
  const r = await read(id);
  if (!r || r.status !== "processing") throw new Error("This refund isn't in progress.");
  const paymentId = await paymentIdOf(r);
  const found = r.razorpay_refund_id ? { refund: await fetchRazorpayRefund(r.razorpay_refund_id), free: false } : await lookUp(r, paymentId);
  const refund = found.refund;
  if (!refund) {
    // Never received, or made by hand without our note. Send it only while the payment still has this much left to refund.
    if (!found.free) throw new Error("Razorpay shows another refund for this payment. Check it in Razorpay before doing anything else.");
    return send(r, paymentId);
  }
  if (!r.razorpay_refund_id) await accepted(r, refund);
  if (refund.status === "pending") { await markProcessing(refund); return { status: "processing" }; }
  await finishRefund(refund, refund.status);
  return { status: refund.status };
}

/** Catches up if a webhook was lost. Never sends money. */
export async function checkOpenRefunds() {
  const { data } = await db.from("refunds").select("*").eq("status", "processing").order("created_at", { ascending: true }).limit(10) as Result<RefundRecord[] | null>;
  const old = (data ?? []).filter((r) => r.razorpay_refund_id && Date.now() - Date.parse(r.decided_at ?? "2020-01-01") > 10 * 60_000);
  const results = await Promise.all(old.map((r) => checkRefund(r.id).then((x) => x.status !== "processing").catch(() => false)));
  return { changed: results.filter(Boolean).length };
}

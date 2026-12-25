// Server-only refunds, for food orders and subscriptions. A refund is a request until an admin approves it; only then
// is the money sent, by an admin in the Razorpay Dashboard or by this file (see refund-mode.ts), and only Razorpay's own
// confirmation completes it. The database enforces the same rules, and every step can safely run again.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { emailAdminAbout } from "@/lib/admin-mail.server";
import { raiseAlert } from "@/lib/alerts.server";
import * as T from "@/lib/email-templates";
import { sendEmailOnce } from "@/lib/mailer.server";
import { canOpenRefund, rupeesToPaise } from "@/lib/order-rules";
import {
  RazorpayError, createRazorpayRefund, fetchRazorpayBalance, fetchRazorpayPayment, fetchRazorpayPaymentRefunds, fetchRazorpayRefund, razorpayKeys, type RzpPayment, type RzpRefund,
} from "@/lib/razorpay.server";
import { AUTOMATIC_REFUNDS, BY_HAND } from "@/lib/refund-mode";

export type RefundSource = "request" | "late_payment" | "duplicate_payment" | "razorpay" | "canteen_cancelled";
export type RefundRecord = {
  id: string; order_id: string | null; subscription_id: string | null; user_id: string | null; payment_id: string | null; amount: number; reason: string; status: string;
  source: RefundSource; razorpay_payment_id: string | null; razorpay_refund_id: string | null; refund_reference: string | null; admin_note: string | null; failure_reason?: string | null; initiated_at?: string | null; retry_of: string | null; due_on: string | null; decided_at: string | null; channel?: string;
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
  not_canteen_owner: "Only this canteen's owner or a HUNGRY Z admin can confirm this refund.",
  refund_locked: "This refund has already been decided.",
  not_preparing: "This order was just updated. Refresh and try again.",
  payment_needed: "This order is not paid, so you can simply cancel it.",
  food_is_ready: "Good news: your food is ready. Please collect it at the counter.",
  not_late_yet: "Your food still has a few minutes. You can choose when the time is over.",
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
      refundReference: r.refund_reference, refundId: r.razorpay_refund_id, note: r.admin_note ?? "", atCounter: r.channel === "counter",
    } satisfies T.RefundData,
  };
}

async function tell(r: RefundRecord, kind: "refund_requested" | "refund_processing" | "refund_initiated" | "refund_processed" | "refund_failed" | "refund_rejected") {
  try {
    const who = await describe(r);
    if (!who.email) return false;
    const write = { refund_requested: T.refundRequestedEmail, refund_processing: T.refundApprovedEmail, refund_initiated: T.refundInitiatedEmail, refund_processed: T.refundProcessedEmail, refund_failed: T.refundFailedEmail, refund_rejected: T.refundRejectedEmail }[kind];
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
  } else if (p.fromApp) {
    // A request that an admin typed in is already known to the admins.
    await emailAdminAbout("refund", refund.id);
  }
  return { refund, emailed };
}

/** The canteen can't make a paid order. The database ends the order and opens its refund together, or does neither. */
export async function cannotMakeOrder(orderId: string, ownerId: string, soldOut: string[]) {
  const { data: id, error } = await db.rpc("hungry_cannot_make_order", { p_order: orderId, p_owner: ownerId, p_items: soldOut });
  if (error) throw code(error.message) === "not_canteen_owner" ? new Error("Forbidden") : fail(error, "Could not end this order. Please try again.");
  const refund = await read(id as string);
  if (!refund) return;
  await tell(refund, "refund_requested");
  const { reference } = await describe(refund).catch(() => ({ reference: refund.id }));
  await raiseAlert({ key: `refund-owed:${refund.id}`, category: "refunds", title: "A payment is waiting for your refund approval", detail: `${reference}, ₹${refund.amount}. ${refund.reason}. Approve it in Admin > Refunds.` });
}

/** The food is late and the customer cancels. The database ends the order and opens the usual refund request together, or does neither. */
export async function cancelLateOrder(orderId: string, userId: string) {
  const { data: id, error } = await db.rpc("hungry_cancel_late_order", { p_order: orderId, p_user: userId });
  if (error) throw fail(error, "Could not cancel this order. Please try again.");
  const refund = await read(id as string);
  if (!refund) return;
  await tell(refund, "refund_requested");
  await emailAdminAbout("refund", refund.id);
}

export async function keepWaiting(orderId: string, userId: string) {
  const { data, error } = await db.rpc("hungry_keep_waiting", { p_order: orderId, p_user: userId });
  if (error) throw fail(error, "Could not save your choice. Please try again.");
  return data as string;
}

/** A customer's own request from the app. Our records supply the payment and amount; nothing from the browser is trusted. */
export async function requestOwnRefund(userId: string, p: { orderId?: string | undefined; subscriptionId?: string | undefined; reason: string }) {
  let paymentReference: string | undefined;
  if (p.orderId) {
    const { data: order } = await db.from("orders").select("*").eq("id", p.orderId).eq("user_id", userId).maybeSingle();
    if (!order) throw new Error("Order not found");
    if (!canOpenRefund(order)) throw new Error("Only a paid order that is not already refunded can be refunded.");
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

/** Approves a request, or a failed refund again. Sends it to Razorpay once, or leaves that to the admin (refund-mode.ts). */
export async function approveRefund(id: string, adminId: string): Promise<{ status: "approved" | "processing" | "failed" }> {
  const request = await read(id);
  if (!request || !["requested", "failed"].includes(request.status)) throw new Error(ERRORS["refund_not_waiting"]);
  if (request.channel === "counter") {
    // Paid in person, so Razorpay has nothing to do with it. The canteen gives the money back and confirms it.
    const { data, error } = await db.rpc("hungry_approve_refund", { p_refund: id, p_admin: adminId });
    if (error) throw fail(error, "Could not approve this refund.");
    await stopOrder(data as RefundRecord);
    await tell(data as RefundRecord, "refund_processing");
    return { status: "approved" };
  }
  const paymentId = await paymentIdOf(request);
  // Razorpay knows about refunds made outside HUNGRY Z, so ask it before anything is promised to the customer.
  let payment: RzpPayment;
  try { payment = await fetchRazorpayPayment(paymentId); } catch { throw new Error("Razorpay can't be reached right now. Nothing was sent. Please try again."); }
  if ((payment.amount_refunded ?? 0) + rupeesToPaise(request.amount) > payment.amount || payment.status === "refunded") {
    for (const refund of await fetchRazorpayPaymentRefunds(paymentId).catch(() => [])) if (refund.status !== "pending") await finishRefund(refund, refund.status);
    throw new Error("Razorpay shows that this payment has already been refunded, so nothing more was sent. The list updates when Razorpay confirms it.");
  }
  if (payment.status !== "captured") throw new Error("Razorpay never collected this payment, so there is nothing to refund. The bank releases the money by itself.");

  if (!AUTOMATIC_REFUNDS) {
    const { data, error } = await db.rpc("hungry_approve_refund", { p_refund: id, p_admin: adminId });
    if (error) throw fail(error, "Could not approve this refund.");
    const approved = data as RefundRecord;
    await stopOrder(approved);
    // The customer already knows about the approval when a failed refund is approved again.
    if (!approved.retry_of) await tell(approved, "refund_processing");
    return { status: "approved" };
  }

  // Without access to refunds the approval could only fail, after the customer was told it was approved. Stop first.
  let allowed = true;
  try { await fetchRazorpayPaymentRefunds(paymentId); } catch (e) {
    if (!(e instanceof RazorpayError)) throw new Error("Razorpay can't be reached right now. Nothing was sent. Please try again.");
    // This account may not refund through the API yet. The approval still counts, and the admin refunds it in Razorpay.
    if (e.status === 403) allowed = false;
    else {
      const reason = refusal(e);
      if (e.status === 401) await db.from("refunds").update({ failure_reason: reason }).eq("id", id).eq("status", request.status);
      throw new Error(`Nothing was approved and no money was sent. ${reason}`);
    }
  }

  const { data, error } = await db.rpc("hungry_approve_refund", { p_refund: id, p_admin: adminId });
  if (error) throw fail(error, "Could not approve this refund.");
  const approved = data as RefundRecord;
  return allowed ? send(approved, paymentId) : byHand(approved);
}

/** Approved, but Razorpay does not let us send it. The admin refunds it in the Razorpay Dashboard and its webhooks complete it. */
async function byHand(r: RefundRecord): Promise<{ status: "approved" }> {
  await db.from("refunds").update({ failure_reason: BY_HAND }).eq("id", r.id).eq("status", "processing");
  await stopOrder(r);
  if (!r.retry_of) await tell(r, "refund_processing");
  return { status: "approved" };
}

/** The money of an approved counter refund was given back at the canteen. Works once, and only for its owner or an admin. */
export async function finishCounterRefund(orderId: string, actorId: string) {
  const { data, error } = await db.rpc("hungry_finish_counter_refund", { p_order: orderId, p_actor: actorId });
  if (error) throw fail(error, "Could not save this refund. Please try again.");
  if (!data) throw new Error("There is no approved counter refund waiting for this order.");
  await tell(data as RefundRecord, "refund_processed");
}

/** Says in plain words why Razorpay said no. The admin sees it; the customer never does. */
function refusal(e: RazorpayError) {
  const { code: name, description } = e.answer;
  const exact = ` (Razorpay's answer: ${[e.status, name, description].filter(Boolean).join(", ").slice(0, 300)})`;
  if (e.status === 403) return `Razorpay does not let this account's API key use refunds. Only Razorpay can change that. Until then, refund the payment in the Razorpay Dashboard and it is recorded here by itself.${exact}`;
  if (e.status === 401) return `Razorpay did not accept the API keys. Check them in Vercel.${exact}`;
  if (/balance/i.test(description)) return `There is not enough balance in Razorpay for this refund. Add balance, then retry.${exact}`;
  return `Razorpay refused this refund.${exact}`;
}

const isOurs = (x: RzpRefund, id: string) => x.receipt === id || (!Array.isArray(x.notes) && x.notes?.["hungry_refund_id"] === id);

/** What Razorpay already has for this refund. `free` is false when the payment has too little left for it. */
async function lookUp(r: RefundRecord, paymentId: string): Promise<{ refund: RzpRefund | undefined; free: boolean }> {
  const [payment, list] = await Promise.all([
    fetchRazorpayPayment(paymentId),
    // Some accounts may not list refunds. The payment itself still says how much was returned.
    fetchRazorpayPaymentRefunds(paymentId).catch((e) => { if (e instanceof RazorpayError && e.status === 403) return []; throw e; }),
  ]);
  let refund = list.find((x) => isOurs(x, r.id));
  if (!refund && list.length) {
    // Made in the Razorpay Dashboard, so it doesn't carry our ID. One that is already recorded belongs to another refund.
    const { data: known } = await db.from("refunds").select("razorpay_refund_id").in("razorpay_refund_id", list.map((x) => x.id)) as Result<{ razorpay_refund_id: string }[] | null>;
    refund = list.find((x) => x.status !== "failed" && !known?.some((k) => k.razorpay_refund_id === x.id));
  }
  return { refund, free: (payment.amount_refunded ?? 0) + rupeesToPaise(r.amount) <= payment.amount };
}

/** Only for a refund an admin has approved. The refund's own ID is Razorpay's receipt, so asking twice pays once. */
async function send(r: RefundRecord, paymentId: string): Promise<{ status: "approved" | "processing" | "failed" }> {
  if (!AUTOMATIC_REFUNDS) throw new Error("Automatic refunds are switched off. Refund this payment in the Razorpay Dashboard.");
  let refund: RzpRefund | undefined;
  try {
    refund = await createRazorpayRefund(paymentId, rupeesToPaise(r.amount), { hungry_refund_id: r.id }, r.id);
  } catch (e) {
    const refused = e instanceof RazorpayError && e.status >= 400 && e.status < 500 && ![408, 409, 429].includes(e.status);
    // A refusal can also mean "already sent". Only when Razorpay has nothing is it safe to call it failed.
    const known = refused ? await lookUp(r, paymentId).catch(() => null) : null;
    refund = known?.refund;
    // Nothing was sent, and trying again would not help until Razorpay allows it.
    if (!refund && known?.free && (e as RazorpayError).status === 403) return byHand(r);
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
  // An automatic refund is announced only now: before this, Razorpay could still have refused it. A retry was already announced.
  if (!AUTOMATIC_REFUNDS) await tell(r, "refund_initiated");
  else if (!r.retry_of) await tell(r, "refund_processing");
  if (error) await needsAttention(r, `Razorpay accepted refund ${refund.id}, but it could not be saved. Its confirmation will still be matched.`);
  await stopOrder(r);
}

/** Stops the kitchen and returns stock and coupon, unless the food was already made and handed over. */
async function stopOrder(r: RefundRecord) {
  if (!r.order_id) return;
  await db.rpc("hungry_release_order", { p_order: r.order_id });
  await db.from("orders").update({ payment_status: "refund_pending" }).eq("id", r.order_id).eq("payment_status", "paid");
}

/** Razorpay confirms that it is working on the refund (webhook refund.created, or a status check). */
export async function markProcessing(refund: { id: string; payment_id?: string | undefined; notes?: RzpRefund["notes"] }) {
  const note = Array.isArray(refund.notes) ? undefined : refund.notes?.["hungry_refund_id"];
  const now = new Date().toISOString();
  // The webhook can arrive before our own request has finished saving the refund's ID.
  if (note && /^[0-9a-f-]{36}$/i.test(note)) await db.from("refunds").update({ razorpay_refund_id: refund.id, initiated_at: now }).eq("id", note).eq("status", "processing").is("razorpay_refund_id", null);
  // A refund made in the Razorpay Dashboard has no note. It starts the approved refund of the same payment.
  // A request nobody approved yet is left alone: Razorpay's confirmation settles it.
  if (!note && refund.payment_id) {
    const { data: known } = await db.from("refunds").select("id").eq("razorpay_refund_id", refund.id).limit(1).maybeSingle();
    // The same message can come more than once.
    if (!known) {
      const { data: started, error } = await db.from("refunds").update({ razorpay_refund_id: refund.id, initiated_at: now }).eq("razorpay_payment_id", refund.payment_id).eq("status", "processing").is("razorpay_refund_id", null).select("*").maybeSingle() as Result<RefundRecord | null>;
      if (error) throw new Error(`Could not save the started refund: ${error.message}`);
      if (started) await tell(started, "refund_initiated");
    }
    return;
  }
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
  const r = data as (RefundRecord & { approved_amount?: number }) | null;
  if (!r?.id) return false;
  if (outcome === "processed" && r.approved_amount !== undefined && r.approved_amount !== r.amount) {
    await raiseAlert({ key: `refund-amount:${refund.id}`, category: "refunds", title: "A refund has a different amount", detail: `${(await describe(r).catch(() => null))?.reference ?? r.id}: ₹${r.approved_amount} was asked for, Razorpay refunded ₹${r.amount}. The records show Razorpay's amount.` });
  }
  if (outcome === "processed" || !r.retry_of) await tell(r, outcome === "processed" ? "refund_processed" : "refund_failed");
  if (outcome === "failed") await needsAttention(r, `Razorpay reported that refund ${refund.id} failed.`);
  return true;
}

/**
 * Asks Razorpay about one approved refund. If Razorpay never received it, an automatic refund is sent again under the
 * same key. With automatic refunds off this only reads, and "approved" means an admin still has to refund it in Razorpay.
 */
export async function checkRefund(id: string): Promise<{ status: "approved" | "processing" | "processed" | "failed" }> {
  const r = await read(id);
  if (!r || r.status !== "processing") throw new Error("This refund isn't in progress.");
  if (r.channel === "counter") throw new Error("This refund is given back at the canteen counter, not through Razorpay.");
  const paymentId = await paymentIdOf(r);
  const found = r.razorpay_refund_id ? { refund: await fetchRazorpayRefund(r.razorpay_refund_id).catch((e) => { throw e instanceof RazorpayError ? new Error(`Razorpay could not show this refund (${e.status}, ${e.answer.description}). Its webhook still updates it here.`) : e; }), free: false } : await lookUp(r, paymentId);
  const refund = found.refund;
  // A refund the admin makes in Razorpay is only looked up here, never sent a second time.
  if (!refund && (!AUTOMATIC_REFUNDS || r.failure_reason === BY_HAND)) {
    if (found.free) return { status: "approved" };
    // Money left this payment, but Razorpay doesn't show us the refund itself. Its webhook brings the ID and the result.
    if (!r.initiated_at) {
      await db.from("refunds").update({ initiated_at: new Date().toISOString() }).eq("id", r.id).eq("status", "processing");
      await tell(r, "refund_initiated");
    }
    return { status: "processing" };
  }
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

/** Everything Razorpay says about one payment and about our access to refunds. Only reads, never sends money or shows a key. */
export async function inspectRefund(id: string) {
  const r = await read(id);
  if (!r) throw new Error("This refund no longer exists.");
  const paymentId = await paymentIdOf(r);
  const said = (e: unknown) => e instanceof RazorpayError ? [e.status, e.answer.code, e.answer.description].filter(Boolean).join(", ") : "No answer from Razorpay";
  const get = async <T>(run: Promise<T>) => { try { return { ok: await run }; } catch (e) { return { error: said(e), status: e instanceof RazorpayError ? e.status : 0 }; } };
  const [payment, list, balance] = await Promise.all([get(fetchRazorpayPayment(paymentId)), get(fetchRazorpayPaymentRefunds(paymentId)), fetchRazorpayBalance()]);
  const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
  const facts: [string, string][] = [
    ["API keys", `${razorpayKeys().testMode ? "Test mode" : "Live mode"}, ${payment.ok ? "accepted" : payment.status === 401 ? "not accepted" : "not checked"}`],
    ["Payment", payment.ok ? `${payment.ok.status}, ${rupees(payment.ok.amount)}` : payment.error],
    ["Already refunded", payment.ok ? rupees(payment.ok.amount_refunded ?? 0) : "Unknown"],
    ["Access to refunds", list.ok ? `Allowed, ${list.ok.length} on this payment` : `Refused: ${list.error}`],
    ["Razorpay balance", balance === null ? "Not given by the API. See the Razorpay Dashboard." : rupees(balance)],
  ];
  const need = rupeesToPaise(r.amount);
  const verdict = !payment.ok ? (payment.status === 401 ? "Razorpay does not accept the API keys. Check them in Vercel." : "Razorpay could not show this payment. Try again in a minute.")
    : list.status === 403 ? "Razorpay accepts the API key but refuses it access to refunds. This is a restriction at Razorpay, not a fault in HUNGRY Z. Ask Razorpay Support to allow refunds through the API."
    : !list.ok ? "Razorpay could not show its refunds. Try again in a minute."
    : (payment.ok.amount_refunded ?? 0) + need > payment.ok.amount || payment.ok.status === "refunded" ? "This payment has already been refunded in Razorpay. Do not refund it again."
    : payment.ok.status !== "captured" ? "Razorpay has not collected this payment, so there is nothing to refund."
    : balance !== null && balance < need ? "The Razorpay balance is too low for this refund. Add balance first."
    : "No problem found. You can send this refund.";
  return { facts, verdict };
}

/** Catches up if a webhook was lost. Never sends money. */
export async function checkOpenRefunds() {
  const { data } = await db.from("refunds").select("*").eq("status", "processing").order("created_at", { ascending: true }).limit(10) as Result<RefundRecord[] | null>;
  const old = (data ?? []).filter((r) => r.channel !== "counter" && (r.razorpay_refund_id || ((!AUTOMATIC_REFUNDS || r.failure_reason === BY_HAND) && !r.initiated_at)) && Date.now() - Date.parse(r.decided_at ?? "2020-01-01") > 10 * 60_000);
  const results = await Promise.all(old.map((r) => checkRefund(r.id).then((x) => x.status === "processed" || x.status === "failed").catch(() => false)));
  return { changed: results.filter(Boolean).length };
}

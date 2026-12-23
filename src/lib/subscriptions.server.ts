// Server-only subscription payments. As with food orders, only Razorpay's own answer counts: the
// browser is never trusted, and every step can safely run again.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { raiseAlert } from "@/lib/alerts.server";
import { sendEmailOnce } from "@/lib/mailer.server";
import { subscriptionPaidEmail, subscriptionRefundedEmail } from "@/lib/email-templates";
import {
  RazorpayError, captureRazorpayPayment, createRazorpayOrder, createRazorpayRefund, fetchRazorpayOrderPayments, fetchRazorpayPayment, razorpayKeys,
} from "@/lib/razorpay.server";
import { rupeesToPaise } from "@/lib/order-rules";
import { DEFAULT_PLANS, subscriptionDate, type SubscriptionPlan, type SubscriptionRow, type SubscriptionSeller } from "@/lib/subscription-plans";

export type Subscription = SubscriptionRow & { user_id: string | null; customer_role: string; razorpay_order_id: string | null; razorpay_refund_id: string | null };
type Result<T = unknown> = { data: T; error: { message: string; code?: string } | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as unknown as { from: (table: string) => any; rpc: (name: string, args?: object) => PromiseLike<Result<any>>; auth: typeof supabaseAdmin.auth };

const COLUMNS = "id,plan_id,plan_name,amount,status,invoice_number,razorpay_payment_id,payment_method,gst_rate,gst_paise,created_at,paid_at,starts_at,ends_at,refunded_at";

/** Prices for the website and the app. Before the database has been set up, nothing is required. */
export async function readPlans(): Promise<{ required: boolean; plans: SubscriptionPlan[] }> {
  const [plans, settings] = await Promise.all([
    db.from("subscription_plans").select("id,name,price,days,months,active").eq("active", true).order("sort"),
    db.from("business_settings").select("subscription_required").maybeSingle(),
  ]) as [Result<SubscriptionPlan[] | null>, Result<{ subscription_required: boolean } | null>];
  return { required: settings.data?.subscription_required === true, plans: plans.error || !plans.data ? DEFAULT_PLANS : plans.data };
}

export async function subscribedUntil(userId: string): Promise<string | null> {
  const { data, error } = await db.rpc("hungry_subscribed_until", { p_user: userId });
  if (error) throw new Error("We couldn't check your subscription. Please try again.");
  return data ?? null;
}

/** Everything the customer's subscription page shows. */
export async function readSubscription(userId: string) {
  const { data: open } = await db.from("subscriptions").select("*").eq("user_id", userId).eq("status", "created")
    .not("razorpay_order_id", "is", null).gt("created_at", new Date(Date.now() - 24 * 60 * 60_000).toISOString()).order("created_at", { ascending: false }).limit(3) as Result<Subscription[] | null>;
  // Finds a payment whose confirmation never reached us, for example when the phone closed the app.
  await Promise.all((open ?? []).map((s) => syncSubscription(s).catch((e) => console.error("[subscriptions] could not check", s.id, e instanceof Error ? e.message : e))));
  const [{ required, plans }, until, history, seller] = await Promise.all([
    readPlans(),
    subscribedUntil(userId),
    db.from("subscriptions").select(COLUMNS).eq("user_id", userId).neq("status", "created").order("paid_at", { ascending: false }).limit(50) as PromiseLike<Result<SubscriptionRow[] | null>>,
    readSeller(),
  ]);
  return { required, plans, until, history: history.data ?? [], seller };
}

async function readSeller(): Promise<SubscriptionSeller> {
  const { data } = await db.from("business_settings").select("seller_name,seller_address,gstin,gst_registered").maybeSingle();
  return { name: data?.seller_name ?? "HUNGRY Z — A FLAMESONE Product", address: data?.seller_address ?? "", gstin: data?.gst_registered ? data.gstin : "" };
}

async function person(userId: string | null) {
  if (!userId) return { name: "", email: "" };
  const { data } = await db.from("profiles").select("full_name,email").eq("id", userId).maybeSingle();
  return { name: (data?.full_name as string) ?? "", email: (data?.email as string) ?? "" };
}

const START_ERRORS: Record<string, string> = {
  not_a_customer: "Subscriptions are for students, faculty and guests.",
  plan_unavailable: "This plan isn't available at the moment. Please choose another one.",
  plan_price_changed: "The price of this plan has just changed. Please check it and try again.",
};

export async function startSubscription(userId: string, plan: string, price: number) {
  const { keyId, testMode, configured } = razorpayKeys();
  if (!configured) throw new Error("Online payment isn't available at the moment. Please try again later.");
  const { data, error } = await db.rpc("hungry_start_subscription", { p_user: userId, p_plan: plan, p_price: price });
  const code = /HUNGRY:([a-z_]+)/.exec(error?.message ?? "")?.[1];
  const sub = (data as Subscription[] | null)?.[0];
  if (error || !sub) throw new Error((code && START_ERRORS[code]) || "We couldn't start this subscription. Please try again.");
  let razorpayOrderId = sub.razorpay_order_id;
  if (razorpayOrderId && (await syncSubscription(sub)).state === "paid") return { state: "paid" as const, payment: null };
  if (!razorpayOrderId) {
    const order = await createRazorpayOrder({ amountPaise: rupeesToPaise(sub.amount), receipt: `SUB-${sub.id.slice(0, 13)}`, notes: { hungry_subscription_id: sub.id, plan: sub.plan_name } });
    const saved = await db.from("subscriptions").update({ razorpay_order_id: order.id }).eq("id", sub.id).is("razorpay_order_id", null).select("razorpay_order_id").maybeSingle();
    razorpayOrderId = saved.data?.razorpay_order_id ?? (await db.from("subscriptions").select("razorpay_order_id").eq("id", sub.id).maybeSingle()).data?.razorpay_order_id ?? null;
    if (!razorpayOrderId) throw new Error("We couldn't start this subscription. Please try again.");
  }
  const who = await person(userId);
  return {
    state: "unpaid" as const,
    payment: {
      orderId: sub.id, orderNumber: sub.plan_name, razorpayOrderId, amount: rupeesToPaise(sub.amount), currency: "INR" as const, keyId, testMode,
      expiresIn: 15 * 60, prefill: who, description: `${sub.plan_name} subscription`, notes: { hungry_subscription_id: sub.id },
    },
  };
}

export async function ownSubscription(userId: string, by: { id?: string; razorpayOrderId?: string }): Promise<Subscription> {
  const query = db.from("subscriptions").select("*").eq("user_id", userId);
  const { data } = await (by.id ? query.eq("id", by.id) : query.eq("razorpay_order_id", by.razorpayOrderId)).maybeSingle();
  if (!data) throw new Error("Subscription not found");
  return data;
}

export type SubscriptionPaymentState = "paid" | "processing" | "refunding" | "unpaid";
const stateOf = (s: Subscription): SubscriptionPaymentState => (s.status === "paid" ? "paid" : s.status === "created" ? "unpaid" : "refunding");

/** Confirms one Razorpay payment for a subscription. Returns null when the payment is not for a subscription. */
export async function confirmSubscriptionPayment(razorpayOrderId: string, razorpayPaymentId: string): Promise<{ state: SubscriptionPaymentState; reason?: string } | null> {
  const { data: sub, error: readError } = await db.from("subscriptions").select("*").eq("razorpay_order_id", razorpayOrderId).maybeSingle() as Result<Subscription | null>;
  // Without the table there are no subscriptions, so food payments must carry on.
  if (readError) {
    if (/subscriptions/.test(readError.message) && /does not exist|schema cache/.test(readError.message)) return null;
    throw new Error(`Could not read the subscription: ${readError.message}`);
  }
  if (!sub) return null;
  let pay = await fetchRazorpayPayment(razorpayPaymentId);
  if (pay.order_id !== razorpayOrderId) throw new Error("This payment does not belong to the subscription.");
  const expected = rupeesToPaise(sub.amount);
  if (pay.amount !== expected || pay.currency !== "INR") {
    await raiseAlert({ key: `amount-mismatch:${pay.id}`, category: "payments", title: "Payment amount does not match the subscription", detail: `${sub.plan_name}: expected ₹${sub.amount}, Razorpay reports ₹${pay.amount / 100}. Payment ${pay.id}.` });
    throw new Error("Payment amount didn't match the subscription. Our team has been alerted.");
  }
  if (pay.status === "authorized") {
    try {
      pay = await captureRazorpayPayment(pay.id, expected);
    } catch (e) {
      if (!(e instanceof RazorpayError)) throw e; // Usually captured already by another request.
      pay = await fetchRazorpayPayment(pay.id);
    }
  }
  if (pay.status === "failed") {
    const reason = pay.error_description || pay.error_code || "Payment was declined";
    await db.from("subscriptions").update({ failure_reason: reason.slice(0, 300) }).eq("id", sub.id).eq("status", "created");
    return { state: stateOf(sub), reason };
  }
  if (pay.status === "refunded") return { state: "refunding" };
  if (pay.status !== "captured") return { state: "processing" };

  const { data: result, error } = await db.rpc("hungry_confirm_subscription", {
    p_subscription: sub.id, p_payment_id: pay.id, p_method: pay.method ?? null, p_fee_paise: pay.fee ?? null, p_fee_tax_paise: pay.tax ?? null,
  });
  if (error) throw new Error(`Could not activate the subscription: ${error.message}`);
  if (result === "duplicate_payment") {
    // The same purchase paid twice: the second payment goes straight back.
    await createRazorpayRefund(pay.id, pay.amount, { hungry_subscription_id: sub.id, reason: "Paid twice" }, `duplicate-${pay.id}`);
    await raiseAlert({ key: `duplicate-subscription:${pay.id}`, category: "refunds", title: "A subscription was paid twice", detail: `${sub.plan_name}, ₹${sub.amount}. The second payment ${pay.id} is being refunded.` });
    return { state: "paid" };
  }
  if (result !== "paid" && result !== "already_paid") return { state: "refunding" };
  await sendReceipt(sub.id);
  return { state: "paid" };
}

async function sendReceipt(id: string) {
  const { data: sub } = await db.from("subscriptions").select("*").eq("id", id).maybeSingle() as Result<Subscription | null>;
  if (!sub?.ends_at || !sub.starts_at || !sub.invoice_number) return;
  const [who, seller] = await Promise.all([person(sub.user_id), readSeller()]);
  if (!who.email) return;
  // The subscription is already active, so a mail problem must never look like a payment problem.
  await sendEmailOnce("subscription_paid", who.email, subscriptionPaidEmail({
    customerName: who.name, plan: sub.plan_name, amount: sub.amount, invoiceNumber: sub.invoice_number, starts: subscriptionDate(sub.starts_at), ends: subscriptionDate(sub.ends_at),
    paymentId: sub.razorpay_payment_id ?? "", gst: sub.gst_paise / 100, gstRate: Number(sub.gst_rate), gstin: seller.gstin,
  }), `subscription:${sub.id}:paid`).catch((e) => console.error("[subscriptions] receipt email", e instanceof Error ? e.message : e));
}

/** Asks Razorpay whether an unfinished purchase has been paid. */
export async function syncSubscription(sub: Subscription): Promise<{ state: SubscriptionPaymentState; attempt?: { status: string; method: string | null } }> {
  if (sub.status !== "created" || !sub.razorpay_order_id) return { state: stateOf(sub) };
  const attempts = await fetchRazorpayOrderPayments(sub.razorpay_order_id);
  const paid = attempts.find((p) => p.status === "captured") ?? attempts.find((p) => p.status === "authorized");
  if (paid) {
    const outcome = await confirmSubscriptionPayment(sub.razorpay_order_id, paid.id);
    if (outcome) return { state: outcome.state };
  }
  const latest = attempts.find((p) => p.status === "created") ?? attempts[0];
  return { state: "unpaid", ...(latest ? { attempt: { status: latest.status, method: latest.method ?? null } } : {}) };
}

/* ---------------- Refunds, started only by an admin ---------------- */
export async function refundSubscription(id: string) {
  const { data: sub } = await db.from("subscriptions").select("*").eq("id", id).maybeSingle() as Result<Subscription | null>;
  if (!sub?.razorpay_payment_id) throw new Error("This subscription has no payment to refund.");
  const { data: started, error } = await db.rpc("hungry_refund_subscription", { p_subscription: id, p_state: "refund_pending" });
  if (error) throw new Error(error.message.includes("refund_latest_first") ? "This customer has a later renewal. Refund that one first." : "Could not start this refund.");
  if (!started) throw new Error("This subscription has already been refunded.");
  try {
    const refund = await createRazorpayRefund(sub.razorpay_payment_id, rupeesToPaise(sub.amount), { hungry_subscription_id: id }, `subscription-${id.slice(0, 13)}-${(sub.razorpay_refund_id ?? "first").slice(-10)}`);
    await db.from("subscriptions").update({ razorpay_refund_id: refund.id }).eq("id", id);
    if (refund.status !== "pending") await finishSubscriptionRefund(refund.id, refund.status);
    return { status: refund.status };
  } catch (e) {
    if (e instanceof RazorpayError && e.status >= 400 && e.status < 500) {
      await db.rpc("hungry_refund_subscription", { p_subscription: id, p_state: "paid" });
      throw new Error("Razorpay refused this refund, so the subscription stays active.");
    }
    // No clear answer: the money may already be on its way, so nothing is undone here.
    await raiseAlert({ key: `refund-failed:${id}`, category: "refunds", title: "A refund needs attention", detail: `${sub.plan_name} subscription ${sub.invoice_number}, ₹${sub.amount}. Check it in Razorpay.` });
    throw new Error("Razorpay didn't answer clearly. Check this refund in Razorpay before doing anything else.");
  }
}

/** Razorpay's final answer about a refund. Returns false when the refund is not for a subscription. */
export async function finishSubscriptionRefund(razorpayRefundId: string, outcome: "processed" | "failed", razorpayPaymentId?: string): Promise<boolean> {
  let { data: sub } = await db.from("subscriptions").select("*").eq("razorpay_refund_id", razorpayRefundId).maybeSingle() as Result<Subscription | null>;
  // Razorpay can answer before the refund's ID has been saved.
  if (!sub && razorpayPaymentId) ({ data: sub } = await db.from("subscriptions").select("*").eq("razorpay_payment_id", razorpayPaymentId).eq("status", "refund_pending").maybeSingle() as Result<Subscription | null>);
  if (!sub) return false;
  const { data: changed, error } = await db.rpc("hungry_refund_subscription", { p_subscription: sub.id, p_state: outcome === "processed" ? "refunded" : "paid", p_refund_id: razorpayRefundId });
  if (error) throw new Error(`Could not update the subscription refund: ${error.message}`);
  if (!changed) return true;
  if (outcome === "failed") {
    await raiseAlert({ key: `refund-failed:${sub.id}`, category: "refunds", title: "A refund needs attention", detail: `Razorpay could not refund ${sub.plan_name} subscription ${sub.invoice_number}, ₹${sub.amount}.` });
    return true;
  }
  const who = await person(sub.user_id);
  if (who.email) await sendEmailOnce("refund_processed", who.email, subscriptionRefundedEmail({ customerName: who.name, plan: sub.plan_name, amount: sub.amount, invoiceNumber: sub.invoice_number ?? "" }), `subscription:${sub.id}:refunded`).catch(() => null);
  return true;
}

// Emails every rating, message and refund request to the admin alert inbox, and every cancellation by the canteen or the
// system to its customer, once each.
// The database queues the email together with the record (drizzle/migrations/0051), so a mail problem never loses
// anything: what is not delivered now is tried again by /api/public/send-admin-mail.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ADMIN_ALERT_EMAIL, orderCancelledEmail, refundRequestAdminEmail, supportRequestEmail, type EmailContent, type EmailKind } from "@/lib/email-templates";
import { sendEmailOnce } from "@/lib/mailer.server";

type Kind = "support" | "refund" | "order_cancelled" | "order_cancelled_paid";
type Item = { id: string; kind: Kind; ref_id: string };
type Result<T> = { data: T | null; error: { message: string } | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as unknown as { rpc: (name: string, args?: object) => PromiseLike<Result<any>>; from: (table: string) => any; auth: typeof supabaseAdmin.auth };

type Order = { order_number: string; lines: unknown; total: number; canteen_id: string };
const items = (order: Order | null) => {
  const lines = Array.isArray(order?.lines) ? (order.lines as { name?: string; qty?: number }[]) : [];
  return order ? [lines.map((l) => `${l.qty ?? 1} × ${l.name ?? "item"}`).join(", "), `₹${order.total}`].filter(Boolean).join(" · ") : "";
};
/** One saved record. A failed read throws, so it is tried again and never mistaken for a deleted record. */
async function one<T>(table: string, column: string, value: string | null | undefined): Promise<T | null> {
  if (!value) return null;
  const { data, error } = (await db.from(table).select("*").eq(column, value).maybeSingle()) as Result<T>;
  if (error) throw new Error(error.message);
  return data;
}
const canteenName = async (id: string | null | undefined) => {
  const c = await one<{ name: string; code: string }>("canteens", "id", id);
  return c ? `${c.name} (${c.code})` : "";
};

/** The email for a saved record, or null when the record no longer exists. */
async function write(kind: Kind, id: string): Promise<{ kind: EmailKind; to: string; ref: string; message: EmailContent } | null> {
  if (kind === "order_cancelled" || kind === "order_cancelled_paid") return cancellation(kind, id);
  if (kind === "support") {
    const r = await one<{ submission_id: string; sender_name: string; sender_email: string; sender_role: string; canteen_id: string | null; category: string; order_number: string; rating: number | null; description: string; created_at: string }>("support_requests", "id", id);
    if (!r) return null;
    const order = await one<Order>("orders", "order_number", r.order_number);
    return {
      kind: "support_request", to: ADMIN_ALERT_EMAIL, ref: `support:${r.submission_id}`,
      message: supportRequestEmail({ senderName: r.sender_name, senderEmail: r.sender_email, role: r.sender_role, canteen: await canteenName(r.canteen_id ?? order?.canteen_id), category: r.category, rating: r.rating, orderId: r.order_number, orderItems: items(order), description: r.description, submittedAt: new Date(r.created_at).toISOString() }),
    };
  }
  const r = await one<{ amount: number; reason: string; order_id: string | null; subscription_id: string | null; user_id: string | null; created_at: string }>("refunds", "id", id);
  if (!r) return null;
  const [order, plan, customer] = await Promise.all([
    one<Order & { customer_name: string }>("orders", "id", r.order_id),
    one<{ plan_name: string; invoice_number: string | null }>("subscriptions", "id", r.subscription_id),
    one<{ full_name: string; email: string }>("profiles", "id", r.user_id),
  ]);
  return {
    kind: "admin_alert", to: ADMIN_ALERT_EMAIL, ref: `refund-request:${id}`,
    message: refundRequestAdminEmail({ senderName: customer?.full_name ?? order?.customer_name ?? "A customer", senderEmail: customer?.email ?? "", reference: order?.order_number ?? plan?.invoice_number ?? "", about: order ? items(order) : plan ? `${plan.plan_name} subscription` : "", canteen: await canteenName(order?.canteen_id), amount: r.amount, reason: r.reason, submittedAt: new Date(r.created_at).toISOString() }),
  };
}

/** Null when there is nothing to say any more: the payment was recovered, or the account was deleted. */
async function cancellation(kind: Kind, id: string) {
  const order = await one<Order & { status: string; cancel_reason: string | null; customer_name: string; user_id: string | null; payment_method: string; payment_status: string }>("orders", "id", id);
  const reason = order?.cancel_reason;
  if (!order || order.status !== "cancelled" || (reason !== "ready_timeout" && reason !== "payment_timeout" && reason !== "canteen")) return null;
  // A late counter payment that is being given back has its own refund email.
  if (kind === "order_cancelled" && order.payment_status !== "unpaid") return null;
  const [profile, canteen] = await Promise.all([one<{ email: string }>("profiles", "id", order.user_id), one<{ name: string }>("canteens", "id", order.canteen_id)]);
  const to = profile?.email || (order.user_id ? (await db.auth.admin.getUserById(order.user_id)).data.user?.email : "");
  if (!to) return null;
  return {
    kind: "order_cancelled" as const, to, ref: `${kind}:${id}`,
    message: orderCancelledEmail({ customerName: order.customer_name, orderNumber: order.order_number, canteenName: canteen?.name ?? "Your canteen", total: order.total, reason, atCounter: order.payment_method === "counter" }),
  };
}

async function deliver(item: Item) {
  let sent = false, problem = "";
  try {
    const mail = await write(item.kind, item.ref_id);
    if (!mail) {
      await db.from("admin_mail_queue").delete().eq("id", item.id);
      return false;
    }
    const result = await sendEmailOnce(mail.kind, mail.to, mail.message, mail.ref);
    sent = result.sent;
    problem = result.reason ?? "";
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }
  const { error } = await db.rpc("hungry_finish_admin_mail", { p_id: item.id, p_sent: sent, p_error: sent ? null : problem });
  if (!sent) console.error(`[admin-mail] ${item.kind} email not delivered, it will be tried again: ${problem}`);
  if (error) console.error("[admin-mail] could not save the result", error.message);
  return sent;
}

/** Right after something was saved. Never throws: the sender's message is safe whatever happens to the email. */
export async function emailAdminAbout(kind: Kind, refId: string) {
  try {
    const { data, error } = await db.rpc("hungry_claim_admin_mail", { p_kind: kind, p_ref: refId });
    if (!error) return void (await Promise.all(((data ?? []) as Item[]).map(deliver)));
    // The queue is unavailable, so this is the only chance to send it.
    console.error("[admin-mail] queue unavailable", error.message);
    const mail = await write(kind, refId);
    if (!mail) return;
    const { sent } = await sendEmailOnce(mail.kind, mail.to, mail.message, mail.ref);
    if (kind === "support") await db.from("support_requests").update(sent ? { email_status: "sent", email_sent_at: new Date().toISOString() } : { email_status: "failed" }).eq("id", refId);
  } catch (e) {
    console.error("[admin-mail]", e instanceof Error ? e.message : e);
  }
}

/** Emails that did not go out the first time, and the cancellations, which only the database knows about. */
export async function sendDueAdminMail() {
  const { data, error } = await db.rpc("hungry_claim_admin_mail");
  if (error) throw new Error(error.message);
  const results = await Promise.all(((data ?? []) as Item[]).map(deliver));
  return { due: results.length, sent: results.filter(Boolean).length };
}

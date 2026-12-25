// @vitest-environment node
// The whole purchase and refund path: our server code, the real database rules, and a stand-in for Razorpay.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { fullDatabase } from "./full-database";

type Pay = { id: string; order_id: string; amount: number; currency: string; status: string; method?: string; fee?: number; tax?: number; error_description?: string };
const h = vi.hoisted(() => ({ db: null as unknown as PGlite, payments: new Map<string, unknown>(), refunds: [] as { id: string; key: string; amount: number; status: string; payment_id: string; notes: Record<string, string> }[], refund: "processed" as "processed" | "pending" | "refuse" | "timeout", orders: 0, emails: [] as string[], alerts: [] as string[] }));

// Subscriptions follow the same two ways as food orders. The automatic one is tested here.
vi.mock("@/lib/refund-mode", () => ({ AUTOMATIC_REFUNDS: true, BY_HAND: "Refund it in the Razorpay Dashboard." }));

// Just enough of the Supabase client to run our queries on Postgres.
vi.mock("@/integrations/supabase/client.server", () => {
  const run = async (sql: string, args: unknown[]) => { try { return { data: (await h.db.query<Record<string, unknown>>(sql, args)).rows, error: null }; } catch (e) { return { data: null, error: { message: (e as Error).message, code: (e as { code?: string }).code } }; } };
  const from = (table: string) => {
    let columns = "*", values: Record<string, unknown> | null = null, tail = "", single = false;
    const where: string[] = [], args: unknown[] = [];
    const add = (column: string, op: string, value: unknown) => { args.push(value); where.push(`${column} ${op} $${args.length}`); return q; };
    const q = {
      select: (c = "*") => { columns = c; return q; }, update: (v: Record<string, unknown>) => { values = v; return q; },
      eq: (c: string, v: unknown) => add(c, "=", v), neq: (c: string, v: unknown) => add(c, "<>", v), gt: (c: string, v: unknown) => add(c, ">", v),
      is: (c: string) => { where.push(`${c} IS NULL`); return q; }, not: (c: string) => { where.push(`${c} IS NOT NULL`); return q; },
      order: (c: string, o?: { ascending: boolean }) => { tail = ` ORDER BY ${c} ${o?.ascending === false ? "DESC" : ""}`; return q; }, limit: () => q,
      maybeSingle: () => { single = true; return q; },
      then: (done: (r: unknown) => unknown, bad?: (e: unknown) => unknown) => {
        const filter = where.length ? ` WHERE ${where.join(" AND ")}` : "";
        const sql = values ? `UPDATE ${table} SET ${Object.entries(values).map(([k, v]) => { args.push(v); return `${k} = $${args.length}`; }).join(", ")}${filter} RETURNING ${columns}` : `SELECT ${columns} FROM ${table}${filter}${tail}`;
        return run(sql, args).then((r) => (single && r.data ? { data: r.data[0] ?? null, error: null } : r)).then(done, bad);
      },
    };
    return q;
  };
  const rpc = async (name: string, a: Record<string, unknown> = {}) => {
    const keys = Object.keys(a);
    const r = await run(`SELECT * FROM ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, Object.values(a));
    return name === "hungry_start_subscription" || !r.data ? r : { data: Object.values(r.data[0] ?? {})[0] ?? null, error: null };
  };
  return { supabaseAdmin: { from, rpc } };
});
vi.mock("@/lib/mailer.server", () => ({ sendEmailOnce: async (kind: string, _to: string, _m: unknown, ref: string) => { if (!h.emails.includes(`${kind} ${ref}`)) h.emails.push(`${kind} ${ref}`); return { sent: true }; }, sendEmail: vi.fn() }));
vi.mock("@/lib/alerts.server", () => ({ raiseAlert: async (a: { title: string }) => { h.alerts.push(a.title); } }));
vi.mock("@/lib/razorpay.server", () => {
  class RazorpayError extends Error { constructor(public status: number, public body: string) { super(body); } get answer() { return { code: "", description: this.body }; } }
  return {
    RazorpayError, razorpayKeys: () => ({ keyId: "rzp_test_x", keySecret: "x", configured: true, testMode: true }),
    createRazorpayOrder: async () => ({ id: `order_${++h.orders}` }),
    fetchRazorpayPayment: async (id: string) => h.payments.get(id),
    fetchRazorpayOrderPayments: async (order: string) => [...h.payments.values()].filter((p) => (p as Pay).order_id === order),
    captureRazorpayPayment: async (id: string) => { const p = { ...(h.payments.get(id) as Pay), status: "captured", fee: 352, tax: 54 }; h.payments.set(id, p); return p; },
    createRazorpayRefund: async (p: string, amount: number, notes: Record<string, string>, key: string) => {
      if (h.refund === "refuse") throw new RazorpayError(400, "no balance");
      if (h.refund === "timeout") throw new Error("fetch failed");
      const r = { id: `rfnd_${h.refunds.length + 1}`, key, amount, status: h.refund, payment_id: p, notes }; h.refunds.push(r); return r;
    },
    fetchRazorpayRefund: async (id: string) => h.refunds.find((r) => r.id === id),
    fetchRazorpayPaymentRefunds: async (p: string) => h.refunds.filter((r) => r.payment_id === p),
  };
});

import { confirmSubscriptionPayment, ownSubscription, readPlans, readSubscription, startSubscription, subscribedUntil } from "@/lib/subscriptions.server";
import { approveRefund, finishRefund, openRefund } from "@/lib/refunds.server";

let asha = "", ravi = "", admin = "", n = 0;
const paid = (order: string, amount: number, status = "captured", more: Partial<Pay> = {}) => { const p: Pay = { id: `pay_${++n}`, order_id: order, amount, currency: "INR", status, method: "upi", fee: 352, tax: 54, ...more }; h.payments.set(p.id, p); return p.id; };
const begin = async (user = asha, plan = "monthly", price = 149) => { const s = await startSubscription(user, plan, price); if (!s.payment) throw new Error("already paid"); return s.payment; };
const statusOf = async (id: string) => (await h.db.query<{ status: string; fee_paise: number }>(`SELECT status, fee_paise FROM subscriptions WHERE id=$1`, [id])).rows[0]!;

beforeAll(async () => {
  h.db = await fullDatabase();
  const user = async (email: string, name: string) => (await h.db.query<{ id: string }>(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify({ role: "guest", full_name: name, accepted_terms: true, terms_version: "2026-11-19-ai-15-order" })])).rows[0]!.id;
  asha = await user("a@x.com", "Asha"); ravi = await user("r@x.com", "Ravi"); admin = await user("admin@x.com", "Admin");
  await h.db.query(`INSERT INTO user_roles (user_id,role) VALUES ($1,'admin')`, [admin]);
}, 120_000);
beforeEach(async () => { await h.db.exec("DELETE FROM refunds; DELETE FROM subscriptions; DELETE FROM notifications;"); h.payments.clear(); h.refunds.length = h.emails.length = h.alerts.length = 0; h.refund = "processed"; });

describe("buying", () => {
  it("charges the saved price, then opens ordering once Razorpay confirms", async () => {
    const p = await begin();
    expect(p).toMatchObject({ amount: 14900, currency: "INR", description: "Monthly subscription" });
    expect(await subscribedUntil(asha)).toBeNull();
    const pay = paid(p.razorpayOrderId, 14900);
    expect(await confirmSubscriptionPayment(p.razorpayOrderId, pay)).toEqual({ state: "paid" });
    expect(await confirmSubscriptionPayment(p.razorpayOrderId, pay)).toEqual({ state: "paid" });
    expect(await subscribedUntil(asha)).not.toBeNull();
    expect(h.emails).toHaveLength(1);
    expect((await statusOf(p.orderId)).fee_paise).toBe(352);
  });
  it("captures an authorised payment and waits for one that is still open", async () => {
    const p = await begin();
    expect(await confirmSubscriptionPayment(p.razorpayOrderId, paid(p.razorpayOrderId, 14900, "created"))).toEqual({ state: "processing" });
    expect(await confirmSubscriptionPayment(p.razorpayOrderId, paid(p.razorpayOrderId, 14900, "failed", { error_description: "Declined" }))).toEqual({ state: "unpaid", reason: "Declined" });
    expect(await subscribedUntil(asha)).toBeNull();
    expect(await confirmSubscriptionPayment(p.razorpayOrderId, paid(p.razorpayOrderId, 14900, "authorized"))).toEqual({ state: "paid" });
  });
  it("refuses a wrong amount, another order's payment and an invented price", async () => {
    const p = await begin();
    await expect(confirmSubscriptionPayment(p.razorpayOrderId, paid(p.razorpayOrderId, 100))).rejects.toThrow("didn't match");
    expect(h.alerts).toEqual(["Payment amount does not match the subscription"]);
    await expect(confirmSubscriptionPayment(p.razorpayOrderId, paid("order_other", 14900))).rejects.toThrow("does not belong");
    await expect(startSubscription(asha, "yearly", 1)).rejects.toThrow("has just changed");
    expect(await subscribedUntil(asha)).toBeNull();
  });
  it("leaves food payments to the food orders", async () => {
    expect(await confirmSubscriptionPayment("order_food", "pay_food")).toBeNull();
    expect(await finishRefund({ id: "rfnd_food", payment_id: "pay_food" }, "processed")).toBe(false);
  });
  it("finds a payment nobody told us about, and does not sell it again", async () => {
    const p = await begin();
    paid(p.razorpayOrderId, 14900);
    expect((await readSubscription(asha)).until).not.toBeNull();
    const second = await begin();
    paid(second.razorpayOrderId, 14900);
    expect((await startSubscription(asha, "monthly", 149)).state).toBe("paid");
    expect((await readSubscription(asha)).history).toHaveLength(2);
  });
  it("keeps a second payment for the same purchase until an admin approves its refund", async () => {
    const p = await begin();
    await confirmSubscriptionPayment(p.razorpayOrderId, paid(p.razorpayOrderId, 14900));
    const extra = paid(p.razorpayOrderId, 14900);
    expect(await confirmSubscriptionPayment(p.razorpayOrderId, extra)).toEqual({ state: "paid" });
    expect(await confirmSubscriptionPayment(p.razorpayOrderId, extra)).toEqual({ state: "paid" });
    expect(h.refunds).toEqual([]);
    const { rows } = await h.db.query<{ id: string; status: string; source: string }>(`SELECT id, status, source FROM refunds`);
    expect(rows).toMatchObject([{ status: "requested", source: "duplicate_payment" }]);
    expect(h.alerts).toEqual(["A payment is waiting for your refund approval"]);
    await approveRefund(rows[0]!.id, admin);
    expect(h.refunds).toMatchObject([{ amount: 14900, payment_id: extra }]);
    await finishRefund(h.refunds[0]!, "processed");
    // The plan bought with the first payment is untouched.
    expect((await statusOf(p.orderId)).status).toBe("paid");
  });
  it("shows nobody another customer's purchase", async () => {
    const p = await begin();
    await expect(ownSubscription(ravi, { id: p.orderId })).rejects.toThrow("not found");
    expect((await readSubscription(ravi)).history).toEqual([]);
  });
  it("offers only plans that are on sale", async () => {
    await h.db.exec("UPDATE subscription_plans SET active=false WHERE id='weekly'");
    expect((await readPlans()).plans.map((p) => p.id)).toEqual(["monthly", "semester", "yearly"]);
    await expect(startSubscription(asha, "weekly", 39)).rejects.toThrow("isn't available");
    await h.db.exec("UPDATE subscription_plans SET active=true WHERE id='weekly'");
  });
});

describe("refunds", () => {
  const bought = async () => { const p = await begin(); const pay = paid(p.razorpayOrderId, 14900); await confirmSubscriptionPayment(p.razorpayOrderId, pay); return { id: p.orderId, pay }; };
  const ask = async (id: string) => (await openRefund({ subscriptionId: id, source: "request", reason: "Could not use it", invoiceReceived: true }))!.refund.id;
  it("end the subscription when approved, and tell the customer once", async () => {
    const { id } = await bought();
    const request = await ask(id);
    expect((await statusOf(id)).status).toBe("paid");
    await approveRefund(request, admin);
    expect((await statusOf(id)).status).toBe("refund_pending");
    expect(await subscribedUntil(asha)).toBeNull();
    expect(await finishRefund(h.refunds[0]!, "processed")).toBe(true);
    expect(await finishRefund(h.refunds[0]!, "processed")).toBe(false);
    expect((await statusOf(id)).status).toBe("refunded");
    expect(h.emails.filter((e) => e.startsWith("refund_processed"))).toHaveLength(1);
    await expect(ask(id)).rejects.toThrow("already been refunded");
  });
  it("keep the subscription when Razorpay refuses, and wait when it is unclear", async () => {
    const { id, pay } = await bought();
    const request = await ask(id);
    h.refund = "refuse";
    await expect(approveRefund(request, admin)).rejects.toThrow("No money was sent");
    expect((await statusOf(id)).status).toBe("paid");
    h.refund = "timeout";
    await expect(approveRefund(request, admin)).rejects.toThrow("Check with Razorpay");
    expect((await statusOf(id)).status).toBe("refund_pending");
    const [retry] = (await h.db.query<{ id: string }>(`SELECT id FROM refunds WHERE retry_of=$1`, [request])).rows;
    // The answer comes later through the webhook, before any refund ID was saved.
    expect(await finishRefund({ id: "rfnd_late", payment_id: pay, notes: { hungry_refund_id: retry!.id } }, "processed")).toBe(true);
    expect((await statusOf(id)).status).toBe("refunded");
  });
  it("give the subscription back when a refund fails later", async () => {
    const { id } = await bought();
    h.refund = "pending";
    await approveRefund(await ask(id), admin);
    expect(await subscribedUntil(asha)).toBeNull();
    await finishRefund(h.refunds[0]!, "failed");
    expect(await subscribedUntil(asha)).not.toBeNull();
    expect(h.alerts).toHaveLength(1);
  });
  it("started before this version still finish from their webhook", async () => {
    const { id, pay } = await bought();
    await h.db.query(`UPDATE subscriptions SET status='refund_pending', razorpay_refund_id='rfnd_old' WHERE id=$1`, [id]);
    expect(await finishRefund({ id: "rfnd_old", payment_id: pay, amount: 14900 }, "processed")).toBe(true);
    expect((await statusOf(id)).status).toBe("refunded");
  });
});

// @vitest-environment node
// Runs the real payment, refund and webhook code against an in-memory Postgres and a
// simulated Razorpay API. No network calls, real keys or real money are involved.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fullDatabase } from "./full-database";

const h = vi.hoisted(() => ({ pg: null as unknown as PGlite, emails: [] as string[], last: undefined as { html: string; text: string } | undefined, auto: true }));
// The automatic refunds are kept for later, so both ways stay tested.
vi.mock("@/lib/refund-mode", () => ({ get AUTOMATIC_REFUNDS() { return h.auto; }, BY_HAND: "Refund it in the Razorpay Dashboard." }));

/** The few Supabase query-builder calls used by the payment code, as SQL. */
vi.mock("@/integrations/supabase/client.server", () => {
  type Row = Record<string, unknown>;
  const cell = (v: unknown) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v);
  const run = async (sql: string, args: unknown[]) => {
    try {
      return { data: (await h.pg.query<Row>(sql, args)).rows, error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message, code: (e as { code?: string }).code } };
    }
  };
  const from = (table: string) => {
    const args: unknown[] = [];
    const where: string[] = [];
    let head = `SELECT * FROM ${table}`, tail = "", order = "", returning = false, one = false;
    const p = (v: unknown) => `$${args.push(cell(v))}`;
    const insert = (row: Row) => {
      const keys = Object.keys(row).filter((k) => row[k] !== undefined);
      head = `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((k) => p(row[k])).join(",")})`;
      return keys;
    };
    const q = {
      select: () => { returning = true; return q; },
      insert: (row: Row) => { insert(row); return q; },
      upsert: (row: Row, o: { onConflict: string }) => {
        tail = ` ON CONFLICT (${o.onConflict}) DO UPDATE SET ${insert(row).map((k) => `${k}=EXCLUDED.${k}`).join(",")}`;
        return q;
      },
      update: (row: Row) => { head = `UPDATE ${table} SET ${Object.keys(row).map((k) => `${k}=${p(row[k])}`).join(",")}`; return q; },
      eq: (c: string, v: unknown) => { where.push(`${c}=${p(v)}`); return q; },
      in: (c: string, v: unknown[]) => { where.push(`${c} IN (${v.map(p).join(",")})`); return q; },
      is: (c: string) => { where.push(`${c} IS NULL`); return q; },
      not: (c: string, _op: string, v: string) => { where.push(`${c} NOT IN (${v.slice(1, -1).split(",").map(p).join(",")})`); return q; },
      order: (c: string, o?: { ascending?: boolean }) => { order = ` ORDER BY ${c}${o?.ascending === false ? " DESC" : ""}`; return q; },
      limit: (n: number) => { order += ` LIMIT ${n}`; return q; },
      single: () => { one = true; return q; },
      maybeSingle: () => { one = true; return q; },
      then: (ok: (r: unknown) => unknown, bad?: (e: unknown) => unknown) => {
        const isSelect = head.startsWith("SELECT");
        const sql = head + tail + (where.length ? ` WHERE ${where.join(" AND ")}` : "") + order + (!isSelect && returning ? " RETURNING *" : "");
        return run(sql, args).then((r) => (one && r.data ? { ...r, data: r.data[0] ?? null } : r)).then(ok, bad);
      },
    };
    return q;
  };
  const rpc = async (name: string, params: Row = {}) => {
    const keys = Object.keys(params);
    const r = await run(`SELECT ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")}) AS r`, keys.map((k) => params[k]));
    return r.data ? { data: r.data[0]!["r"], error: null } : r;
  };
  return { supabaseAdmin: { from, rpc, auth: { admin: { getUserById: async () => ({ data: { user: null } }) } } } };
});

vi.mock("@/lib/mailer.server", () => {
  const send = async (kind: string, _to: string, content?: { html: string; text: string }) => { h.emails.push(kind); h.last = content; return { sent: true }; };
  return { sendEmail: send, sendEmailOnce: send, routineOrderEmailsEnabled: () => false };
});

type Pay = { id: string; order_id: string; amount: number; currency: string; status: string; method: string; error_description?: string; amount_refunded?: number };
const rzp = { payments: new Map<string, Pay>(), refunds: new Map<string, { id: string; payment_id: string; amount: number; status: string; notes: Record<string, string>; receipt: string }>(), orders: 0, refundStatus: "pending" as string, down: false, calls: [] as string[] };

const WEBHOOK_SECRET = "webhook-secret-for-tests";
const q = async (sql: string, args: unknown[] = []) => (await h.pg.query<Record<string, unknown>>(sql, args)).rows;
let userId = "", adminId = "", canteenId = "", seq = 0;

async function newOrder() {
  seq += 1;
  const [o] = await q(
    `INSERT INTO orders (order_number,canteen_id,user_id,customer_name,lines,subtotal,total,payment,pickup_code,counter,prep_minutes,status,payment_method,payment_status)
     VALUES ($1,$2,$3,'Asha','[]',120,120,'online','1234','1',20,'pending_payment','razorpay','pending') RETURNING id`,
    [`HG-T${seq}`, canteenId, userId],
  );
  const { checkoutParams, getOrder } = await import("@/lib/orders.server");
  const checkout = await checkoutParams((await getOrder(o!["id"] as string))!);
  return { id: o!["id"] as string, checkout };
}
const pays = (orderId: string, status: string, extra: Partial<Pay> = {}) => {
  const pay: Pay = { id: `pay_TEST${rzp.payments.size + 1}00`, order_id: orderId, amount: 12000, currency: "INR", status, method: "upi", ...extra };
  rzp.payments.set(pay.id, pay);
  return pay;
};
const orderState = async (id: string) => (await q(`SELECT status, payment_status FROM orders WHERE id=$1`, [id]))[0];
const paymentState = async (id: string) => (await q(`SELECT status, signature_verified FROM payments WHERE razorpay_payment_id=$1`, [id]))[0];

async function webhook(event: string, entity: Record<string, unknown>, o: { id?: string; secret?: string } = {}) {
  const { Route } = await import("@/routes/api/public/razorpay-webhook");
  const body = JSON.stringify({ event, payload: { [event.startsWith("refund") ? "refund" : "payment"]: { entity } } });
  const handlers = (Route.options as unknown as { server: { handlers: { POST: (c: { request: Request }) => Promise<Response> } } }).server.handlers;
  return handlers.POST({
    request: new Request("https://example.test/api/public/razorpay-webhook", {
      method: "POST",
      body,
      headers: {
        "x-razorpay-signature": createHmac("sha256", o.secret ?? WEBHOOK_SECRET).update(body).digest("hex"),
        "x-razorpay-event-id": o.id ?? `evt_${Math.random()}`,
      },
    }),
  });
}

beforeAll(async () => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_workflow");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "key-secret-for-tests");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK_SECRET);
  h.pg = await fullDatabase();
  const [u] = await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('a@x.com','{"role":"guest","full_name":"Asha","accepted_terms":true,"terms_version":"2026-11-19-ai-15-order"}') RETURNING id`);
  userId = u!["id"] as string;
  adminId = (await q(`INSERT INTO auth.users (email) VALUES ('admin@x.com') RETURNING id`))[0]!["id"] as string;
  await q(`INSERT INTO user_roles (user_id,role) VALUES ($1,'admin')`, [adminId]);
  const [c] = await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email) VALUES ('ABC1234','Main','Uni','Block A','o@x.com') RETURNING id`);
  canteenId = c!["id"] as string;

  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const route = `${init.method} ${url.replace("https://api.razorpay.com/v1", "")}`;
    if (route.startsWith(`${init.method} http`)) throw new Error(`Unexpected network call: ${url}`);
    rzp.calls.push(route);
    const body = init.body ? (JSON.parse(init.body as string) as { amount: number; notes?: Record<string, string>; receipt?: string }) : { amount: 0 };
    const asked = /^GET \/refunds\/([^/]+)$/.exec(route)?.[1];
    if (asked) return Response.json(rzp.refunds.get(asked));
    const pay = rzp.payments.get(/\/payments\/([^/]+)/.exec(route)?.[1] ?? "");
    if (route === "POST /orders") return Response.json({ id: `order_TEST${++rzp.orders}00`, amount: body.amount, currency: "INR", status: "created" });
    const listed = /^GET \/orders\/([^/]+)\/payments$/.exec(route)?.[1];
    if (listed) return rzp.down ? new Response("busy", { status: 502 }) : Response.json({ items: [...rzp.payments.values()].filter((p) => p.order_id === listed).reverse() });
    if (!pay) return new Response("not found", { status: 404 });
    if (route.endsWith("/capture")) pay.status = "captured";
    if (route.endsWith("/refunds?count=100") && rzp.refundStatus === "no-access") return Response.json({ error: { code: "BAD_REQUEST_ERROR", description: "Access is forbidden" } }, { status: 403 });
    if (route.endsWith("/refunds?count=100")) return Response.json({ items: [...rzp.refunds.values()].filter((r) => r.payment_id === pay.id) });
    if (route.endsWith("/refund")) {
      if (rzp.refundStatus === "refused") return new Response("Your account does not have enough balance", { status: 400 });
      if (rzp.refundStatus === "lost") throw new Error("socket closed");
      // A receipt can be used once per payment.
      if (rzp.refundStatus === "forbidden" || rzp.refundStatus === "no-access") return Response.json({ error: { code: "BAD_REQUEST_ERROR", description: "Access is forbidden" } }, { status: 403 });
      if ([...rzp.refunds.values()].some((r) => r.payment_id === pay.id && r.receipt === body.receipt)) return Response.json({ error: { description: "Receipt already used" } }, { status: 400 });
      const made = { id: `rfnd_TEST${rzp.refunds.size + 1}`, payment_id: pay.id, amount: body.amount, status: rzp.refundStatus, notes: body.notes ?? {}, receipt: body.receipt ?? "" };
      if (rzp.refundStatus === "arrived") made.status = "pending";
      rzp.refunds.set(made.id, made); pay.amount_refunded = (pay.amount_refunded ?? 0) + made.amount;
      if (rzp.refundStatus === "arrived") throw new Error("socket closed after sending");
      return Response.json(made);
    }
    return Response.json(pay);
  });
}, 60_000);

beforeEach(() => {
  h.emails.length = 0;
  h.auto = true;
  rzp.calls.length = 0;
  rzp.refundStatus = "pending";
  rzp.down = false;
});

describe("Razorpay payment workflow", () => {
  it("creates one Razorpay order in paise and never returns the secret", async () => {
    const { id, checkout } = await newOrder();
    expect(checkout).toMatchObject({ amount: 12000, currency: "INR", keyId: "rzp_test_workflow", testMode: true });
    expect(JSON.stringify(checkout)).not.toContain("key-secret");
    const { checkoutParams, getOrder } = await import("@/lib/orders.server");
    expect((await checkoutParams((await getOrder(id))!)).razorpayOrderId).toBe(checkout.razorpayOrderId);
    expect(rzp.calls.filter((c) => c === "POST /orders")).toHaveLength(1);
  });

  it("captures an authorised payment and marks the order paid once", async () => {
    const { id, checkout } = await newOrder();
    const pay = pays(checkout.razorpayOrderId, "authorized");
    const { confirmOnlinePayment } = await import("@/lib/orders.server");
    expect((await confirmOnlinePayment({ razorpayOrderId: checkout.razorpayOrderId, razorpayPaymentId: pay.id, signatureVerified: true })).state).toBe("paid");
    expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    // The later webhook for the same payment must not undo anything.
    expect((await webhook("payment.captured", pay)).status).toBe(200);
    expect(await paymentState(pay.id)).toEqual({ status: "captured", signature_verified: true });
    expect(await q(`SELECT id FROM payments WHERE order_id=$1`, [id])).toHaveLength(1);
  });

  it("confirms by webhook alone when the customer closes the browser", async () => {
    const { id, checkout } = await newOrder();
    const pay = pays(checkout.razorpayOrderId, "captured");
    expect((await webhook("payment.captured", pay, { id: "evt_same" })).status).toBe(200);
    expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    expect(await (await webhook("payment.captured", pay, { id: "evt_same" })).json()).toEqual({ ok: true, duplicate: true });
  });

  it("tells the admin once when one order was really paid twice, and never for repeats of one payment", async () => {
    h.emails.length = 0;
    const { id, checkout } = await newOrder();
    const first = pays(checkout.razorpayOrderId, "captured");
    for (let i = 0; i < 3; i++) await webhook("payment.captured", first);
    expect(h.emails.filter((kind) => kind === "admin_alert")).toHaveLength(0);
    const second = pays(checkout.razorpayOrderId, "captured");
    for (let i = 0; i < 3; i++) expect((await webhook("payment.captured", second)).status).toBe(200);
    expect(h.emails.filter((kind) => kind === "admin_alert")).toHaveLength(1);
    expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    const [alert] = await q(`SELECT detail FROM admin_activity WHERE alert_key=$1`, [`double-payment:${id}`]);
    expect(alert!["detail"]).toContain(first.id);
    expect(alert!["detail"]).toContain(second.id);
  });

  it("emails the admin once when webhooks keep arriving with another secret, never for unsigned requests", async () => {
    const alerts = () => h.emails.filter((kind) => kind === "admin_alert").length;
    const { Route } = await import("@/routes/api/public/razorpay-webhook");
    const post = (Route.options as unknown as { server: { handlers: { POST: (c: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
    for (let i = 0; i < 5; i++) expect((await post({ request: new Request("https://example.test/", { method: "POST", body: "{}" }) })).status).toBe(401);
    expect(alerts()).toBe(0);
    await q(`DELETE FROM admin_activity WHERE alert_key='webhook-signature'`);
    for (let i = 0; i < 2; i++) await webhook("payment.captured", { id: "pay_FORGED1", order_id: "order_FORGED1" }, { secret: "old" });
    expect(alerts()).toBe(0);
    for (let i = 0; i < 4; i++) await webhook("payment.captured", { id: "pay_FORGED1", order_id: "order_FORGED1" }, { secret: "old" });
    expect(alerts()).toBe(1);
    expect(await q(`SELECT event_id FROM payment_events WHERE razorpay_payment_id='pay_FORGED1'`)).toHaveLength(0);
  });

  it("accepts a payment that has no HUNGRY Z order, once, and tells the admin", async () => {
    h.emails.length = 0;
    const stray = pays("order_ELSEWHERE", "captured");
    for (let i = 0; i < 3; i++) {
      const answer = await webhook("payment.captured", stray);
      expect([answer.status, await answer.json()]).toEqual([200, { ok: true, unmatched: true }]);
    }
    expect((await webhook("payment.failed", { ...stray, status: "failed" })).status).toBe(200);
    expect(h.emails.filter((kind) => kind === "admin_alert")).toHaveLength(1);
    expect(await q(`SELECT count(*)::int n FROM payment_events WHERE razorpay_payment_id=$1 AND processed_at IS NULL`, [stray.id])).toEqual([{ n: 0 }]);
  });

  it("emails the admin at once when Razorpay refuses the API keys", async () => {
    const { createRazorpayOrder } = await import("@/lib/razorpay.server");
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
    try {
      for (let i = 0; i < 3; i++) await expect(createRazorpayOrder({ amountPaise: 100, receipt: "r", notes: {} })).rejects.toThrow("[401]");
    } finally { vi.stubGlobal("fetch", real); }
    expect(h.emails).toEqual(["admin_alert"]);
    expect(h.last?.text).toContain("refuses the API keys");
  });

  it("follows new API keys and a new webhook secret, and refuses the old ones", async () => {
    const { id, checkout } = await newOrder();
    const pay = pays(checkout.razorpayOrderId, "captured");
    const { razorpayKeys } = await import("@/lib/razorpay.server");
    vi.stubEnv("RAZORPAY_KEY_ID", " rzp_test_rotated ");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "rotated-webhook-secret");
    try {
      expect(razorpayKeys().keyId).toBe("rzp_test_rotated");
      expect((await webhook("payment.captured", pay)).status).toBe(401);
      expect((await orderState(id))?.["payment_status"]).toBe("pending");
      expect((await webhook("payment.captured", pay, { secret: "rotated-webhook-secret" })).status).toBe(200);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    } finally {
      vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_workflow");
      vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK_SECRET);
    }
  });

  it("records a failed payment, then lets the customer retry successfully", async () => {
    const { id, checkout } = await newOrder();
    const failed = pays(checkout.razorpayOrderId, "failed", { error_description: "Declined by bank" });
    expect((await webhook("payment.failed", failed)).status).toBe(200);
    expect(await orderState(id)).toEqual({ status: "pending_payment", payment_status: "failed" });
    expect((await paymentState(failed.id))?.["status"]).toBe("failed");
    const ok = pays(checkout.razorpayOrderId, "captured");
    expect((await webhook("payment.captured", ok)).status).toBe(200);
    expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
  });

  it("ignores forged webhooks and refuses a wrong amount", async () => {
    const { id, checkout } = await newOrder();
    const pay = pays(checkout.razorpayOrderId, "captured", { amount: 100 });
    expect((await webhook("payment.captured", pay, { secret: "wrong" })).status).toBe(401);
    expect((await webhook("payment.captured", pay)).status).toBe(500);
    expect(await orderState(id)).toEqual({ status: "pending_payment", payment_status: "pending" });
    // One grouped alert for the wrong amount; the refused webhook itself is not emailed.
    expect(h.emails.filter((kind) => kind === "admin_alert")).toHaveLength(1);
    expect((await webhook("payment.captured", pay)).status).toBe(500);
    expect(h.emails.filter((kind) => kind === "admin_alert")).toHaveLength(1);
  });

  it("asks an admin to approve the refund when an expired order is paid late", async () => {
    const { id, checkout } = await newOrder();
    await q(`SELECT hungry_release_order($1)`, [id]);
    const pay = pays(checkout.razorpayOrderId, "captured");
    for (let i = 0; i < 3; i++) expect((await webhook("payment.captured", pay)).status).toBe(200);
    expect(rzp.calls.some((c) => c.endsWith("/refund"))).toBe(false);
    expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "paid" });
    const waiting = await q(`SELECT id, status, source, amount FROM refunds WHERE order_id=$1`, [id]);
    expect(waiting).toMatchObject([{ status: "requested", source: "late_payment", amount: 120 }]);
    expect(h.emails.filter((k) => k === "refund_requested")).toHaveLength(1);
    expect(h.emails.filter((k) => k === "admin_alert")).toHaveLength(1);
    const { approveRefund, rejectRefund } = await import("@/lib/refunds.server");
    await expect(rejectRefund(waiting[0]!["id"] as string, adminId, "No")).rejects.toThrow("owed to the customer");
    await approveRefund(waiting[0]!["id"] as string, adminId);
    const [sent] = [...rzp.refunds.values()].slice(-1);
    expect((await webhook("refund.processed", sent!)).status).toBe(200);
    expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refunded" });
  });

  describe("refunds an admin decides", () => {
    const refunds = () => import("@/lib/refunds.server");
    const refundRow = async (id: string) => (await q(`SELECT status, razorpay_refund_id, refund_reference, decided_by, due_on, retry_of, source FROM refunds WHERE id=$1`, [id]))[0]!;
    const sentRefunds = () => rzp.calls.filter((c) => c.endsWith("/refund"));
    const lastMade = () => [...rzp.refunds.values()].at(-1)!;
    const due = async () => ((await q(`SELECT hungry_business_report(now() - interval '1 day', now() + interval '1 day') r`))[0]!["r"] as { canteens: { id: string; held: number; refunded: number; due: number }[] }).canteens.find((c) => c.id === canteenId)!;
    const paidOrder = async () => {
      const { id, checkout } = await newOrder();
      const pay = pays(checkout.razorpayOrderId, "captured");
      await webhook("payment.captured", pay);
      const opened = await (await refunds()).openRefund({ orderId: id, source: "request", reason: "Food was unsafe", paymentReference: pay.id, invoiceReceived: true });
      h.emails.length = rzp.calls.length = 0;
      return { id, pay, refund: opened!.refund.id };
    };

    it("sends nothing before approval, then completes only when Razorpay confirms", async () => {
      const before = await due().catch(() => null);
      const { id, pay, refund } = await paidOrder();
      expect(sentRefunds()).toHaveLength(0);
      expect((await due()).held).toBe((before?.held ?? 0) + 12000);
      expect((await due()).due).toBe(before?.due ?? 0);
      const { approveRefund } = await refunds();
      rzp.refundStatus = "processed"; // Even an instant answer waits for the verified webhook.
      expect(await approveRefund(refund, adminId)).toEqual({ status: "processing" });
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refund_pending" });
      expect(await refundRow(refund)).toMatchObject({ status: "processing", decided_by: adminId });
      expect((await refundRow(refund))["due_on"]).toBeTruthy();
      const event = { ...lastMade(), acquirer_data: { rrn: "RRN123" } };
      expect((await webhook("refund.processed", event, { secret: "wrong" })).status).toBe(401);
      expect((await refundRow(refund))["status"]).toBe("processing");
      for (let i = 0; i < 2; i++) expect((await webhook("refund.processed", event)).status).toBe(200);
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refunded" });
      expect((await paymentState(pay.id))?.["status"]).toBe("refunded");
      expect(await refundRow(refund)).toMatchObject({ status: "processed", refund_reference: "RRN123" });
      expect(sentRefunds()).toHaveLength(1);
      expect(h.emails).toEqual(["refund_processing", "refund_processed"]);
      expect((await due()).due).toBe(before?.due ?? 0);
      const told = await q(`SELECT title FROM notifications WHERE href = $1 AND notification_type='refund_update' ORDER BY created_at`, [`/app?orderId=${id}`]);
      expect(told.map((n) => n["title"])).toEqual(["Refund request received", "Refund approved", "Refund initiated", "Refund completed"]);
      // A payment webhook repeated afterwards must not bring the order back.
      expect((await webhook("payment.captured", pay)).status).toBe(200);
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refunded" });
    });

    it("sends one refund when two admins approve together, and none for anyone else", async () => {
      const { id, refund } = await paidOrder();
      const { approveRefund, openRefund } = await refunds();
      await expect(approveRefund(refund, userId)).rejects.toThrow("Only a HUNGRY Z admin");
      const both = await Promise.allSettled([approveRefund(refund, adminId), approveRefund(refund, adminId)]);
      expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(sentRefunds()).toHaveLength(1);
      await expect(openRefund({ orderId: id, source: "request", reason: "Again" })).rejects.toThrow("already a refund");
      await webhook("refund.processed", lastMade());
      await expect(openRefund({ orderId: id, source: "request", reason: "Again" })).rejects.toThrow("already been refunded");
    });

    it("declines with a reason and keeps the order as it was", async () => {
      const { id, refund } = await paidOrder();
      const { rejectRefund, approveRefund } = await refunds();
      await expect(rejectRefund(refund, adminId, " ")).rejects.toThrow("Enter the reason");
      expect(await rejectRefund(refund, adminId, "Food was collected")).toEqual({ emailed: true });
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      await expect(approveRefund(refund, adminId)).rejects.toThrow("isn't waiting");
      expect(sentRefunds()).toHaveLength(0);
      expect(h.emails).toEqual(["refund_rejected"]);
    });

    it("keeps a refused refund in the history and retries it as a new attempt", async () => {
      const { id, refund } = await paidOrder();
      const { approveRefund } = await refunds();
      rzp.refundStatus = "refused";
      await expect(approveRefund(refund, adminId)).rejects.toThrow("No money was sent");
      expect((await refundRow(refund))["status"]).toBe("failed");
      expect((await orderState(id))?.["payment_status"]).toBe("paid");
      rzp.refundStatus = "pending";
      await approveRefund(refund, adminId);
      const [retry] = await q(`SELECT id, status FROM refunds WHERE retry_of=$1`, [refund]);
      expect(retry!["status"]).toBe("processing");
      await expect(approveRefund(refund, adminId)).rejects.toThrow();
      await webhook("refund.processed", lastMade());
      expect((await refundRow(retry!["id"] as string))["status"]).toBe("processed");
      expect((await refundRow(refund))["status"]).toBe("failed");
      expect(rzp.refunds.get(lastMade().id)!.amount).toBe(12000);
    });

    it("never sends twice when Razorpay's answer is lost", async () => {
      const { refund } = await paidOrder();
      const { approveRefund, checkRefund } = await refunds();
      rzp.refundStatus = "lost";
      await expect(approveRefund(refund, adminId)).rejects.toThrow("didn't answer clearly");
      expect(await refundRow(refund)).toMatchObject({ status: "processing", razorpay_refund_id: null });
      await expect(approveRefund(refund, adminId)).rejects.toThrow("isn't waiting");
      // Razorpay never got it, so checking sends it again under the same key, once.
      const count = rzp.refunds.size;
      rzp.refundStatus = "pending";
      expect(await checkRefund(refund)).toEqual({ status: "processing" });
      expect(await checkRefund(refund)).toEqual({ status: "processing" });
      expect(rzp.refunds.size).toBe(count + 1);
      lastMade().status = "processed";
      expect(await checkRefund(refund)).toEqual({ status: "processed" });
      expect((await refundRow(refund))["status"]).toBe("processed");
    });

    it("finds a refund Razorpay did receive, although its answer was lost", async () => {
      const { refund } = await paidOrder();
      const { approveRefund, checkRefund } = await refunds();
      rzp.refundStatus = "arrived";
      const count = rzp.refunds.size;
      await expect(approveRefund(refund, adminId)).rejects.toThrow("didn't answer clearly");
      expect(await checkRefund(refund)).toEqual({ status: "processing" });
      expect(rzp.refunds.size).toBe(count + 1);
      expect(await refundRow(refund)).toMatchObject({ status: "processing", razorpay_refund_id: lastMade().id });
    });

    it("leaves an approved refund to be made by hand when Razorpay refuses to send it, and that refund then settles it", async () => {
      const { id, pay, refund } = await paidOrder();
      const { approveRefund } = await refunds();
      rzp.refundStatus = "forbidden";
      expect(await approveRefund(refund, adminId)).toEqual({ status: "approved" });
      expect(await q(`SELECT status, failure_reason, razorpay_refund_id FROM refunds WHERE id=$1`, [refund])).toEqual([{ status: "processing", failure_reason: "Refund it in the Razorpay Dashboard.", razorpay_refund_id: null }]);
      expect(h.emails).toEqual(["refund_processing"]);
      expect((await orderState(id))).toEqual({ status: "cancelled", payment_status: "refund_pending" });
      // Checking it later only looks: even if Razorpay allows refunds by then, nothing is sent behind the admin's back.
      rzp.refundStatus = "pending";
      const sent = sentRefunds().length;
      expect(await (await refunds()).checkRefund(refund)).toEqual({ status: "approved" });
      expect(sentRefunds()).toHaveLength(sent);
      expect((await webhook("refund.processed", { id: "rfnd_BYHAND", payment_id: pay.id, amount: 12000, notes: [] })).status).toBe(200);
      expect(await q(`SELECT status, razorpay_refund_id FROM refunds WHERE order_id=$1`, [id])).toEqual([{ status: "processed", razorpay_refund_id: "rfnd_BYHAND" }]);
      expect((await orderState(id))?.["payment_status"]).toBe("refunded");
      expect(h.emails.at(-1)).toBe("refund_processed");
    });

    it("lets a customer ask for their own paid order once, and nobody else's", async () => {
      const { requestOwnRefund, rejectRefund } = await refunds();
      const { id, checkout } = await newOrder();
      const ask = (user: string) => requestOwnRefund(user, { orderId: id, reason: "The food was never made" });
      await expect(ask(userId)).rejects.toThrow("Only a paid order");
      const pay = pays(checkout.razorpayOrderId, "captured");
      await webhook("payment.captured", pay);
      await expect(ask(adminId)).rejects.toThrow("Order not found");
      h.emails.length = 0;
      const request = await ask(userId);
      expect(h.emails).toEqual(["refund_requested", "admin_alert"]);
      expect(h.last?.text).toContain("Reason: The food was never made");
      expect(await q(`SELECT status, amount, from_app, payment_reference FROM refunds WHERE id=$1`, [request])).toEqual([{ status: "requested", amount: 120, from_app: true, payment_reference: pay.id }]);
      expect(sentRefunds()).toHaveLength(0);
      await expect(ask(userId)).rejects.toThrow("already a refund");
      await rejectRefund(request, adminId, "The food was collected");
      const [told] = await q(`SELECT title, body FROM notifications WHERE recipient_user_id=$1 AND dedupe_key=$2`, [userId, `refund:${request}:rejected`]);
      expect(told!["title"]).toBe("Refund request rejected");
      expect(told!["body"]).toContain("The food was collected");
      await expect(ask(userId)).rejects.toThrow("already decided");
    });

    it("goes through every stage in order and tells each admin about the request", async () => {
      const { refundStage } = await import("@/lib/order-rules");
      const { refund, pay } = await paidOrder();
      const stage = async () => refundStage((await q(`SELECT status, razorpay_refund_id, processing_at FROM refunds WHERE id=$1`, [refund]))[0] as never);
      const [told] = await q(`SELECT title, body, href FROM notifications WHERE recipient_user_id=$1 AND dedupe_key LIKE $2`, [adminId, `refund:${refund}:requested%`]);
      expect(told).toMatchObject({ title: "New refund request", href: "/admin?tab=refunds" });
      for (const part of ["Asha", "₹120", "HG-T", "Food was unsafe", pay.id]) expect(told!["body"]).toContain(part);
      expect(await stage()).toBe("requested");
      rzp.refundStatus = "lost";
      const { approveRefund, checkRefund } = await refunds();
      await expect(approveRefund(refund, adminId)).rejects.toThrow();
      expect(await stage()).toBe("approved");
      rzp.refundStatus = "pending";
      await checkRefund(refund);
      expect(await stage()).toBe("initiated");
      expect((await webhook("refund.created", lastMade())).status).toBe(200);
      expect(await stage()).toBe("processing");
      await webhook("refund.processed", lastMade());
      expect(await stage()).toBe("processed");
      // A late "created" must not move a finished refund back.
      await webhook("refund.created", lastMade());
      expect(await stage()).toBe("processed");
    });

    it("approves without sending money while Razorpay gives no access to refunds, as on the live account", async () => {
      const { id, pay, refund } = await paidOrder();
      const { approveRefund, inspectRefund } = await refunds();
      rzp.refundStatus = "no-access";
      expect(await approveRefund(refund, adminId)).toEqual({ status: "approved" });
      await expect(approveRefund(refund, adminId)).rejects.toThrow("isn't waiting");
      expect(sentRefunds()).toHaveLength(0);
      expect(h.emails).toEqual(["refund_processing"]);
      expect(await refundRow(refund)).toMatchObject({ status: "processing", decided_by: adminId });
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refund_pending" });
      const found = await inspectRefund(refund);
      expect(Object.fromEntries(found.facts)).toMatchObject({ Payment: "captured, ₹120.00", "Already refunded": "₹0.00", "Access to refunds": "Refused: 403, BAD_REQUEST_ERROR, Access is forbidden" });
      expect(found.verdict).toContain("restriction at Razorpay");
      expect(JSON.stringify(found)).not.toMatch(/rzp_|key-secret/);
      expect(sentRefunds()).toHaveLength(0);
      // Made by hand in the Razorpay Dashboard: the webhook completes this same request, once, and it can't be paid again.
      const event = { id: "rfnd_HAND2", payment_id: pay.id, amount: 12000, notes: [] };
      for (let i = 0; i < 2; i++) expect((await webhook("refund.processed", event)).status).toBe(200);
      expect(await q(`SELECT status, razorpay_refund_id, failure_reason FROM refunds WHERE order_id=$1`, [id])).toEqual([{ status: "processed", razorpay_refund_id: "rfnd_HAND2", failure_reason: null }]);
      expect(h.emails).toEqual(["refund_processing", "refund_processed"]);
      rzp.refundStatus = "pending";
      await expect(approveRefund(refund, adminId)).rejects.toThrow("isn't waiting");
      expect(sentRefunds()).toHaveLength(0);
      const other = await paidOrder();
      expect((await inspectRefund(other.refund)).verdict).toContain("You can send this refund");
    });

    it("matches a webhook that arrives before the refund ID was saved", async () => {
      const { refund, pay } = await paidOrder();
      rzp.refundStatus = "lost";
      const { approveRefund } = await refunds();
      await expect(approveRefund(refund, adminId)).rejects.toThrow();
      expect((await webhook("refund.processed", { id: "rfnd_EARLY", payment_id: pay.id, amount: 12000, notes: { hungry_refund_id: refund } })).status).toBe(200);
      expect(await refundRow(refund)).toMatchObject({ status: "processed", razorpay_refund_id: "rfnd_EARLY" });
    });

    it("puts the money back in the accounts when a sent refund fails later", async () => {
      const { id, refund } = await paidOrder();
      await (await refunds()).approveRefund(refund, adminId);
      await webhook("refund.failed", lastMade());
      expect((await refundRow(refund))["status"]).toBe("failed");
      expect((await orderState(id))?.["payment_status"]).toBe("paid");
      expect(h.emails).toEqual(["refund_processing", "refund_failed", "admin_alert"]);
    });

    it("records a refund made directly in Razorpay and refuses another one", async () => {
      const { id, pay, refund } = await paidOrder();
      pay.amount_refunded = 12000; pay.status = "refunded";
      rzp.refunds.set("rfnd_DIRECT", { id: "rfnd_DIRECT", payment_id: pay.id, amount: 12000, status: "processed", notes: [] as unknown as Record<string, string>, receipt: "" });
      await expect((await refunds()).approveRefund(refund, adminId)).rejects.toThrow("already been refunded");
      expect(sentRefunds()).toHaveLength(0);
      expect(await refundRow(refund)).toMatchObject({ status: "processed", razorpay_refund_id: "rfnd_DIRECT" });
      expect((await orderState(id))?.["payment_status"]).toBe("refunded");
      expect((await webhook("refund.processed", rzp.refunds.get("rfnd_DIRECT")!)).status).toBe(200);
      expect(await q(`SELECT id FROM refunds WHERE order_id=$1`, [id])).toHaveLength(1);
    });

    describe("made by hand in the Razorpay Dashboard", () => {
      beforeEach(() => { h.auto = false; rzp.refundStatus = "no-access"; });
      const byHand = (id: string, pay: { id: string }, amount = 12000) => ({ id, payment_id: pay.id, amount, notes: [] });
      const amounts = (id: string) => q(`SELECT amount, status, razorpay_refund_id FROM refunds WHERE order_id=$1 ORDER BY created_at, id`, [id]);
      const titles = async (id: string) => (await q(`SELECT title FROM notifications WHERE href=$1 AND notification_type='refund_update' ORDER BY created_at`, [`/app?orderId=${id}`])).map((n) => n["title"]);

      it("is only the fallback in the real settings: an admin's approval sends the refund", async () => {
        expect((await vi.importActual<typeof import("@/lib/refund-mode")>("@/lib/refund-mode")).AUTOMATIC_REFUNDS).toBe(true);
      });

      it("goes from approval to completion without sending money, telling the customer each step once", async () => {
        const { refundStage } = await import("@/lib/order-rules");
        const before = (await due()).due;
        const { id, pay, refund } = await paidOrder();
        const { approveRefund, checkRefund } = await refunds();
        const stage = async () => refundStage((await q(`SELECT * FROM refunds WHERE id=$1`, [refund]))[0] as never);
        await expect(approveRefund(refund, userId)).rejects.toThrow("Only a HUNGRY Z admin");
        const both = await Promise.allSettled([approveRefund(refund, adminId), approveRefund(refund, adminId)]);
        expect(both.filter((r) => r.status === "fulfilled")).toEqual([{ status: "fulfilled", value: { status: "approved" } }]);
        expect(await stage()).toBe("approved");
        expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refund_pending" });
        expect(await checkRefund(refund)).toEqual({ status: "approved" });
        expect(await stage()).toBe("approved");
        for (let i = 0; i < 2; i++) expect((await webhook("refund.created", byHand("rfnd_M1", pay))).status).toBe(200);
        expect(await stage()).toBe("initiated");
        expect((await orderState(id))?.["payment_status"]).toBe("refund_pending");
        for (let i = 0; i < 2; i++) expect((await webhook("refund.processed", { ...byHand("rfnd_M1", pay), acquirer_data: { arn: "ARN9" } })).status).toBe(200);
        expect(await stage()).toBe("processed");
        // The confirmation email links to this customer's own refund.
        expect(h.last?.html).toContain("#refund/rfnd_M1\"");
        expect(h.last?.text).toContain("Razorpay Refund ID: rfnd_M1");
        await webhook("refund.created", byHand("rfnd_M1", pay));
        expect(await amounts(id)).toEqual([{ amount: 120, status: "processed", razorpay_refund_id: "rfnd_M1" }]);
        expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refunded" });
        expect(h.emails).toEqual(["refund_processing", "refund_initiated", "refund_processed"]);
        expect(await titles(id)).toEqual(["Refund request received", "Refund approved", "Refund initiated", "Refund completed"]);
        expect((await due()).due).toBe(before);
        expect(sentRefunds()).toHaveLength(0);
      });

      it("leaves a request waiting when only refund.created arrives, and completes it when Razorpay confirms", async () => {
        const { id, pay, refund } = await paidOrder();
        await webhook("refund.created", byHand("rfnd_M2", pay));
        expect(await refundRow(refund)).toMatchObject({ status: "requested", razorpay_refund_id: null });
        await webhook("refund.processed", byHand("rfnd_M2", pay));
        expect(await amounts(id)).toEqual([{ amount: 120, status: "processed", razorpay_refund_id: "rfnd_M2" }]);
      });

      it("records what Razorpay really refunded, in one part or two, and warns the admin", async () => {
        const start = await due();
        const { id, pay, refund } = await paidOrder();
        await (await refunds()).approveRefund(refund, adminId);
        await webhook("refund.created", byHand("rfnd_P1", pay, 5000));
        await webhook("refund.processed", byHand("rfnd_P1", pay, 5000));
        expect(await amounts(id)).toEqual([{ amount: 50, status: "processed", razorpay_refund_id: "rfnd_P1" }]);
        expect(h.emails).toEqual(["refund_processing", "refund_initiated", "admin_alert", "refund_processed"]);
        expect((await paymentState(pay.id))?.["status"]).toBe("partially_refunded");
        expect((await due()).refunded).toBe(start.refunded + 5000);
        await webhook("refund.processed", byHand("rfnd_P2", pay, 7000));
        expect(await amounts(id)).toEqual([{ amount: 50, status: "processed", razorpay_refund_id: "rfnd_P1" }, { amount: 70, status: "processed", razorpay_refund_id: "rfnd_P2" }]);
        expect((await orderState(id))?.["payment_status"]).toBe("refunded");
        expect((await due()).refunded).toBe(start.refunded + 12000);
      });

      it("reports a failed Dashboard refund and lets an admin approve it again", async () => {
        const { id, pay, refund } = await paidOrder();
        const { approveRefund } = await refunds();
        await approveRefund(refund, adminId);
        // refund.created was lost, so only the failure tells us about this attempt.
        await webhook("refund.failed", byHand("rfnd_F1", pay));
        expect(await refundRow(refund)).toMatchObject({ status: "failed", razorpay_refund_id: "rfnd_F1" });
        expect(await approveRefund(refund, adminId)).toEqual({ status: "approved" });
        await webhook("refund.created", byHand("rfnd_F2", pay));
        await webhook("refund.processed", byHand("rfnd_F2", pay));
        expect((await amounts(id)).map((r) => r["status"])).toEqual(["failed", "processed"]);
        expect(h.emails).toEqual(["refund_processing", "refund_failed", "admin_alert", "refund_initiated", "refund_processed"]);
      });

      it("never approves a payment that Razorpay already refunded, and sees a refund whose webhook is late", async () => {
        const { refund, pay } = await paidOrder();
        const { approveRefund, checkRefund } = await refunds();
        pay.amount_refunded = 12000;
        await expect(approveRefund(refund, adminId)).rejects.toThrow("already been refunded");
        pay.amount_refunded = 0;
        await approveRefund(refund, adminId);
        pay.amount_refunded = 12000;
        for (let i = 0; i < 2; i++) expect(await checkRefund(refund)).toEqual({ status: "processing" });
        expect((await q(`SELECT initiated_at FROM refunds WHERE id=$1`, [refund]))[0]!["initiated_at"]).toBeTruthy();
        // It isn't called complete until Razorpay confirms it.
        expect((await refundRow(refund))["status"]).toBe("processing");
        expect(h.emails).toEqual(["refund_processing", "refund_initiated"]);
        await webhook("refund.processed", byHand("rfnd_L1", pay));
        expect((await refundRow(refund))["status"]).toBe("processed");
      });

      it("finds the Dashboard refund by itself once Razorpay lets the key read refunds", async () => {
        const { refund, pay } = await paidOrder();
        const { approveRefund, checkRefund } = await refunds();
        await approveRefund(refund, adminId);
        rzp.refundStatus = "pending";
        pay.amount_refunded = 12000;
        rzp.refunds.set("rfnd_R1", { id: "rfnd_R1", payment_id: pay.id, amount: 12000, status: "processed", notes: {}, receipt: "" });
        expect(await checkRefund(refund)).toEqual({ status: "processed" });
        expect(await refundRow(refund)).toMatchObject({ status: "processed", razorpay_refund_id: "rfnd_R1" });
        expect(sentRefunds()).toHaveLength(0);
      });
    });
  });

  describe("5-minute payment limit", () => {
    const age = (id: string, seconds: number) => q(`UPDATE orders SET created_at = now() - make_interval(secs => $2) WHERE id=$1`, [id, seconds]);
    const runSchedule = async () => {
      const { Route } = await import("@/routes/api/public/expire-unpaid-orders");
      const post = (Route.options as unknown as { server: { handlers: { POST: () => Promise<Response> } } }).server.handlers.POST;
      const response = await post();
      expect(response.status).toBe(200);
      return ((await response.json()) as { checked: number }).checked;
    };
    const recheck = (id: string) => q(`UPDATE order_payment_expiry SET checked_at = now() - interval '3 minutes' WHERE order_id=$1`, [id]);
    const stockItem = async (stock: number) => (await q(`INSERT INTO menu_items (canteen_id,name,price,stock) VALUES ($1,'Dosa',60,$2) RETURNING id`, [canteenId, stock]))[0]!["id"] as string;
    const stockOf = async (id: string) => (await q(`SELECT stock FROM menu_items WHERE id=$1`, [id]))[0]!["stock"];
    beforeEach(async () => { await q(`UPDATE orders SET created_at = now() - interval '1 day' WHERE status <> 'pending_payment'`); await q(`DELETE FROM orders WHERE status = 'pending_payment'`); });

    it("wakes the server only when an order is due", async () => {
      await q(`DELETE FROM http_posts`);
      const { id } = await newOrder();
      expect((await q(`SELECT hungry_request_payment_expiry() r`))[0]!["r"]).toBe(false);
      await age(id, 296);
      expect((await q(`SELECT hungry_request_payment_expiry() r`))[0]!["r"]).toBe(true);
      expect(await q(`SELECT url FROM http_posts`)).toEqual([{ url: "https://www.hungryz.in/api/public/expire-unpaid-orders" }]);
      expect((await q(`SELECT schedule FROM cron.job WHERE jobname='hungry-unpaid-orders'`))[0]!["schedule"]).toBe("5 seconds");
    });

    it("cancels an abandoned order at 5 minutes, not before, and asks Razorpay first", async () => {
      const { id, checkout } = await newOrder();
      await age(id, 200);
      expect(await runSchedule()).toBe(0);
      await age(id, 298.5);
      rzp.calls.length = 0;
      const started = Date.now();
      expect(await runSchedule()).toBe(1);
      expect(Date.now() - started).toBeGreaterThan(1300);
      expect(rzp.calls).toEqual([`GET /orders/${checkout.razorpayOrderId}/payments`]);
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "pending" });
      expect(await runSchedule()).toBe(0);
    });

    it("gives the food back to stock and cancels after a failed payment", async () => {
      const item = await stockItem(2);
      const { id, checkout } = await newOrder();
      await q(`UPDATE orders SET lines=$2 WHERE id=$1`, [id, JSON.stringify([{ id: item, name: "Dosa", price: 60, qty: 2 }])]);
      await webhook("payment.failed", pays(checkout.razorpayOrderId, "failed"));
      await age(id, 301);
      await runSchedule();
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "failed" });
      expect(await stockOf(item)).toBe(4);
    });

    it("confirms instead of cancelling when Razorpay has the payment", async () => {
      const { id, checkout } = await newOrder();
      pays(checkout.razorpayOrderId, "captured");
      await age(id, 301);
      await runSchedule();
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      expect((await q(`SELECT hungry_cancel_unpaid_order($1) r`, [id]))[0]!["r"]).toBe(false);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    });

    it("does not cancel while Razorpay cannot be reached, then tries again", async () => {
      const { id } = await newOrder();
      await age(id, 301);
      rzp.down = true;
      expect(await runSchedule()).toBe(1);
      expect(await orderState(id)).toEqual({ status: "pending_payment", payment_status: "pending" });
      rzp.down = false;
      await recheck(id);
      await runSchedule();
      expect((await orderState(id))!["status"]).toBe("cancelled");
    });

    it("never touches Pay at Counter orders", async () => {
      const { id } = await newOrder();
      await q(`UPDATE orders SET payment_method='counter', payment_status='unpaid' WHERE id=$1`, [id]);
      await age(id, 300);
      expect(await runSchedule()).toBe(0);
      expect((await q(`SELECT hungry_cancel_unpaid_order($1) r`, [id]))[0]!["r"]).toBe(false);
      expect(await orderState(id)).toEqual({ status: "pending_payment", payment_status: "unpaid" });
      // Nor does the customer's own check, before the counter deadline.
      const { settleOrderPayment, getOrder } = await import("@/lib/orders.server");
      const check = await settleOrderPayment((await getOrder(id))!);
      expect(check.state).toBe("unpaid");
      expect(check.secondsLeft).toBeGreaterThan(290);
      await q(`UPDATE orders SET payment_due_at = now() - interval '1 second' WHERE id=$1`, [id]);
      expect((await settleOrderPayment((await getOrder(id))!)).state).toBe("cancelled");
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "unpaid" });
    });

    it("puts the order back when the payment lands just after the limit, once", async () => {
      const item = await stockItem(1);
      const { id, checkout } = await newOrder();
      await q(`UPDATE orders SET lines=$2 WHERE id=$1`, [id, JSON.stringify([{ id: item, name: "Dosa", price: 60, qty: 1 }])]);
      const pay = pays(checkout.razorpayOrderId, "created");
      await age(id, 301);
      await runSchedule();
      expect((await orderState(id))!["status"]).toBe("cancelled");
      pay.status = "captured";
      rzp.calls.length = 0;
      const deliveries = await Promise.all([webhook("payment.captured", pay), webhook("order.paid", pay)]);
      expect(deliveries.map((r) => r.status)).toEqual([200, 200]);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      expect(await stockOf(item)).toBe(1);
      expect(rzp.calls.some((c) => c.endsWith("/refund"))).toBe(false);
    });

    it("finds a delayed payment by itself if the webhook never arrives", async () => {
      const { id, checkout } = await newOrder();
      const pay = pays(checkout.razorpayOrderId, "created");
      await age(id, 301);
      await runSchedule();
      pay.status = "captured";
      await recheck(id);
      expect(await runSchedule()).toBe(1);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    });

    it.each(["ordered again", "sold out", "customer cancelled", "too late"])("asks once for approval to refund a delayed payment: %s", async (why) => {
      const item = await stockItem(0);
      const { id, checkout } = await newOrder();
      if (why === "sold out") await q(`UPDATE orders SET lines=$2 WHERE id=$1`, [id, JSON.stringify([{ id: item, name: "Dosa", price: 60, qty: 1 }])]);
      const pay = pays(checkout.razorpayOrderId, "created");
      await age(id, 301);
      if (why === "customer cancelled") await q(`SELECT hungry_cancel_unpaid_order($1, false)`, [id]);
      else await runSchedule();
      if (why === "sold out") await q(`UPDATE menu_items SET stock=0 WHERE id=$1`, [item]);
      if (why === "too late") await q(`UPDATE order_payment_expiry SET cancelled_at = now() - interval '11 minutes' WHERE order_id=$1`, [id]);
      if (why === "ordered again") await newOrder();
      pay.status = "captured";
      rzp.refundStatus = "processed";
      rzp.calls.length = 0;
      await webhook("payment.captured", pay);
      await webhook("order.paid", pay);
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "paid" });
      expect(rzp.calls.filter((c) => c.endsWith("/refund"))).toHaveLength(0);
      expect(await q(`SELECT status, source FROM refunds WHERE order_id=$1`, [id])).toEqual([{ status: "requested", source: "late_payment" }]);
    });
  });

  describe("when Razorpay's window never reports back", () => {
    const sync = async (id: string) => {
      const orders = await import("@/lib/orders.server");
      return orders.syncOrderPayment((await orders.getOrder(id))!);
    };

    it("finds a captured UPI payment from the order alone and confirms it once", async () => {
      const { id, checkout } = await newOrder();
      const pay = pays(checkout.razorpayOrderId, "created");
      expect(await sync(id)).toEqual({ state: "unpaid", attempt: { status: "created", method: "upi" } });
      pay.status = "captured";
      expect(await sync(id)).toEqual({ state: "paid" });
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      // The webhook and further checks arriving later change nothing.
      expect((await webhook("payment.captured", pay)).status).toBe(200);
      rzp.calls.length = 0;
      expect(await sync(id)).toEqual({ state: "paid" });
      expect(rzp.calls).toEqual([]);
      expect(await q(`SELECT id FROM payments WHERE order_id=$1`, [id])).toHaveLength(1);
    });

    it("survives several checks and the webhook arriving together", async () => {
      const { id, checkout } = await newOrder();
      const pay = pays(checkout.razorpayOrderId, "authorized");
      await Promise.all([sync(id), sync(id), webhook("payment.captured", pay)]);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      expect(await q(`SELECT id FROM payments WHERE order_id=$1`, [id])).toHaveLength(1);
      expect(rzp.calls.some((c) => c.endsWith("/refund"))).toBe(false);
    });

    it("prefers the successful attempt over an earlier declined one", async () => {
      const { id, checkout } = await newOrder();
      pays(checkout.razorpayOrderId, "captured");
      pays(checkout.razorpayOrderId, "failed");
      expect((await sync(id)).state).toBe("paid");
    });

    it("leaves cancelled and failed attempts unpaid", async () => {
      const { id, checkout } = await newOrder();
      expect(await sync(id)).toEqual({ state: "unpaid" });
      pays(checkout.razorpayOrderId, "failed", { method: "card" });
      expect(await sync(id)).toEqual({ state: "unpaid", attempt: { status: "failed", method: "card" } });
      expect((await orderState(id))?.["status"]).toBe("pending_payment");
    });

    it("never guesses when Razorpay cannot be reached", async () => {
      const { id } = await newOrder();
      rzp.down = true;
      await expect(sync(id)).rejects.toThrow();
      expect((await orderState(id))?.["status"]).toBe("pending_payment");
    });
  });
});

describe("every event the live Razorpay webhook sends", () => {
  /** The owner's account is gone but the canteen still points to it, as it was on the live site. */
  const staleOwner = "00000000-0000-4000-8000-00000000dead";
  const breakOwner = async () => {
    await q(`ALTER TABLE canteens DROP CONSTRAINT IF EXISTS canteens_owner_user_id_fkey`);
    await q(`UPDATE canteens SET owner_user_id=$1 WHERE id=$2`, [staleOwner, canteenId]);
  };
  const send = async (event: string, payload: Record<string, unknown>, id = `evt_${Math.random()}`) => {
    const { Route } = await import("@/routes/api/public/razorpay-webhook");
    const body = JSON.stringify({ entity: "event", account_id: "acc_TEST", event, contains: Object.keys(payload), payload, created_at: 1 });
    const { POST } = (Route.options as unknown as { server: { handlers: { POST: (c: { request: Request }) => Promise<Response> } } }).server.handlers;
    return POST({ request: new Request("https://example.test/", { method: "POST", body, headers: { "x-razorpay-signature": createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex"), "x-razorpay-event-id": id } }) });
  };
  /** Puts one version of the notice function in place: 0026 is the old one, 0049 the new one. */
  const useNotices = async (file: string) => {
    const sql = readFileSync(`drizzle/migrations/${file}`, "utf8").replace(/\r\n/g, "\n");
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.hz_create_notification("), end = "END;\n$$;";
    await h.pg.exec(sql.slice(start, sql.indexOf(end, start) + end.length));
  };
  const counts = () => q(`SELECT (SELECT count(*) FROM orders) o, (SELECT count(*) FROM payments) p, (SELECT count(*) FROM refunds) r, (SELECT count(*) FROM subscriptions) s`);

  it.each(["payment.captured", "payment.authorized", "order.paid"])("%s failed when the owner account was missing; after 0049 Razorpay's retry confirms the order once", async (event) => {
    await breakOwner();
    const { id, checkout } = await newOrder();
    const pay = pays(checkout.razorpayOrderId, event === "payment.authorized" ? "authorized" : "captured");
    const payload = { payment: { entity: pay }, ...(event === "order.paid" ? { order: { entity: { id: checkout.razorpayOrderId, status: "paid" } } } : {}) };
    const eventId = `evt_live_${event}`;
    try {
      await useNotices("0026_web_push_notifications.sql");
      expect((await send(event, payload, eventId)).status).toBe(500);
      expect((await q(`SELECT error FROM payment_events WHERE event_id=$1`, [eventId]))[0]!["error"]).toContain("notifications_recipient_user_id_fkey");
      expect(await orderState(id)).toEqual({ status: "pending_payment", payment_status: "pending" });

      await useNotices("0049_notices_never_block_payments.sql");
      expect(await (await send(event, payload, eventId)).json()).toEqual({ ok: true });
      expect(await (await send(event, payload, eventId)).json()).toEqual({ ok: true, duplicate: true });
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      expect(await q(`SELECT id FROM payments WHERE order_id=$1`, [id])).toHaveLength(1);
      expect(await q(`SELECT recipient_user_id FROM notifications WHERE dedupe_key=$1`, [`order:${id}:accepted`])).toEqual([{ recipient_user_id: userId }]);
      // Not hidden: the admin sees which account did not get its notice.
      expect((await q(`SELECT detail FROM admin_activity WHERE dedupe_key LIKE $1`, [`notice-not-delivered:${staleOwner}%`]))[0]!["detail"]).toContain("New order");
    } finally {
      await useNotices("0049_notices_never_block_payments.sql");
      await q(`UPDATE canteens SET owner_user_id=NULL WHERE id=$1`, [canteenId]);
    }
  });

  it("confirms one order once when all three events and the customer's own check arrive together", async () => {
    const { id, checkout } = await newOrder();
    const pay = pays(checkout.razorpayOrderId, "captured");
    const { confirmOnlinePayment } = await import("@/lib/orders.server");
    const [a, b, c, d] = await Promise.all([
      send("payment.authorized", { payment: { entity: { ...pay, status: "authorized" } } }),
      send("payment.captured", { payment: { entity: pay } }),
      send("order.paid", { payment: { entity: pay }, order: { entity: { id: pay.order_id } } }),
      confirmOnlinePayment({ razorpayOrderId: pay.order_id, razorpayPaymentId: pay.id, signatureVerified: true }),
    ]);
    expect([a.status, b.status, c.status, d.state]).toEqual([200, 200, 200, "paid"]);
    expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    expect(await q(`SELECT id FROM payments WHERE order_id=$1`, [id])).toHaveLength(1);
    expect(await q(`SELECT id FROM notifications WHERE dedupe_key=$1`, [`order:${id}:accepted`])).toHaveLength(1);
    expect(await q(`SELECT id FROM refunds WHERE order_id=$1`, [id])).toHaveLength(0);
  });

  it("activates one subscription once when all three events arrive, and again when they repeat", async () => {
    const [plan] = await q(`SELECT id, price FROM subscription_plans WHERE price > 0 ORDER BY price LIMIT 1`);
    const [begun] = await q(`SELECT id, amount FROM hungry_start_subscription($1,$2,$3)`, [userId, plan!["id"], plan!["price"]]);
    await q(`UPDATE subscriptions SET razorpay_order_id='order_SUB1' WHERE id=$1`, [begun!["id"]]);
    const pay = pays("order_SUB1", "captured", { amount: (begun!["amount"] as number) * 100 });
    for (let i = 0; i < 2; i++) for (const event of ["payment.authorized", "payment.captured", "order.paid"]) expect((await send(event, { payment: { entity: pay } })).status).toBe(200);
    expect(await q(`SELECT razorpay_payment_id FROM subscriptions WHERE user_id=$1 AND status='paid'`, [userId])).toEqual([{ razorpay_payment_id: pay.id }]);
  });

  it("recovers an order the fault left unpaid, without another webhook", async () => {
    const { id, checkout } = await newOrder();
    pays(checkout.razorpayOrderId, "captured");
    await q(`UPDATE orders SET created_at = now() - interval '3 hours' WHERE id=$1`, [id]);
    const { expireDueOrders } = await import("@/lib/orders.server");
    await expireDueOrders();
    expect((await orderState(id))?.["payment_status"]).toBe("paid");
  });

  it("clears links to missing owner accounts, keeps the canteen, and clears later ones by itself", async () => {
    await breakOwner();
    const sql = readFileSync("drizzle/migrations/0049_notices_never_block_payments.sql", "utf8");
    for (let i = 0; i < 2; i++) await h.pg.exec(sql);
    expect(await q(`SELECT name, owner_user_id FROM canteens WHERE id=$1`, [canteenId])).toEqual([{ name: "Main", owner_user_id: null }]);
    expect(await q(`SELECT title FROM admin_activity WHERE dedupe_key=$1`, [`owner-account-missing:${canteenId}`])).toEqual([{ title: "A canteen owner must sign in again" }]);
    const owner = (await q(`INSERT INTO auth.users (email) VALUES ('owner@x.com') RETURNING id`))[0]!["id"];
    await q(`UPDATE canteens SET owner_user_id=$1 WHERE id=$2`, [owner, canteenId]);
    await q(`DELETE FROM auth.users WHERE id=$1`, [owner]);
    expect(await q(`SELECT owner_user_id FROM canteens WHERE id=$1`, [canteenId])).toEqual([{ owner_user_id: null }]);
  });

  it("keeps the notice in the app when a push message cannot be queued", async () => {
    await q(`INSERT INTO vault.decrypted_secrets VALUES ('notification_dispatch_url','https://push.test'),('notification_dispatch_apikey','k')`);
    await h.pg.exec(`ALTER FUNCTION net.http_post(text,jsonb,jsonb,integer) RENAME TO http_post_real;
      CREATE FUNCTION net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'queue is full'; END $f$;`);
    try {
      const { id, checkout } = await newOrder();
      expect((await webhook("payment.captured", pays(checkout.razorpayOrderId, "captured"))).status).toBe(200);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      expect(await q(`SELECT id FROM notifications WHERE dedupe_key=$1`, [`order:${id}:accepted`])).toHaveLength(1);
      expect((await q(`SELECT detail FROM admin_activity WHERE dedupe_key LIKE 'push-not-queued:%'`))[0]!["detail"]).toContain("queue is full");
    } finally {
      await h.pg.exec(`DROP FUNCTION net.http_post(text,jsonb,jsonb,integer); ALTER FUNCTION net.http_post_real(text,jsonb,jsonb,integer) RENAME TO http_post; DELETE FROM vault.decrypted_secrets;`);
    }
  });

  const other = { id: "pay_OTHER1", order_id: "order_OTHER1", amount: 500, status: "captured" };
  it.each(`payment.dispute.created payment.dispute.won payment.dispute.lost payment.dispute.closed payment.dispute.under_review payment.dispute.action_required
    payment.downtime.started payment.downtime.updated payment.downtime.resolved order.notification.delivered order.notification.failed
    invoice.paid invoice.partially_paid invoice.expired subscription.authenticated subscription.activated subscription.charged subscription.completed subscription.updated
    subscription.pending subscription.halted subscription.cancelled subscription.paused subscription.resumed settlement.processed refund.speed_changed refund.arn_updated
    virtual_account.credited virtual_account.created virtual_account.closed qr_code.created qr_code.credited qr_code.closed payment_link.paid payment_link.partially_paid
    payment_link.expired payment_link.cancelled fund_account.validation.completed fund_account.validation.failed payout.processed payout.reversed payout.failed payout.queued
    payout.initiated payout.updated payout.rejected payout.pending payout_link.issued payout_link.processed payout_link.cancelled transfer.processed transfer.failed
    account.under_review account.needs_clarification account.activated_kyc_pending account.activated account.instantly_activated account.rejected account.suspended
    account.funds_hold account.funds_unhold product.route.activated`.split(/\s+/))("accepts %s and changes nothing", async (event) => {
    const before = await counts();
    // The usual shape, and ones without a payment number, which must not be refused either.
    for (const payload of [{ payment: { entity: other }, [event.split(".")[0]!]: { entity: { id: "x" } } }, { payment: { entity: [] } }, { payment: null, refund: { entity: {} } }, {}]) expect((await send(event, payload)).status).toBe(200);
    expect(await counts()).toEqual(before);
    expect(await q(`SELECT count(*)::int n FROM payment_events WHERE event_type=$1 AND processed_at IS NOT NULL AND error IS NULL`, [event])).toEqual([{ n: 4 }]);
  });
});

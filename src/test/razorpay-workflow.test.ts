// @vitest-environment node
// Runs the real payment, refund and webhook code against an in-memory Postgres and a
// simulated Razorpay API. No network calls, real keys or real money are involved.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ pg: null as unknown as PGlite, emails: [] as string[] }));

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
  const rpc = async (name: string, params: Row) => {
    const keys = Object.keys(params);
    const r = await run(`SELECT ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")}) AS r`, keys.map((k) => params[k]));
    return r.data ? { data: r.data[0]!["r"], error: null } : r;
  };
  return { supabaseAdmin: { from, rpc, auth: { admin: { getUserById: async () => ({ data: { user: null } }) } } } };
});

vi.mock("@/lib/mailer.server", () => {
  const send = async (kind: string) => { h.emails.push(kind); return { sent: true }; };
  return { sendEmail: send, sendEmailOnce: send, routineOrderEmailsEnabled: () => false };
});

type Pay = { id: string; order_id: string; amount: number; currency: string; status: string; method: string; error_description?: string };
const rzp = { payments: new Map<string, Pay>(), refunds: 0, orders: 0, refundStatus: "pending", down: false, calls: [] as string[] };

const WEBHOOK_SECRET = "webhook-secret-for-tests";
const q = async (sql: string, args: unknown[] = []) => (await h.pg.query<Record<string, unknown>>(sql, args)).rows;
let userId = "", canteenId = "", seq = 0;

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
  h.pg = new PGlite();
  await h.pg.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE PUBLICATION supabase_realtime;`);
  for (const f of ["001_hungry_core", "002_payments_coupons_refunds", "014_refund_bank_reference"])
    await h.pg.exec(readFileSync(path.resolve(__dirname, `../../database/${f}.sql`), "utf8"));
  await h.pg.exec(`CREATE SCHEMA net; CREATE SCHEMA cron;
    CREATE TABLE http_posts (url text); CREATE TABLE cron.job (jobid bigserial, jobname text UNIQUE, schedule text, command text);
    CREATE FUNCTION net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.http_posts VALUES (url) RETURNING 1::bigint $$;
    CREATE FUNCTION cron.schedule(n text, s text, c text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job (jobname,schedule,command) VALUES (n,s,c) ON CONFLICT (jobname) DO UPDATE SET schedule=excluded.schedule RETURNING jobid $$;`);
  const limitSql = readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0037_cancel_unpaid_orders_after_one_minute.sql"), "utf8").replace(/^CREATE EXTENSION.*$/gm, "");
  await h.pg.exec(limitSql);
  await h.pg.exec(limitSql); // Running it twice is harmless.
  const [u] = await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('a@x.com','{"role":"guest","full_name":"Asha"}') RETURNING id`);
  userId = u!["id"] as string;
  const [c] = await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email) VALUES ('ABC1234','Main','Uni','Block A','o@x.com') RETURNING id`);
  canteenId = c!["id"] as string;

  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const route = `${init.method} ${url.replace("https://api.razorpay.com/v1", "")}`;
    if (route.startsWith(`${init.method} http`)) throw new Error(`Unexpected network call: ${url}`);
    rzp.calls.push(route);
    const body = init.body ? (JSON.parse(init.body as string) as { amount: number }) : { amount: 0 };
    const pay = rzp.payments.get(/\/payments\/([^/]+)/.exec(route)?.[1] ?? "");
    if (route === "POST /orders") return Response.json({ id: `order_TEST${++rzp.orders}00`, amount: body.amount, currency: "INR", status: "created" });
    const listed = /^GET \/orders\/([^/]+)\/payments$/.exec(route)?.[1];
    if (listed) return rzp.down ? new Response("busy", { status: 502 }) : Response.json({ items: [...rzp.payments.values()].filter((p) => p.order_id === listed).reverse() });
    if (!pay) return new Response("not found", { status: 404 });
    if (route.endsWith("/capture")) pay.status = "captured";
    if (route.endsWith("/refund")) return Response.json({ id: `rfnd_TEST${++rzp.refunds}`, payment_id: pay.id, amount: body.amount, status: rzp.refundStatus });
    return Response.json(pay);
  });
}, 60_000);

beforeEach(() => {
  h.emails.length = 0;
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
    expect(h.emails).toContain("admin_payment_failed");
  });

  it("refunds in full and finishes when Razorpay confirms", async () => {
    const { id, checkout } = await newOrder();
    const pay = pays(checkout.razorpayOrderId, "captured");
    await webhook("payment.captured", pay);
    const orders = await import("@/lib/orders.server");
    const request = await orders.createRefundRequest({ order: (await orders.getOrder(id))!, amount: 120, reason: "Cancelled by the canteen", requestedBy: "canteen" });
    const refund = await orders.startRefund(request.id);
    expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refund_pending" });
    await expect(orders.startRefund(request.id)).rejects.toThrow("isn't waiting");
    expect((await webhook("refund.processed", { id: refund.razorpayRefundId, payment_id: pay.id, acquirer_data: { rrn: "RRN123" } })).status).toBe(200);
    expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refunded" });
    expect((await paymentState(pay.id))?.["status"]).toBe("refunded");
    expect((await q(`SELECT status, refund_reference FROM refunds WHERE id=$1`, [request.id]))[0]).toEqual({ status: "processed", refund_reference: "RRN123" });
    expect(rzp.calls.filter((c) => c.endsWith("/refund"))).toHaveLength(1);
  });

  it("returns the money automatically when an expired order is paid late", async () => {
    const { id, checkout } = await newOrder();
    await q(`SELECT hungry_release_order($1)`, [id]);
    rzp.refundStatus = "processed";
    const pay = pays(checkout.razorpayOrderId, "captured");
    expect((await webhook("payment.captured", pay)).status).toBe(200);
    expect(rzp.calls).toContain(`POST /payments/${pay.id}/refund`);
    expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refunded" });
  });

  describe("60-second payment limit", () => {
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
      await age(id, 56);
      expect((await q(`SELECT hungry_request_payment_expiry() r`))[0]!["r"]).toBe(true);
      expect(await q(`SELECT url FROM http_posts`)).toEqual([{ url: "https://www.hungryz.in/api/public/expire-unpaid-orders" }]);
      expect((await q(`SELECT schedule FROM cron.job WHERE jobname='hungry-unpaid-orders'`))[0]!["schedule"]).toBe("5 seconds");
    });

    it("cancels an abandoned order at 60 seconds, not before, and asks Razorpay first", async () => {
      const { id, checkout } = await newOrder();
      await age(id, 50);
      expect(await runSchedule()).toBe(0);
      await age(id, 58.5);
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
      await age(id, 61);
      await runSchedule();
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "failed" });
      expect(await stockOf(item)).toBe(4);
    });

    it("confirms instead of cancelling when Razorpay has the payment", async () => {
      const { id, checkout } = await newOrder();
      pays(checkout.razorpayOrderId, "captured");
      await age(id, 61);
      await runSchedule();
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
      expect((await q(`SELECT hungry_cancel_unpaid_order($1) r`, [id]))[0]!["r"]).toBe(false);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    });

    it("does not cancel while Razorpay cannot be reached, then tries again", async () => {
      const { id } = await newOrder();
      await age(id, 61);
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
      await q(`UPDATE orders SET payment_method='counter', payment_status='unpaid', status='placed' WHERE id=$1`, [id]);
      await age(id, 600);
      expect(await runSchedule()).toBe(0);
      expect((await q(`SELECT hungry_cancel_unpaid_order($1) r`, [id]))[0]!["r"]).toBe(false);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "unpaid" });
    });

    it("puts the order back when the payment lands just after the limit, once", async () => {
      const item = await stockItem(1);
      const { id, checkout } = await newOrder();
      await q(`UPDATE orders SET lines=$2 WHERE id=$1`, [id, JSON.stringify([{ id: item, name: "Dosa", price: 60, qty: 1 }])]);
      const pay = pays(checkout.razorpayOrderId, "created");
      await age(id, 61);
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
      await age(id, 61);
      await runSchedule();
      pay.status = "captured";
      await recheck(id);
      expect(await runSchedule()).toBe(1);
      expect(await orderState(id)).toEqual({ status: "placed", payment_status: "paid" });
    });

    it.each(["ordered again", "sold out", "customer cancelled", "too late"])("refunds a delayed payment once: %s", async (why) => {
      const item = await stockItem(0);
      const { id, checkout } = await newOrder();
      if (why === "sold out") await q(`UPDATE orders SET lines=$2 WHERE id=$1`, [id, JSON.stringify([{ id: item, name: "Dosa", price: 60, qty: 1 }])]);
      const pay = pays(checkout.razorpayOrderId, "created");
      await age(id, 61);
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
      expect(await orderState(id)).toEqual({ status: "cancelled", payment_status: "refunded" });
      expect(rzp.calls.filter((c) => c.endsWith("/refund"))).toHaveLength(1);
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

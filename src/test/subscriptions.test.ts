// @vitest-environment node
// Plans, the order rule, renewals, expiry, reminders, refunds and the accounts, on a real Postgres.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fullDatabase } from "./full-database";

let db: PGlite, asha = "", ravi = "", owner = "", admin = "", canteen = "", seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
const fails = async (sql: string, args: unknown[] = []) => { try { await db.query(sql, args); return ""; } catch (e) { return (e as Error).message; } };
const order = (user: string, method = "razorpay") => fails(`INSERT INTO orders (order_number,canteen_id,user_id,customer_name,lines,subtotal,total,payment,pickup_code,counter,prep_minutes,status,payment_method,payment_status)
  VALUES ($1,$2,$3,'Asha','[]',120,120,'online','1234','Counter 1',20,'placed',$4,$5)`, [`HG-S${++seq}`, canteen, user, method, method === "counter" ? "unpaid" : "pending"]);
const start = async (user: string, plan: string, price: number) => (await q(`SELECT * FROM hungry_start_subscription($1,$2,$3)`, [user, plan, price]))[0];
const confirm = async (id: string, pay: string, fee: number | null = null) => (await q(`SELECT hungry_confirm_subscription($1,$2,'upi',$3,NULL) r`, [id, pay, fee]))[0].r;
const row = async (id: string) => (await q(`SELECT * FROM subscriptions WHERE id=$1`, [id]))[0];
const buy = async (user = asha, plan = "monthly", price = 149, fee: number | null = null) => { const s = await start(user, plan, price); expect(await confirm(s.id, `pay_${++seq}`, fee)).toBe("paid"); return row(s.id); };
const refund = (id: string, state: string, ref: string | null = null) => fails(`SELECT hungry_refund_subscription($1,$2,$3)`, [id, state, ref]);
const notices = (user: string, type: string) => q(`SELECT title, body, href FROM notifications WHERE recipient_user_id=$1 AND notification_type=$2 ORDER BY created_at`, [user, type]);
const remind = async () => (await q(`SELECT hungry_send_subscription_reminders() n`))[0].n;
const report = async () => (await q(`SELECT hungry_business_report(now() - interval '1 day', now() + interval '1 day') r`))[0].r;

beforeAll(async () => {
  db = await fullDatabase();
  const user = async (email: string, meta: object) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0].id as string;
  const guest = { role: "guest", full_name: "Asha", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" };
  asha = await user("a@x.com", guest); ravi = await user("r@x.com", { ...guest, full_name: "Ravi" });
  owner = await user("o@x.com", { role: "canteen_owner", full_name: "Owner" });
  admin = await user("admin@x.com", {});
  await q(`INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')`, [admin]);
  canteen = (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id) VALUES ('ABC1234','Main','Uni','Block A','o@x.com',$1) RETURNING id`, [owner]))[0].id;
}, 120_000);
beforeEach(async () => { await db.exec(`RESET ROLE; DELETE FROM subscriptions; DELETE FROM notifications; DELETE FROM operating_expenses; DELETE FROM canteen_settlements; DELETE FROM payments; UPDATE business_settings SET free_orders = 0, subscription_required = true, gst_registered = false, gstin = '';`); });

describe("the order rule", () => {
  it("starts switched off, so deploying cannot stop orders", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0040_subscriptions_and_languages.sql"), "utf8");
    expect(sql).toMatch(/subscription_required boolean NOT NULL DEFAULT false/);
  });
  it("refuses online and counter orders without a subscription, even for the server", async () => {
    for (const method of ["razorpay", "counter"]) expect(await order(asha, method)).toContain("HUNGRY:subscription_required");
    await start(asha, "weekly", 39);
    expect(await order(asha)).toContain("subscription_required");
    await db.exec(`UPDATE business_settings SET subscription_required = false`);
    expect(await order(asha)).toBe("");
  });
  it("opens ordering as soon as the payment is confirmed, only for that customer", async () => {
    await buy();
    expect(await order(asha)).toBe("");
    expect(await order(asha, "counter")).toBe("");
    expect(await order(ravi)).toContain("subscription_required");
  });
  it("stops new orders when it ends and leaves earlier orders alone", async () => {
    const s = await buy();
    await order(asha);
    await q(`UPDATE subscriptions SET starts_at = now() - interval '31 days', ends_at = now() - interval '1 second' WHERE id=$1`, [s.id]);
    expect(await order(asha)).toContain("subscription_required");
    expect(await fails(`UPDATE orders SET payment_status='paid' WHERE user_id=$1 AND order_number=$2`, [asha, `HG-S${seq - 1}`])).toBe("");
  });
});

describe("buying a plan", () => {
  it("uses the saved price and refuses owners, unknown plans and old prices", async () => {
    expect(await fails(`SELECT * FROM hungry_start_subscription($1,'monthly',1)`, [asha])).toContain("plan_price_changed");
    expect(await fails(`SELECT * FROM hungry_start_subscription($1,'daily',1)`, [asha])).toContain("plan_unavailable");
    expect(await fails(`SELECT * FROM hungry_start_subscription($1,'monthly',149)`, [owner])).toContain("not_a_customer");
    const s = await start(asha, "yearly", 1499);
    expect(s).toMatchObject({ amount: 1499, plan_name: "Yearly", status: "created", customer_role: "guest" });
    expect((await start(asha, "yearly", 1499)).id).toBe(s.id);
  });
  it("lasts exactly as long as the plan says", async () => {
    for (const [plan, price, period] of [["weekly", 39, "7 days"], ["monthly", 149, "1 month"], ["semester", 799, "6 months"], ["yearly", 1499, "12 months"]] as const) {
      await db.exec(`DELETE FROM subscriptions`);
      const s = await buy(asha, plan, price);
      expect((await q(`SELECT ends_at = starts_at + $2::interval AS ok FROM subscriptions WHERE id=$1`, [s.id, period]))[0].ok).toBe(true);
      expect(s.invoice_number).toMatch(/^HZS\d{4}-\d{6}$/);
    }
  });
  it("counts one payment once and reports a second payment", async () => {
    const s = await start(asha, "monthly", 149);
    expect(await confirm(s.id, "pay_a")).toBe("paid");
    const first = await row(s.id);
    expect(await confirm(s.id, "pay_a", 352)).toBe("already_paid");
    expect(await confirm(s.id, "pay_b")).toBe("duplicate_payment");
    const after = await row(s.id);
    expect(after.ends_at).toEqual(first.ends_at);
    expect(after.fee_paise).toBe(352);
    expect(await notices(asha, "subscription_update")).toHaveLength(1);
    expect(await confirm("00000000-0000-0000-0000-000000000000", "pay_z")).toBe("not_found");
  });
  it("adds a renewal after the current period, so no paid day is lost", async () => {
    const a = await buy(), b = await buy(asha, "weekly", 39);
    expect(b.starts_at).toEqual(a.ends_at);
    expect((await q(`SELECT hungry_subscribed_until($1) u`, [asha]))[0].u).toEqual(b.ends_at);
    expect((await notices(asha, "subscription_update")).map((n) => n.title).sort()).toEqual(["Subscription active", "Subscription renewed"]);
  });
  it("shows GST inside the price only when HUNGRY Z is registered", async () => {
    expect((await buy()).gst_paise).toBe(0);
    expect(await fails(`UPDATE business_settings SET gst_registered = true`)).not.toBe("");
    await db.exec(`UPDATE business_settings SET gst_registered = true, gstin = '29ABCDE1234F1Z5'`);
    expect((await buy(ravi)).gst_paise).toBe(2273);
  });
});

describe("reminders", () => {
  it("come three days before, one day before and at the end, once each", async () => {
    const s = await buy();
    expect(await remind()).toBe(0);
    for (const [left, title] of [["2 days 23 hours", "Subscription ends in 3 days"], ["23 hours", "Subscription ends soon"], ["-1 minute", "Subscription ended"]]) {
      await q(`UPDATE subscriptions SET starts_at = now() - interval '30 days', ends_at = now() + $2::interval WHERE id=$1`, [s.id, left]);
      expect(await remind()).toBe(1);
      expect(await remind()).toBe(0);
      expect((await notices(asha, "subscription_reminder")).some((n) => n.title === title && n.href === "/app?subscription=1")).toBe(true);
    }
  });
  it("are not sent to someone who has already renewed", async () => {
    const s = await buy();
    await q(`UPDATE subscriptions SET starts_at = now() - interval '30 days', ends_at = now() + interval '1 day' WHERE id=$1`, [s.id]);
    await buy();
    expect(await remind()).toBe(0);
  });
});

describe("refunds", () => {
  it("end access, latest period first, and a refused refund gives it back", async () => {
    const a = await buy(), b = await buy();
    expect(await refund(a.id, "refund_pending")).toContain("refund_latest_first");
    expect(await refund(b.id, "refund_pending")).toBe("");
    expect(await refund(a.id, "refund_pending")).toBe("");
    expect(await order(asha)).toContain("subscription_required");
    await refund(a.id, "paid");
    expect(await order(asha)).toBe("");
    await refund(b.id, "refunded", "rfnd_1");
    await refund(b.id, "refunded", "rfnd_1");
    expect(await row(b.id)).toMatchObject({ status: "refunded", razorpay_refund_id: "rfnd_1" });
  });
});

describe("privacy", () => {
  it("customers read only their own rows and can change nothing", async () => {
    const s = await buy(); await buy(ravi);
    await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${asha}',false);`);
    expect((await q(`SELECT id FROM subscriptions`)).map((r) => r.id)).toEqual([s.id]);
    for (const sql of [`UPDATE subscriptions SET ends_at = now() + interval '9 years'`, `INSERT INTO subscriptions (user_id,customer_role,plan_id,plan_name,amount,period) VALUES ('${asha}','guest','weekly','x',1,'7 days')`,
      `SELECT hungry_confirm_subscription('${s.id}','x','upi',0,0)`, `SELECT hungry_business_report(now(),now())`, `SELECT * FROM business_settings`, `SELECT * FROM operating_expenses`, `SELECT * FROM canteen_settlements`, `UPDATE subscription_plans SET price = 1`])
      expect(await fails(sql), sql).toContain("permission denied");
  });
});

describe("the accounts", () => {
  it("keep canteen money, subscriptions, fees and expenses apart", async () => {
    await buy(asha, "monthly", 149, 352);
    await buy(ravi, "yearly", 1499);
    await order(asha);
    const [o] = await q(`SELECT id FROM orders WHERE order_number=$1`, [`HG-S${seq}`]);
    await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,status,fee_paise) VALUES ($1,$2,'o1','p1',12000,'captured',283)`, [o.id, asha]);
    await q(`INSERT INTO operating_expenses (category,amount,spent_on,created_by) VALUES ('hosting',200,(now() AT TIME ZONE 'Asia/Kolkata')::date,$1)`, [admin]);
    await q(`INSERT INTO canteen_settlements (canteen_id,amount,bank_reference,paid_on,created_by) VALUES ($1,100,'UTR12345',(now() AT TIME ZONE 'Asia/Kolkata')::date,$2)`, [canteen, admin]);
    const r = await report();
    expect(r.food).toMatchObject({ collected: 12000, payments: 1, settled: 10000 });
    expect(r.subscriptions).toMatchObject({ collected: 164800, payments: 2, active: 2, refunded: 0, gst: 0 });
    expect(r.fees).toEqual({ food: 283, subscriptions: 352 + 3538, estimated: true });
    expect(r.expenses).toBe(20000);
    expect(r.canteens).toEqual([{ id: canteen, name: "Main", collected: 12000, refunded: 0, held: 0, settled: 10000, due: 2000 }]);
    expect(await fails(`INSERT INTO canteen_settlements (canteen_id,amount,bank_reference,paid_on,created_by) VALUES ($1,100,'UTR12345',now()::date,$2)`, [canteen, admin])).toContain("duplicate key");
  });
});

it("can be run a second time and keeps the changed price", async () => {
  await db.exec(`UPDATE subscription_plans SET price = 45 WHERE id='weekly'`);
  await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0040_subscriptions_and_languages.sql"), "utf8"));
  expect((await q(`SELECT price FROM subscription_plans WHERE id='weekly'`))[0].price).toBe(45);
  await db.exec(`UPDATE subscription_plans SET price = 39 WHERE id='weekly'`);
});

it("0041, 0042 and 0043 can be run again and keep every refund already saved", async () => {
  const [o] = await q(`SELECT id FROM orders LIMIT 1`);
  await q(`INSERT INTO refunds (order_id,user_id,amount,reason) VALUES ($1,$2,120,'Old request')`, [o.id, asha]);
  const before = await q(`SELECT * FROM refunds ORDER BY id`);
  for (const file of ["0041_admin_approved_refunds.sql", "0042_refund_requests_and_stages.sql", "0043_manual_razorpay_refunds.sql"]) await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations", file), "utf8"));
  expect(await q(`SELECT * FROM refunds ORDER BY id`)).toEqual(before);
  expect((await report()).canteens).toBeDefined();
});

describe("the repair for the Subscriptions page (0044)", () => {
  const file = (name: string) => readFileSync(path.resolve(__dirname, "../../drizzle/migrations", name), "utf8");
  const run = async () => (await db.exec(file("0044_subscriptions_page_repair.sql"))).at(-1)!.rows as { part: string; result: string }[];
  it("brings back what is missing and keeps every price, switch and payment", async () => {
    const live = await buy(), over = await buy(ravi, "weekly", 39);
    await q(`UPDATE subscriptions SET starts_at = now() - interval '9 days', ends_at = now() - interval '2 days' WHERE id=$1`, [over.id]);
    await db.exec(`UPDATE subscription_plans SET price = 45, active = false WHERE id='weekly'; DELETE FROM subscription_plans WHERE id='yearly';
      REVOKE ALL ON business_settings, subscriptions FROM service_role; REVOKE ALL ON FUNCTION hungry_business_report(timestamptz,timestamptz) FROM service_role;`);
    const result = await run();
    expect(result.map((r) => r.part)).toEqual(["Settings", "Plans", "Server access", "Order rule", "Subscriptions", "Revenue report"]);
    for (const r of result) expect(r.result, r.part).toMatch(/^READY/);
    expect(result[0]!.result).toContain("is needed to order");
    expect(result[1]!.result).toContain("Weekly 45 (off)");
    expect(result[4]!.result).toContain("1 active or upcoming, 1 ended");
    expect((await q(`SELECT count(*)::int n FROM subscriptions`))[0].n).toBe(2);
    expect(await row(live.id)).toMatchObject({ status: "paid", amount: 149 });
    expect(await run()).toEqual(result);
    await db.exec(`UPDATE subscription_plans SET price = 39, active = true WHERE id='weekly'`);
  });
  it("creates the settings row with ordering open to everyone", async () => {
    await db.exec(`DELETE FROM business_settings`);
    expect((await run())[0]!.result).toBe("READY: a subscription is not needed to order");
    expect(await order(ravi)).toBe("");
  });
  it("undoes a second run of 0040, which brings back older rules", async () => {
    await db.exec(file("0040_subscriptions_and_languages.sql"));
    await buy();
    await order(asha);
    await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,status) SELECT id,$1,'o9','p9',12000,'captured' FROM orders WHERE order_number=$2`, [asha, `HG-S${seq}`]);
    expect((await report()).canteens[0]).not.toHaveProperty("held");
    await run();
    expect(typeof (await report()).canteens[0].held).toBe("number");
  });
  it("deletes and drops nothing, and keeps customers out", async () => {
    expect(file("0044_subscriptions_page_repair.sql")).not.toMatch(/^\s*(DELETE|DROP|TRUNCATE|ALTER TABLE .* DROP)/im);
    await run();
    await db.exec(`SET ROLE authenticated`);
    for (const sql of [`SELECT hungry_business_report(now(),now())`, `SELECT * FROM business_settings`, `UPDATE subscription_plans SET price = 1`]) expect(await fails(sql), sql).toContain("permission denied");
  });
});

describe("the security log for owner codes", () => {
  it("is written by the server, read by admins only and changed by nobody else", async () => {
    await db.exec(`SET ROLE service_role`);
    expect(await fails(`INSERT INTO admin_activity (category,severity,title,detail) VALUES ('canteens','attention','Owner Password Code reset','Main, Uni. By admin@x.com')`)).toBe("");
    const as = async (user: string) => { await db.exec(`RESET ROLE; SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${user}',false);`); return (await q(`SELECT id FROM admin_activity WHERE title='Owner Password Code reset'`)).length; };
    expect(await as(admin)).toBe(1);
    expect(await as(owner)).toBe(0);
    expect(await as(asha)).toBe(0);
    await as(admin);
    for (const sql of [`DELETE FROM admin_activity`, `UPDATE admin_activity SET title='x'`, `SELECT * FROM canteen_owner_credentials`]) expect(await fails(sql), sql).toContain("permission denied");
  });
});

// @vitest-environment node
// Migration 0057 on a real Postgres: payment times, staff payments, Ready, Can't make this, pickup codes, free orders, two-step admin login.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fullDatabase } from "./full-database";

const latest = () => readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0062_automatic_cancellation.sql"), "utf8");
let db: PGlite, customer = "", owner = "", stranger = "", admin = "", canteen = "", dosa = "", tea = "", seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
const fails = async (sql: string, args: unknown[] = []) => { try { await db.query(sql, args); return ""; } catch (e) { return (e as Error).message; } };
const user = async (email: string, meta: object = {}) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0].id as string;
const SALT = "a".repeat(32), HASH = "b".repeat(64);
const read = async (id: string) => (await q(`SELECT * FROM orders WHERE id=$1`, [id]))[0];
const notes = async (who: string) => (await q(`SELECT title, body FROM notifications WHERE recipient_user_id=$1 ORDER BY created_at`, [who]));
const place = async (method: string, items = [dosa]) => {
  seq += 1;
  const lines = JSON.stringify(items.map((id) => ({ id, qty: 1 })));
  return (await q(`SELECT order_id FROM hungry_checkout_order($1,$2,'Asha',$3,'dine_in',$4,$5,NULL,0,$6,$7,'4185',0)`, [customer, canteen, lines, method, 50 * items.length, `key-${seq}-00000000`, `HG-Q${seq}`]))[0].order_id as string;
};
const paidOrder = async (method = "counter", items = [dosa]) => {
  const id = await place(method, items);
  if (method === "counter") await q(`SELECT hungry_confirm_counter_payment($1,$2,'4185')`, [id, owner]);
  else {
    await q(`UPDATE orders SET razorpay_order_id='order_'||order_number WHERE id=$1`, [id]);
    await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,currency,status) VALUES ($1,$2,'order_x','pay_'||$3,$4,'INR','captured')`, [id, customer, String(seq), 5000 * items.length]);
    await q(`SELECT hungry_mark_order_paid($1)`, [id]);
  }
  return id;
};
async function worker(counter = "Counter 1") {
  seq += 1;
  const code = `STF${"ABCDEFGH"[Math.floor(seq / 8) % 8]}${"ABCDEFGH"[seq % 8]}22`;
  const id = (await q(`SELECT hungry_create_staff($1,'Ravi Kumar',$2,$3,$4,$5,$6) AS id`, [owner, `${code}@x.com`, counter, code, SALT, HASH]))[0].id as string;
  const who = await user(`staff-${id}@staff.hungry.invalid`), session = `session-${code}-0001`;
  await q(`SELECT hungry_start_staff_session($1,$2,$3,$4)`, [id, who, session, HASH]);
  await q(`SELECT hungry_change_staff_code($1,$2,$3,$4)`, [who, session, SALT, HASH]);
  return { id, user: who, session };
}
async function as(who: string, claims: object, sql: string, args: unknown[] = []) {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${who}'; SET request.jwt.claims = '${JSON.stringify({ sub: who, ...claims })}';`);
  try { return await q(sql, args); } finally { await db.exec(`RESET ROLE; RESET request.jwt.claim.sub; RESET request.jwt.claims;`); }
}
const minutesLeft = async (id: string) => Number((await q(`SELECT extract(epoch FROM payment_due_at - now())/60 AS m FROM orders WHERE id=$1`, [id]))[0].m);

beforeAll(async () => {
  db = await fullDatabase();
  await db.exec(`CREATE TYPE auth.factor_status AS ENUM ('unverified','verified'); CREATE TABLE auth.mfa_factors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, status auth.factor_status NOT NULL);`);
  customer = await user("a@x.com", { role: "guest", full_name: "Asha", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
  [owner, stranger, admin] = [await user("o@x.com"), await user("p@x.com"), await user("admin@x.com")];
  await q(`INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')`, [admin]);
  const [a] = await q(`INSERT INTO canteen_applications (owner_name,owner_phone,canteen_name,university_name,campus_location,contact_email,status) VALUES ('O','9800000001','Main','Uni','Block A','o@x.com','approved') RETURNING id`);
  canteen = (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id,application_id,availability_mode) VALUES ('ABC2345','Main','Uni','Block A','o@x.com',$1,$2,'open') RETURNING id`, [owner, a.id]))[0].id;
  const dish = async (name: string) => (await q(`INSERT INTO menu_items (canteen_id,name,category,price,prep_minutes,counter,image,description) VALUES ($1,$2,'Snacks',50,10,'Counter 1','','') RETURNING id`, [canteen, name]))[0].id as string;
  [dosa, tea] = [await dish("Dosa"), await dish("Tea")];
}, 120_000);
beforeEach(async () => {
  await db.exec(`RESET ROLE; DELETE FROM canteen_staff; DELETE FROM refunds; DELETE FROM payments; DELETE FROM orders; DELETE FROM notifications; DELETE FROM subscriptions; DELETE FROM auth.mfa_factors;
    UPDATE menu_items SET available=true, stock=NULL; UPDATE business_settings SET subscription_required=false, free_orders=3; UPDATE canteens SET availability_mode='open';`);
});

describe("time to pay", () => {
  it("gives an online order 5 minutes, not 1", async () => {
    const id = await place("razorpay");
    const age = (seconds: number) => q(`UPDATE orders SET created_at = now() - make_interval(secs => $2) WHERE id=$1`, [id, seconds]);
    await age(120);
    expect(await q(`SELECT * FROM hungry_unpaid_orders_due()`)).toHaveLength(0);
    expect((await q(`SELECT hungry_cancel_unpaid_order($1,true) AS done`, [id]))[0].done).toBe(false);
    await age(301);
    expect(await q(`SELECT * FROM hungry_unpaid_orders_due()`)).toHaveLength(1);
    expect((await q(`SELECT hungry_cancel_unpaid_order($1,true) AS done`, [id]))[0].done).toBe(true);
    expect((await notes(customer)).at(-1).body).toContain("within 5 minutes");
  });
  it("holds a counter order for 10 minutes, then cancels it without a charge", async () => {
    const file = readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0063_counter_payment_10_minutes.sql"), "utf8");
    const waiting = await place("counter"), before = (await read(waiting)).payment_due_at;
    for (let i = 0; i < 2; i++) expect((await db.exec(file)).at(-1)!.rows).toEqual([expect.objectContaining({ result: "READY" })]);
    expect((await read(waiting)).payment_due_at).toEqual(before);
    const id = await place("counter"), paid = await paidOrder();
    expect(await minutesLeft(id)).toBeCloseTo(10, 0);
    expect((await notes(customer))[0].body).toMatch(/when you arrive\. We hold it until \d{1,2}:\d\d (AM|PM)/);
    const end = async () => (await q(`SELECT hungry_cancel_overdue_counter_orders() AS n`))[0].n;
    await q(`UPDATE orders SET payment_due_at = now() + interval '5 seconds' WHERE id=$1`, [id]);
    expect(await end()).toBe(0);
    await q(`UPDATE orders SET payment_due_at = now() - interval '1 second' WHERE id = ANY($1)`, [[id, paid]]);
    expect(await end()).toBe(1);
    expect(await read(id)).toMatchObject({ status: "cancelled", cancel_reason: "payment_timeout", payment_status: "unpaid" });
    expect(await read(paid)).toMatchObject({ status: "placed", payment_status: "paid" });
  });
});

describe("staff payments", () => {
  it("work only for staff the owner chose, only at their counter, and count once", async () => {
    const w = await worker(), id = await place("counter");
    const confirm = `SELECT hungry_staff_confirm_payment($1,$2,$3,'5021') AS r`;
    expect(await fails(confirm, [w.user, w.session, id])).toContain("payments_not_allowed");
    expect(await fails(`SELECT hungry_set_staff_payments($1,$2,true)`, [stranger, w.id])).toContain("not_your_staff");
    await q(`SELECT hungry_set_staff_payments($1,$2,true)`, [owner, w.id]);
    expect((await q(confirm, [w.user, w.session, id]))[0].r).toBe("paid");
    expect(await read(id)).toMatchObject({ status: "placed", payment_status: "paid", pickup_code: "5021", payment_confirmed_by: w.user });
    expect((await q(confirm, [w.user, w.session, id]))[0].r).toBe("already_paid");
    expect(await q(`SELECT 1 FROM canteen_staff_activity WHERE action='payment_confirmed'`)).toHaveLength(1);
    const other = await worker("Counter 2");
    await q(`SELECT hungry_set_staff_payments($1,$2,true)`, [owner, other.id]);
    expect(await fails(confirm, [other.user, other.session, await place("counter")])).toContain("not_your_counter");
  });
});

describe("Ready", () => {
  it("is tapped by the owner or the counter's staff, and tells the customer once", async () => {
    const a = await paidOrder(), b = await paidOrder(), w = await worker();
    expect(await fails(`SELECT hungry_mark_order_ready($1,$2)`, [a, stranger])).toContain("not_canteen_owner");
    expect((await q(`SELECT hungry_mark_order_ready($1,$2) AS r`, [a, owner]))[0].r).toBe(true);
    expect((await q(`SELECT hungry_mark_order_ready($1,$2) AS r`, [a, owner]))[0].r).toBe(false);
    await q(`SELECT hungry_staff_mark_ready($1,$2,$3)`, [w.user, w.session, b]);
    expect(await read(b)).toMatchObject({ status: "ready", ready_by: w.user });
    expect((await notes(customer)).filter((n) => n.title === "Time to collect your order")).toHaveLength(2);
    expect(await fails(`SELECT hungry_mark_order_ready($1,$2)`, [await place("counter"), owner])).toContain("not_preparing");
  });
  it("is never claimed by the clock: the owner and the counter's staff are reminded, and the customer is told", async () => {
    const w = await worker(), other = await worker("Counter 2"), id = await paidOrder();
    await late(id, 1);
    for (let i = 0; i < 2; i++) await due();
    expect(await titles(owner, "Is this order ready?")).toBe(1);
    expect(await titles(w.user, "Is this order ready?")).toBe(1);
    expect(await titles(other.user, "Is this order ready?")).toBe(0);
    expect(await titles(customer, "Your food is taking a little longer")).toBe(1);
    await late(id, 5); await due();
    expect([await titles(owner, "A customer is waiting"), await titles(w.user, "A customer is waiting")]).toEqual([1, 1]);
    expect(await read(id)).toMatchObject({ status: "placed", ready_by: null, payment_status: "paid" });
  });
});

const late = (id: string, minutes: number) => q(`UPDATE orders SET preparing_started_at = now() - make_interval(mins => greatest(1, prep_minutes) + prep_delay_minutes + $2, secs => 5) WHERE id=$1`, [id, minutes]);
/** No opening hours today: the canteen's day is over. */
const dayOver = () => q(`UPDATE canteens SET availability_mode='schedule', operating_hours='{"mon":null,"tue":null,"wed":null,"thu":null,"fri":null,"sat":null,"sun":null}' WHERE id=$1`, [canteen]);
const due = async () => (await q(`SELECT hungry_mark_due_orders_ready() AS n`))[0].n;
const titles = async (who: string, title: string) => (await notes(who)).filter((n) => n.title === title).length;

describe("late food: cancelled by itself", () => {
  const reason = "Food readiness was not confirmed within the 10-minute deadline.";
  for (const method of ["razorpay", "counter"]) it(`ends a paid ${method} order 10 minutes after the food time, once, and keeps the payment`, async () => {
    const w = await worker(), id = await paidOrder(method);
    await late(id, 9);
    expect(await due()).toBe(0);
    expect((await read(id)).status).toBe("placed");
    const payments = await q(`SELECT * FROM payments`), stock = (await q(`SELECT stock FROM menu_items WHERE id=$1`, [dosa]))[0].stock;
    await late(id, 10);
    expect([await due(), await due()]).toEqual([1, 0]);
    expect(await read(id)).toMatchObject({ status: "cancelled", cancel_reason: "ready_timeout", payment_status: "paid", ready_by: null });
    expect(await q(`SELECT * FROM payments`)).toEqual(payments);
    expect((await q(`SELECT stock FROM menu_items WHERE id=$1`, [dosa]))[0].stock).toEqual(stock);
    // Everyone is told once. The full refund request is open, and only an admin decides it.
    expect((await notes(customer)).filter((n) => /cancelled$/i.test(n.title))).toEqual([{ title: "Order Cancelled", body: expect.stringMatching(/^We sincerely apologise\. Order .* within the allotted time\. A full refund request of ₹50 is open\. You don't need to do anything\.$/) }]);
    for (const who of [owner, w.user]) expect((await notes(who)).filter((n) => n.title === "Order cancelled automatically")).toEqual([{ title: "Order cancelled automatically", body: expect.stringContaining(reason) }]);
    expect(await q(`SELECT order_id, amount, status, channel, source, from_app, decided_by FROM refunds`)).toEqual([{ order_id: id, amount: (await read(id)).total, status: "requested", channel: method, source: "ready_timeout", from_app: true, decided_by: null }]);
    expect(await q(`SELECT id FROM admin_activity WHERE dedupe_key=$1`, ["ready-timeout:" + id])).toHaveLength(1);
    // Closed for everyone.
    expect(await fails(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner])).toContain("not_preparing");
    expect(await fails(`SELECT hungry_staff_mark_ready($1,$2,$3)`, [w.user, w.session, id])).toContain("order_closed");
    expect(await fails(`SELECT hungry_staff_hand_over($1,$2,$3,'4185')`, [w.user, w.session, id])).toContain("order_closed");
    // A payment message that arrives again changes nothing.
    expect((await q(`SELECT hungry_restore_paid_order($1) AS r`, [id]))[0].r).toBe("already_paid");
    // The customer can't ask a second time.
    expect(await fails(`SELECT hungry_open_refund($1,NULL,'request','The canteen did not confirm the food') AS id`, [id])).toContain("refund_open");
  });
  it("never touches ready, collected or unpaid orders, however late they are", async () => {
    const ready = await paidOrder(), taken = await paidOrder(), unpaid = await place("razorpay"), counter = await place("counter");
    for (const id of [ready, taken]) { await late(id, 9); await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]); await late(id, 60); }
    await q(`UPDATE orders SET status='collected' WHERE id=$1`, [taken]);
    expect(await due()).toBe(0);
    expect(await Promise.all([ready, taken, unpaid, counter].map(async (id) => (await read(id)).status))).toEqual(["ready", "collected", "pending_payment", "pending_payment"]);
    for (const id of [ready, taken]) expect(await fails(`UPDATE orders SET status='cancelled', cancel_reason='ready_timeout' WHERE id=$1`, [id])).toContain("paid_order_locked");
  });
  it("can't be used to cancel a paid order early", async () => {
    const id = await paidOrder();
    await late(id, 9);
    expect(await fails(`UPDATE orders SET status='cancelled', cancel_reason='ready_timeout' WHERE id=$1`, [id])).toContain("paid_order_locked");
    await late(id, 11);
    for (const why of ["canteen_late", "canteen", null]) expect(await fails(`UPDATE orders SET status='cancelled', cancel_reason=$2 WHERE id=$1`, [id, why])).toContain("paid_order_locked");
  });
  it("allows more minutes only before the food time ends", async () => {
    const id = await paidOrder(), more = `SELECT hungry_delay_order($1,$2,5) AS total`;
    expect((await q(more, [id, owner]))[0].total).toBe(5);
    await late(id, 0);
    expect(await fails(more, [id, owner])).toContain("time_over");
    expect((await read(id)).prep_delay_minutes).toBe(5);
    expect(await q(`SELECT proname FROM pg_proc WHERE proname IN ('hungry_keep_waiting','hungry_cancel_late_order')`)).toHaveLength(0);
  });
  it("keeps Ready when its undo would cancel the order at once", async () => {
    const w = await worker(), mine = await paidOrder(), theirs = await paidOrder();
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [mine, owner]);
    await q(`SELECT hungry_staff_mark_ready($1,$2,$3)`, [w.user, w.session, theirs]);
    for (const id of [mine, theirs]) await late(id, 10);
    expect(await fails(`SELECT hungry_undo_ready($1,$2)`, [mine, owner])).toContain("HUNGRY:undo_too_late");
    expect(await fails(`SELECT hungry_staff_undo_ready($1,$2,$3)`, [w.user, w.session, theirs])).toContain("STAFF:undo_too_late");
    await due();
    for (const id of [mine, theirs]) expect((await read(id)).status).toBe("ready");
  });
  it("mentions the refund a customer already asked for", async () => {
    const id = await paidOrder();
    await q(`SELECT hungry_open_refund($1,NULL,'request','Too slow') AS id`, [id]);
    await late(id, 10); await due();
    expect((await read(id)).status).toBe("cancelled");
    expect((await notes(customer)).find((n) => n.title === "Order Cancelled")!.body).toContain("A full refund request of ₹50 is open.");
    expect(await q(`SELECT source FROM refunds WHERE order_id=$1`, [id])).toEqual([{ source: "request" }]);
  });
  it("can only be called by the server", async () => {
    for (const who of ["anon", "authenticated"]) expect((await q(`SELECT has_function_privilege($1,'hungry_mark_due_orders_ready()','EXECUTE') AS r`, [who]))[0].r).toBe(false);
  });
});

describe("time to collect", () => {
  it("installs whether or not the live message already says 10 minutes, and can run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0058_ready_and_collect_times.sql"), "utf8");
    const current = async () => (await q(`SELECT pg_get_functiondef('hz_notify_order_change()'::regprocedure) AS f`))[0].f as string;
    const wanted = await current(), start = wanted.indexOf("CASE WHEN NEW.collect_by IS NULL"), end = wanted.indexOf("NEW.pickup_code) END", start) + "NEW.pickup_code) END".length;
    for (const words of ["", "within 10 minutes "]) {
      await db.exec(`${wanted.slice(0, start)}format('Please collect order %s ${words}from %s at %s and show your pickup code %s.', NEW.order_number, coalesce(nullif(NEW.counter, ''), 'the counter'),\r\n   coalesce(v_canteen, 'your canteen'), NEW.pickup_code)${wanted.slice(end)}`);
      expect(await current()).not.toBe(wanted);
      for (let i = 0; i < 2; i++) await db.exec(sql);
      expect(await current()).toContain("After that the order closes");
      await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0059_late_food_choice.sql"), "utf8"));
      await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0060_ten_out_of_ten.sql"), "utf8"));
      await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0061_busy_hours.sql"), "utf8"));
      for (let i = 0; i < 2; i++) expect((await db.exec(latest())).at(-1)!.rows.map((r) => (r as { result: string }).result)).toEqual(["READY", "READY", "READY", "READY"]);
      await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0064_launch_improvements.sql"), "utf8"));
      expect(await current()).toBe(wanted);
    }
  });
  const close = async () => (await q(`SELECT hungry_close_late_orders() AS n`))[0].n;
  const remind = async () => (await q(`SELECT hungry_send_pickup_reminders() AS n`))[0].n;
  const left = (id: string, seconds: number) => q(`UPDATE orders SET collect_by = now() + make_interval(secs => $2) WHERE id=$1`, [id, seconds]);
  it("is 10 minutes after Ready, with one reminder, and then the order waits until the canteen closes", async () => {
    const w = await worker(), id = await paidOrder();
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    expect((await notes(customer)).at(-1)).toMatchObject({ title: "Time to collect your order", body: expect.stringMatching(/is ready\. Please collect it from .* 4185\. It waits for you until the canteen closes\./) });
    expect(Number((await q(`SELECT extract(epoch FROM collect_by - now()) AS s FROM orders WHERE id=$1`, [id]))[0].s)).toBeGreaterThan(590);
    expect([await remind(), await close()]).toEqual([0, 0]);
    await left(id, 299);
    expect([await remind(), await remind(), await close()]).toEqual([1, 0, 0]);
    expect((await notes(customer)).at(-1).body).toContain("is ready and waiting for you");
    await left(id, -1);
    expect([await close(), await close()]).toEqual([1, 0]);
    expect((await notes(customer)).at(-1)).toMatchObject({ title: "Your order is still waiting", body: expect.stringContaining("before the canteen closes") });
    expect(await read(id)).toMatchObject({ status: "ready", payment_status: "paid" });
    // 40 minutes later the canteen is still open: the order still waits. Then the canteen closes.
    const end = async () => (await q(`SELECT hungry_end_uncollected_orders() AS n`))[0].n;
    await q(`UPDATE orders SET ready_at = now() - interval '40 minutes' WHERE id=$1`, [id]);
    expect(await end()).toBe(0);
    await dayOver();
    expect([await end(), await end()]).toEqual([1, 0]);
    expect(await read(id)).toMatchObject({ status: "uncollected", payment_status: "paid" });
    expect((await notes(customer)).at(-1).body).toMatch(/not collected before the canteen closed\. It is not refunded automatically/);
    expect(await fails(`SELECT hungry_staff_hand_over($1,$2,$3,'4185')`, [w.user, w.session, id])).toContain("order_closed");
  });
  it("lets staff hand over an order that is collected late", async () => {
    const w = await worker(), id = await paidOrder();
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    await left(id, -1200); await close();
    expect((await q(`SELECT hungry_staff_hand_over($1,$2,$3,'4185') AS r`, [w.user, w.session, id]))[0].r).toBe("collected");
  });
  it("never closes a collected order, or one that is still cooking", async () => {
    const taken = await paidOrder(), forgotten = await paidOrder();
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [taken, owner]);
    await left(taken, -1); await q(`UPDATE orders SET status='collected' WHERE id=$1`, [taken]);
    await late(forgotten, 5); await due();
    expect(await close()).toBe(0);
    expect(await read(forgotten)).toMatchObject({ status: "placed", collect_by: null });
  });
  it("does not let the owner cancel food that was marked Ready", async () => {
    const id = await paidOrder();
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    expect(await fails(`SELECT hungry_cannot_make_order($1,$2,'{}')`, [id, owner])).toContain("not_preparing");
  });
});

it("lets a customer try again after a payment that could not start", async () => {
  const order = (n: number) => q(`SELECT order_id, already_existed FROM hungry_checkout_order($1,$2,'Asha',$3,'dine_in','razorpay',50,NULL,0,'same-key-0001',$4,'4185',0)`, [customer, canteen, JSON.stringify([{ id: dosa, qty: 1 }]), `HG-R${n}`]);
  const first = (await order(1))[0];
  await q(`SELECT hungry_release_order($1,'failed')`, [first.order_id]);
  expect((await order(2))[0]).toEqual({ order_id: first.order_id, already_existed: true });
  // What placeOrder does before it makes the new order.
  await q(`UPDATE orders SET idempotency_key = NULL WHERE id=$1 AND status='cancelled'`, [first.order_id]);
  const second = (await order(3))[0];
  expect(second.already_existed).toBe(false);
  expect(await read(second.order_id)).toMatchObject({ status: "pending_payment" });
});

it("counts today for the admin", async () => {
  const cooking = await paidOrder(), done = await paidOrder("razorpay");
  await q(`UPDATE orders SET status='collected' WHERE id=$1`, [done]);
  await place("counter"); await late(cooking, 11); await due();
  expect((await q(`SELECT hungry_admin_today() AS t`))[0].t).toMatchObject({ orders: 2, money: 100, collected: 1, uncollected: 0, preparing: 0, ready: 0, late: 1 });
});

describe("Undo Ready", () => {
  it("puts the order back with its first time, tells the customer, and the next Ready is announced again", async () => {
    const id = await paidOrder(), before = await read(id);
    await q(`UPDATE orders SET preparing_started_at = now() - interval '7 minutes', prep_delay_minutes = 5 WHERE id=$1`, [id]);
    const started = (await read(id)).preparing_started_at;
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    expect(await fails(`SELECT hungry_undo_ready($1,$2)`, [id, stranger])).toContain("not_canteen_owner");
    expect((await q(`SELECT hungry_undo_ready($1,$2) AS r`, [id, owner]))[0].r).toBe(true);
    expect((await q(`SELECT hungry_undo_ready($1,$2) AS r`, [id, owner]))[0].r).toBe(false);
    expect(await read(id)).toMatchObject({ status: "preparing", ready_at: null, ready_by: null, collect_by: null, prep_delay_minutes: 5, preparing_started_at: started, total: before.total });
    expect((await notes(customer)).at(-1).title).toBe("Sorry, your food is not ready yet");
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    expect((await notes(customer)).at(-1).title).toBe("Time to collect your order");
    expect((await notes(customer)).filter((n: { title: string }) => n.title === "Time to collect your order")).toHaveLength(1);
  });
  it("works only for one minute, and a worker can only undo their own tap", async () => {
    const one = await worker(), two = await worker(), id = await paidOrder();
    const undo = (w: { user: string; session: string }) => fails(`SELECT hungry_staff_undo_ready($1,$2,$3)`, [w.user, w.session, id]);
    await q(`SELECT hungry_staff_mark_ready($1,$2,$3)`, [one.user, one.session, id]);
    expect(await undo(two)).toContain("undo_too_late");
    expect(await undo(one)).toBe("");
    expect(await q(`SELECT action FROM canteen_staff_activity WHERE staff_id=$1 AND action='order_not_ready'`, [one.id])).toHaveLength(1);
    await q(`SELECT hungry_staff_mark_ready($1,$2,$3)`, [one.user, one.session, id]);
    await q(`UPDATE orders SET ready_at = now() - interval '61 seconds' WHERE id=$1`, [id]);
    expect(await undo(one)).toContain("undo_too_late");
    expect(await fails(`SELECT hungry_undo_ready($1,$2)`, [id, owner])).toContain("undo_too_late");
    await q(`UPDATE orders SET status='collected' WHERE id=$1`, [id]);
    expect(await fails(`SELECT hungry_undo_ready($1,$2)`, [id, owner])).toContain("undo_too_late");
  });
});

describe("a paid order nobody marks ready", () => {
  const forgotten = async () => (await q(`SELECT hungry_request_forgotten_refunds() AS n`))[0].n;
  it("gets one refund request when the canteen closes, and is not cancelled", async () => {
    const razor = await paidOrder("razorpay"), cash = await paidOrder(), fresh = await paidOrder(), waiting = await paidOrder();
    for (const id of [razor, cash, waiting]) await late(id, 20);
    await q(`UPDATE orders SET wait_until = now() + interval '3 minutes' WHERE id=$1`, [waiting]);
    expect(await forgotten()).toBe(0);
    await dayOver();
    expect([await forgotten(), await forgotten()]).toEqual([2, 0]);
    const rows = await q(`SELECT order_id, status, source, requested_by, from_app, channel FROM refunds ORDER BY channel`);
    expect(rows).toEqual([
      { order_id: cash, status: "requested", source: "request", requested_by: "system", from_app: true, channel: "counter" },
      { order_id: razor, status: "requested", source: "request", requested_by: "system", from_app: true, channel: "razorpay" }]);
    for (const id of [razor, cash, fresh, waiting]) expect(await read(id)).toMatchObject({ status: "placed", payment_status: "paid" });
    expect((await notes(customer)).filter((n: { title: string }) => n.title === "We asked for your refund")).toHaveLength(2);
    // Rejected (the food was given after all): it is not asked again.
    await q(`UPDATE refunds SET status='rejected', admin_note='Food was given', decided_by=$1`, [admin]);
    expect(await forgotten()).toBe(0);
  });
});

describe("new orders for staff", () => {
  it("tells every signed-in worker of that counter once, and nobody else", async () => {
    const mine = await worker(), other = await worker("Counter 2"), out = await worker();
    await q(`DELETE FROM canteen_staff_sessions WHERE staff_id=$1`, [out.id]);
    const waiting = await place("counter");
    expect(await notes(mine.user)).toHaveLength(0);
    await q(`SELECT hungry_confirm_counter_payment($1,$2,'4185')`, [waiting, owner]);
    await paidOrder("razorpay");
    expect((await notes(mine.user)).map((n: { title: string }) => n.title)).toEqual(["New order", "New order"]);
    expect([await notes(other.user), await notes(out.user)]).toEqual([[], []]);
  });
});

describe("faculty approval", () => {
  it("is asked once, decided by an admin, and needed for the first event", async () => {
    const who = await user("prof@x.com", { role: "faculty", full_name: "Prof", registration_number: "F77", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
    await q(`UPDATE profiles SET current_canteen_id=$2 WHERE id=$1`, [who, canteen]);
    const create = () => fails(`INSERT INTO faculty_events (faculty_user_id,canteen_id,name,event_code,token_prefix,event_date,venue,initial_capacity,approved_capacity,food_requirements,food_request_message,status) VALUES ($1,$2,'Talk','7654321','T','2027-01-10','Hall',10,10,'{"Tea":5}','','requested')`, [who, canteen]);
    expect(await create()).toContain("faculty_not_approved");
    expect(await fails(`SELECT hungry_ask_faculty_approval($1)`, [customer])).toContain("not_faculty");
    for (let i = 0; i < 2; i++) expect((await q(`SELECT hungry_ask_faculty_approval($1) AS s`, [who]))[0].s).toBe("waiting");
    expect((await notes(admin)).filter((n: { title: string }) => n.title === "Approve a faculty member")).toHaveLength(1);
    expect(await create()).toContain("faculty_not_approved");
    expect(await fails(`SELECT hungry_decide_faculty($1,$1,true)`, [who])).toContain("not_admin");
    await expect(as(who, {}, `UPDATE faculty_approvals SET status='approved'`)).rejects.toThrow(/permission denied/);
    expect(await as(who, {}, `SELECT status FROM faculty_approvals`)).toEqual([{ status: "waiting" }]);
    expect(await as(customer, {}, `SELECT status FROM faculty_approvals`)).toEqual([]);
    await q(`SELECT hungry_decide_faculty($1,$2,true)`, [who, admin]);
    expect((await q(`SELECT full_name, status FROM hungry_admin_faculty()`))).toEqual([{ full_name: "Prof", status: "approved" }]);
    expect((await notes(who)).at(-1).title).toBe("You can plan events now");
    expect(await create()).toBe("");
    await q(`DELETE FROM faculty_events`);
  });
});

describe("Can't make this", () => {
  for (const method of ["razorpay", "counter"]) it(`ends a paid ${method} order, marks only the finished dish and opens a refund that can't be rejected`, async () => {
    const id = await paidOrder(method, [dosa, tea]);
    expect(await fails(`SELECT hungry_cannot_make_order($1,$2,$3)`, [id, stranger, [dosa]])).toContain("not_canteen_owner");
    const refund = (await q(`SELECT hungry_cannot_make_order($1,$2,$3) AS id`, [id, owner, [dosa]]))[0].id;
    expect(await read(id)).toMatchObject({ status: "cancelled", cancel_reason: "sold_out", payment_status: "paid" });
    expect(await q(`SELECT name, available FROM menu_items ORDER BY name`)).toEqual([{ name: "Dosa", available: false }, { name: "Tea", available: true }]);
    expect((await q(`SELECT source, status, amount, channel, reason FROM refunds WHERE id=$1`, [refund]))[0]).toEqual({ source: "canteen_cancelled", status: "requested", amount: 100, channel: method, reason: "The canteen ran out of: Dosa" });
    expect((await notes(customer)).at(-1).body).toContain("could not make");
    expect(await fails(`UPDATE refunds SET status='rejected', admin_note='no', decided_by=$2 WHERE id=$1`, [refund, admin])).toContain("refund_owed");
    expect(await fails(`SELECT hungry_cannot_make_order($1,$2,$3)`, [id, owner, [dosa]])).toContain("not_preparing");
    await q(`SELECT hungry_approve_refund($1,$2)`, [refund, admin]);
    expect((await q(`SELECT status FROM refunds WHERE id=$1`, [refund]))[0].status).toBe("processing");
  });
  it("takes over a refund the customer already asked for, and leaves every other paid order locked", async () => {
    const id = await paidOrder(), other = await paidOrder();
    const asked = (await q(`SELECT hungry_open_refund($1,NULL,'request','Waited too long') AS id`, [id]))[0].id;
    expect((await q(`SELECT hungry_cannot_make_order($1,$2,'{}') AS id`, [id, owner]))[0].id).toBe(asked);
    expect(await q(`SELECT 1 FROM refunds WHERE order_id=$1`, [id])).toHaveLength(1);
    expect(await fails(`UPDATE orders SET status='cancelled', cancel_reason='sold_out' WHERE id=$1`, [other])).toContain("paid_order_locked");
  });
});

describe("pickup codes", () => {
  it("never reach a staff browser, which only hears that something changed", async () => {
    const w = await worker(); await paidOrder();
    expect(await as(w.user, { session_id: w.session }, `SELECT pickup_code FROM orders`)).toEqual([]);
    expect((await as(w.user, { session_id: w.session }, `SELECT * FROM canteen_order_signals`)).length).toBeGreaterThan(0);
    expect(await as(customer, {}, `SELECT * FROM canteen_order_signals`)).toEqual([]);
    expect(await as(customer, {}, `SELECT pickup_code FROM orders`)).toHaveLength(1);
  });
  it("are asked only after Ready, and an early bill does not finish the order", async () => {
    const w = await worker(), id = await paidOrder();
    expect(await fails(`SELECT hungry_staff_hand_over($1,$2,$3,'4185')`, [w.user, w.session, id])).toContain("STAFF:not_ready");
    await q(`SELECT * FROM hungry_confirm_order_bill_print($1,$2,'auto')`, [id, owner]);
    expect(await read(id)).toMatchObject({ status: "placed", completion_workflow: null, food_received_confirmed_at: null });
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    expect((await q(`SELECT hungry_staff_hand_over($1,$2,$3,'4185') AS r`, [w.user, w.session, id]))[0].r).toBe("collected");
  });
  it("lock the hand-over after 5 wrong tries, and open again after 15 minutes", async () => {
    const w = await worker(), id = await paidOrder();
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    const give = async (code: string) => (await q(`SELECT hungry_staff_hand_over($1,$2,$3,$4) AS r`, [w.user, w.session, id, code]))[0].r;
    for (let i = 0; i < 5; i++) expect(await give("0000")).toBe("wrong_code");
    expect(await give("4185")).toBe("locked");
    await q(`UPDATE order_code_tries SET last_try = now() - interval '16 minutes'`);
    expect(await give("0000")).toBe("wrong_code");
    expect((await q(`SELECT tries FROM order_code_tries`))[0].tries).toBe(1);
    expect(await give("4185")).toBe("collected");
    expect((await read(id)).status).toBe("collected");
    expect(await fails(`SELECT hungry_staff_hand_over($1,$2,$3,'4185')`, [w.user, w.session, id])).toContain("already_collected");
  });
});

describe("first orders", () => {
  it("need no subscription; the 4th does, and a cancelled order is not counted", async () => {
    await q(`UPDATE business_settings SET subscription_required=true`);
    const left = async () => (await q(`SELECT hungry_free_orders_left($1) AS n`, [customer]))[0].n;
    expect(await left()).toBe(3);
    await paidOrder(); await paidOrder();
    const third = await place("counter");
    expect(await left()).toBe(0);
    await expect(place("counter")).rejects.toThrow("subscription_required");
    await q(`SELECT hungry_cancel_counter_order($1,'customer')`, [third]);
    expect(await left()).toBe(1);
    await place("counter");
  });
});

describe("two-step admin login", () => {
  const isAdmin = async (claims: object) => (await as(admin, claims, `SELECT has_role($1,'admin') AS yes`, [admin]))[0].yes;
  it("changes nothing until an authenticator is set up, then a password alone is not enough", async () => {
    expect(await isAdmin({ aal: "aal1" })).toBe(true);
    await q(`INSERT INTO auth.mfa_factors (user_id,status) VALUES ($1,'unverified')`, [admin]);
    expect(await isAdmin({ aal: "aal1" })).toBe(true);
    await q(`UPDATE auth.mfa_factors SET status='verified'`);
    expect(await isAdmin({ aal: "aal1" })).toBe(false);
    expect(await as(admin, { aal: "aal1" }, `SELECT 1 FROM subscriptions`)).toEqual([]);
    expect(await isAdmin({ aal: "aal2" })).toBe(true);
    // The server's own work, for example approving a refund, is not a browser login.
    expect((await q(`SELECT has_role($1,'admin') AS yes`, [admin]))[0].yes).toBe(true);
    expect((await as(customer, { aal: "aal2" }, `SELECT has_role($1,'admin') AS yes`, [customer]))[0].yes).toBe(false);
  });
});

it("refuses to run an older file again over the newest rules, and changes nothing", async () => {
  const rules = async () => (await q(`SELECT string_agg(md5(prosrc), '' ORDER BY proname, oid) AS all FROM pg_proc WHERE pronamespace='public'::regnamespace`))[0].all;
  const before = await rules();
  await expect(db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0057_simpler_ordering.sql"), "utf8"))).rejects.toThrow("Nothing was changed");
  await db.exec("ROLLBACK");
  expect(await rules()).toBe(before);
});

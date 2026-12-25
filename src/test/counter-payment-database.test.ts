// @vitest-environment node
// Pay at Counter from placing to refund, UPI beside it, parcel charges and support alerts, on a real Postgres.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fullDatabase } from "./full-database";

let db: PGlite, customer = "", owner = "", other = "", admin = "", canteen = "", dish = "", seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
const fails = async (sql: string, args: unknown[] = []) => { try { await db.query(sql, args); return ""; } catch (e) { return (e as Error).message; } };
const place = async ({ type = "dine_in", method = "counter", charge = 0, coupon = null as string | null, qty = 2 } = {}) => {
  seq += 1;
  return (await q(`SELECT order_id FROM hungry_checkout_order($1,$2,'Asha',$3,$4,$5,$6,$7,$8,$9,$10,'4321',$11)`,
    [customer, canteen, JSON.stringify([{ id: dish, qty }]), type, method, 50 * qty, coupon, coupon ? 10 : 0, `key-${seq}-abcdef`, `HG-C${seq}`, charge]))[0].order_id as string;
};
const read = async (id: string) => (await q(`SELECT * FROM orders WHERE id=$1`, [id]))[0];
const stock = async () => (await q(`SELECT stock FROM menu_items WHERE id=$1`, [dish]))[0].stock;
const confirm = async (id: string, by = owner) => (await q(`SELECT hungry_confirm_counter_payment($1,$2,'7788') AS r`, [id, by]))[0].r;
const overdue = async () => (await q(`SELECT hungry_cancel_overdue_counter_orders() AS n`))[0].n;
const late = (id: string) => q(`UPDATE orders SET payment_due_at = now() - interval '1 second' WHERE id=$1`, [id]);
const notices = async (who: string) => (await q(`SELECT title, body, href FROM notifications WHERE recipient_user_id=$1 ORDER BY created_at`, [who]));
async function as(who: string, sql: string) {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${who}';`);
  try { return await q(sql); } finally { await db.exec(`RESET ROLE; RESET request.jwt.claim.sub;`); }
}
const report = async () => (await q(`SELECT hungry_business_report(now() - interval '1 day', now() + interval '1 day') AS r`))[0].r;

beforeAll(async () => {
  db = await fullDatabase();
  const user = async (email: string, meta: object) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0].id as string;
  customer = await user("a@x.com", { role: "guest", full_name: "Asha", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
  [owner, other, admin] = [await user("o@x.com", {}), await user("p@x.com", {}), await user("admin@x.com", {})];
  await q(`INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')`, [admin]);
  canteen = (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id) VALUES ('ABC1234','Main','Uni','Block A','o@x.com',$1) RETURNING id`, [owner]))[0].id;
  dish = (await q(`INSERT INTO menu_items (canteen_id,name,description,category,price,prep_minutes,stock,counter) VALUES ($1,'Dosa','','Breakfast',50,15,10,'Counter 2') RETURNING id`, [canteen]))[0].id;
  await q(`UPDATE business_settings SET subscription_required = false`);
}, 120_000);
beforeEach(async () => {
  await db.exec(`RESET ROLE; DELETE FROM refunds; DELETE FROM payments; DELETE FROM coupon_redemptions; DELETE FROM orders; DELETE FROM notifications; DELETE FROM admin_activity; UPDATE menu_items SET stock = 10; UPDATE canteens SET parcel_charge = 0, availability_mode = 'open'; UPDATE business_settings SET subscription_required = false;`);
});

describe("a Pay at Counter order", () => {
  it("waits for its payment: no countdown, no pickup code, held for 10 minutes, stock reserved", async () => {
    const o = await read(await place());
    expect(o).toMatchObject({ status: "pending_payment", payment_status: "unpaid", pickup_code: "", preparing_started_at: null, paid_at: null, counter: "Counter 2", total: 100 });
    expect(new Date(o.payment_due_at).getTime() - new Date(o.created_at).getTime()).toBe(600_000);
    expect(await stock()).toBe(8);
    expect((await notices(customer)).map((n) => n.title)).toEqual(["Pay at the counter"]);
    expect((await notices(customer))[0].body).toContain("₹100");
    expect((await notices(owner)).map((n) => n.title)).toEqual(["Order awaiting payment"]);
  });
  it("cannot be prepared, collected or made ready by anyone before the payment", async () => {
    const id = await place();
    for (const step of ["placed", "preparing", "ready", "collected"]) expect(await fails(`UPDATE orders SET status=$2 WHERE id=$1`, [id, step])).toContain("payment_needed");
    await q(`SELECT hungry_mark_due_orders_ready()`);
    expect((await read(id)).status).toBe("pending_payment");
  });
  it("starts when its own canteen confirms the payment, once", async () => {
    const id = await place();
    await expect(confirm(id, other)).rejects.toThrow(/not_canteen_owner/);
    await expect(confirm(id, customer)).rejects.toThrow(/not_canteen_owner/);
    expect(await confirm(id)).toBe("paid");
    const o = await read(id);
    expect(o).toMatchObject({ status: "placed", payment_status: "paid", pickup_code: "7788", payment_confirmed_by: owner });
    expect(o.preparing_started_at).not.toBeNull();
    expect(await confirm(id)).toBe("already_paid");
    expect((await read(id)).paid_at).toEqual(o.paid_at);
    const mine = await notices(customer);
    expect(mine.map((n) => n.title)).toEqual(["Pay at the counter", "Payment confirmed!"]);
    expect(mine[1].body).toContain("7788");
    expect(await q(`SELECT 1 FROM admin_activity WHERE title='Counter payment confirmed'`)).toHaveLength(1);
  });
  it("is cancelled when its time is over, returns stock and coupon, tells the customer once and records no money", async () => {
    const [c] = await q(`INSERT INTO coupons (code,description,discount_type,discount_value) VALUES ('TEN${seq}','Ten','flat',10) RETURNING id`);
    const id = await place({ coupon: c.id });
    expect((await q(`SELECT status FROM coupon_redemptions`))[0].status).toBe("reserved");
    expect(await overdue()).toBe(0);
    expect((await q(`SELECT hungry_cancel_counter_order($1,'payment_timeout') AS ok`, [id]))[0].ok).toBe(false);
    await late(id);
    expect(await overdue()).toBe(1);
    expect(await overdue()).toBe(0);
    expect(await read(id)).toMatchObject({ status: "cancelled", payment_status: "unpaid", paid_at: null, cancel_reason: "payment_timeout" });
    expect(await stock()).toBe(10);
    expect((await q(`SELECT status FROM coupon_redemptions`))[0].status).toBe("released");
    const last = (await notices(customer)).filter((n) => n.title === "Unpaid order cancelled");
    expect(last).toHaveLength(1);
    expect(last[0].body).toContain("its payment was not confirmed at the counter in time");
    expect((await report()).food.counter).toBe(0);
  });
  it("never ends up both paid and cancelled, whichever comes first", async () => {
    const paidFirst = await place();
    await late(paidFirst); await confirm(paidFirst);
    expect(await overdue()).toBe(0);
    expect((await read(paidFirst)).status).toBe("placed");
    const cancelledFirst = await place();
    await late(cancelledFirst); await overdue();
    await expect(confirm(cancelledFirst)).rejects.toThrow(/order_closed/);
    expect((await read(cancelledFirst)).payment_status).toBe("unpaid");
  });
  it("can be cancelled by the customer or canteen before paying, each with the right words", async () => {
    for (const [why, words] of [["customer", "You cancelled"], ["canteen", "The canteen cancelled"]] as const) {
      const id = await place();
      expect((await q(`SELECT hungry_cancel_counter_order($1,$2) AS ok`, [id, why]))[0].ok).toBe(true);
      expect((await notices(customer)).at(-1)!.body).toContain(words);
    }
    const id = await place(); await confirm(id);
    expect((await q(`SELECT hungry_cancel_counter_order($1,'customer') AS ok`, [id]))[0].ok).toBe(false);
  });
  it("is limited to 3 unpaid ones per customer, so stock can't be blocked", async () => {
    for (let i = 0; i < 3; i++) await place({ qty: 1 });
    await expect(place({ qty: 1 })).rejects.toThrow(/too_many_unpaid/);
    expect(await stock()).toBe(7);
    await expect(place({ qty: 1, method: "razorpay" })).resolves.toBeTruthy();
  });
  it("is seen by its owner while waiting; UPI checkouts are not", async () => {
    const counter = await place(); await place({ method: "razorpay" });
    expect((await as(owner, `SELECT id FROM orders`)).map((o) => o.id)).toEqual([counter]);
    expect(await as(other, `SELECT id FROM orders`)).toEqual([]);
    for (const call of [`SELECT hungry_confirm_counter_payment('${counter}','${owner}','1111')`, `SELECT hungry_finish_counter_refund('${counter}','${owner}')`, `SELECT hungry_cancel_overdue_counter_orders()`]) {
      await expect(as(owner, call), call).rejects.toThrow(/permission denied/);
    }
  });
  it("needs a subscription like an online order, when one is required", async () => {
    await q(`UPDATE business_settings SET subscription_required = true, free_orders = 0`);
    await expect(place()).rejects.toThrow(/subscription_required/);
    await expect(place({ method: "razorpay" })).rejects.toThrow(/subscription_required/);
    expect(await stock()).toBe(10);
  });
});

describe("the four combinations", () => {
  for (const type of ["dine_in", "parcel"]) for (const method of ["razorpay", "counter"]) {
    it(`${type} + ${method}: placed, paid, ready, reminded and collected`, async () => {
      await q(`UPDATE canteens SET parcel_charge = 5`);
      const charge = type === "parcel" ? 5 : 0;
      const id = await place({ type, method, charge });
      expect(await read(id)).toMatchObject({ order_type: type, payment_method: method, status: "pending_payment", parcel_charge: charge, total: 100 + charge });
      if (method === "counter") await confirm(id); else expect((await q(`SELECT hungry_mark_order_paid($1) AS r`, [id]))[0].r).toBe("paid");
      expect(await read(id)).toMatchObject({ status: "placed", payment_status: "paid" });
      await q(`UPDATE orders SET preparing_started_at = now() - interval '16 minutes' WHERE id=$1`, [id]);
      await q(`SELECT hungry_mark_due_orders_ready()`);
      expect((await read(id)).status).toBe("placed"); // the estimate alone never makes it ready
      await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
      await q(`UPDATE orders SET collect_by = now() + interval '4 minutes' WHERE id=$1`, [id]);
      for (let i = 0; i < 2; i++) await q(`SELECT hungry_send_pickup_reminders()`);
      await q(`UPDATE orders SET status='collected' WHERE id=$1`, [id]);
      const titles = (await notices(customer)).map((n) => n.title);
      for (const title of ["Time to collect your order", "Collect your order now", "Order completed!"]) expect(titles.filter((t) => t === title), title).toHaveLength(1);
    });
  }
  it("a parcel charge the customer has not seen is refused", async () => {
    await q(`UPDATE canteens SET parcel_charge = 7`);
    await expect(place({ type: "parcel", charge: 5 })).rejects.toThrow(/prices_changed/);
    await expect(place({ type: "dine_in", charge: 7 })).rejects.toThrow(/prices_changed/);
  });
  it("a paid counter order nobody collected becomes uncollected after closing, without a refund", async () => {
    const id = await place(); await confirm(id);
    await q(`UPDATE orders SET status='ready' WHERE id=$1`, [id]);
    await q(`UPDATE canteens SET availability_mode='closed'`);
    await q(`SELECT hungry_mark_order_uncollected($1,$2)`, [id, owner]);
    expect(await read(id)).toMatchObject({ status: "uncollected", payment_status: "paid" });
    expect(await q(`SELECT 1 FROM refunds`)).toHaveLength(0);
    expect((await report()).food).toMatchObject({ counter: 10000, counter_payments: 1, counter_refunded: 0 });
  });
});

describe("a counter refund", () => {
  const paid = async () => { const id = await place(); await confirm(id); return id; };
  const open = async (id: string) => (await q(`SELECT hungry_open_refund($1,NULL,'request','Wrong food was given') AS id`, [id]))[0].id as string;
  it("needs an admin, is given back by the canteen and is counted apart from Razorpay", async () => {
    const id = await paid(), r = await open(id);
    expect((await q(`SELECT hungry_finish_counter_refund($1,$2) AS r`, [id, owner]))[0].r).toBeNull();
    expect(await fails(`SELECT hungry_approve_refund($1,$2)`, [r, owner])).toContain("refund_needs_approval");
    await q(`SELECT hungry_approve_refund($1,$2)`, [r, admin]);
    expect((await notices(owner)).at(-1)!.title).toBe("Give a refund at the counter");
    expect((await notices(customer)).at(-1)!.body).toContain("Collect it at the canteen counter");
    expect(await fails(`SELECT hungry_finish_counter_refund($1,$2)`, [id, other])).toContain("not_canteen_owner");
    expect((await q(`SELECT hungry_finish_counter_refund($1,$2) AS r`, [id, owner]))[0].r.status).toBe("processed");
    expect((await q(`SELECT hungry_finish_counter_refund($1,$2) AS r`, [id, owner]))[0].r).toBeNull();
    expect(await read(id)).toMatchObject({ status: "cancelled", payment_status: "refunded" });
    expect(await fails(`SELECT hungry_open_refund($1,NULL,'request','Again')`, [id])).toContain("already_refunded");
    const { food, canteens } = await report();
    expect(food).toMatchObject({ collected: 0, refunded: 0, counter: 10000, counter_refunded: 10000 });
    expect(canteens).toEqual([]);
  });
  it("cannot be opened twice, or for an order that was not paid", async () => {
    const id = await paid(); await open(id);
    expect(await fails(`SELECT hungry_open_refund($1,NULL,'request','Again')`, [id])).toContain("refund_open");
    expect(await fails(`SELECT hungry_open_refund($1,NULL,'request','Never paid')`, [await place()])).toContain("refund_no_payment");
  });
  it("cannot be marked complete without somebody's name, and a Razorpay refund still needs Razorpay", async () => {
    const r = await open(await paid());
    await q(`SELECT hungry_approve_refund($1,$2)`, [r, admin]);
    expect(await fails(`UPDATE refunds SET status='processed' WHERE id=$1`, [r])).toContain("refund_not_confirmed");
    const online = await place({ method: "razorpay" });
    await q(`SELECT hungry_mark_order_paid($1)`, [online]);
    await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,currency,status) VALUES ($1,$2,'order_1','pay_1',10000,'INR','captured')`, [online, customer]);
    const [x] = await q(`SELECT hungry_open_refund($1,NULL,'request','Late food') AS id`, [online]);
    await q(`SELECT hungry_approve_refund($1,$2)`, [x.id, admin]);
    expect(await fails(`UPDATE refunds SET status='processed', returned_by=$2 WHERE id=$1`, [x.id, owner])).toContain("refund_not_confirmed");
    expect((await q(`SELECT hungry_finish_counter_refund($1,$2) AS r`, [online, owner]))[0].r).toBeNull();
  });
});

describe("support messages", () => {
  const send = (category: string, rating: number | null = null) => q(`INSERT INTO support_requests (submission_id,user_id,sender_name,sender_role,category,description,rating) VALUES (gen_random_uuid(),$1,'Asha','student',$2,'The app did not load',$3) RETURNING id, status`, [customer, category, rating]);
  it("reach every admin at once, ratings and feedback too, and a reply reaches the sender once", async () => {
    await send("Rate Us", 5); await send("Feedback");
    expect((await notices(admin)).map((n) => n.title)).toEqual(["New rating: 5 out of 5", "New message: Feedback"]);
    await q(`DELETE FROM notifications`);
    const [m] = await send("Payment issue");
    expect(m.status).toBe("open");
    expect((await notices(admin))[0]).toMatchObject({ title: "New message: Payment issue", href: "/admin?tab=support" });
    for (let i = 0; i < 2; i++) await q(`UPDATE support_requests SET reply='It is fixed.', status='answered' WHERE id=$1`, [m.id]);
    expect((await notices(customer)).map((n) => n.title)).toEqual(["HUNGRY Z replied to your message"]);
  });
  it("are private: only the sender and an admin can read one, not the canteen it may be about", async () => {
    const [m] = await send("Other");
    await q(`UPDATE support_requests SET canteen_id=$2 WHERE id=$1`, [m.id, canteen]);
    for (const [who, count] of [[customer, 1], [admin, 1], [owner, 0], [other, 0]] as const) expect(await as(who, `SELECT id FROM support_requests WHERE id='${m.id}'`), who).toHaveLength(count);
    await expect(as(customer, `UPDATE support_requests SET status='closed' WHERE id='${m.id}'`)).rejects.toThrow(/permission denied/);
  });
});

describe("a canteen's contact email", () => {
  it("cannot be read by customers or visitors, while the canteen itself can", async () => {
    await q(`UPDATE profiles SET canteen_id=$1 WHERE id=$2`, [canteen, customer]).catch(() => []);
    for (const who of [customer, owner]) await expect(as(who, `SELECT contact_email FROM canteens`)).rejects.toThrow(/permission denied/);
    expect(await as(owner, `SELECT name, parcel_charge FROM canteens`)).toEqual([{ name: "Main", parcel_charge: 0 }]);
    await db.exec(`SET ROLE anon`);
    try { await expect(q(`SELECT name FROM canteens`)).rejects.toThrow(/permission denied/); } finally { await db.exec(`RESET ROLE`); }
  });
});

describe("the update itself", () => {
  const file = path.resolve(__dirname, "../../drizzle/migrations/0046_counter_payment_confirmation_and_support.sql");
  it("leaves the version that is live now working, and finishes its unpaid orders safely", async () => {
    const [old] = await q(`SELECT order_id FROM hungry_place_order($1,$2,'Asha',$3,'dine_in','counter',50,NULL,0,'old-key-1','HG-OLD1','9999')`, [customer, canteen, JSON.stringify([{ id: dish, qty: 1 }])]);
    expect(await read(old.order_id)).toMatchObject({ status: "placed", payment_status: "unpaid", pickup_code: "9999" });
    expect(await fails(`UPDATE orders SET status='collected' WHERE id=$1`, [old.order_id])).toContain("payment_needed");
    expect(await confirm(old.order_id)).toBe("paid");
    expect(await read(old.order_id)).toMatchObject({ status: "placed", pickup_code: "9999" });
    const [older] = await q(`SELECT order_id FROM hungry_place_order($1,$2,'Asha',$3,'dine_in','counter',50,NULL,0,'old-key-2','HG-OLD2','9998')`, [customer, canteen, JSON.stringify([{ id: dish, qty: 1 }])]);
    // How the live version collects and takes the money in one step.
    await q(`UPDATE orders SET status='collected', payment_status='paid', paid_at=now() WHERE id=$1`, [older.order_id]);
    expect((await read(older.order_id)).status).toBe("collected");
  });
  it("can be run again without changing an order, and reports READY", async () => {
    const id = await place(); const before = await read(id);
    const result = await db.exec(readFileSync(file, "utf8"));
    for (const row of result.at(-1)!.rows as { part: string; result: string }[]) expect(row.result, row.part).toContain("READY");
    expect(await read(id)).toEqual(before);
  });
});

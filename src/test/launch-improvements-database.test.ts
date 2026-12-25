// @vitest-environment node
// Migrations 0064 and 0065 on a real Postgres: automatic refund requests, recovered counter payments, cancellation emails,
// orders from several counters, event codes, event notices and the two-step admin login.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fullDatabase } from "./full-database";

const file = (name: string) => readFileSync(path.resolve(__dirname, "../../drizzle/migrations", name), "utf8");
let db: PGlite, customer = "", owner = "", stranger = "", admin = "", canteen = "", dosa = "", rice = "", tea = "", seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
const one = async (sql: string, args: unknown[] = []) => Object.values((await q(sql, args))[0])[0];
const fails = async (sql: string, args: unknown[] = []) => { try { await db.query(sql, args); return ""; } catch (e) { return (e as Error).message; } };
const user = async (email: string, meta: object = {}) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0].id as string;
const SALT = "a".repeat(32), HASH = "b".repeat(64);
const read = async (id: string) => (await q(`SELECT * FROM orders WHERE id=$1`, [id]))[0];
const notes = async (who: string): Promise<{ title: string; body: string }[]> => q(`SELECT title, body FROM notifications WHERE recipient_user_id=$1 ORDER BY created_at`, [who]);
const told = async (who: string, title: string) => (await notes(who)).filter((n) => n.title === title);
const place = async (method: string, items = [dosa]) => {
  seq += 1;
  return (await q(`SELECT order_id FROM hungry_checkout_order($1,$2,'Asha',$3,'dine_in',$4,$5,NULL,0,$6,$7,'4185',0)`,
    [customer, canteen, JSON.stringify(items.map((id) => ({ id, qty: 1 }))), method, 50 * items.length, `key-${seq}-00000000`, `HG-L${seq}`]))[0].order_id as string;
};
const paid = async (items = [dosa], method = "counter") => {
  const id = await place(method, items);
  if (method === "counter") await q(`SELECT hungry_confirm_counter_payment($1,$2,'4185')`, [id, owner]);
  else {
    await q(`UPDATE orders SET razorpay_order_id='order_'||order_number WHERE id=$1`, [id]);
    await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,currency,status) VALUES ($1,$2,'order_x','pay_'||$3,$4,'INR','captured')`, [id, customer, String(seq), 5000 * items.length]);
    await q(`SELECT hungry_mark_order_paid($1)`, [id]);
  }
  return id;
};
type Worker = { id: string; user: string; session: string };
async function worker(counter = "Counter 1", payments = false): Promise<Worker> {
  seq += 1;
  const code = `STF${"ABCDEFGH"[Math.floor(seq / 8) % 8]}${"ABCDEFGH"[seq % 8]}${2 + (Math.floor(seq / 64) % 8)}2`;
  const id = (await q(`SELECT hungry_create_staff($1,'Ravi Kumar',$2,$3,$4,$5,$6) AS id`, [owner, `${code}@x.com`, counter, code, SALT, HASH]))[0].id as string;
  const who = await user(`staff-${id}@staff.hungry.invalid`), session = `session-${code}-0001`;
  await q(`SELECT hungry_start_staff_session($1,$2,$3,$4)`, [id, who, session, HASH]);
  await q(`SELECT hungry_change_staff_code($1,$2,$3,$4)`, [who, session, SALT, HASH]);
  if (payments) await q(`SELECT hungry_set_staff_payments($1,$2,true)`, [owner, id]);
  return { id, user: who, session };
}
const late = (id: string, minutes: number) => q(`UPDATE orders SET preparing_started_at = now() - make_interval(mins => greatest(1, prep_minutes) + prep_delay_minutes + $2, secs => 5) WHERE id=$1`, [id, minutes]);
const due = () => one(`SELECT hungry_mark_due_orders_ready()`);
const mails = (id: string) => q(`SELECT kind, status FROM admin_mail_queue WHERE ref_id=$1 ORDER BY kind`, [id]);

beforeAll(async () => {
  db = await fullDatabase();
  customer = await user("a@x.com", { role: "guest", full_name: "Asha", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
  [owner, stranger, admin] = [await user("o@x.com"), await user("p@x.com"), await user("admin@x.com")];
  await q(`INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')`, [admin]);
  const [a] = await q(`INSERT INTO canteen_applications (owner_name,owner_phone,canteen_name,university_name,campus_location,contact_email,status) VALUES ('O','9800000001','Main','Uni','Block A','o@x.com','approved') RETURNING id`);
  canteen = (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id,application_id,availability_mode) VALUES ('ABC2345','Main','Uni','Block A','o@x.com',$1,$2,'open') RETURNING id`, [owner, a.id]))[0].id;
  const dish = async (name: string, counter: string) => (await q(`INSERT INTO menu_items (canteen_id,name,category,price,prep_minutes,counter,image,description) VALUES ($1,$2,'Snacks',50,10,$3,'','') RETURNING id`, [canteen, name, counter]))[0].id as string;
  [dosa, rice, tea] = [await dish("Dosa", "Counter 1"), await dish("Rice", "Counter 1"), await dish("Tea", "Drinks")];
}, 120_000);
beforeEach(async () => {
  await db.exec(`RESET ROLE; DELETE FROM canteen_staff; DELETE FROM refunds; DELETE FROM payments; DELETE FROM orders; DELETE FROM notifications; DELETE FROM subscriptions; DELETE FROM admin_mail_queue; DELETE FROM event_code_tries;
    UPDATE menu_items SET available=true, stock=NULL; UPDATE business_settings SET subscription_required=false; UPDATE canteens SET availability_mode='open', collection_mode='common', is_active=true;`);
});

it("says READY for every part, and can run again without changing anything", async () => {
  for (let i = 0; i < 2; i++) expect((await db.exec(file("0064_launch_improvements.sql"))).at(-1)!.rows.map((r) => (r as { result: string }).result)).toEqual(Array(6).fill("READY"));
});
it("keeps every new function on the server", async () => {
  for (const f of ["hungry_recover_counter_order(uuid,uuid,uuid,text,boolean)", "hungry_staff_recover_order(uuid,text,uuid,text,boolean)", "hungry_owner_hand_over(uuid,uuid,text,text[])", "hungry_check_event_code(uuid,uuid,text)", "hz_open_timeout_refund(uuid)", "hungry_staff_collect_order(uuid,text,uuid,text,boolean)"])
    for (const who of ["anon", "authenticated"]) expect([f, who, await one(`SELECT has_function_privilege($1,$2,'EXECUTE')`, [who, f])]).toEqual([f, who, false]);
  expect(await one(`SELECT has_table_privilege('authenticated','event_code_tries','SELECT')`)).toBe(false);
});

describe("the refund request after a readiness timeout", () => {
  const cancelled = async (method = "razorpay") => { const id = await paid([dosa], method); await late(id, 10); await due(); return id; };
  const refund = async (id: string) => (await q(`SELECT * FROM refunds WHERE order_id=$1`, [id]))[0];
  it("tells the admin once and the customer only in the cancellation", async () => {
    const id = await cancelled();
    await due();
    expect(await q(`SELECT 1 FROM refunds`)).toHaveLength(1);
    expect((await notes(customer)).filter((n) => /refund/i.test(n.title + n.body))).toHaveLength(1);
    expect((await notes(admin)).filter((n) => /refund/i.test(n.title))).toHaveLength(1);
    expect(await q(`SELECT kind FROM admin_mail_queue WHERE ref_id=$1`, [(await refund(id)).id])).toEqual([{ kind: "refund" }]);
    expect(await mails(id)).toEqual([{ kind: "order_cancelled_paid", status: "waiting" }]);
  });
  it("can be rejected only with a written reason", async () => {
    const r = await refund(await cancelled());
    const reject = (note: string) => fails(`UPDATE refunds SET status='rejected', admin_note=$2, decided_by=$3 WHERE id=$1`, [r.id, note, admin]);
    for (const note of ["", "no", "   no    "]) expect(await reject(note)).toContain("refund_reason_needed");
    expect(await reject("The food was handed over at 1:20 PM")).toBe("");
    expect(await q(`SELECT 1 FROM admin_activity WHERE detail LIKE '%handed over at 1:20%'`)).toHaveLength(1);
    // Decided means decided: it is not opened again.
    await q(`SELECT hungry_request_forgotten_refunds()`);
    expect(await q(`SELECT 1 FROM refunds`)).toHaveLength(1);
  });
  it("still needs an admin before any money moves", async () => {
    const r = await refund(await cancelled());
    expect(await fails(`UPDATE refunds SET status='processing' WHERE id=$1`, [r.id])).toContain("refund_needs_approval");
    await q(`SELECT hungry_approve_refund($1,$2)`, [r.id, admin]);
    expect((await refund(r.order_id)).status).toBe("processing");
  });
  it("keeps the money out of the settlement until it is decided", async () => {
    const sums = async () => { const report = await one(`SELECT hungry_business_report(now()-interval '1 day', now()+interval '1 day')`) as { canteens: Record<string, number>[] }; return report.canteens[0]; };
    const id = await cancelled();
    const held = await sums();
    expect(held.held).toBe(5000);
    await q(`DELETE FROM refunds`);
    expect((await sums()).held).toBe(5000);
    await q(`SELECT hungry_request_forgotten_refunds()`);
    expect((await sums()).held).toBe(5000);
    await q(`UPDATE refunds SET status='rejected', admin_note='The food was handed over', decided_by=$2 WHERE order_id=$1`, [id, admin]);
    expect((await sums()).held).toBe(0);
  });
  it("is also opened for orders that were cancelled before, once, with a message", async () => {
    const id = await cancelled();
    await q(`DELETE FROM refunds`); await q(`DELETE FROM notifications`);
    for (let i = 0; i < 2; i++) await q(`SELECT hungry_request_forgotten_refunds()`);
    expect(await refund(id)).toMatchObject({ source: "ready_timeout", status: "requested", amount: 50 });
    expect(await notes(customer)).toEqual([{ title: "Refund under review", body: expect.stringContaining("₹50") }]);
  });
  it("still ends the order when the request can't be opened, and tries again", async () => {
    const id = await paid([dosa], "razorpay");
    await q(`UPDATE payments SET status='created' WHERE order_id=$1`, [id]).catch(() => q(`DELETE FROM payments WHERE order_id=$1`, [id]));
    await late(id, 10);
    expect(await due()).toBe(1);
    expect((await read(id)).status).toBe("cancelled");
    expect(await q(`SELECT 1 FROM refunds`)).toHaveLength(0);
    expect(await q(`SELECT 1 FROM admin_activity WHERE dedupe_key=$1`, ["timeout-refund-failed:" + id])).toHaveLength(1);
    await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,currency,status) VALUES ($1,$2,'order_y','pay_again',5000,'INR','captured')`, [id, customer]);
    expect(await one(`SELECT hungry_request_forgotten_refunds()`)).toBe(1);
  });
});

describe("a counter payment that was not confirmed in time", () => {
  const expired = async (items = [dosa], minutes = 1) => {
    const id = await place("counter", items);
    await q(`UPDATE orders SET payment_due_at = now() - make_interval(mins => $2) WHERE id=$1`, [id, minutes]);
    await q(`SELECT hungry_cancel_overdue_counter_orders()`);
    expect(await read(id)).toMatchObject({ status: "cancelled", cancel_reason: "payment_timeout" });
    return id;
  };
  const save = (id: string, refund = false, who = owner) => one(`SELECT hungry_recover_counter_order($1,$2,$2,'5021',$3)`, [id, who, refund]);
  it("goes on as a normal paid order, once", async () => {
    await q(`UPDATE menu_items SET stock=5 WHERE id=$1`, [dosa]);
    const id = await expired();
    expect((await notes(customer)).at(-1)!.body).toContain("If you already paid, show this order at the counter within 30 minutes.");
    expect(await one(`SELECT stock FROM menu_items WHERE id=$1`, [dosa])).toBe(5);
    expect([await save(id), await save(id), await save(id, true)]).toEqual(["paid", "already_paid", "already_paid"]);
    const o = await read(id);
    expect(o).toMatchObject({ status: "placed", payment_status: "paid", cancel_reason: null, payment_confirmed_by: owner });
    expect(o.pickup_code).toMatch(/^\d{4}$/);
    expect(Date.now() - new Date(o.preparing_started_at).getTime()).toBeLessThan(60_000);
    expect(await one(`SELECT stock FROM menu_items WHERE id=$1`, [dosa])).toBe(4);
    expect(await told(customer, "Payment confirmed!")).toHaveLength(1);
    expect(await q(`SELECT 1 FROM refunds`)).toHaveLength(0);
    // It can still time out later, and that is told and refunded like any paid order.
    await late(id, 10); await due();
    expect(await mails(id)).toEqual([{ kind: "order_cancelled", status: "waiting" }, { kind: "order_cancelled_paid", status: "waiting" }]);
  });
  it("is only for 30 minutes, the canteen's owner, and timed-out counter orders", async () => {
    expect(await fails(`SELECT hungry_recover_counter_order($1,$2,$2,'5021',false)`, [await expired([dosa], 31), owner])).toContain("recovery_over");
    expect(await fails(`SELECT hungry_recover_counter_order($1,$2,$2,'5021',false)`, [await expired(), stranger])).toContain("not_canteen_owner");
    const online = await place("razorpay"), own = await place("counter");
    await q(`SELECT hungry_release_order($1,'failed')`, [online]);
    expect(await fails(`SELECT hungry_recover_counter_order($1,$2,$2,'5021',false)`, [online, owner])).toContain("not_counter_order");
    await q(`UPDATE orders SET cancel_reason='customer' WHERE id=$1`, [own]); await q(`SELECT hungry_release_order($1)`, [own]);
    expect(await fails(`SELECT hungry_recover_counter_order($1,$2,$2,'5021',true)`, [own, owner])).toContain("not_recoverable");
  });
  it("is not restored when the food can't be made, and changes nothing until the cash refund is recorded", async () => {
    const id = await expired([dosa, tea]);
    await q(`UPDATE menu_items SET available=false WHERE id=$1`, [tea]);
    expect(await save(id)).toBe("sold_out");
    await q(`UPDATE menu_items SET available=true`); await q(`UPDATE canteens SET availability_mode='closed'`);
    expect(await save(id)).toBe("closed");
    await q(`UPDATE canteens SET availability_mode='open'`);
    const again = await paid();
    expect(await save(id)).toBe("ordered_again");
    expect(await read(id)).toMatchObject({ status: "cancelled", payment_status: "unpaid" });
    expect([await save(id, true), await save(id, true)]).toEqual(["refund", "already_paid"]);
    expect(await read(id)).toMatchObject({ status: "cancelled", payment_status: "paid", payment_confirmed_by: owner });
    const r = (await q(`SELECT * FROM refunds`));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ order_id: id, channel: "counter", source: "canteen_cancelled", status: "requested", amount: 100 });
    // Owed: it can't be rejected, and is finished only by the canteen that returns the cash.
    expect(await fails(`UPDATE refunds SET status='rejected', admin_note='Not needed at all', decided_by=$1`, [admin])).toContain("refund_owed");
    await q(`SELECT hungry_approve_refund($1,$2)`, [r[0].id, admin]);
    expect(await fails(`UPDATE refunds SET status='processed'`)).toContain("refund_not_confirmed");
    expect((await read(again)).status).toBe("placed");
  });
  it("can be saved by staff who may take payments, at the counter that takes them", async () => {
    const id = await expired([dosa, rice, tea]);
    const run = `SELECT hungry_staff_recover_order($1,$2,$3,'5021',false)`;
    const plain = await worker(), drinks = await worker("Drinks", true), cashier = await worker("Counter 1", true);
    expect(await fails(run, [plain.user, plain.session, id])).toContain("payments_not_allowed");
    expect(await fails(run, [drinks.user, drinks.session, id])).toContain("not_your_counter");
    expect([await one(run, [cashier.user, cashier.session, id]), await one(run, [cashier.user, cashier.session, id])]).toEqual(["paid", "already_paid"]);
    expect((await read(id)).payment_confirmed_by).toBe(cashier.user);
    expect(await q(`SELECT 1 FROM canteen_staff_activity WHERE action='payment_confirmed'`)).toHaveLength(1);
  });
});

describe("cancellation emails", () => {
  it("are for cancellations by the canteen or the system, not by the customer or an unpaid online checkout", async () => {
    const end = async (method: string, reason: string) => { const id = await place(method); await q(`UPDATE orders SET cancel_reason=$2 WHERE id=$1`, [id, reason]); await q(`SELECT hungry_release_order($1)`, [id]); return (await mails(id)).map((m) => m.kind); };
    expect(await end("counter", "payment_timeout")).toEqual(["order_cancelled"]);
    expect(await end("counter", "canteen")).toEqual(["order_cancelled"]);
    expect(await end("counter", "customer")).toEqual([]);
    expect(await end("razorpay", "payment_timeout")).toEqual([]);
  });
});

const ready = (w: Worker, id: string) => one(`SELECT hungry_staff_mark_ready($1,$2,$3)`, [w.user, w.session, id]);
const give = `SELECT hungry_staff_hand_over($1,$2,$3,'4185')`;
describe("an order from several counters", () => {
  it("leaves a one-counter order as it was", async () => {
    expect(await read(await paid([dosa, rice]))).toMatchObject({ counter: "Counter 1", counter_parts: null, collection_mode: null });
  });
  it("is one order that remembers which counter makes what, and tells each counter once", async () => {
    const a = await worker(), b = await worker("Drinks"), c = await worker("Juice");
    const o = await read(await paid([dosa, rice, tea]));
    expect(o).toMatchObject({ counter: "Counter 1", collection_mode: "common" });
    expect(o.counter_parts.map((p: { counter: string; items: string[] }) => [p.counter, [...p.items].sort()])).toEqual([["Counter 1", [dosa, rice].sort()], ["Drinks", [tea]]]);
    expect([(await told(a.user, "New order")).length, (await told(b.user, "New order")).length, (await told(c.user, "New order")).length]).toEqual([1, 1, 0]);
    expect(await fails(`SELECT hungry_staff_mark_ready($1,$2,$3)`, [c.user, c.session, o.id])).toContain("not_your_counter");
  });
  it("common counter: other counters say Done, one counter says Ready and hands everything over", async () => {
    const main = await worker(), drinks = await worker("Drinks"), id = await paid([dosa, rice, tea]);
    expect([await ready(drinks, id), await ready(drinks, id)]).toEqual([false, false]);
    expect(await read(id)).toMatchObject({ status: "placed" });
    expect(await told(customer, "Time to collect your order")).toHaveLength(0);
    // A Done by mistake can be taken back.
    expect(await one(`SELECT hungry_staff_undo_ready($1,$2,$3)`, [drinks.user, drinks.session, id])).toBe(true);
    expect((await read(id)).counter_parts[1].ready_at).toBeNull();
    expect(await ready(main, id)).toBe(true);
    const [note] = await told(customer, "Time to collect your order");
    expect(note.body).toContain("Counter 1"); expect(note.body).not.toContain("Drinks");
    expect(await fails(give, [drinks.user, drinks.session, id])).toContain("not_your_counter");
    expect(await one(give, [main.user, main.session, id])).toBe("collected");
    expect((await read(id)).status).toBe("collected");
    expect(await q(`SELECT counter FROM canteen_order_collections WHERE order_id=$1`, [id])).toHaveLength(1);
  });
  it("each counter: ready when all are ready, complete when all have given their food", async () => {
    await q(`UPDATE canteens SET collection_mode='individual'`);
    const main = await worker(), drinks = await worker("Drinks"), id = await paid([dosa, rice, tea]);
    expect(await ready(main, id)).toBe(false);
    expect(await fails(give, [main.user, main.session, id])).toContain("not_ready");
    expect(await ready(drinks, id)).toBe(true);
    const [note] = await told(customer, "Time to collect your order");
    expect(note.body).toContain("Counter 1 and Drinks");
    expect(await one(give, [main.user, main.session, id])).toBe("collected");
    expect(await read(id)).toMatchObject({ status: "ready", payment_status: "paid" });
    expect(await fails(give, [main.user, main.session, id])).toContain("already_collected");
    expect(await fails(`UPDATE orders SET status='collected' WHERE id=$1`, [id])).toContain("not_all_collected");
    expect(await one(`SELECT hz_collect_at(o) FROM orders o WHERE id=$1`, [id])).toBe("Drinks");
    expect(await told(customer, "Order completed!")).toHaveLength(0);
    expect(await fails(`SELECT hungry_undo_ready($1,$2)`, [id, owner])).toContain("undo_too_late");
    expect(await one(give, [drinks.user, drinks.session, id])).toBe("collected");
    expect((await read(id)).status).toBe("collected");
    expect(await told(customer, "Order completed!")).toHaveLength(1);
    expect(await q(`SELECT counter FROM canteen_order_collections WHERE order_id=$1 ORDER BY 1`, [id])).toEqual([{ counter: "Counter 1" }, { counter: "Drinks" }]);
  });
  it("each counter: the owner can do everything, also for one counter at a time", async () => {
    await q(`UPDATE canteens SET collection_mode='individual'`);
    const id = await paid([dosa, tea]), hand = (code: string, counters: string[]) => [`SELECT hungry_owner_hand_over($1,$2,$3,$4)`, [id, owner, code, counters]] as [string, unknown[]];
    expect(await fails(...hand("4185", ["Drinks"]))).toContain("not_preparing");
    await q(`SELECT hungry_mark_order_ready($1,$2)`, [id, owner]);
    expect(await fails(...hand("0000", ["Drinks"]))).toContain("wrong_code");
    expect(await fails(...hand("4185", []))).toContain("choose_counter");
    expect(await one(...hand("4185", ["Drinks"]))).toBe("partly");
    expect((await read(id)).status).toBe("ready");
    expect(await one(...hand("4185", ["Counter 1", "Drinks"]))).toBe("collected");
    expect(await one(...hand("4185", ["Counter 1"]))).toBe("done");
  });
  it("keeps the 10-minute promise when one counter never finishes", async () => {
    await q(`UPDATE canteens SET collection_mode='individual'`);
    const drinks = await worker("Drinks"), id = await paid([dosa, tea], "razorpay");
    await ready(drinks, id); await late(id, 10); await due();
    expect(await read(id)).toMatchObject({ status: "cancelled", cancel_reason: "ready_timeout" });
    expect(await q(`SELECT amount, source FROM refunds WHERE order_id=$1`, [id])).toEqual([{ amount: 100, source: "ready_timeout" }]);
  });
  it("keeps the way of collecting an order was made with, when the owner changes the setting", async () => {
    const id = await paid([dosa, tea]);
    await q(`UPDATE canteens SET collection_mode='individual'`);
    expect((await read(id)).collection_mode).toBe("common");
    expect(await fails(`UPDATE canteens SET collection_mode='other'`)).toContain("collection_mode");
  });
  it("takes the payment only at one counter", async () => {
    const drinks = await worker("Drinks", true), main = await worker("Counter 1", true), id = await place("counter", [dosa, rice, tea]);
    const pay = `SELECT hungry_staff_confirm_payment($1,$2,$3,'4185')`;
    expect(await fails(pay, [drinks.user, drinks.session, id])).toContain("not_your_counter");
    expect(await one(pay, [main.user, main.session, id])).toBe("paid");
  });
});

describe("events", () => {
  let event = "", prof = "", other = "";
  it("tells students, faculty and guests of the canteen once, and not the organiser", async () => {
    prof = await user("prof@x.com", { role: "faculty", full_name: "Prof", registration_number: "F77", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
    other = await user("prof2@x.com", { role: "faculty", full_name: "Prof Two", registration_number: "F78", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
    const student = await user("stu@x.com", { role: "student", full_name: "Stu", registration_number: "S78", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
    await q(`UPDATE profiles SET current_canteen_id=$1 WHERE id = ANY($2)`, [canteen, [prof, other, student, customer]]);
    await q(`ALTER TABLE faculty_events DISABLE TRIGGER USER`); await q(`ALTER TABLE faculty_events ENABLE TRIGGER hz_notify_event_participants`).catch(() => undefined);
    const trigger = (await q(`SELECT tgname FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE p.proname='hz_notify_event_participants'`))[0].tgname;
    await q(`ALTER TABLE faculty_events ENABLE TRIGGER ${trigger}`);
    event = (await q(`INSERT INTO faculty_events (faculty_user_id,canteen_id,name,event_code,token_prefix,event_date,venue,initial_capacity,approved_capacity,food_requirements,food_request_message,status) VALUES ($1,$2,'Talk','7654321','T',current_date + 5,'Hall',10,10,'{"Tea":5}','','published') RETURNING id`, [prof, canteen]))[0].id;
    await q(`UPDATE faculty_events SET name=name WHERE id=$1`, [event]);
    for (const [who, n] of [[student, 1], [other, 1], [customer, 1], [prof, 0]] as const) expect(await told(who, "New event at your canteen")).toHaveLength(n);
  });
  it("pauses one person for 15 minutes after 5 wrong codes, and tells the admin once a day", async () => {
    const enter = (who: string, code: string) => one(`SELECT hungry_check_event_code($1,$2,$3)`, [who, event, code]);
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await enter(customer, "1111111"));
    expect(results).toEqual(["wrong", "wrong", "wrong", "wrong", "locked", "locked"]);
    expect(await enter(customer, "7654321")).toBe("locked");
    expect(await enter(other, "7654321")).toBe("ok");
    expect(await q(`SELECT 1 FROM admin_activity WHERE title LIKE '%wrong event codes%'`)).toHaveLength(1);
    await q(`UPDATE event_code_tries SET last_try = now() - interval '16 minutes'`);
    expect([await enter(customer, "1111111"), await enter(customer, "7654321")]).toEqual(["wrong", "ok"]);
  });
});

describe("the two-step admin login", () => {
  const isAdmin = async (aal: string) => {
    await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${admin}'; SET request.jwt.claims = '${JSON.stringify({ sub: admin, aal })}';`);
    try { return await one(`SELECT has_role($1,'admin')`, [admin]); } finally { await db.exec(`RESET ROLE; RESET request.jwt.claim.sub; RESET request.jwt.claims;`); }
  };
  it("can't be switched on before an admin has an authenticator app, and is then always needed", async () => {
    const sql = file("0065_admin_two_step_login.sql");
    await expect(db.exec(sql)).rejects.toThrow(/No admin has an authenticator app yet/); await db.exec("ROLLBACK");
    await db.exec(`CREATE TYPE auth.factor_status AS ENUM ('unverified','verified'); CREATE TABLE auth.mfa_factors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, status auth.factor_status NOT NULL);`);
    await q(`INSERT INTO auth.mfa_factors (user_id,status) VALUES ($1,'unverified')`, [admin]);
    await expect(db.exec(sql)).rejects.toThrow(/No admin has/); await db.exec("ROLLBACK");
    await q(`UPDATE auth.mfa_factors SET status='verified'`);
    for (let i = 0; i < 2; i++) expect((await db.exec(sql)).at(-1)!.rows).toEqual([expect.objectContaining({ result: "READY" })]);
    await q(`DELETE FROM auth.mfa_factors`);
    expect([await isAdmin("aal1"), await isAdmin("aal2")]).toEqual([false, true]);
    // The server's own work is not a login.
    expect(await one(`SELECT has_role($1,'admin')`, [admin])).toBe(true);
  });
});

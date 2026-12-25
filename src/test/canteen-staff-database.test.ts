// @vitest-environment node
// Canteen staff accounts, their limits and order hand-over, on a real Postgres.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { counterKey } from "@/lib/canteen-staff";
import { fullDatabase } from "./full-database";

let db: PGlite, customer = "", owner = "", otherOwner = "", admin = "", canteen = "", otherCanteen = "", seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
const fails = async (sql: string, args: unknown[] = []) => { try { await db.query(sql, args); return ""; } catch (e) { return (e as Error).message; } };
const user = async (email: string, meta: object) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0].id as string;
const SALT = "a".repeat(32), HASH = "b".repeat(64);
const code = () => { seq += 1; return `STF${"ABCDEFGHJK"[Math.floor(seq / 64) % 8]}${"ABCDEFGH"[Math.floor(seq / 8) % 8]}${"ABCDEFGH"[seq % 8]}2`; };

type Worker = { id: string; user: string; session: string };
/** Creates a worker and, unless told otherwise, signs them in and replaces the temporary code. */
async function worker(counter = "Counter 1", { by = owner, ready = true } = {}): Promise<Worker> {
  const c = code();
  const id = (await q(`SELECT hungry_create_staff($1,'Ravi Kumar',$2,$3,$4,$5,$6) AS id`, [by, `${c}@x.com`, counter, c, SALT, HASH]))[0].id;
  const u = await user(`canteen-staff-${id}@staff.hungry.invalid`, {});
  const session = `session-${c}-0001`;
  await q(`SELECT hungry_start_staff_session($1,$2,$3,$4)`, [id, u, session, HASH]);
  if (ready) await q(`SELECT hungry_change_staff_code($1,$2,$3,$4)`, [u, session, SALT, HASH]);
  return { id, user: u, session };
}
async function order({ counter = "Counter 1", at = canteen, status = "placed", payment = "paid", method = "razorpay" } = {}) {
  seq += 1;
  const [o] = await q(`INSERT INTO orders (order_number,canteen_id,user_id,customer_name,lines,subtotal,total,payment,pickup_code,counter,prep_minutes,status,payment_method,payment_status)
    VALUES ($1,$2,$3,'Asha','[]',120,120,'online','4185',$4,20,'placed',$5,$6) RETURNING id`, [`HG-S${seq}`, at, customer, counter, method, payment]);
  if (status !== "placed") await q(`UPDATE orders SET status=$2 WHERE id=$1`, [o.id, status]);
  return o.id as string;
}
const collect = (w: Worker, id: string, pickup = "4185", paid = false) => fails(`SELECT hungry_staff_collect_order($1,$2,$3,$4,$5)`, [w.user, w.session, id, pickup, paid]);
/** An older file that runs again brings back its older rules, so the newest one has to follow it. */
const latestRules = async () => {
  // 0058 looks for its own sentence, which 0060 and 0061 replaced.
  await db.exec(`DO $x$ BEGIN EXECUTE replace(pg_get_functiondef('hz_notify_order_change()'::regprocedure), 'It waits for you until the canteen closes.', 'After that the order closes, without an automatic refund.'); END $x$`);
  for (const file of ["0057_simpler_ordering", "0058_ready_and_collect_times", "0059_late_food_choice", "0060_ten_out_of_ten", "0061_busy_hours", "0062_automatic_cancellation", "0063_counter_payment_10_minutes"]) await db.exec(readFileSync(path.resolve(__dirname, `../../drizzle/migrations/${file}.sql`), "utf8"));
};
/** Runs a query exactly as that signed-in browser would. */
async function as(who: string, session: string, sql: string, args: unknown[] = []) {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${who}'; SET request.jwt.claims = '${JSON.stringify({ sub: who, session_id: session })}';`);
  try { return await q(sql, args); } finally { await db.exec(`RESET ROLE; RESET request.jwt.claim.sub; RESET request.jwt.claims;`); }
}
/** The orders the server gives this worker (getStaffOrders). Their browser can't read orders at all. */
const seen = async (w: Worker) => {
  expect(await as(w.user, w.session, `SELECT id FROM orders`)).toEqual([]);
  return (await q(`SELECT o.id FROM hz_working_staff($1,$2) s JOIN orders o ON o.canteen_id = s.canteen_id AND hz_counter_key(o.counter) = hz_counter_key(s.counter)
    WHERE NOT s.must_change_code AND o.created_at > now() - interval '7 days' AND ((o.status <> 'pending_payment' AND o.payment_status IN ('paid','refund_pending','refunded')) OR (s.can_take_payments AND o.status = 'pending_payment' AND o.payment_method = 'counter'))
    ORDER BY o.created_at DESC`, [w.user, w.session])).map((o) => o.id as string);
};

beforeAll(async () => {
  db = await fullDatabase();
  customer = await user("a@x.com", { role: "guest", full_name: "Asha", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
  [owner, otherOwner, admin] = [await user("o@x.com", {}), await user("p@x.com", {}), await user("admin@x.com", {})];
  await q(`INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')`, [admin]);
  const open = async (name: string, c: string, by: string) => {
    const [a] = await q(`INSERT INTO canteen_applications (owner_name,owner_phone,canteen_name,university_name,campus_location,contact_email,status) VALUES ('O','9800000001',$1,'Uni','Block A','o@x.com','approved') RETURNING id`, [name]);
    return (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id,application_id,availability_mode) VALUES ($1,$2,'Uni','Block A','o@x.com',$3,$4,'open') RETURNING id`, [c, name, by, a.id]))[0].id as string;
  };
  canteen = await open("Main", "ABC2345", owner);
  otherCanteen = await open("Other", "ABC2346", otherOwner);
}, 120_000);
beforeEach(async () => { await db.exec(`RESET ROLE; DELETE FROM canteen_staff; DELETE FROM orders; DELETE FROM notifications; DELETE FROM admin_activity; DELETE FROM canteen_owner_login_limits;`); });

describe("staff accounts", () => {
  it("are created by the owner alone, and the admin activity list shows it", async () => {
    const w = await worker();
    expect((await q(`SELECT status, counter, canteen_id FROM canteen_staff WHERE id=$1`, [w.id]))[0]).toEqual({ status: "active", counter: "Counter 1", canteen_id: canteen });
    expect(await q(`SELECT title FROM admin_activity WHERE title='Canteen staff account created'`)).toHaveLength(1);
    expect(await fails(`SELECT hungry_create_staff($1,'X Y','x@y.com','Counter 1','STFZZZ2',$2,$3)`, [customer, SALT, HASH])).toContain("not_canteen_owner");
  });
  it("need a Staff ID nobody else has and an email used once per canteen", async () => {
    await q(`SELECT hungry_create_staff($1,'Ravi','r@x.com','Counter 1','STFZZZ3',$2,$3)`, [owner, SALT, HASH]);
    const make = (id: string, email: string) => fails(`SELECT hungry_create_staff($1,'Ravi',$4,'Counter 1',$5,$2,$3)`, [owner, SALT, HASH, email, id]);
    expect(await make("STFZZZ3", "n@x.com")).toContain("code_taken");
    expect(await make("ABC2346", "n@x.com")).toContain("code_taken");
    expect(await make("STFZZZ4", "R@x.com")).toContain("email_taken");
  });
  it("cannot be changed by another canteen's owner", async () => {
    const w = await worker();
    expect(await fails(`SELECT hungry_update_staff($1,$2,'New','n@x.com','Counter 2')`, [otherOwner, w.id])).toContain("not_your_staff");
    expect(await fails(`SELECT hungry_set_staff_status($1,$2,'revoked')`, [otherOwner, w.id])).toContain("not_your_staff");
    expect(await fails(`SELECT hungry_reset_staff_code($1,$2,$3,$4)`, [otherOwner, w.id, SALT, HASH])).toContain("not_your_staff");
  });
  it("never let a browser read codes or sessions, write anything or call the server's functions", async () => {
    const w = await worker();
    for (const who of [w.user, owner, admin]) {
      for (const sql of [`SELECT * FROM canteen_staff_credentials`, `SELECT * FROM canteen_staff_sessions`, `UPDATE canteen_staff SET counter='Counter 2'`, `DELETE FROM canteen_order_collections`,
        `SELECT hungry_set_staff_status('${owner}','${w.id}','revoked')`, `SELECT * FROM hz_working_staff('${w.user}','${w.session}')`]) {
        await expect(as(who, w.session, sql), sql).rejects.toThrow(/permission denied/);
      }
    }
  });
  it("are visible to their owner and to admins, not to other owners, customers or colleagues", async () => {
    const w = await worker(), colleague = await worker("Counter 2");
    const count = async (who: string, session = "") => (await as(who, session, `SELECT id FROM canteen_staff`)).length;
    expect([await count(owner), await count(admin), await count(otherOwner), await count(customer), await count(w.user, w.session)]).toEqual([2, 2, 0, 0, 1]);
    expect(await as(colleague.user, colleague.session, `SELECT * FROM canteen_staff_activity`)).toEqual([]);
    expect((await as(owner, "", `SELECT action FROM canteen_staff_activity WHERE staff_id=$1 ORDER BY created_at`, [w.id])).map((a) => a.action)).toEqual(["created", "signed_in", "code_changed"]);
  });
});

describe("what staff can see", () => {
  it("is only the orders of their own canteen and counter", async () => {
    const w = await worker("counter 1 ");
    const mine = await order(), done = await order({ status: "collected" });
    await order({ counter: "Counter 2" }); await order({ at: otherCanteen });
    await q(`INSERT INTO orders (order_number,canteen_id,user_id,customer_name,lines,subtotal,total,payment,pickup_code,counter,prep_minutes,status,payment_method,payment_status) VALUES ('HG-PEND',$1,$2,'Asha','[]',1,1,'online','1','Counter 1',5,'pending_payment','razorpay','pending')`, [canteen, customer]);
    const old = await order({ status: "collected" });
    await q(`UPDATE orders SET created_at = now() - interval '8 days' WHERE id=$1`, [old]);
    expect((await seen(w)).sort()).toEqual([mine, done].sort());
  });
  it("is nothing else: no payments, refunds, menu, sales, templates or other people", async () => {
    const w = await worker(); await order();
    for (const table of ["payments", "refunds", "menu_items", "canteens", "offline_pos_transactions", "canteen_templates", "profiles", "canteen_applications", "admin_activity", "coupons", "subscriptions", "faculty_events", "order_print_events"]) {
      const rows = await as(w.user, w.session, `SELECT * FROM ${table}`).catch((e: Error) => { expect(e.message).toMatch(/permission denied/); return []; });
      expect(rows, table).toEqual([]);
    }
    const [{ id }] = await q(`SELECT id FROM orders LIMIT 1`);
    await as(w.user, w.session, `UPDATE orders SET status='collected' WHERE id=$1`, [id]).catch(() => []);
    expect((await q(`SELECT status FROM orders WHERE id=$1`, [id]))[0].status).toBe("placed");
  });
  it("is empty until the temporary code is replaced", async () => {
    const w = await worker("Counter 1", { ready: false }); const id = await order();
    expect(await seen(w)).toEqual([]);
    expect(await collect(w, id)).toContain("not_active");
    await q(`SELECT hungry_change_staff_code($1,$2,$3,$4)`, [w.user, w.session, SALT, HASH]);
    expect(await seen(w)).toEqual([id]);
  });
  it("follows a counter change at once", async () => {
    const w = await worker(); await order(); const second = await order({ counter: "Counter 2" });
    await q(`SELECT hungry_update_staff($1,$2,'Ravi Kumar','r@x.com','Counter 2')`, [owner, w.id]);
    expect(await seen(w)).toEqual([second]);
  });
  it("ends at once after deactivating, revoking, a code reset, logging out, 30 days or losing approval", async () => {
    const endings: [string, (w: Worker) => Promise<unknown>][] = [
      ["deactivate", (w) => q(`SELECT hungry_set_staff_status($1,$2,'inactive')`, [owner, w.id])],
      ["revoke", (w) => q(`SELECT hungry_set_staff_status($1,$2,'revoked')`, [owner, w.id])],
      ["reset", (w) => q(`SELECT hungry_reset_staff_code($1,$2,$3,$4)`, [owner, w.id, SALT, HASH])],
      ["log out", (w) => q(`SELECT hungry_end_staff_session($1,$2)`, [w.user, w.session])],
      ["expire", (w) => q(`UPDATE canteen_staff_sessions SET expires_at = now() - interval '1 second' WHERE staff_id=$1`, [w.id])],
      ["canteen switched off", () => q(`UPDATE canteens SET is_active=false WHERE id=$1`, [canteen])],
    ];
    const id = await order();
    const first = await worker();
    expect((await q(`SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days FROM canteen_staff_sessions WHERE staff_id=$1`, [first.id]))[0].days).toBe(30);
    for (const [name, end] of endings) {
      const w = await worker();
      expect(await seen(w), name).toEqual([id]);
      await end(w);
      expect(await seen(w), name).toEqual([]);
      expect(await collect(w, id), name).toContain("not_active");
      expect(await as(w.user, "someone-elses-session", `SELECT id FROM orders`), name).toEqual([]);
    }
    await q(`UPDATE canteens SET is_active=true WHERE id=$1`, [canteen]);
  });
  it("stays closed for a revoked worker, who cannot be switched on again", async () => {
    const w = await worker();
    await q(`SELECT hungry_set_staff_status($1,$2,'inactive')`, [owner, w.id]);
    await q(`SELECT hungry_set_staff_status($1,$2,'active')`, [owner, w.id]);
    expect(await seen(w)).toEqual([]); // the old session stays ended; a new login is needed
    await q(`SELECT hungry_set_staff_status($1,$2,'revoked')`, [owner, w.id]);
    expect(await fails(`SELECT hungry_set_staff_status($1,$2,'active')`, [owner, w.id])).toContain("STAFF:revoked");
    expect(await fails(`SELECT hungry_reset_staff_code($1,$2,$3,$4)`, [owner, w.id, SALT, HASH])).toContain("STAFF:revoked");
    expect(await fails(`SELECT hungry_start_staff_session($1,$2,'session-again-1',$3)`, [w.id, w.user, HASH])).toContain("not_active");
  });
});

describe("which counter an order goes to", () => {
  const dish = async (counter: string) => (await q(`INSERT INTO menu_items (canteen_id,name,description,category,price,counter) VALUES ($1,$2,'','Meals',50,$3) RETURNING id`, [canteen, `Dish ${++seq}`, counter]))[0].id as string;
  /** The real checkout, then the real payment confirmation. */
  async function buy(lines: [string, number][], method: "razorpay" | "counter") {
    seq += 1;
    await q(`UPDATE business_settings SET subscription_required = false`);
    const total = lines.reduce((sum, [, qty]) => sum + qty * 50, 0);
    const id = (await q(`SELECT order_id FROM hungry_checkout_order($1,$2,'Asha',$3,'dine_in',$4,$5,NULL,0,$6,$7,'4185',0)`, [customer, canteen, JSON.stringify(lines.map(([d, qty]) => ({ id: d, qty }))), method, total, `idempotency-${seq}-key`, `HG-B${seq}`]))[0].order_id as string;
    return { id, pay: () => method === "razorpay" ? q(`SELECT hungry_mark_order_paid($1)`, [id]) : q(`SELECT hungry_confirm_counter_payment($1,$2,'4185')`, [id, owner]) };
  }
  const counterOf = async (id: string) => (await q(`SELECT counter FROM orders WHERE id=$1`, [id]))[0].counter;

  it.each(["razorpay", "counter"] as const)("is the dish's own counter, and its staff see it once paid (%s)", async (method) => {
    const three = await worker("Counter 3"), one = await worker("Counter 1");
    const bought = await buy([[await dish("Counter 3"), 1]], method);
    expect([await seen(three), await seen(one)]).toEqual([[], []]);
    await bought.pay();
    expect(await counterOf(bought.id)).toBe("Counter 3");
    expect([await seen(three), await seen(one)]).toEqual([[bought.id], []]);
    await q(`UPDATE orders SET status='ready' WHERE id=$1`, [bought.id]);
    expect(await seen(three)).toEqual([bought.id]);
    expect(await collect(one, bought.id)).toContain("not_your_counter");
    expect(await collect(three, bought.id)).toBe("");
    expect(await seen(three)).toEqual([bought.id]);
  });
  it("is where most of the food is served, whichever dish was added first", async () => {
    // Several dishes, so the internal ids fall in every order.
    for (let i = 0; i < 6; i++) expect(await counterOf((await buy([[await dish("Counter 1"), 1], [await dish("counter 3"), 2]], "razorpay")).id)).toBe("counter 3");
    for (let i = 0; i < 6; i++) expect(await counterOf((await buy([[await dish("Counter 3"), 1], [await dish("Counter 1"), 1]], "razorpay")).id)).toBe("Counter 1");
  });
  it("matches however the counter name was typed, in the database and in the app", async () => {
    const names = ["Counter 3", "counter3", " COUNTER  3 ", "3", "Counter-03", "Counter #3"];
    for (const name of names) {
      expect(counterKey(name), name).toBe("counter3");
      const w = await worker(name); const id = await order({ counter: "Counter 3" });
      expect(await seen(w), name).toEqual([id]);
      expect(await collect(w, id), name).toBe("");
      await db.exec(`DELETE FROM canteen_staff; DELETE FROM orders`);
    }
    for (const name of [...names, "Counter 30", "Counter 1", "", "Juice Bar", "juice-bar", "கவுண்டர் 1", "0", "Counter 3A"]) expect((await q(`SELECT hz_counter_key($1) AS k`, [name]))[0].k, name).toBe(counterKey(name));
    expect(new Set(["Counter 3", "Counter 30", "Counter 1", "Juice Bar", "Counter 3A"].map(counterKey)).size).toBe(5);
  });
  it("shows a waiting order as soon as the owner moves a worker to its counter, and hides it from the old one", async () => {
    const w = await worker("Counter 1"); const here = await order(), there = await order({ counter: "Counter 3" });
    expect(await seen(w)).toEqual([here]);
    await q(`SELECT hungry_update_staff($1,$2,'Ravi Kumar','r@x.com','Counter 3')`, [owner, w.id]);
    expect(await seen(w)).toEqual([there]);
    expect(await collect(w, here)).toContain("not_your_counter");
    expect(await collect(w, there)).toBe("");
  });
  it("0050 can run again and names counters without staff", async () => {
    await dish("Counter 7"); await worker("Counter 1");
    const rows = (await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0050_staff_counter_routing.sql"), "utf8"))).at(-1)!.rows as { part: string; result: string }[];
    await latestRules();
    expect(rows.slice(0, 3).map((r) => r.result)).toEqual(["READY", "READY", "READY"]);
    expect(rows.find((r) => r.part === "Main · Counter 7")!.result).toContain("NO STAFF");
  });
});

describe("handing over an order", () => {
  it("records who, where and when, and tells the customer once", async () => {
    const w = await worker(); const id = await order({ status: "ready" });
    expect(await collect(w, id)).toBe("");
    const [c] = await q(`SELECT * FROM canteen_order_collections WHERE order_id=$1`, [id]);
    expect(c).toMatchObject({ staff_id: w.id, staff_name: "Ravi Kumar", counter: "Counter 1", canteen_id: canteen, payment_taken: false });
    expect(c.staff_code).toMatch(/^[A-Z2-9]{7}$/);
    expect(c.collected_at).toBeInstanceOf(Date);
    expect((await q(`SELECT status, collection_thank_you_seen_at, completion_workflow FROM orders WHERE id=$1`, [id]))[0]).toEqual({ status: "collected", collection_thank_you_seen_at: null, completion_workflow: "manual" });
    expect(await q(`SELECT id FROM notifications WHERE recipient_user_id=$1 AND notification_type='order_collected'`, [customer])).toHaveLength(1);
    expect(await q(`SELECT id FROM admin_activity WHERE title='Order collected'`)).toHaveLength(1);
    expect((await as(owner, "", `SELECT staff_name FROM canteen_order_collections`))).toEqual([{ staff_name: "Ravi Kumar" }]);
    expect((await as(customer, "", `SELECT * FROM canteen_order_collections`))).toEqual([]);
  });
  it("needs the customer's pickup code and can happen only once", async () => {
    const w = await worker(), colleague = await worker(); const id = await order({ status: "ready" });
    expect(await collect(w, id, "0000")).toContain("wrong_code");
    expect(await collect(w, id, "")).toContain("wrong_code");
    expect(await collect(w, id, " 4185 ")).toBe("");
    expect(await collect(colleague, id)).toContain("already_collected");
    expect(await q(`SELECT 1 FROM canteen_order_collections`)).toHaveLength(1);
  });
  it("is refused at another counter, another canteen and for ended or unpaid online orders", async () => {
    const w = await worker();
    expect(await collect(w, await order({ counter: "Counter 2" }))).toContain("not_your_counter");
    expect(await collect(w, await order({ at: otherCanteen }))).toContain("not_your_counter");
    const cancelled = await order({ payment: "unpaid", method: "counter" });
    await q(`SELECT hungry_release_order($1)`, [cancelled]);
    expect(await collect(w, cancelled)).toContain("order_closed");
    expect(await collect(w, await order({ payment: "refund_pending" }))).toContain("order_closed");
  });
  it("of an unpaid counter order is refused and hidden until the canteen owner confirms the payment", async () => {
    const w = await worker(); const id = await order({ payment: "unpaid", method: "counter" });
    expect(await seen(w)).toEqual([]);
    expect(await collect(w, id)).toContain("payment_needed");
    expect(await collect(w, id, "4185", true)).toContain("payment_needed");
    await q(`SELECT hungry_confirm_counter_payment($1,$2,'1111')`, [id, owner]);
    expect(await seen(w)).toEqual([id]);
    expect(await collect(w, id)).toBe("");
    expect(await collect(w, id)).toContain("already_collected");
    expect((await q(`SELECT payment_taken, staff_id FROM canteen_order_collections`))[0]).toEqual({ payment_taken: false, staff_id: w.id });
  });
  it("keeps its record when the worker is renamed or revoked", async () => {
    const w = await worker(); await collect(w, await order());
    await q(`SELECT hungry_update_staff($1,$2,'Someone Else','s@x.com','Counter 9')`, [owner, w.id]);
    await q(`SELECT hungry_set_staff_status($1,$2,'revoked')`, [owner, w.id]);
    expect((await q(`SELECT staff_name, counter FROM canteen_order_collections`))[0]).toEqual({ staff_name: "Ravi Kumar", counter: "Counter 1" });
  });
});

describe("signing in", () => {
  it("locks a Staff ID after 5 wrong tries, while colleagues on the same Wi-Fi can still sign in", async () => {
    const [ip, me, colleague] = ["1", "2", "3"].map((n) => n.repeat(64));
    const allow = async (key: string) => (await q(`SELECT hungry_allow_staff_login($1,$2) AS ok`, [ip, key]))[0].ok;
    for (let i = 0; i < 5; i++) expect(await allow(me!)).toBe(true);
    expect(await allow(me!)).toBe(false);
    expect(await allow(me!)).toBe(false);
    expect(await allow(colleague!)).toBe(true);
  });
  it("clears the count after a correct login, and a new code signs out other devices", async () => {
    const w = await worker();
    await q(`INSERT INTO canteen_owner_login_limits (key_hash, attempts) VALUES ($1, 5)`, ["4".repeat(64)]);
    await q(`SELECT hungry_start_staff_session($1,$2,'session-second-device',$3)`, [w.id, w.user, "4".repeat(64)]);
    expect((await q(`SELECT attempts FROM canteen_owner_login_limits WHERE key_hash=$1`, ["4".repeat(64)]))[0].attempts).toBe(0);
    await q(`SELECT hungry_change_staff_code($1,'session-second-device',$2,$3)`, [w.user, SALT, HASH]);
    expect((await q(`SELECT session_id FROM canteen_staff_sessions WHERE staff_id=$1`, [w.id])).map((s) => s.session_id)).toEqual(["session-second-device"]);
  });
});

it("can be run again without losing anything, and reports READY", async () => {
  const w = await worker(); await collect(w, await order());
  const result = await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0045_canteen_staff.sql"), "utf8"));
  await latestRules();
  expect(result.at(-1)!.rows.map((r) => (r as { result: string }).result)).toEqual(["READY", "READY", "READY", "READY"]);
  expect(await q(`SELECT 1 FROM canteen_order_collections`)).toHaveLength(1);
  expect(await seen(w)).toHaveLength(1);
});

describe("event tokens", () => {
  const event = async (at = canteen, by = owner) => (await q(`INSERT INTO faculty_events (faculty_user_id,canteen_id,name,token_prefix,event_date,venue,initial_capacity,approved_capacity,food_requirements,food_request_message,organizer,status)
    VALUES ($1,$2,'Science Day','T','2027-01-10','Hall',5,5,'{"Tea":5}','','canteen','published') RETURNING id`, [by, at]))[0].id as string;
  const give = async (id: string, number: string, status = "issued", at = canteen) => (await q(`INSERT INTO faculty_event_tokens (event_id,sequence_number,token_number,customer_id,canteen_id,status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [id, Number(number), number, customer, at, status]))[0].id as string;
  const serve = (w: Worker, id: string, number: string) => fails(`SELECT hungry_staff_collect_event_token($1,$2,$3,$4)`, [w.user, w.session, id, number]);

  it("are served once by any active worker of the canteen, whatever their counter, with a record for the owner", async () => {
    await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0056_staff_serve_event_tokens.sql"), "utf8"));
    const [one, two, e] = [await worker("Counter 1"), await worker("Counter 2"), await event()];
    const token = await give(e, "0007");
    expect(await serve(two, e, " 7 ")).toBe("");
    expect(await serve(one, e, "0007")).toContain("STAFF:token_served");
    expect(await fails(`SELECT hungry_collect_faculty_event_token($1,$2)`, [token, owner])).toContain("EVENT:token_not_issued");
    const mine = `SELECT token_number, staff_name, counter FROM faculty_event_collections`;
    expect(await as(owner, "", mine)).toEqual([{ token_number: "0007", staff_name: "Ravi Kumar", counter: "Counter 2" }]);
    expect(await as(admin, "", mine)).toHaveLength(1);
    for (const who of [customer, otherOwner]) expect(await as(who, "", mine)).toEqual([]);
    expect(await as(one.user, one.session, mine)).toEqual([]);
    expect(await q(`SELECT detail FROM canteen_staff_activity WHERE staff_id=$1 AND action='event_token_collected'`, [two.id])).toEqual([{ detail: "Science Day · 0007" }]);
  });

  it("are refused when they are unknown, cancelled, of another canteen or of an event that is over", async () => {
    const [w, e, foreign] = [await worker(), await event(), await event(otherCanteen, otherOwner)];
    await give(e, "0001"); await give(e, "0002", "cancelled"); await give(foreign, "0001", "issued", otherCanteen);
    expect(await serve(w, e, "0009")).toContain("STAFF:token_unknown");
    expect(await serve(w, e, "0002")).toContain("STAFF:token_cancelled");
    expect(await serve(w, foreign, "0001")).toContain("STAFF:event_closed");
    await q(`SELECT hungry_complete_faculty_event($1,$2)`, [e, owner]);
    expect(await serve(w, e, "0001")).toContain("STAFF:event_closed");
  });

  it("cannot be served by a worker whose access ended or who still has the temporary code, or straight from a browser", async () => {
    const [w, fresh, e] = [await worker(), await worker("Counter 1", { ready: false }), await event()];
    await give(e, "0001");
    expect(await serve(fresh, e, "0001")).toContain("STAFF:not_active");
    expect(await serve({ ...w, session: "session-of-nobody" }, e, "0001")).toContain("STAFF:not_active");
    await q(`SELECT hungry_set_staff_status($1,$2,'inactive')`, [owner, w.id]);
    expect(await serve(w, e, "0001")).toContain("STAFF:not_active");
    await expect(as(w.user, w.session, `SELECT hungry_staff_collect_event_token('${w.user}','${w.session}','${e}','0001')`)).rejects.toThrow(/permission denied/);
    await expect(as(owner, "", `SELECT * FROM hungry_admin_events()`)).rejects.toThrow(/permission denied/);
  });

  it("tell staff that something changed, without showing the event itself", async () => {
    const [w, e] = [await worker(), await event()];
    await give(e, "0001");
    expect(await as(w.user, w.session, `SELECT canteen_id FROM faculty_event_signals`)).toEqual([{ canteen_id: canteen }]);
    for (const table of ["faculty_events", "faculty_event_tokens"]) expect(await as(w.user, w.session, `SELECT id FROM ${table}`)).toEqual([]);
  });

  it("show admins every event with its numbers and one activity line, but no code or money", async () => {
    const [w, e] = [await worker(), await event()];
    for (const number of ["0001", "0002", "0003"]) await give(e, number);
    await serve(w, e, "0001"); await serve(w, e, "0002");
    const row = (await q(`SELECT * FROM hungry_admin_events()`)).find((r) => r.id === e);
    expect(row).toMatchObject({ name: "Science Day", canteen_name: "Main", organizer: "canteen", status: "published", archived: false, places: 5, given: 3, served: 2, served_by_staff: 2 });
    expect(Object.keys(row).join()).not.toMatch(/code|budget|price|note|confirmation/);
    expect(await q(`SELECT detail, repeats FROM admin_activity WHERE title='Event tokens served'`)).toEqual([{ detail: "Science Day · Main", repeats: 2 }]);
    await q(`UPDATE faculty_events SET archived_at=now() WHERE id=$1`, [e]);
    expect(await q(`SELECT detail FROM admin_activity WHERE title='Faculty event cancelled'`)).toEqual([{ detail: "Science Day · Main" }]);
  });
});

// @vitest-environment node
// Paid orders, uncollected orders, reminders, refund notices and the admin activity list, on a real Postgres.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fullDatabase } from "./full-database";

let db: PGlite, customer = "", owner = "", other = "", admin = "", canteen = "", seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
const fails = async (sql: string, args: unknown[] = []) => { try { await db.query(sql, args); return ""; } catch (e) { return (e as Error).message; } };
const order = async (status = "placed", payment = "paid", method = "razorpay") => {
  seq += 1;
  const [o] = await q(`INSERT INTO orders (order_number,canteen_id,user_id,customer_name,lines,subtotal,total,payment,pickup_code,counter,prep_minutes,status,payment_method,payment_status)
    VALUES ($1,$2,$3,'Asha','[]',120,120,'online','1234','Counter 1',20,'placed',$4,$5) RETURNING id`, [`HG-P${seq}`, canteen, customer, method, payment]);
  if (status !== "placed") await q(`UPDATE orders SET status=$2 WHERE id=$1`, [o.id, status]);
  return o.id as string;
};
const status = async (id: string) => (await q(`SELECT status FROM orders WHERE id=$1`, [id]))[0].status;
const notices = async (type: string) => q(`SELECT title, body, href FROM notifications WHERE recipient_user_id=$1 AND notification_type=$2 ORDER BY created_at`, [customer, type]);
const activity = async (category: string) => q(`SELECT title, detail, severity, repeats, emailed_at FROM admin_activity WHERE category=$1 ORDER BY created_at`, [category]);
const mode = (value: string) => q(`UPDATE canteens SET availability_mode=$2 WHERE id=$1`, [canteen, value]);
const uncollect = (id: string, by = owner) => fails(`SELECT hungry_mark_order_uncollected($1,$2)`, [id, by]);

beforeAll(async () => {
  db = await fullDatabase();
  const user = async (email: string, meta: object) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0].id as string;
  customer = await user("a@x.com", { role: "guest", full_name: "Asha", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
  owner = await user("o@x.com", { role: "canteen_owner", full_name: "Owner" });
  other = await user("p@x.com", { role: "canteen_owner", full_name: "Other" });
  admin = await user("admin@x.com", {});
  await q(`INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')`, [admin]);
  canteen = (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id) VALUES ('ABC1234','Main','Uni','Block A','o@x.com',$1) RETURNING id`, [owner]))[0].id;
}, 120_000);
beforeEach(async () => { await db.exec(`RESET ROLE; DELETE FROM notifications; UPDATE orders SET ready_at = NULL; DELETE FROM admin_activity;`); await mode("open"); });

describe("paid orders", () => {
  it("cannot be cancelled by anyone, not even the server", async () => {
    for (const step of ["placed", "preparing", "ready"]) {
      const id = await order(step);
      expect(await fails(`UPDATE orders SET status='cancelled' WHERE id=$1`, [id])).toContain("HUNGRY:paid_order_locked");
      expect(await fails(`SELECT hungry_release_order($1)`, [id])).toContain("HUNGRY:paid_order_locked");
      expect(await status(id)).toBe(step);
    }
  });
  it("end when a refund has been approved, but not while it is only requested", async () => {
    const id = await order();
    const [r] = await q(`INSERT INTO refunds (order_id,user_id,amount,reason) VALUES ($1,$2,120,'Canteen closed') RETURNING id`, [id, customer]);
    expect(await fails(`SELECT hungry_release_order($1)`, [id])).toContain("paid_order_locked");
    expect(await fails(`UPDATE refunds SET status='processing' WHERE id=$1`, [r.id])).toContain("refund_needs_approval");
    expect(await fails(`UPDATE refunds SET status='processing', decided_by=$2 WHERE id=$1`, [r.id, owner])).toContain("refund_needs_approval");
    await q(`UPDATE refunds SET status='processing', decided_by=$2 WHERE id=$1`, [r.id, admin]);
    await q(`SELECT hungry_release_order($1)`, [id]);
    expect(await status(id)).toBe("cancelled");
  });
  it("unpaid orders can still be cancelled, and the customer is told", async () => {
    const id = await order("placed", "unpaid", "counter");
    await q(`SELECT hungry_release_order($1)`, [id]);
    expect(await status(id)).toBe("cancelled");
    expect(await notices("order_cancelled")).toHaveLength(1);
  });
});

describe("uncollected orders", () => {
  it("can be marked only by their canteen, only when ready, and only after closing", async () => {
    const id = await order("ready"), cooking = await order("preparing");
    expect(await uncollect(id)).toContain("canteen_still_open");
    await mode("closed");
    expect(await uncollect(id, other)).toContain("not_canteen_owner");
    expect(await uncollect(cooking)).toContain("not_ready");
    expect(await fails(`UPDATE orders SET status='uncollected' WHERE id=$1`, [cooking])).toContain("not_ready");
    expect(await uncollect(id)).toBe("");
    expect(await status(id)).toBe("uncollected");
    expect(await uncollect(id)).toBe("");
    const told = await notices("order_uncollected");
    expect(told).toHaveLength(1);
    expect(told[0].body).toContain("not refunded automatically");
    expect(told[0].href).toBe(`/app?orderId=${id}`);
  });
  it("never start a refund, and an exceptional refund keeps them uncollected", async () => {
    const id = await order("ready");
    await mode("closed");
    await uncollect(id);
    expect(await q(`SELECT 1 FROM refunds WHERE order_id=$1`, [id])).toHaveLength(0);
    expect(await fails(`INSERT INTO refunds (order_id,user_id,amount,reason,status) VALUES ($1,$2,120,'Skips approval','processing')`, [id, customer])).toContain("refund_needs_approval");
    const [r] = await q(`INSERT INTO refunds (order_id,user_id,amount,reason) VALUES ($1,$2,120,'Exceptional') RETURNING id`, [id, customer]);
    await q(`UPDATE refunds SET status='processing', decided_by=$2 WHERE id=$1`, [r.id, admin]);
    expect((await q(`SELECT hungry_release_order($1) r`, [id]))[0].r).toBe(false);
    expect(await status(id)).toBe("uncollected");
  });
  it("follow the canteen's opening hours and count yesterday's orders as past closing", async () => {
    const id = await order("ready");
    const past = async () => (await q(`SELECT hungry_order_past_closing($1) r`, [id]))[0].r;
    const day = (open: string, close: string) => q(`UPDATE canteens SET availability_mode='schedule', operating_hours=(SELECT jsonb_object_agg(d, jsonb_build_object('open',$2::text,'close',$3::text)) FROM unnest(ARRAY['mon','tue','wed','thu','fri','sat','sun']) d) WHERE id=$1`, [canteen, open, close]);
    await day("00:00", "23:59");
    expect(await past()).toBe(false);
    const [{ t }] = await q(`SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata' + interval '2 hours','HH24') t`);
    await day(`${t}:00`, `${t}:30`);
    expect(await past()).toBe(true);
    await mode("open");
    await q(`UPDATE orders SET created_at = now() - interval '1 day' WHERE id=$1`, [id]);
    expect(await past()).toBe(true);
  });
  it("customers and canteens cannot call the function or change the order themselves", async () => {
    const id = await order("ready");
    await mode("closed");
    await db.exec(`SET ROLE authenticated`);
    await q(`SELECT set_config('request.jwt.claim.sub',$1,false)`, [owner]);
    expect(await uncollect(id)).toContain("permission denied");
    expect(await fails(`SELECT hungry_send_pickup_reminders()`)).toContain("permission denied");
    await fails(`UPDATE orders SET status='uncollected' WHERE id=$1`, [id]);
    await db.exec(`RESET ROLE`);
    expect(await status(id)).toBe("ready");
  });
});

describe("uncollected by itself after closing time", () => {
  const end = async () => (await q(`SELECT hungry_end_uncollected_orders() n`))[0].n;
  const hours = (open: string, close: string) => q(`UPDATE canteens SET availability_mode='schedule', operating_hours=(SELECT jsonb_object_agg(d, jsonb_build_object('open',$1::text,'close',$2::text)) FROM unnest(ARRAY['mon','tue','wed','thu','fri','sat','sun']) d)`, [open, close]);
  const readyFor = (id: string, minutes: number) => q(`UPDATE orders SET ready_at = now() - make_interval(mins => $2) WHERE id=$1`, [id, minutes]);
  // The rest of the day after now is "still open", so the test works at any hour.
  const stillOpen = () => hours("00:00", "24:00");
  const closedNow = () => hours("00:00", "00:01");
  beforeEach(async () => { await q(`UPDATE orders SET status='collected' WHERE status='ready' AND payment_status='paid'`); await q(`DELETE FROM notifications`); });
  it("waits while the canteen is open, however late the customer is", async () => {
    const id = await order("ready"); await readyFor(id, 200); await stillOpen();
    expect(await end()).toBe(0);
    expect(await status(id)).toBe("ready");
  });
  it("ends it after closing time, tells the customer once and starts no refund", async () => {
    const id = await order("ready"); await readyFor(id, 45); await closedNow();
    expect([await end(), await end()]).toEqual([1, 0]);
    expect(await status(id)).toBe("uncollected");
    expect((await notices("order_uncollected"))).toHaveLength(1);
    expect(await q(`SELECT 1 FROM refunds WHERE order_id=$1`, [id])).toHaveLength(0);
  });
  it("gives food that has just become ready 30 minutes, and leaves other orders alone", async () => {
    const fresh = await order("ready"), cooking = await order("preparing"), unpaid = await order("ready", "unpaid", "counter");
    await readyFor(fresh, 20); await readyFor(unpaid, 90); await closedNow();
    expect(await end()).toBe(0);
    expect([await status(fresh), await status(cooking), await status(unpaid)]).toEqual(["ready", "preparing", "ready"]);
  });
  it("does not end orders when the owner only switches the canteen to Closed during the day", async () => {
    const id = await order("ready"); await readyFor(id, 90); await stillOpen(); await mode("closed");
    expect(await end()).toBe(0);
    expect(await status(id)).toBe("ready");
  });
  it("ends yesterday's orders even when the canteen never closes", async () => {
    const id = await order("ready"); await readyFor(id, 90); await mode("open");
    expect(await end()).toBe(0);
    await q(`UPDATE orders SET created_at = now() - interval '1 day' WHERE id=$1`, [id]);
    expect(await end()).toBe(1);
  });
  it("tells the customer to collect within 10 minutes, and runs every minute", async () => {
    await order("ready");
    expect((await notices("order_ready"))[0].body).toContain("within 10 minutes from Counter 1 at Main and show your pickup code");
    expect((await q(`SELECT schedule FROM cron.job WHERE jobname='hungry-uncollected-orders'`))[0].schedule).toBe("* * * * *");
  });
});

describe("pickup notifications", () => {
  const remind = async () => (await q(`SELECT hungry_send_pickup_reminders() n`))[0].n;
  const readyFor = (id: string, minutes: number) => q(`UPDATE orders SET ready_at = now() - make_interval(mins => $2) WHERE id=$1`, [id, minutes]);
  it("tells the customer once when ready and once more after 10 minutes", async () => {
    const id = await order("ready");
    expect(await notices("order_ready")).toHaveLength(1);
    await readyFor(id, 9);
    expect(await remind()).toBe(0);
    await readyFor(id, 10);
    expect([await remind(), await remind()]).toEqual([1, 0]);
    const [r] = await notices("order_reminder");
    expect(r.body).toBe(`Order HG-P${seq} has been ready for 10 minutes. Please collect it from Counter 1 at Main.`);
    expect(r.href).toBe(`/app?orderId=${id}`);
  });
  it("does not remind about collected orders or ones from hours ago", async () => {
    const done = await order("ready"), old = await order("ready");
    await readyFor(done, 12); await readyFor(old, 180);
    await q(`UPDATE orders SET status='collected' WHERE id=$1`, [done]);
    expect(await remind()).toBe(0);
  });
  it("runs from the schedule, which replaced the slower one", async () => {
    const jobs = await q(`SELECT jobname, schedule, command FROM cron.job`);
    expect(jobs.find((j) => j.jobname === "hungry-auto-ready-orders")).toBeUndefined();
    const job = jobs.find((j) => j.jobname === "hungry-pickup-notices");
    expect(job.schedule).toBe("15 seconds");
    await q(job.command);
  });
  it("announces every refund step once", async () => {
    const id = await order("collected");
    const [r] = await q(`INSERT INTO refunds (order_id,user_id,amount,reason) VALUES ($1,$2,120,'Wrong food') RETURNING id`, [id, customer]);
    for (const s of ["processing", "processing", "processed"]) await q(`UPDATE refunds SET status=$2, decided_by=$3, razorpay_refund_id='rfnd_1' WHERE id=$1`, [r.id, s, admin]);
    expect((await notices("refund_update")).map((n) => n.title)).toEqual(["Refund request received", "Refund approved", "Refund completed"]);
    const second = await order("collected");
    const [no] = await q(`INSERT INTO refunds (order_id,user_id,amount,reason) VALUES ($1,$2,120,'Changed my mind') RETURNING id`, [second, customer]);
    await q(`UPDATE refunds SET status='rejected', admin_note='Food was collected', decided_by=$2 WHERE id=$1`, [no.id, admin]);
    expect((await notices("refund_update")).at(-1).body).toContain("Reason: Food was collected");
  });
});

describe("admin activity", () => {
  it("records orders, payments, refunds, canteens and support without webhook contents", async () => {
    const id = await order();
    await q(`UPDATE orders SET status='ready' WHERE id=$1`, [id]);
    expect((await activity("orders")).map((a) => a.title)).toEqual(["Order placed", "Order ready"]);
    await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,status) VALUES ($1,$2,'order_1','pay_1',12050,'captured')`, [id, customer]);
    expect((await activity("payments"))[0]).toMatchObject({ title: "Payment received", detail: `HG-P${seq} · ₹120.50 · pay_1` });
    await q(`INSERT INTO refunds (order_id,user_id,amount,reason) VALUES ($1,$2,120,'Unsafe food')`, [id, customer]);
    expect((await activity("refunds"))[0]).toMatchObject({ title: "Refund requested", severity: "attention" });
    const [app] = await q(`INSERT INTO canteen_applications(owner_name,owner_phone,canteen_name,university_name,campus_location,contact_email) VALUES ('Owner','9999999999','New Cafe','Uni','Block B','c@uni.invalid') RETURNING id`);
    await q(`UPDATE canteen_applications SET status='rejected' WHERE id=$1`, [app.id]);
    expect((await activity("canteens")).map((a) => a.title)).toEqual(["New canteen registration", "Canteen rejected"]);
    const [s] = await q(`INSERT INTO support_requests (submission_id,user_id,sender_name,sender_role,category,description) VALUES (gen_random_uuid(),$1,'Asha','guest','Payment issue','Charged twice') RETURNING id`, [customer]);
    await q(`UPDATE support_requests SET email_status='sent' WHERE id=$1`, [s.id]);
    const [support] = await activity("support");
    expect(support).toMatchObject({ title: "Payment issue", severity: "attention", repeats: 1 });
    expect(support.emailed_at).not.toBeNull();
    for (const e of ["evt_1", "evt_2"]) {
      await q(`INSERT INTO payment_events (event_id,event_type,payload) VALUES ($1,'payment.captured','{"card":"PAYLOAD"}')`, [e]);
      await q(`UPDATE payment_events SET processed_at=now() WHERE event_id=$1`, [e]);
    }
    const system = await activity("system");
    expect(system).toHaveLength(1);
    expect(system[0].repeats).toBe(2);
    expect(JSON.stringify(system)).not.toContain("PAYLOAD");
  });
  it("records new accounts, and removes a customer's entries when they delete their account", async () => {
    const [u] = await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('new@x.com','{"role":"guest","full_name":"Private Name","accepted_terms":true,"terms_version":"2026-11-19-ai-15-order"}') RETURNING id`);
    expect((await activity("accounts"))[0]).toMatchObject({ title: "New guest account", detail: "Private Name" });
    await q(`DELETE FROM auth.users WHERE id=$1`, [u.id]);
    const left = await activity("accounts");
    expect(left.map((a) => a.title)).toEqual(["A guest account was deleted"]);
    expect(JSON.stringify(left)).not.toContain("Private Name");
  });
  it("asks for one email per problem in 12 hours, after enough repeats", async () => {
    const raise = async (after: number, key = "k") => (await q(`SELECT hungry_raise_alert($1,'payments','Problem','detail',$2) id`, [key, after]))[0].id;
    expect([await raise(3), await raise(3)]).toEqual([null, null]);
    const due = await raise(3);
    expect(due).toBeTruthy();
    expect(await raise(3)).toBeNull();
    expect((await activity("payments"))[0]).toMatchObject({ severity: "critical", repeats: 4 });
    expect(await raise(1, "another")).toBeTruthy();
    await q(`UPDATE admin_activity SET created_at = now() - interval '13 hours' WHERE id=$1`, [due]);
    expect(await raise(1)).toBeTruthy();
  });
  it("is readable by admins only, and nobody can write it from the app", async () => {
    await order();
    const count = async (user: string) => {
      await db.exec(`SET ROLE authenticated`);
      await q(`SELECT set_config('request.jwt.claim.sub',$1,false)`, [user]);
      const [r] = await q(`SELECT count(*)::int n FROM admin_activity`);
      return r.n;
    };
    expect(await count(admin)).toBeGreaterThan(0);
    expect(await count(customer)).toBe(0);
    expect(await count(owner)).toBe(0);
    expect(await fails(`INSERT INTO admin_activity (category,title) VALUES ('system','x')`)).toContain("permission denied");
    expect(await fails(`SELECT hungry_raise_alert('k','system','t','d')`)).toContain("permission denied");
    expect(await fails(`SELECT hz_log_activity('system','info','t','d')`)).toContain("permission denied");
  });
  it("never blocks an order when recording fails", async () => {
    await db.exec(`ALTER TABLE admin_activity RENAME TO admin_activity_off`);
    try { expect(await status(await order("ready"))).toBe("ready"); }
    finally { await db.exec(`ALTER TABLE admin_activity_off RENAME TO admin_activity`); }
  });
});

it("both scripts can be run again without harm", async () => {
  for (const f of ["0038_paid_order_rules_and_pickup_reminders", "0039_admin_activity_and_grouped_alerts"])
    await db.exec(readFileSync(path.resolve(__dirname, `../../drizzle/migrations/${f}.sql`), "utf8"));
  expect(await q(`SELECT 1 FROM cron.job WHERE jobname='hungry-pickup-notices'`)).toHaveLength(1);
});

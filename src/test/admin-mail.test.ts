// @vitest-environment node
// Every kind of submission from every dashboard, through the real server code, the real database scripts and the real
// mailer. Only the mail server itself is simulated: no email leaves this computer.
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fullDatabase } from "./full-database";

type Mail = { to: string; subject: string; text: string; html: string; headers: Record<string, string> };
const h = vi.hoisted(() => ({ pg: null as unknown as PGlite, user: "", staff: null as unknown, inbox: [] as unknown[], down: false, rpcDown: false }));

vi.mock("@tanstack/react-start", async (original) => {
  const build = () => {
    let validate = (x: unknown) => x;
    const b = {
      middleware: () => b,
      inputValidator: (v: (x: unknown) => unknown) => { validate = v; return b; },
      handler: (run: (o: object) => unknown) => async (o: { data?: unknown } = {}) => run({ data: validate(o.data), context: { userId: h.user, claims: {}, supabase: { rpc: async (name: string, args: object) => ({ data: (await h.pg.query<{ r: boolean }>(`SELECT ${name}($1, $2) AS r`, Object.values(args))).rows[0]!.r, error: null }) } } }),
    };
    return b;
  };
  return { ...(await original<object>()), createServerFn: build };
});
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: async (mail: unknown) => { if (h.down) throw new Error("connect ETIMEDOUT"); h.inbox.push(mail); } }) } }));
vi.mock("@/lib/staff.server", () => ({ workingStaff: async () => h.staff }));
vi.mock("@/integrations/supabase/client.server", () => {
  const run = async (sql: string, args: unknown[]) => {
    try { return { data: (await h.pg.query<Record<string, unknown>>(sql, args)).rows, error: null }; }
    catch (e) { return { data: null, error: { message: (e as Error).message } }; }
  };
  const from = (table: string) => {
    const args: unknown[] = [], where: string[] = [];
    let head = `SELECT * FROM ${table}`, tail = "", one = false;
    const p = (v: unknown) => `$${args.push(v)}`;
    const q: Record<string, unknown> = {
      select: () => q,
      insert: (row: object) => { head = `INSERT INTO ${table} (${Object.keys(row).join(",")}) VALUES (${Object.values(row).map(p).join(",")})`; return q; },
      update: (row: object) => { head = `UPDATE ${table} SET ${Object.entries(row).map(([k, v]) => `${k}=${p(v)}`).join(",")}`; return q; },
      delete: () => { head = `DELETE FROM ${table}`; return q; },
      eq: (c: string, v: unknown) => { where.push(`${c}=${p(v)}`); return q; },
      in: (c: string, v: unknown[]) => { where.push(`${c} IN (${v.map(p).join(",")})`); return q; },
      order: (c: string) => { tail += ` ORDER BY ${c} DESC`; return q; },
      limit: (n: number) => { tail += ` LIMIT ${n}`; return q; },
      single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
      then: (ok: (r: unknown) => unknown, bad: (e: unknown) => unknown) =>
        run(head + (where.length ? ` WHERE ${where.join(" AND ")}` : "") + (head.startsWith("SELECT") ? tail : " RETURNING *"), args).then((r) => (one && r.data ? { ...r, data: r.data[0] ?? null } : r)).then(ok, bad),
    };
    return q;
  };
  const rpc = async (name: string, params: object = {}) => {
    if (h.rpcDown && name.includes("admin_mail")) return { data: null, error: { message: "function not found" } };
    const keys = Object.keys(params);
    const r = await run(`SELECT ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")}) AS r`, Object.values(params));
    return r.data ? { data: r.data[0]!["r"], error: null } : r;
  };
  return { supabaseAdmin: { from, rpc, auth: { admin: { getUserById: async () => ({ data: { user: null } }) } } } };
});

const ADMIN = "aalexpaulofficial@gmail.com";
const q = async (sql: string, args: unknown[] = []) => (await h.pg.query<Record<string, any>>(sql, args)).rows; // eslint-disable-line @typescript-eslint/no-explicit-any
const toAdmin = () => (h.inbox as Mail[]).filter((m) => m.to === ADMIN);
let adminId = "", staffId = "", customer = "", owner = "", canteen = "", other = "", order = "";
const submit = async (data: object) => {
  const { submitSupportRequest } = await import("@/lib/hungry.functions");
  return (submitSupportRequest as unknown as (o: object) => Promise<unknown>)({ data: { submissionId: crypto.randomUUID(), description: "The dosa was cold", ...data } });
};
const runSchedule = async () => {
  const { Route } = await import("@/routes/api/public/send-admin-mail");
  const response = await (Route.options as unknown as { server: { handlers: { POST: () => Promise<Response> } } }).server.handlers.POST();
  return { status: response.status, body: response.ok ? await response.json() : null };
};
const makeDue = () => q(`UPDATE admin_mail_queue SET next_try_at = now() - interval '1 second' WHERE status='waiting'`);

beforeAll(async () => {
  Object.assign(process.env, { SMTP_HOST: "smtp.resend.com", SMTP_PORT: "465", SMTP_SECURE: "true", SMTP_USER: "resend", SMTP_PASS: "test-only" });
  h.pg = await fullDatabase();
  const user = async (email: string, meta: object) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0]!["id"] as string;
  customer = await user("asha@x.com", { role: "guest", full_name: "Asha", accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
  owner = await user("o@x.com", {}); adminId = await user("admin@x.com", {}); staffId = await user("s0@x.com", {});
  await q(`INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')`, [adminId]);
  const place = async (code: string, name: string, who: string | null) => (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id) VALUES ($1,$2,'Uni','A','o@x.com',$3) RETURNING id`, [code, name, who]))[0]!["id"] as string;
  canteen = await place("ABC1234", "Main", owner);
  other = await place("XYZ1234", "Second", null);
  await q(`UPDATE profiles SET current_canteen_id=$1 WHERE id=$2`, [other, customer]);
  order = (await q(`INSERT INTO orders (order_number,canteen_id,user_id,customer_name,lines,subtotal,total,payment,pickup_code,counter,prep_minutes,status,payment_method,payment_status)
    VALUES ('HG-R1',$1,$2,'Asha','[{"name":"Dosa","qty":2,"price":60}]',120,120,'online','1234','1',20,'pending_payment','razorpay','pending') RETURNING id`, [canteen, customer]))[0]!["id"] as string;
  await q(`INSERT INTO payments (order_id,user_id,razorpay_order_id,razorpay_payment_id,amount_paise,status) VALUES ($1,$2,'order_T','pay_T',12000,'captured')`, [order, customer]);
  await q(`UPDATE orders SET status='placed', payment_status='paid', paid_at=now() WHERE id=$1`, [order]);
}, 120_000);
beforeEach(async () => {
  Object.assign(h, { user: customer, staff: null, down: false, rpcDown: false, inbox: [] });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await h.pg.exec(`DELETE FROM support_requests; DELETE FROM refunds; DELETE FROM admin_mail_queue; DELETE FROM email_logs; DELETE FROM notifications; UPDATE profiles SET role = 'guest';`);
});

describe("a cancelled order", () => {
  let placed = 0;
  const place = async (reason: string, method = "razorpay", payment = "paid", total = 120) => {
    const number = `HG-X${++placed}`;
    const id = (await q(`INSERT INTO orders (order_number,canteen_id,user_id,customer_name,lines,subtotal,total,payment,pickup_code,counter,prep_minutes,status,payment_method,payment_status)
      VALUES ($5,$1,$2,'Asha','[]',$6,$6,'online','1234','1',20,'pending_payment',$3,$4) RETURNING id`, [canteen, customer, method, payment, number, total]))[0]!["id"] as string;
    await q(`DELETE FROM admin_mail_queue`);
    if (reason === "ready_timeout") {
      await q(`UPDATE orders SET status='placed', payment_status='paid', paid_at=now() WHERE id=$1`, [id]);
      await q(`UPDATE orders SET preparing_started_at = now() - interval '2 hours' WHERE id=$1`, [id]);
      await q(`SELECT hungry_mark_due_orders_ready()`);
    } else await q(`UPDATE orders SET status='cancelled', cancel_reason=$2 WHERE id=$1`, [id, reason]);
    return id;
  };
  const toCustomer = () => (h.inbox as Mail[]).filter((mail) => mail.to === "asha@x.com");
  it.each([["ready_timeout", "razorpay", "paid", /A full refund request of ₹120 is already open/], ["payment_timeout", "counter", "unpaid", /show this Order ID at the counter within 30 minutes/], ["canteen", "counter", "unpaid", /You were not charged/]] as const)("(%s, %s) is emailed to the customer once", async (reason, method, payment, words) => {
    await place(reason, method, payment);
    await runSchedule(); await makeDue(); await runSchedule();
    expect(toCustomer()).toHaveLength(1);
    expect(toCustomer()[0]!.subject).toMatch(/^Order cancelled/);
    expect(toCustomer()[0]!.text).toMatch(words);
  });
  it("sends nothing when the payment was saved before the email left", async () => {
    const id = await place("payment_timeout", "counter", "unpaid");
    expect((await q(`SELECT hungry_recover_counter_order($1,$2,$2,'4321',true) AS r`, [id, owner]))[0]!["r"]).toMatch(/^(paid|refund)$/);
    await runSchedule(); await makeDue(); await runSchedule();
    expect(toCustomer().filter((mail) => /^Order cancelled/.test(mail.subject))).toHaveLength(0);
  });
});

describe("the admin inbox", () => {
  it.each(["Feedback", "Suggestion", "Enquiry", "Complaint", "Report an issue", "Order issue", "Payment issue", "Other"])("gets a customer's %s once", async (category) => {
    await submit({ category });
    expect(toAdmin()).toHaveLength(1);
    expect(toAdmin()[0]).toMatchObject({ subject: `[HUNGRY Z support] ${category} from Asha` });
    for (const part of ["The dosa was cold", "asha@x.com", "Second (XYZ1234)", "Received:"]) expect(toAdmin()[0]!.text).toContain(part);
    expect((await q(`SELECT email_status, email_sent_at FROM support_requests`))[0]).toMatchObject({ email_status: "sent", email_sent_at: expect.any(Date) });
  });
  it("gets a food rating with its stars, dishes and the canteen that served the order", async () => {
    await submit({ category: "Rate Us", rating: 4, orderId: "HG-R1" });
    expect(toAdmin()).toHaveLength(1);
    expect(toAdmin()[0]!.subject).toBe("[HUNGRY Z support] 4-star rating from Asha");
    for (const part of ["★★★★☆ 4 out of 5", "HG-R1", "2 × Dosa · ₹120", "Main (ABC1234)"]) expect(toAdmin()[0]!.text).toContain(part);
    expect((await q(`SELECT canteen_id FROM support_requests`))[0]!["canteen_id"]).toBe(canteen);
  });
  it("gets a service rating without an order", async () => {
    await submit({ category: "Rate Us", rating: 1 });
    expect(toAdmin()[0]!.subject).toContain("1-star rating");
  });
  it("gets messages from the owner and staff dashboards", async () => {
    h.user = owner;
    await submit({ category: "Operational issue" });
    expect(toAdmin()[0]!.text).toContain("Canteen owner");
    h.user = customer; h.inbox = [];
    await q(`UPDATE profiles SET email = email`);
    const staff = (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('s@x.com','{}') RETURNING id`))[0]!["id"] as string;
    Object.assign(h, { user: staff, staff: { name: "Ravi", email: "", canteenId: canteen } });
    await submit({ category: "Feedback" });
    expect(toAdmin()).toHaveLength(1);
    for (const part of ["Ravi", "Canteen staff", "Main (ABC1234)"]) expect(toAdmin()[0]!.text).toContain(part);
  });
  it("gets a refund request once, with who, what and why", async () => {
    const { requestRefund } = await import("@/lib/hungry.functions");
    await (requestRefund as unknown as (o: object) => Promise<unknown>)({ data: { orderId: order, reason: "The food was not cooked" } });
    expect(toAdmin()).toHaveLength(1);
    expect(toAdmin()[0]!.subject).toBe("[HUNGRY Z refund] ₹120 for HG-R1");
    for (const part of ["Asha", "asha@x.com", "2 × Dosa", "Main (ABC1234)", "The food was not cooked"]) expect(toAdmin()[0]!.text).toContain(part);
    await makeDue(); await runSchedule();
    expect(toAdmin()).toHaveLength(1);
  });
});

describe("every role", () => {
  const listed = async () => (await q(`SELECT s.sender_name, s.sender_role, c.name AS canteen, s.created_at, s.seen_at, s.email_status FROM support_requests s LEFT JOIN canteens c ON c.id = s.canteen_id`))[0]!;
  const bell = async () => (await q(`SELECT title, read_at FROM notifications WHERE recipient_user_id=$1`, [adminId]));
  it.each(["student", "faculty", "guest", "owner", "staff"])("%s: saved with name, role, canteen and time, unread in Admin, one alert, one email", async (role) => {
    if (role === "owner") h.user = owner;
    else if (role === "staff") Object.assign(h, { user: staffId, staff: { name: "Ravi", email: "", canteenId: canteen } });
    else await h.pg.query(`UPDATE profiles SET role=$1 WHERE id=$2`, [role, customer]);
    await submit({ category: "Feedback" });
    expect(await listed()).toMatchObject({ sender_name: { owner: "Main", staff: "Ravi" }[role] ?? "Asha", sender_role: { owner: "Canteen owner", staff: "Canteen staff" }[role] ?? role, canteen: ["owner", "staff"].includes(role) ? "Main" : "Second", created_at: expect.any(Date), seen_at: null, email_status: "sent" });
    expect(await bell()).toEqual([{ title: "New message: Feedback", read_at: null }]);
    expect(toAdmin()).toHaveLength(1);
  });
  it("an owner with two canteens can write too", async () => {
    h.user = owner;
    await q(`UPDATE canteens SET owner_user_id=$1 WHERE id=$2`, [owner, other]);
    try { await submit({ category: "Enquiry" }); } finally { await q(`UPDATE canteens SET owner_user_id=NULL WHERE id=$1`, [other]); }
    expect(toAdmin()).toHaveLength(1);
  });
  it("stars alone are enough, but other messages need words", async () => {
    await submit({ category: "Rate Us", rating: 2, description: "" });
    expect(toAdmin()[0]!.text).toContain("2-star rating, without a comment.");
    await expect(submit({ category: "Feedback", description: " " })).rejects.toThrow(/a few details/);
  });
  it("a mistyped Order ID never stops a message, and never shows someone else's order", async () => {
    await submit({ category: "Order issue", orderId: "#hg-r1" });
    expect(toAdmin()[0]!.text).toContain("2 × Dosa");
    await h.pg.exec(`DELETE FROM support_requests`); h.inbox = [];
    await submit({ category: "Order issue", orderId: "HG-WRONG" });
    expect(toAdmin()[0]!.text).toContain("Order ID: HG-WRONG (not found for this account)");
    Object.assign(h, { inbox: [], user: staffId, staff: { name: "Ravi", email: "", canteenId: other } });
    await submit({ category: "Order issue", orderId: "HG-R1" });
    expect(toAdmin()[0]!.text).not.toContain("Dosa");
  });
  it("reading a message clears its alert, and only an admin can", async () => {
    await submit({ category: "Suggestion" });
    const { markSupportRequestsSeen } = await import("@/lib/hungry.functions");
    const ids = (await q(`SELECT id FROM support_requests`)).map((r) => r["id"]);
    const mark = markSupportRequestsSeen as unknown as (o: object) => Promise<unknown>;
    await expect(mark({ data: { ids } })).rejects.toThrow();
    expect((await listed())["seen_at"]).toBeNull();
    h.user = adminId;
    await mark({ data: { ids } });
    expect((await listed())["seen_at"]).toEqual(expect.any(Date));
    expect((await bell())[0]!["read_at"]).toEqual(expect.any(Date));
  });
});

describe("when the mail server is down", () => {
  it("the message is still saved, the sender sees success, and the email follows once it is back", async () => {
    h.down = true;
    await expect(submit({ category: "Rate Us", rating: 5 })).resolves.toMatchObject({ sent: true });
    expect(await q(`SELECT email_status FROM support_requests`)).toEqual([{ email_status: "pending" }]);
    expect(await q(`SELECT status, attempts FROM admin_mail_queue`)).toEqual([{ status: "waiting", attempts: 1 }]);
    expect((await runSchedule()).body).toEqual({ ok: true, due: 0, sent: 0 });
    await makeDue(); h.down = false;
    await q(`DELETE FROM http_posts`);
    expect((await q(`SELECT hungry_request_admin_mail() r`))[0]!["r"]).toBe(true);
    expect(await q(`SELECT url FROM http_posts`)).toEqual([{ url: "https://www.hungryz.in/api/public/send-admin-mail" }]);
    expect((await runSchedule()).body).toEqual({ ok: true, due: 1, sent: 1 });
    expect(toAdmin()).toHaveLength(1);
    expect((await q(`SELECT email_status FROM support_requests`))[0]!["email_status"]).toBe("sent");
    expect((await q(`SELECT hungry_request_admin_mail() r`))[0]!["r"]).toBe(false);
  }, 15_000);
  it("stops after 10 tries and says so", async () => {
    h.down = true;
    await submit({ category: "Feedback" });
    await q(`UPDATE admin_mail_queue SET attempts = 9`); await makeDue(); await runSchedule();
    expect((await q(`SELECT status, last_error FROM admin_mail_queue`))[0]).toMatchObject({ status: "failed", last_error: "send_failed" });
    expect((await q(`SELECT email_status FROM support_requests`))[0]!["email_status"]).toBe("failed");
  }, 15_000);
});

describe("no duplicates", () => {
  it("one email when the same form is sent twice and several senders run at once", async () => {
    const submissionId = crypto.randomUUID();
    await submit({ submissionId, category: "Complaint" }); await submit({ submissionId, category: "Complaint" });
    await makeDue(); await Promise.all([runSchedule(), runSchedule(), runSchedule()]);
    expect(toAdmin()).toHaveLength(1);
    expect(toAdmin()[0]!.headers["Resend-Idempotency-Key"]).toMatch(/^[a-f0-9]{64}$/);
  });
  it("does not send again when the server stopped right after sending", async () => {
    await submit({ category: "Feedback" });
    await q(`UPDATE admin_mail_queue SET status='waiting', sent_at=NULL`); await makeDue(); await runSchedule();
    expect(toAdmin()).toHaveLength(1);
    expect((await q(`SELECT status FROM admin_mail_queue`))[0]!["status"]).toBe("sent");
  });
});

describe("safety", () => {
  it("still emails when the new database script has not been run", async () => {
    h.rpcDown = true;
    await submit({ category: "Rate Us", rating: 3 });
    expect(toAdmin()).toHaveLength(1);
    expect((await runSchedule()).status).toBe(503);
  });
  it("keeps the queue closed to everyone who is signed in", async () => {
    await h.pg.exec(`SET ROLE authenticated`);
    try {
      await expect(q(`SELECT * FROM admin_mail_queue`)).rejects.toThrow(/permission denied/);
      await expect(q(`SELECT hungry_claim_admin_mail()`)).rejects.toThrow(/permission denied/);
    } finally { await h.pg.exec(`RESET ROLE`); }
  });
  it("can be run twice", async () => {
    const { readFileSync } = await import("node:fs");
    await expect(h.pg.exec(readFileSync("drizzle/migrations/0051_every_message_reaches_the_admin_inbox.sql", "utf8"))).resolves.toBeDefined();
  });
});

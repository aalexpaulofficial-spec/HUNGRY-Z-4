// Canteen staff accounts, staff login and order hand-over. The rules live in the database (migration 0045);
// these functions check who is asking, make the codes and send the emails.
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { STAFF_CODE, STAFF_ID, STAFF_LOGIN, sameCounter, staffCodeProblem, type StaffAccess, type StaffEvent, type StaffOrder } from "@/lib/canteen-staff";
import { MORE_TIME_MINUTES, UNDO_TOO_LATE, canAskMoreTime } from "@/lib/order-rules";
import { generateOwnerLoginCode, generateOwnerLoginId, hashOwnerLoginCode, ownerLoginRateLimitKey, verifyOwnerLoginCode } from "@/lib/owner-credentials";

type Failure = { message: string } | null;
type Row = Record<string, unknown>;
type Query = PromiseLike<{ data: Row[] | null; error: Failure }> & { eq: (column: string, value: string) => Query; maybeSingle: () => Promise<{ data: Row | null; error: Failure }> };
/** The staff tables and functions are newer than the generated database types. */
type StaffDb = { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: Failure }>; from: (table: string) => { select: (columns: string) => Query } };

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
const staffDb = async () => (await admin()) as unknown as StaffDb;

const PROBLEMS: Record<string, string> = {
  not_canteen_owner: "Only the owner of an approved canteen can manage staff.",
  not_your_staff: "This staff account could not be found.",
  email_taken: "Another staff member already uses this email address.",
  too_many_staff: "You can have up to 50 staff accounts. Revoke one you no longer need.",
  daily_limit: "Too many staff emails were sent today. Try again tomorrow.",
  revoked: "This account's access was revoked. Create a new account instead.",
  not_active: "Your staff access has ended. Log in again or ask your canteen owner.",
  not_your_counter: "This order belongs to another counter.",
  already_collected: "This order was already collected.",
  order_closed: "This order can't be collected any more.",
  wrong_code: "That pickup code doesn't match this order. Ask the customer to show it again.",
  more_time_used: "More time can't be added to this order now. Tap Ready when the food is ready.",
  undo_too_late: UNDO_TOO_LATE,
  event_closed: "This event is no longer open.",
  token_unknown: "No token of this event has this number.",
  token_served: "Already served. Do not serve it again.",
  token_cancelled: "This token was cancelled.",
  payment_needed: "This payment is not confirmed yet.",
  not_ready: "Tap Ready first.",
  payments_not_allowed: "Your canteen owner has not allowed you to confirm payments.",
  locked: "Too many wrong codes. Wait 15 minutes, or ask your canteen owner to hand this order over.",
};
const problemOf = (error: Failure) => /STAFF:([a-z_]+)/.exec(error?.message ?? "")?.[1] ?? "";
function check(error: Failure, fallback: string) {
  if (!error) return;
  const known = PROBLEMS[problemOf(error)];
  if (!known) console.error("[staff]", error.message);
  throw new Error(known ?? fallback);
}
const sessionId = (claims: unknown) => String((claims as { session_id?: string } | undefined)?.session_id ?? "");

const details = {
  name: z.string().trim().min(2, "Enter the staff member's name.").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  counter: z.string().trim().min(1, "Choose a counter.").max(30),
};

async function sendStaffEmail(kind: "welcome" | "reset", to: { name: string; email: string; counter: string; staffCode: string }, code: string, ownerId: string, staffId: string) {
  const db = await admin();
  const [{ sendEmail }, { staffAccountEmail }, { data: canteen }] = await Promise.all([
    import("@/lib/mailer.server"), import("@/lib/email-templates"),
    db.from("canteens").select("name").eq("owner_user_id", ownerId).maybeSingle(),
  ]);
  const result = await sendEmail(kind === "welcome" ? "staff_welcome" : "staff_code_reset", to.email,
    staffAccountEmail(kind, { staffName: to.name, canteenName: canteen?.name ?? "your canteen", counter: to.counter, staffId: to.staffCode, code }), staffId);
  return result.sent;
}

/* ---------------- Canteen owners ---------------- */
/** Creates the account and emails the worker. The temporary code is returned once to the owner and stored only as a hash. */
export const createStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object(details).parse(input))
  .handler(async ({ data, context }) => {
    const db = await staffDb();
    const code = generateOwnerLoginCode();
    const hashed = await hashOwnerLoginCode(code);
    for (let attempt = 0; attempt < 10; attempt++) {
      const staffCode = generateOwnerLoginId();
      if (staffCode === code) continue;
      const { data: id, error } = await db.rpc("hungry_create_staff", { p_owner: context.userId, p_name: data.name, p_email: data.email, p_counter: data.counter, p_staff_code: staffCode, p_salt: hashed.salt, p_hash: hashed.hash });
      if (problemOf(error) === "code_taken") continue;
      check(error, "Could not create the staff account. Please try again.");
      const emailSent = await sendStaffEmail("welcome", { ...data, staffCode }, code, context.userId, String(id));
      return { staffCode, code, emailSent };
    }
    throw new Error("Could not create the staff account. Please try again.");
  });

export const updateStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), ...details }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await (await staffDb()).rpc("hungry_update_staff", { p_owner: context.userId, p_staff: data.id, p_name: data.name, p_email: data.email, p_counter: data.counter });
    check(error, "Could not save the changes. Please try again.");
    return { ok: true };
  });

export const setStaffStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), status: z.enum(["active", "inactive", "revoked"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await (await staffDb()).rpc("hungry_set_staff_status", { p_owner: context.userId, p_staff: data.id, p_status: data.status });
    check(error, "Could not change this account. Please try again.");
    return { ok: true };
  });

/** The owner chooses which staff may confirm Pay at Counter payments. */
export const setStaffPayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), allowed: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await (await staffDb()).rpc("hungry_set_staff_payments", { p_owner: context.userId, p_staff: data.id, p_allowed: data.allowed });
    check(error, "Could not change this account. Please try again.");
    return { ok: true };
  });

export const resetStaffCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await staffDb();
    const code = generateOwnerLoginCode();
    const hashed = await hashOwnerLoginCode(code);
    // The database checks that this worker belongs to the signed-in owner before anything is changed or sent.
    const { error } = await db.rpc("hungry_reset_staff_code", { p_owner: context.userId, p_staff: data.id, p_salt: hashed.salt, p_hash: hashed.hash });
    check(error, "Could not reset the password code. Please try again.");
    const { data: staff } = await db.from("canteen_staff").select("full_name,email,counter,staff_code").eq("id", data.id).maybeSingle();
    const to = { name: String(staff?.["full_name"] ?? ""), email: String(staff?.["email"] ?? ""), counter: String(staff?.["counter"] ?? ""), staffCode: String(staff?.["staff_code"] ?? "") };
    const emailSent = to.email ? await sendStaffEmail("reset", to, code, context.userId, data.id) : false;
    return { staffCode: to.staffCode, code, emailSent };
  });

/* ---------------- Staff login ---------------- */
export const loginCanteenStaff = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({
    staffCode: z.string().trim().toUpperCase().regex(STAFF_ID),
    code: z.string().trim().toUpperCase().regex(STAFF_CODE),
  }).parse(input))
  .handler(async ({ data }) => {
    const unavailable = "Staff login is temporarily unavailable. Please try again later.";
    const invalid = "Staff ID or Password Code is wrong, or this account is not active. Ask your canteen owner for help.";
    const db = await staffDb();
    const headers = getRequest().headers;
    const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
    const [ipKey, staffKey] = await Promise.all([ownerLoginRateLimitKey(`staff-ip:${ip}`), ownerLoginRateLimitKey(`staff:${data.staffCode}`)]);
    const { data: allowed, error: limitError } = await db.rpc("hungry_allow_staff_login", { p_ip_key: ipKey, p_staff_key: staffKey });
    if (limitError) throw new Error(unavailable);
    if (!allowed) throw new Error("Too many login attempts. Wait 15 minutes and try again.");

    const { data: staff, error } = await db.from("canteen_staff").select("id,status,must_change_code,auth_user_id").eq("staff_code", data.staffCode).maybeSingle();
    if (error) throw new Error(unavailable);
    const { data: saved, error: savedError } = staff ? await db.from("canteen_staff_credentials").select("code_salt,code_hash,set_at").eq("staff_id", String(staff["id"])).maybeSingle() : { data: null, error: null };
    if (savedError) throw new Error(unavailable);
    // An unknown ID takes as long as a wrong code, so IDs cannot be guessed from the waiting time.
    const right = await verifyOwnerLoginCode(data.code, String(saved?.["code_salt"] ?? "0".repeat(32)), String(saved?.["code_hash"] ?? "0".repeat(64)));
    if (!staff || !saved || !right || staff["status"] !== "active") throw new Error(invalid);
    if (staff["must_change_code"] && Date.now() - Date.parse(String(saved["set_at"])) > 7 * 86_400_000) throw new Error("This temporary Password Code is older than 7 days. Ask your canteen owner to reset it.");

    const auth = (await admin()).auth.admin;
    const email = `canteen-staff-${String(staff["id"])}@staff.hungry.invalid`;
    // "Already registered" is fine: the link below then belongs to that same account.
    if (!staff["auth_user_id"]) await auth.createUser({ email, email_confirm: true, app_metadata: { hungry_login: STAFF_LOGIN } });
    const { data: link, error: linkError } = await auth.generateLink({ type: "magiclink", email });
    const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_ANON_KEY"];
    if (linkError || !link.properties?.hashed_token || !url || !key) throw new Error(unavailable);
    const { createClient } = await import("@supabase/supabase-js");
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data: signedIn, error: sessionError } = await client.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: link.properties.verification_type });
    if (sessionError || !signedIn.session) throw new Error(unavailable);
    const { access_token: accessToken, refresh_token: refreshToken, user } = signedIn.session;
    const claims = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as unknown;
    const { error: startError } = await db.rpc("hungry_start_staff_session", { p_staff: staff["id"], p_user: user.id, p_session: sessionId(claims), p_staff_key: staffKey });
    if (problemOf(startError) === "not_active") throw new Error(invalid);
    if (startError) throw new Error(unavailable);
    return { accessToken, refreshToken };
  });

/** The signed-in worker, or null when their access has ended. */
export const getStaffAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StaffAccess | null> => {
    const { data, error } = await (await staffDb()).rpc("hz_working_staff", { p_user: context.userId, p_session: sessionId(context.claims) });
    if (error) throw new Error("Could not check your staff access. Please try again.");
    const staff = (data as Row[] | null)?.[0];
    if (!staff) return null;
    const db = await admin();
    const { data: canteen, error: canteenError } = await db.from("canteens").select("name,university_name").eq("id", String(staff["canteen_id"])).maybeSingle();
    if (canteenError || !canteen) throw new Error("Could not check your staff access. Please try again.");
    return {
      status: staff["must_change_code"] ? "change_code" : "ok", staffId: String(staff["id"]), userId: context.userId, staffCode: String(staff["staff_code"]), name: String(staff["full_name"]),
      counter: String(staff["counter"]), canteenId: String(staff["canteen_id"]), canteenName: canteen.name, universityName: canteen.university_name, takesPayments: staff["can_take_payments"] === true,
    };
  });

export const changeStaffCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ current: z.string().trim().toUpperCase().regex(STAFF_CODE), next: z.string().trim().toUpperCase() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await staffDb();
    const session = sessionId(context.claims);
    const { data: rows, error } = await db.rpc("hz_working_staff", { p_user: context.userId, p_session: session });
    const staff = (rows as Row[] | null)?.[0];
    if (error || !staff) throw new Error(PROBLEMS["not_active"]);
    const problem = staffCodeProblem(data.next, String(staff["staff_code"]));
    if (problem) throw new Error(problem);
    if (data.next === data.current) throw new Error("Choose a code that is different from the current one.");
    const key = await ownerLoginRateLimitKey(`staff-change:${String(staff["id"])}`);
    const { data: allowed } = await db.rpc("hungry_allow_staff_login", { p_ip_key: key, p_staff_key: key });
    if (!allowed) throw new Error("Too many attempts. Wait 15 minutes and try again.");
    const { data: saved } = await db.from("canteen_staff_credentials").select("code_salt,code_hash").eq("staff_id", String(staff["id"])).maybeSingle();
    if (!saved || !(await verifyOwnerLoginCode(data.current, String(saved["code_salt"]), String(saved["code_hash"])))) throw new Error("Your current Password Code is wrong.");
    const hashed = await hashOwnerLoginCode(data.next);
    const { error: saveError } = await db.rpc("hungry_change_staff_code", { p_user: context.userId, p_session: session, p_salt: hashed.salt, p_hash: hashed.hash });
    check(saveError, "Could not save your new Password Code. Please try again.");
    return { ok: true };
  });

export const endStaffSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { error } = await (await staffDb()).rpc("hungry_end_staff_session", { p_user: context.userId, p_session: sessionId(context.claims) });
    return { ok: !error };
  });

/* ---------------- Orders of the worker's counter ---------------- */
/** Never the pickup code: the customer shows it, and the server compares it. */
const STAFF_ORDER_COLUMNS = "id,order_number,customer_name,lines,total,payment_due_at,counter,status,created_at,order_type,payment_method,payment_status,ready_at,preparing_started_at,prep_minutes,prep_delay_minutes,late_since,wait_until,bill_print_confirmed_at,completion_workflow,food_received_confirmed_at";
/**
 * The open paid orders of the signed-in worker's own canteen and counter, those of the last 24 hours, and for staff who may take
 * payments also the counter orders that wait for one. Browsers can't read these from the database. `elsewhere` names other counters with paid orders waiting right now, without any order
 * details, so a worker at the wrong counter sees why their list is empty.
 */
export const getStaffOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ orders: StaffOrder[]; elsewhere: { counter: string; count: number }[] } | null> => {
    const { data, error } = await (await staffDb()).rpc("hz_working_staff", { p_user: context.userId, p_session: sessionId(context.claims) });
    if (error) throw new Error("Orders could not be loaded.");
    const staff = (data as Row[] | null)?.[0];
    if (!staff || staff["must_change_code"]) return null;
    const db = await admin();
    const since = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const orderRows = () => db.from("orders").select(STAFF_ORDER_COLUMNS)
      .eq("canteen_id", String(staff["canteen_id"]))
      .or(`and(status.neq.pending_payment,payment_status.in.(paid,refund_pending,refunded))${staff["can_take_payments"] === true ? ",and(status.eq.pending_payment,payment_method.eq.counter)" : ""}`)
      .order("created_at", { ascending: false });
    // Open orders are asked for separately, so finished ones can never push a waiting order off the list.
    const [open, finished] = await Promise.all([
      orderRows().in("status", ["pending_payment", "placed", "preparing", "ready"]).gt("created_at", since(7)).limit(1000),
      orderRows().in("status", ["collected", "cancelled", "uncollected"]).gt("created_at", since(1)).limit(500),
    ]);
    const ordersError = open.error ?? finished.error;
    if (ordersError) { console.error("[staff] orders not loaded:", ordersError.message); throw new Error("Orders could not be loaded."); }
    const all = open.data as unknown as StaffOrder[], counter = String(staff["counter"]);
    const own = (order: StaffOrder) => sameCounter(order.counter, counter);
    const orders = [...all.filter(own), ...(finished.data as unknown as StaffOrder[]).filter(own).slice(0, 200)].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const elsewhere: { counter: string; count: number }[] = [];
    for (const order of all) {
      const waiting = ["placed", "preparing", "ready"].includes(order.status) && order.payment_status === "paid" && !order.food_received_confirmed_at && Date.parse(order.created_at) > Date.now() - 12 * 3_600_000;
      if (!waiting || sameCounter(order.counter, counter)) continue;
      const known = elsewhere.find((row) => sameCounter(row.counter, order.counter));
      if (known) known.count += 1; else elsewhere.push({ counter: order.counter || "Counter 1", count: 1 });
    }
    // Support can see in the server log why a list is empty. No customer or staff details.
    if (elsewhere.length && !orders.some((order) => ["placed", "preparing", "ready"].includes(order.status))) console.info(`[staff] nothing waiting at ${counter}; waiting at ${elsewhere.map((row) => `${row.counter}: ${row.count}`).join(", ")}`);
    return { orders, elsewhere };
  });

/* ---------------- Event tokens ---------------- */
type EventRow = Pick<StaffEvent, "id" | "name" | "event_date" | "event_time" | "venue"> & { food_requirements: Record<string, number> | null; food_confirmation: { quantities?: Record<string, number> } | null };
/** The published events of the worker's own canteen: what to serve and how many tokens. No code, price, budget or names of people. */
export const getStaffEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StaffEvent[] | null> => {
    const { data, error } = await (await staffDb()).rpc("hz_working_staff", { p_user: context.userId, p_session: sessionId(context.claims) });
    if (error) throw new Error("Events could not be loaded.");
    const staff = (data as Row[] | null)?.[0];
    if (!staff || staff["must_change_code"]) return null;
    const db = await admin();
    const { data: rows, error: eventsError } = await db.from("faculty_events").select("id,name,event_date,event_time,venue,food_requirements,food_confirmation")
      .eq("canteen_id", String(staff["canteen_id"])).eq("status", "published").is("archived_at", null).order("event_date").limit(50);
    if (eventsError) { console.error("[staff] events not loaded:", eventsError.message); throw new Error("Events could not be loaded."); }
    const count = async (eventId: string, served: boolean) => {
      const tokens = db.from("faculty_event_tokens").select("id", { count: "exact", head: true }).eq("event_id", eventId);
      const { count: total, error: countError } = await (served ? tokens.eq("status", "collected") : tokens.neq("status", "cancelled"));
      if (countError) throw new Error("Events could not be loaded.");
      return total ?? 0;
    };
    return Promise.all((rows as unknown as EventRow[]).map(async ({ id, name, event_date, event_time, venue, food_requirements, food_confirmation }) => {
      const [given, served] = await Promise.all([count(id, false), count(id, true)]);
      const agreed = Object.keys(food_confirmation?.quantities ?? {});
      return { id, name, event_date, event_time, venue, dishes: agreed.length ? agreed : Object.keys(food_requirements ?? {}), given, served };
    }));
  });

/** The database checks the worker, the canteen and the event, and serves a token only once. */
export const staffCollectEventToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), tokenNumber: z.string().trim().min(1).max(12) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: tokenNumber, error } = await (await staffDb()).rpc("hungry_staff_collect_event_token", { p_user: context.userId, p_session: sessionId(context.claims), p_event: data.eventId, p_token_number: data.tokenNumber });
    check(error, "Could not verify this token. Please try again.");
    // The name helps the worker see that a number was not typed or read wrong. A token handed out by the organizer has no name.
    const db = await staffDb();
    const { data: token } = await db.from("faculty_event_tokens").select("customer_id,distributed").eq("event_id", data.eventId).eq("token_number", String(tokenNumber)).maybeSingle();
    const { data: person } = token && !token.distributed ? await db.from("profiles").select("full_name").eq("id", String(token.customer_id)).maybeSingle() : { data: null };
    return { tokenNumber: String(tokenNumber), name: (person?.full_name as string | undefined) ?? "" };
  });

/* ---------------- Order hand-over ---------------- */
/** The database checks the worker, canteen, counter and pickup code, and collects the order only once. */
export const staffCollectOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid(), pickupCode: z.string().trim().min(1).max(12) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await (await staffDb()).rpc("hungry_staff_hand_over", { p_user: context.userId, p_session: sessionId(context.claims), p_order: data.orderId, p_pickup_code: data.pickupCode });
    check(error, "Could not mark this order as collected. Please try again.");
    if (result !== "collected") throw new Error(PROBLEMS[String(result)] ?? "Could not mark this order as collected. Please try again.");
    // The same customer update an owner's hand-over sends. A mail problem never undoes the hand-over.
    try { await (await import("@/lib/orders.server")).sendOrderStatusUpdate(data.orderId, "collected"); }
    catch (cause) { console.error("[staff] collected update not sent:", cause instanceof Error ? cause.message : cause); }
    return { ok: true };
  });

/** The food is ready. The customer is told once, and only now. */
export const staffMarkReady = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: changed, error } = await (await staffDb()).rpc("hungry_staff_mark_ready", { p_user: context.userId, p_session: sessionId(context.claims), p_order: data.orderId });
    check(error, "Could not mark this order as ready. Please try again.");
    if (changed) {
      try { await (await import("@/lib/orders.server")).sendOrderStatusUpdate(data.orderId, "ready"); }
      catch (cause) { console.error("[staff] ready update not sent:", cause instanceof Error ? cause.message : cause); }
    }
    return { ok: true };
  });

/** The kitchen needs a little longer: 5 more minutes, once for each order of the worker's own counter. The customer is told. */
export const staffMoreTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const failed = "Could not add the delay. Please try again.";
    const staffTables = await staffDb(), db = await admin();
    const { data: rows, error } = await staffTables.rpc("hz_working_staff", { p_user: context.userId, p_session: sessionId(context.claims) });
    if (error) throw new Error(failed);
    const staff = (rows as Row[] | null)?.[0];
    if (!staff || staff["must_change_code"]) throw new Error(PROBLEMS["not_active"]);
    const [{ data: row, error: orderError }, { data: canteen, error: canteenError }] = await Promise.all([
      db.from("orders").select(STAFF_ORDER_COLUMNS).eq("id", data.orderId).eq("canteen_id", String(staff["canteen_id"])).maybeSingle(),
      db.from("canteens").select("owner_user_id").eq("id", String(staff["canteen_id"])).maybeSingle(),
    ]);
    if (orderError || canteenError) throw new Error(failed);
    const order = row as unknown as StaffOrder | null;
    if (!order || !sameCounter(order.counter, String(staff["counter"]))) throw new Error(PROBLEMS["not_your_counter"]);
    if (!canteen?.owner_user_id || !canAskMoreTime(order, Date.now(), Infinity)) throw new Error(PROBLEMS["more_time_used"]);
    // The worker was checked above. The database adds the time under the canteen's owner, and tells the customer.
    const { error: delayError } = await staffTables.rpc("hungry_delay_order", { p_order: data.orderId, p_owner: canteen.owner_user_id, p_minutes: MORE_TIME_MINUTES });
    if (delayError) { console.error("[staff] time not added:", delayError.message); throw new Error(failed); }
    return { ok: true };
  });

/** Ready was tapped by mistake. Only the worker who tapped it, and only for a moment. The customer is told. */
export const staffUndoReady = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await (await staffDb()).rpc("hungry_staff_undo_ready", { p_user: context.userId, p_session: sessionId(context.claims), p_order: data.orderId });
    check(error, "Could not undo this. Please try again.");
    return { ok: true };
  });

/** A worker the owner chose received the money at the counter. The database checks that, and counts the payment only once. */
export const staffConfirmPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { newPickupCode, friendlyOrderError } = await import("@/lib/order-rules");
    const { data: result, error } = await (await staffDb()).rpc("hungry_staff_confirm_payment", { p_user: context.userId, p_session: sessionId(context.claims), p_order: data.orderId, p_pickup_code: newPickupCode() });
    if (error && !problemOf(error)) throw new Error(friendlyOrderError(error.message) ?? "Could not confirm this payment. Please try again.");
    check(error, "Could not confirm this payment. Please try again.");
    if (result === "paid") {
      try { await (await import("@/lib/orders.server")).sendOrderConfirmation(data.orderId); }
      catch (cause) { console.error("[staff] confirmation not sent:", cause instanceof Error ? cause.message : cause); }
    }
    return { alreadyPaid: result === "already_paid" };
  });

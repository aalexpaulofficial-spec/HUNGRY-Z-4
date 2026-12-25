// @vitest-environment node
// Faculty Events from request to completion: who may take part, who is told, and what is recorded.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fullDatabase } from "./full-database";

let db: PGlite, owner = "", organizer = "", colleague = "", student = "", guest = "", elsewhere = "", canteen = "", other = "", seq = 1000000;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
const fails = async (sql: string, args: unknown[] = []) => { try { await db.query(sql, args); return ""; } catch (e) { return (e as Error).message; } };
const user = async (email: string, meta: object) => (await q(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1,$2) RETURNING id`, [email, JSON.stringify(meta)]))[0].id as string;
const person = async (name: string, role: string, at: () => string) => {
  const id = await user(`${name}@x.com`, { role, full_name: name, registration_number: name, accepted_terms: true, terms_version: "2026-11-19-ai-15-order" });
  await q(`UPDATE profiles SET current_canteen_id=$2 WHERE id=$1`, [id, at()]);
  if (role === "faculty") await q(`INSERT INTO faculty_approvals (user_id,status) VALUES ($1,'approved')`, [id]);
  return id;
};
type Event = { id: string; event_code: string };
async function event({ status = "requested", organizer: by = "faculty", capacity = 5, food = { Tea: 5 } as Record<string, number>, code = String(++seq) as string | null } = {}): Promise<Event> {
  return (await q(`INSERT INTO faculty_events (faculty_user_id,canteen_id,name,event_code,token_prefix,event_date,venue,initial_capacity,approved_capacity,food_requirements,food_request_message,organizer,status)
    VALUES ($1,$2,'Tech Day',$3,'T','2027-01-10','Hall',$4,$4,$5,'',$6,$7) RETURNING id,event_code`, [by === "canteen" ? owner : organizer, canteen, code, capacity, JSON.stringify(food), by, status]))[0];
}
/** Request → accept → quotation → faculty approval → publish. */
/** From request to confirmation, as the dashboards do it. */
async function published(food: Record<string, number> = { Tea: 5 }, prices: Record<string, number> = { Tea: 22 }) {
  const e = await event({ code: null, food });
  await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,$3::jsonb,$4::jsonb,'')`, [e.id, owner, JSON.stringify(food), JSON.stringify(prices)]);
  await q(`SELECT hungry_review_faculty_event_quotation($1,$2,true,'')`, [e.id, organizer]);
  return (await row(e)) as Event;
}
const token = (e: Event, who: string, at = canteen) => fails(`SELECT * FROM hungry_issue_faculty_event_token($1,$2,$3,$4)`, [e.id, e.event_code, who, at]);
const told = async (who: string) => (await q(`SELECT title FROM notifications WHERE recipient_user_id=$1 ORDER BY created_at, id`, [who])).map((n) => n.title as string);
const row = async (e: Event) => (await q(`SELECT * FROM faculty_events WHERE id=$1`, [e.id]))[0];
async function as(who: string, sql: string) {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${who}';`);
  try { return await q(sql); } finally { await db.exec(`RESET ROLE; RESET request.jwt.claim.sub;`); }
}

beforeAll(async () => {
  db = await fullDatabase();
  owner = await user("o@x.com", {});
  const otherOwner = await user("p@x.com", {});
  const open = async (code: string, by: string) => (await q(`INSERT INTO canteens (code,name,university_name,campus_location,contact_email,owner_user_id) VALUES ($1,$1,'Uni','A','o@x.com',$2) RETURNING id`, [code, by]))[0].id as string;
  canteen = await open("ABC2345", owner);
  other = await open("ABC2346", otherOwner);
  await q(`INSERT INTO menu_items (canteen_id,name,price) VALUES ($1,'Tea',20)`, [canteen]);
  organizer = await person("Organizer", "faculty", () => canteen);
  colleague = await person("Colleague", "faculty", () => canteen);
  elsewhere = await person("Elsewhere", "faculty", () => other);
  student = await person("Student", "student", () => canteen);
  guest = await person("Guest", "guest", () => canteen);
}, 120_000);
beforeEach(async () => { await db.exec(`DELETE FROM notifications;`); });

describe("Faculty Events", () => {
  it("can be set up twice without harm", async () => {
    const e = await published();
    for (const file of ["0054_faculty_events_two.sql", "0055_events_for_everyone.sql", "0055_events_for_everyone.sql"]) await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations", file), "utf8"));
    expect(await row(e)).toMatchObject({ status: "published", event_code: e.event_code });
  });

  it("can be created by the server, which numbers it", async () => {
    await db.exec(`SET ROLE service_role`);
    try { expect((await event({ organizer: "canteen", status: "published" })).id).toBeTruthy(); } finally { await db.exec(`RESET ROLE`); }
  });

  it("gives a token to students, faculty and guests of that canteen, with its code only", async () => {
    const e = await published();
    for (const who of [elsewhere, owner]) expect(await token(e, who)).toContain("EVENT:not_participant");
    expect(await token(e, student, other)).not.toBe("");
    expect(await token({ ...e, event_code: "0000001" }, student)).not.toBe("");
    for (const who of [colleague, student, guest]) expect(await token(e, who)).toBe("");
    expect(await fails(`SELECT hungry_request_faculty_event_tokens($1,$2,1)`, [e.id, student])).toContain("EVENT:not_participant");
    expect((await q(`SELECT count(*)::int n FROM faculty_event_tokens WHERE event_id=$1`, [e.id]))[0].n).toBe(3);
  });

  it("lets only faculty of the canteen request an event, and only its owner hold one", async () => {
    const create = (who: string, by: string) => fails(`INSERT INTO faculty_events (faculty_user_id,canteen_id,name,token_prefix,event_date,venue,initial_capacity,approved_capacity,food_requirements,food_request_message,organizer,status)
      VALUES ($1,$2,'Try','T','2027-01-10','Hall',5,5,'{"Tea":5}','',$3,'requested')`, [who, canteen, by]);
    for (const who of [student, guest, elsewhere, owner]) expect(await create(who, "faculty")).toContain("EVENT:not_faculty");
    for (const who of [student, organizer]) expect(await create(who, "canteen")).toContain("EVENT:not_canteen_owner");
    expect(await create(organizer, "faculty")).toBe("");
    for (const who of [student, organizer]) await expect(as(who, `INSERT INTO faculty_events (name) VALUES ('Direct')`)).rejects.toThrow(/permission denied/);
  });

  it("never lets someone change their own role to faculty", async () => {
    await as(student, `UPDATE profiles SET role='faculty' WHERE id='${student}'`).catch(() => null);
    expect((await q(`SELECT role FROM profiles WHERE id=$1`, [student]))[0].role).toBe("student");
  });

  it("keeps requests and quotations from students, guests and other faculty until the event is published", async () => {
    const e = await event({ code: null });
    await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,'{"Tea":5}'::jsonb,'{"Tea":22}'::jsonb,'')`, [e.id, owner]);
    for (const who of [student, guest, colleague]) {
      expect(await as(who, `SELECT id FROM faculty_events WHERE id='${e.id}'`)).toEqual([]);
      expect(await told(who)).toEqual([]);
    }
    for (const who of [organizer, owner]) expect(await as(who, `SELECT id FROM faculty_events WHERE id='${e.id}'`)).toHaveLength(1);
  });

  it("tells each person once, at the step that concerns them", async () => {
    await published();
    expect(await told(organizer)).toEqual(["Event quotation ready", "Event confirmed"]);
    expect(await told(colleague)).toEqual(["New faculty event"]);
    expect(await told(owner)).toEqual(["New faculty event request", "Event confirmed"]);
    for (const who of [student, guest]) expect(await told(who)).toEqual(["New event at your canteen"]);
    expect(await told(elsewhere)).toEqual([]);
  });

  it("tells the canteen when faculty ask for changes to the quotation", async () => {
    const e = await event({ code: null });
    await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,'{"Tea":5}'::jsonb,'{"Tea":22}'::jsonb,'')`, [e.id, owner]);
    await q(`SELECT hungry_review_faculty_event_quotation($1,$2,false,'Less')`, [e.id, organizer]);
    expect(await told(owner)).toContain("Event quotation needs changes");
    expect(await told(organizer)).toEqual(["Event quotation ready", "Quotation change requested"]);
    await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,'{"Tea":5}'::jsonb,'{"Tea":18}'::jsonb,'')`, [e.id, owner]);
    expect(await told(organizer)).toContain("Revised quotation ready");
    expect(await row(e)).toMatchObject({ status: "quotation_received", estimated_budget: 90, event_code: null });
  });

  it("shows an event made by the canteen to everyone at the canteen, and to nobody else", async () => {
    const e = await event({ organizer: "canteen", status: "published" });
    for (const who of [organizer, colleague]) expect(await told(who)).toEqual(["New faculty event"]);
    for (const who of [student, guest]) expect(await told(who)).toEqual(["New event at your canteen"]);
    for (const who of [owner, elsewhere]) expect(await told(who)).toEqual([]);
    expect(await token(e, organizer)).toBe("");
  });

  it("keeps food and prices agreed by hand when more places are approved, and updates the budget", async () => {
    const e = await published({ "Special Biryani": 5 }, { "Special Biryani": 250 });
    const [{ id }] = await q(`INSERT INTO faculty_event_capacity_requests (event_id,faculty_user_id,additional_tokens,proposed_capacity) VALUES ($1,$2,5,10) RETURNING id`, [e.id, organizer]);
    expect(await told(owner)).toContain("More event places requested");
    expect(await fails(`SELECT hungry_resolve_faculty_event_capacity_request($1,$2,true,'{"Unknown":1}'::jsonb,'{"Unknown":1}'::jsonb,'')`, [id, owner])).toContain("invalid_food_prices");
    await q(`SELECT hungry_resolve_faculty_event_capacity_request($1,$2,true,'{"Special Biryani":10}'::jsonb,'{"Special Biryani":240}'::jsonb,'')`, [id, owner]);
    const saved = await row(e);
    expect([saved.approved_capacity, saved.estimated_budget, saved.food_confirmation]).toEqual([10, 2400, { quantities: { "Special Biryani": 10 }, prices: { "Special Biryani": 240 } }]);
  });

  it("keeps the agreed quotation when places are approved without touching the food", async () => {
    const e = await published();
    const [{ id }] = await q(`INSERT INTO faculty_event_capacity_requests (event_id,faculty_user_id,additional_tokens,proposed_capacity) VALUES ($1,$2,3,8) RETURNING id`, [e.id, organizer]);
    await q(`SELECT hungry_resolve_faculty_event_capacity_request($1,$2,true)`, [id, owner]);
    const saved = await row(e);
    expect([saved.approved_capacity, saved.estimated_budget, saved.food_confirmation.quantities]).toEqual([8, 110, { Tea: 5 }]);
  });

  it("is completed by its canteen only, after which nothing more is issued or served", async () => {
    const e = await published();
    await token(e, colleague);
    const [{ id }] = await q(`SELECT id FROM faculty_event_tokens WHERE event_id=$1`, [e.id]);
    for (const who of [organizer, student]) expect(await fails(`SELECT hungry_complete_faculty_event($1,$2)`, [e.id, who])).toContain("EVENT:not_canteen_owner");
    for (let twice = 0; twice < 2; twice++) await q(`SELECT hungry_complete_faculty_event($1,$2)`, [e.id, owner]);
    expect(await row(e)).toMatchObject({ status: "closed", completed_at: expect.any(Date) });
    expect((await told(organizer)).filter((t) => t === "Event completed")).toHaveLength(1);
    expect(await token(e, organizer)).toContain("EVENT:invalid_or_closed");
    expect(await fails(`SELECT hungry_collect_faculty_event_token($1,$2)`, [id, owner])).toContain("EVENT:token_not_issued");
  });

  it("serves a token once", async () => {
    const e = await published();
    await token(e, colleague);
    const [{ id }] = await q(`SELECT id FROM faculty_event_tokens WHERE event_id=$1`, [e.id]);
    expect(await fails(`SELECT hungry_collect_faculty_event_token($1,$2)`, [id, owner])).toBe("");
    expect(await fails(`SELECT hungry_collect_faculty_event_token($1,$2)`, [id, owner])).toContain("EVENT:token_not_issued");
  });

  it("tells token holders and the canteen when an event is deleted", async () => {
    const e = await published();
    await token(e, colleague);
    await db.exec(`DELETE FROM notifications`);
    await q(`UPDATE faculty_events SET archived_at=now() WHERE id=$1`, [e.id]);
    expect([await told(colleague), await told(owner), await told(organizer), await told(student)]).toEqual([["Event cancelled"], ["Faculty event cancelled"], ["Event cancelled"], []]);
  });

  it("signals changes to everyone at the canteen without showing events or codes", async () => {
    await published();
    for (const who of [colleague, student, guest]) expect(await as(who, `SELECT * FROM faculty_event_signals`)).toHaveLength(1);
    for (const who of [elsewhere]) expect(await as(who, `SELECT * FROM faculty_event_signals`)).toHaveLength(0);
    for (const who of [colleague, student, guest]) expect(await as(who, `SELECT id FROM faculty_events`)).toHaveLength(0);
  });

  it("makes a unique 7-digit code only when the event is confirmed, and keeps a code chosen earlier", async () => {
    const waiting = await event({ code: null });
    expect(waiting.event_code).toBeNull();
    const codes = [(await published()).event_code, (await published()).event_code, (await event({ code: null, organizer: "canteen", status: "published" })).event_code];
    for (const code of codes) expect(code).toMatch(/^[1-9][0-9]{6}$/);
    expect(new Set(codes).size).toBe(3);
    const older = await event({ code: "0000000" });
    await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,'{"Tea":5}'::jsonb,'{"Tea":22}'::jsonb,'')`, [older.id, owner]);
    await q(`SELECT hungry_review_faculty_event_quotation($1,$2,true,'')`, [older.id, organizer]);
    expect((await row(older)).event_code).toBe("0000000");
  });

  it("still finishes events that were accepted or approved before this version", async () => {
    const accepted = await event({ status: "accepted" });
    await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,'{"Tea":5}'::jsonb,'{"Tea":22}'::jsonb,'')`, [accepted.id, owner]);
    expect((await q(`SELECT hungry_review_faculty_event_quotation($1,$2,true,'') s`, [accepted.id, organizer]))[0].s).toBe("published");
    const approved = await event({ status: "approved" });
    await q(`UPDATE faculty_events SET food_confirmation='{"quantities":{"Tea":5},"prices":{"Tea":22}}' WHERE id=$1`, [approved.id]);
    await q(`SELECT hungry_publish_faculty_event($1,$2,'{"Tea":5}'::jsonb,'{"Tea":22}'::jsonb,'')`, [approved.id, owner]);
    expect((await row(approved)).status).toBe("published");
  });

  it("lets only the canteen quote or decline, and only the organizer confirm", async () => {
    const e = await event({ code: null });
    const quote = (who: string) => fails(`SELECT hungry_submit_faculty_event_quotation($1,$2,'{"Tea":5}'::jsonb,'{"Tea":22}'::jsonb,'')`, [e.id, who]);
    expect(await quote(organizer)).toContain("EVENT:not_canteen_owner");
    expect(await quote(owner)).toBe("");
    expect(await quote(owner)).toContain("EVENT:quotation_not_allowed");
    expect(await fails(`SELECT hungry_review_faculty_event_request($1,$2,false,'')`, [e.id, owner])).toContain("EVENT:request_not_pending");
    for (const who of [owner, colleague, student]) expect(await fails(`SELECT hungry_review_faculty_event_quotation($1,$2,true,'')`, [e.id, who])).toContain("EVENT:not_faculty_owner");
    await q(`SELECT hungry_review_faculty_event_quotation($1,$2,false,'')`, [e.id, organizer]);
    expect(await fails(`SELECT hungry_review_faculty_event_request($1,$2,false,'Closed that day')`, [e.id, owner])).toBe("");
    expect(await row(e)).toMatchObject({ status: "rejected", canteen_note: "Closed that day" });
    expect(await told(organizer)).toContain("Event request declined");
  });

  it("lets the organizer hand out tokens within the approved places, and cancel unused ones", async () => {
    const e = await published();
    const give = (who: string, count: number) => fails(`SELECT hungry_distribute_faculty_event_tokens($1,$2,$3)`, [e.id, who, count]);
    for (const who of [colleague, owner, student]) expect(await give(who, 1)).toContain("EVENT:not_organizer");
    expect(await give(organizer, 0)).toContain("EVENT:invalid_token_count");
    expect(await give(organizer, 3)).toBe("");
    // The organizer still has a place of their own, and so does a colleague.
    for (const who of [organizer, colleague]) expect(await token(e, who)).toBe("");
    expect(await give(organizer, 1)).toContain("EVENT:full");
    const tokens = await q(`SELECT id,token_number,distributed,customer_id FROM faculty_event_tokens WHERE event_id=$1 ORDER BY sequence_number`, [e.id]);
    expect(tokens.map((t) => [t.token_number, t.distributed])).toEqual([["0001", true], ["0002", true], ["0003", true], ["0004", false], ["0005", false]]);
    const cancel = (id: string, who: string) => fails(`SELECT hungry_cancel_faculty_event_token($1,$2)`, [id, who]);
    await q(`SELECT hungry_collect_faculty_event_token($1,$2)`, [tokens[0].id, owner]);
    expect(await cancel(tokens[0].id, organizer)).toContain("EVENT:token_not_issued");
    expect(await cancel(tokens[4].id, organizer)).toContain("EVENT:token_not_issued");
    expect(await cancel(tokens[1].id, colleague)).toContain("EVENT:not_organizer");
    expect(await cancel(tokens[1].id, organizer)).toBe("");
    expect(await fails(`SELECT hungry_collect_faculty_event_token($1,$2)`, [tokens[1].id, owner])).toContain("EVENT:token_not_issued");
    expect(await give(organizer, 1)).toBe("");
    expect((await q(`SELECT token_number FROM faculty_event_tokens WHERE event_id=$1 ORDER BY sequence_number DESC LIMIT 1`, [e.id]))[0].token_number).toBe("0006");
    expect((await q(`SELECT actor_id FROM faculty_event_audit WHERE event_id=$1 AND action='token_cancelled'`, [e.id]))[0].actor_id).toBe(organizer);
  });

  it("tells the canteen about changed details, and token holders about a new date or place", async () => {
    const e = await event({ code: null });
    await db.exec(`DELETE FROM notifications`);
    await q(`UPDATE faculty_events SET venue='Library', updated_at=now() WHERE id=$1`, [e.id]);
    await q(`UPDATE faculty_events SET updated_at=now() WHERE id=$1`, [e.id]);
    expect(await told(owner)).toEqual(["Event details changed"]);
    const own = await event({ organizer: "canteen", status: "published" });
    await token(own, colleague);
    await db.exec(`DELETE FROM notifications`);
    await q(`UPDATE faculty_events SET event_date='2027-02-01', event_time='16:30', updated_at=now() WHERE id=$1`, [own.id]);
    expect((await q(`SELECT body FROM notifications WHERE recipient_user_id=$1`, [colleague]))[0].body).toBe("Tech Day is now on 1 Feb 2027, 4:30 PM at Hall.");
    expect(await told(organizer)).toEqual([]);
  });

  it("keeps the new functions away from the browser", async () => {
    const open = await q(`SELECT proname FROM pg_proc WHERE proname IN ('hungry_distribute_faculty_event_tokens','hungry_cancel_faculty_event_token','hungry_submit_faculty_event_quotation','hungry_review_faculty_event_quotation','hungry_review_faculty_event_request','hungry_issue_faculty_event_token') AND (has_function_privilege('authenticated', oid, 'execute') OR has_function_privilege('anon', oid, 'execute'))`);
    expect(open).toEqual([]);
  });
});

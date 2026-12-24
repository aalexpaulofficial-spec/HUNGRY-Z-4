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
  return id;
};
type Event = { id: string; event_code: string };
async function event({ status = "requested", organizer: by = "faculty", capacity = 5, food = { Tea: 5 } as Record<string, number> } = {}): Promise<Event> {
  seq += 1;
  return (await q(`INSERT INTO faculty_events (faculty_user_id,canteen_id,name,event_code,token_prefix,event_date,venue,initial_capacity,approved_capacity,food_requirements,food_request_message,organizer,status)
    VALUES ($1,$2,'Tech Day',$3,'T','2027-01-10','Hall',$4,$4,$5,'',$6,$7) RETURNING id,event_code`, [by === "canteen" ? owner : organizer, canteen, String(seq), capacity, JSON.stringify(food), by, status]))[0];
}
/** Request → accept → quotation → faculty approval → publish. */
async function published(food: Record<string, number> = { Tea: 5 }, prices: Record<string, number> = { Tea: 22 }) {
  const e = await event({ food });
  await q(`SELECT hungry_review_faculty_event_request($1,$2,true,'')`, [e.id, owner]);
  await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,$3::jsonb,$4::jsonb,'')`, [e.id, owner, JSON.stringify(food), JSON.stringify(prices)]);
  await q(`SELECT hungry_review_faculty_event_quotation($1,$2,true,'')`, [e.id, organizer]);
  await q(`SELECT hungry_publish_faculty_event($1,$2,$3::jsonb,$4::jsonb,'')`, [e.id, owner, JSON.stringify(food), JSON.stringify(prices)]);
  return e;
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
    await db.exec(readFileSync(path.resolve(__dirname, "../../drizzle/migrations/0048_faculty_events_for_faculty_only.sql"), "utf8"));
    expect((await row(e)).status).toBe("published");
  });

  it("can be created by the server, which numbers it", async () => {
    await db.exec(`SET ROLE service_role`);
    try { expect((await event({ organizer: "canteen", status: "published" })).id).toBeTruthy(); } finally { await db.exec(`RESET ROLE`); }
  });

  it("gives tokens to faculty of that canteen only", async () => {
    const e = await published();
    for (const who of [student, guest, elsewhere]) expect(await token(e, who)).toContain("EVENT:not_participant");
    expect(await token(e, student, other)).not.toBe("");
    expect(await token(e, colleague)).toBe("");
    expect(await fails(`SELECT hungry_request_faculty_event_tokens($1,$2,1)`, [e.id, student])).toContain("EVENT:not_participant");
    expect((await q(`SELECT count(*)::int n FROM faculty_event_tokens WHERE event_id=$1`, [e.id]))[0].n).toBe(1);
  });

  it("tells each person once, at the step that concerns them", async () => {
    await published();
    expect(await told(organizer)).toEqual(["Event request accepted", "Event quotation ready", "Faculty event published"]);
    expect(await told(colleague)).toEqual(["New faculty event"]);
    expect(await told(owner)).toEqual(["New faculty event request", "Event quotation approved"]);
    for (const who of [student, guest, elsewhere]) expect(await told(who)).toEqual([]);
  });

  it("tells the canteen when faculty ask for changes to the quotation", async () => {
    const e = await event();
    await q(`SELECT hungry_review_faculty_event_request($1,$2,true,'')`, [e.id, owner]);
    await q(`SELECT hungry_submit_faculty_event_quotation($1,$2,'{"Tea":5}'::jsonb,'{"Tea":22}'::jsonb,'')`, [e.id, owner]);
    await q(`SELECT hungry_review_faculty_event_quotation($1,$2,false,'Less')`, [e.id, organizer]);
    expect(await told(owner)).toContain("Event quotation needs changes");
    expect(await told(organizer)).not.toContain("Event quotation needs changes");
  });

  it("shows an event made by the canteen to every faculty member, and to nobody else", async () => {
    const e = await event({ organizer: "canteen", status: "published" });
    for (const who of [organizer, colleague]) expect(await told(who)).toEqual(["New faculty event"]);
    for (const who of [owner, student, guest, elsewhere]) expect(await told(who)).toEqual([]);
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
    expect([await told(colleague), await told(owner), await told(organizer), await told(student)]).toEqual([["Event cancelled"], ["Faculty event cancelled"], [], []]);
  });

  it("signals changes to faculty of the canteen without showing events or codes", async () => {
    await published();
    expect(await as(colleague, `SELECT * FROM faculty_event_signals`)).toHaveLength(1);
    for (const who of [student, guest, elsewhere]) expect(await as(who, `SELECT * FROM faculty_event_signals`)).toHaveLength(0);
    for (const who of [colleague, student, guest]) expect(await as(who, `SELECT id FROM faculty_events`)).toHaveLength(0);
  });
});

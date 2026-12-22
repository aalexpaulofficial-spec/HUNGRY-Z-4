// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs the two new migrations on a real in-memory Postgres with the tables they build on.
const admin = "00000000-0000-4000-8000-000000000001";
const owner = "00000000-0000-4000-8000-000000000002";
const student = "00000000-0000-4000-8000-000000000003";
const other = "00000000-0000-4000-8000-000000000004";
const db = new PGlite();
const migration = (name: string) => readFileSync(path.resolve(`drizzle/migrations/${name}`), "utf8");
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, params)).rows;
async function as<T>(user: string, run: () => Promise<T>) {
  await db.exec(`SET test.uid = '${user}'; SET ROLE authenticated;`);
  try { return await run(); } finally { await db.exec("RESET ROLE;"); }
}
let canteen = "";
let dish = "";

describe("map location and favourites database", () => {
  beforeAll(async () => {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.uid', true)::uuid $$;
      GRANT USAGE ON SCHEMA auth, public TO authenticated, service_role;
      GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
      INSERT INTO auth.users VALUES ('${admin}'), ('${owner}'), ('${student}'), ('${other}');
      CREATE FUNCTION public.has_role(_user_id uuid, _role text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT _user_id = '${admin}' AND _role = 'admin' $$;
      CREATE TABLE public.canteen_applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), canteen_name text);
      CREATE TABLE public.canteens (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, owner_user_id uuid, is_active boolean DEFAULT true);
      CREATE FUNCTION public.owns_canteen(_canteen uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.canteens WHERE id = _canteen AND owner_user_id = auth.uid()) $$;
      CREATE TABLE public.menu_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), canteen_id uuid);
      INSERT INTO public.canteen_applications (canteen_name) VALUES ('Existing');`);
    canteen = String((await rows("INSERT INTO canteens (name, owner_user_id) VALUES ('South', $1) RETURNING id", [owner]))[0]!["id"]);
    dish = String((await rows("INSERT INTO menu_items (canteen_id) VALUES ($1) RETURNING id", [canteen]))[0]!["id"]);
    for (const name of ["0034_user_favourites.sql", "0035_canteen_map_locations.sql"]) {
      await db.exec(migration(name));
      await db.exec(migration(name)); // Safe to run twice.
    }
  }, 60_000);
  afterAll(() => db.close());

  it("shows a change to customers only after an admin approves it", async () => {
    const request = async (address: string, lat: number) => String((await rows("SELECT hungry_request_canteen_location($1,$2,$3,77.6) id", [owner, address, lat]))[0]!["id"]);
    const first = await request("Block A, College Road, Bengaluru", 12.9);
    expect((await rows("SELECT address, location_approved_at FROM canteens"))[0]).toEqual({ address: null, location_approved_at: null });
    const second = await request("Block B, College Road, Bengaluru", 12.91);
    expect(await rows("SELECT id, status FROM canteen_location_requests ORDER BY latitude")).toEqual([{ id: first, status: "replaced" }, { id: second, status: "pending" }]);

    await expect(rows("SELECT hungry_review_canteen_location($1,$2,true)", [second, owner])).rejects.toThrow("not_admin");
    await expect(rows("SELECT hungry_review_canteen_location($1,$2,true)", [first, admin])).rejects.toThrow("already_reviewed");
    await rows("SELECT hungry_review_canteen_location($1,$2,true)", [second, admin]);
    expect((await rows("SELECT address, latitude, location_approved_by FROM canteens"))[0]).toEqual({ address: "Block B, College Road, Bengaluru", latitude: 12.91, location_approved_by: admin });

    const third = await request("Block C, College Road, Bengaluru", 12.92);
    await rows("SELECT hungry_review_canteen_location($1,$2,false,'Wrong gate')", [third, admin]);
    expect((await rows("SELECT latitude FROM canteens"))[0]).toEqual({ latitude: 12.91 });
  });

  it("keeps requests private and stops clients writing locations directly", async () => {
    expect(await as(owner, () => rows("SELECT id FROM canteen_location_requests"))).toHaveLength(3);
    expect(await as(admin, () => rows("SELECT id FROM canteen_location_requests"))).toHaveLength(3);
    expect(await as(student, () => rows("SELECT id FROM canteen_location_requests"))).toHaveLength(0);
    await expect(as(owner, () => rows("UPDATE canteen_location_requests SET status='approved'"))).rejects.toThrow("permission denied");
    await expect(as(owner, () => rows("SELECT hungry_request_canteen_location($1,'Block D, College Road',1,1)", [owner]))).rejects.toThrow("permission denied");
    await expect(as(admin, () => rows("SELECT hungry_review_canteen_location($1,$2,true)", [dish, admin]))).rejects.toThrow("permission denied");
  });

  it("rejects half-filled or impossible locations", async () => {
    await expect(rows("UPDATE canteens SET latitude = NULL")).rejects.toThrow("canteens_location_valid");
    await expect(rows("INSERT INTO canteen_applications (address, latitude, longitude) VALUES ('Block A, College Road', 95, 10)")).rejects.toThrow("location_valid");
    await rows("INSERT INTO canteen_applications (address, latitude, longitude) VALUES ('Block A, College Road', 12.9, 77.6)");
  });

  it("allows one map service call per second across all servers", async () => {
    const claim = async () => (await rows("SELECT hungry_claim_map_slot('route') ok"))[0]!["ok"];
    expect([await claim(), await claim()]).toEqual([true, false]);
    await rows("UPDATE map_service_slots SET last_at = now() - interval '2 seconds'");
    expect(await claim()).toBe(true);
  });

  it("lets each person manage only their own favourites", async () => {
    const add = "INSERT INTO user_favourites (user_id, menu_item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING";
    await as(student, async () => { await rows(add, [student, dish]); await rows(add, [student, dish]); });
    expect(await as(student, () => rows("SELECT menu_item_id FROM user_favourites"))).toEqual([{ menu_item_id: dish }]);
    expect(await as(other, () => rows("SELECT menu_item_id FROM user_favourites"))).toEqual([]);
    await as(other, () => rows("DELETE FROM user_favourites"));
    await expect(as(other, () => rows(add, [student, dish]))).rejects.toThrow("row-level security");
    expect(await rows("SELECT 1 FROM user_favourites")).toHaveLength(1);
    await as(student, () => rows("DELETE FROM user_favourites WHERE menu_item_id = $1", [dish]));
    expect(await rows("SELECT 1 FROM user_favourites")).toHaveLength(0);
  });
});

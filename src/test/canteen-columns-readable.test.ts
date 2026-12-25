// @vitest-environment node
// Since 0047 a signed-in browser may read only the canteen columns that were allowed by name.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { fullDatabase } from "./full-database";

const file = (name: string) => readFileSync(path.resolve(__dirname, "../..", name), "utf8");

it("lets the owner dashboard read every canteen column it asks for, and still hides the contact email", async () => {
  const db = await fullDatabase();
  const wanted = file("src/routes/canteen.tsx").match(/\.from\("canteens"\)\s*\.select\("([^"]+)"\)/)![1]!.split(",").map((column) => column.trim());
  expect(wanted).toContain("collection_mode");
  const allowed = async (column: string) => (await db.query<{ yes: boolean }>(`SELECT has_column_privilege('authenticated','public.canteens',$1,'SELECT') AS yes`, [column])).rows[0]!.yes;
  const refused = async () => { const out: string[] = []; for (const column of wanted) if (!await allowed(column)) out.push(column); return out; };
  expect(await refused()).toEqual([]);
  expect(await allowed("contact_email")).toBe(false);
  await db.exec("REVOKE SELECT (collection_mode) ON public.canteens FROM authenticated");
  expect(await refused()).toEqual(["collection_mode"]);
  await db.exec(file("drizzle/migrations/0066_owner_reads_collection_mode.sql"));
  expect(await refused()).toEqual([]);
}, 120_000);

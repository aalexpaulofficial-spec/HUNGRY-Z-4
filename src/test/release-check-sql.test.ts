// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { fullDatabase } from "./full-database";

const read = (file: string) => readFileSync(path.resolve(__dirname, "../..", file), "utf8");
type Row = { part: string; result: string; detail: string };

it("the Version 1.0 release check only reads, passes on the current schema and names what is different", async () => {
  const sql = read("database/release-check.sql");
  expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE)\b/);
  const pg = await fullDatabase();
  // Made by 0001, which the test copy leaves out.
  await pg.exec("CREATE TABLE IF NOT EXISTS public.food_scans (id uuid); ALTER TABLE public.food_scans ENABLE ROW LEVEL SECURITY;");
  // 0065 needs a real admin with an authenticator app, so only its function is applied here.
  const login = read("drizzle/migrations/0065_admin_two_step_login.sql");
  await pg.exec(login.slice(login.indexOf("CREATE OR REPLACE FUNCTION"), login.indexOf("COMMIT;")));
  const check = async () => Object.fromEntries((await pg.query<Row>(sql)).rows.map((row) => [row.part, row]));
  const good = await check();
  expect(Object.values(good).filter((row) => row.result !== "READY")).toEqual([]);
  expect(Object.keys(good)).toHaveLength(5);

  await pg.exec("DROP FUNCTION public.hungry_recover_counter_order CASCADE; ALTER TABLE public.canteens DROP COLUMN collection_mode CASCADE; UPDATE cron.job SET active = false WHERE jobname = 'hungry-counter-payments'; GRANT SELECT ON public.canteens TO authenticated;");
  const broken = await check();
  expect(broken["Functions"]!.detail).toContain("hungry_recover_counter_order (missing)");
  expect(broken["Tables"]!.detail).toBe("canteens (1 columns missing)");
  expect(broken["Schedules"]!.detail).toBe("hungry-counter-payments (off)");
  expect(broken["Private canteen email"]!.result).toBe("CHECK");
}, 60_000);

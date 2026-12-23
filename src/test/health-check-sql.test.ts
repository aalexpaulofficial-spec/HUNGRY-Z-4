// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { fullDatabase } from "./full-database";

it("the Supabase health check only reads, and runs on the current schema", async () => {
  const sql = readFileSync(path.resolve(__dirname, "../../database/health-check.sql"), "utf8");
  expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE)\b/);
  const pg = await fullDatabase();
  // Columns the real pg_cron has and the test copy leaves out.
  await pg.exec(`ALTER TABLE cron.job ADD COLUMN IF NOT EXISTS active boolean DEFAULT true; CREATE TABLE IF NOT EXISTS cron.job_run_details (jobid bigint); ALTER TABLE cron.job_run_details ADD COLUMN IF NOT EXISTS jobid bigint, ADD COLUMN IF NOT EXISTS status text, ADD COLUMN IF NOT EXISTS start_time timestamptz, ADD COLUMN IF NOT EXISTS end_time timestamptz;`);
  const rows = (await pg.query<{ check_name: string; result: string; detail: string }>(sql)).rows;
  const result = (name: string) => rows.find((r) => r.check_name.startsWith(name))?.result;
  expect(result("Manual refund update")).toBe("PASS");
  expect(result("Same Razorpay payment")).toBe("PASS");
  expect(result("Real-time orders")).toBe("PASS");
  expect(rows.filter((r) => r.check_name.startsWith("Schedule: ")).length).toBeGreaterThan(3);
}, 60_000);

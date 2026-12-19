// Replays the full HUNGRY Z schema history (database/*.sql then drizzle/migrations/*.sql)
// on a Neon database through the Supabase compatibility layer, to prove it applies cleanly.
// Usage: node --env-file=.env.migration.local scripts/neon/rehearse-schema.mjs <database-name> [lovable|files]
// Refuses to run against "neondb" so the real migration target stays empty.
import { Pool, neonConfig } from "@neondatabase/serverless";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

neonConfig.webSocketConstructor = globalThis.WebSocket;
const target = process.argv[2];
if (!target || target === "neondb") { console.error("Pass a scratch database name (not neondb)."); process.exit(1); }
const url = new URL(process.env.DATABASE_URL);
url.pathname = `/${target}`;
const pool = new Pool({ connectionString: url.toString() });
const strip = (sql) => sql
  .replace(/CREATE EXTENSION IF NOT EXISTS pg_(net|cron)[^;]*;/gi, "-- (extension provided by compatibility layer)");
// Order "lovable" (default) matches how production was built: the core schema, then the
// Lovable migration history (0001 already contains database/002–012), then the two later
// hand-applied files. Order "files" replays every database/*.sql before the migrations.
const order = process.argv[3] ?? "lovable";
const dbFiles = readdirSync("database").filter((f) => f.endsWith(".sql")).sort();
const migrationFiles = readdirSync("drizzle/migrations").filter((f) => f.endsWith(".sql")).sort().map((f) => join("drizzle/migrations", f));
const files = order === "files"
  ? ["scripts/neon/00_supabase_compat.sql", ...dbFiles.map((f) => join("database", f)), ...migrationFiles]
  : ["scripts/neon/00_supabase_compat.sql", join("database", dbFiles[0]), ...migrationFiles, ...dbFiles.filter((f) => /^01[34]_/.test(f)).map((f) => join("database", f))];
const client = await pool.connect();
let ok = 0;
try {
  for (const file of files) {
    try { await client.query(strip(readFileSync(file, "utf8"))); ok++; console.log("ok  ", file); }
    catch (error) { await client.query("ROLLBACK").catch(() => {}); console.log("FAIL", file, "→", error.message); }
  }
  const { rows } = await client.query(`select
    (select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE')::int tables,
    (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')::int functions,
    (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','auth'))::int triggers,
    (select count(*) from pg_policies)::int policies,
    (select string_agg(jobname, ', ') from cron.job) cron_jobs`);
  console.log(`\n${ok}/${files.length} files applied`, rows[0]);
} finally { client.release(); await pool.end(); }

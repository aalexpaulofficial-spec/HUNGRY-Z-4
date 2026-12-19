// Compares row counts and money totals between Supabase (source, read-only) and Neon (target)
// after the data restore. Prints a table; exits 1 if anything differs.
// Needs SUPABASE_DB_URL (your own local env file) and DATABASE_URL (Neon).
//   node --env-file=.env.migration.local scripts/migration/verify-row-counts.mjs
import { Pool, neonConfig } from "@neondatabase/serverless";
import postgres from "postgres";
neonConfig.webSocketConstructor = globalThis.WebSocket;
const checks = [
  ["auth.users", "select count(*)::bigint n from auth.users"],
  ...["profiles","user_roles","canteen_applications","canteens","canteen_owner_credentials","menu_items","orders","payments","payment_events","refunds","coupons","coupon_redemptions","faculty_events","faculty_event_tokens","notifications","push_subscriptions","support_requests","offline_pos_transactions","canteen_templates","email_logs"]
    .map((t) => [t, `select count(*)::bigint n from public.${t}`]),
  ["orders.total (paid)", "select coalesce(sum(total),0)::numeric n from public.orders where payment_status = 'paid'"],
  ["payments.amount_paise", "select coalesce(sum(amount_paise),0)::numeric n from public.payments"],
  ["refunds.amount", "select coalesce(sum(amount),0)::numeric n from public.refunds"],
];
const source = postgres(process.env.SUPABASE_DB_URL, { max: 1, ssl: "require", prepare: false });
const target = new Pool({ connectionString: process.env.DATABASE_URL });
let mismatches = 0;
for (const [label, sql] of checks) {
  const a = await source.unsafe(sql).then((r) => String(r[0].n)).catch((e) => `ERR ${e.code ?? e.message}`);
  const b = await target.query(sql).then((r) => String(r.rows[0].n)).catch((e) => `ERR ${e.code ?? e.message}`);
  const ok = a === b;
  if (!ok) mismatches++;
  console.log(`${ok ? "✓" : "✗"} ${label.padEnd(28)} supabase=${a.padEnd(14)} neon=${b}`);
}
await source.end(); await target.end();
console.log(mismatches ? `\n${mismatches} difference(s) — do NOT switch traffic.` : "\nAll counts and totals match.");
process.exit(mismatches ? 1 : 0);

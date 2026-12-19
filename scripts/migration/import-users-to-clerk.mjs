// One-time import of existing Supabase Auth users into Clerk, keeping every user's UUID and password.
//
// Input: a JSON file exported from Supabase (see docs/infra-migration-report.md → "Export users"):
//   [{ "id": uuid, "email": text, "encrypted_password": bcrypt-hash|null, "email_confirmed_at": ts|null,
//      "raw_user_meta_data": {...}, "providers": ["email","google"] }]
// For each user it creates a Clerk user with external_id = old UUID and the bcrypt password digest,
// so people sign in with the same password; Google users link on their next Google sign-in.
// Canteen-owner service accounts (@owners.hungry.invalid) are skipped: they get Clerk users on the
// next owner login. Idempotent: users already in Clerk (same external_id or email) are skipped.
//
// Dry run (default):  node --env-file=.env.migration.local scripts/migration/import-users-to-clerk.mjs users.json
// Real import:        node --env-file=.env.migration.local scripts/migration/import-users-to-clerk.mjs users.json --apply
import { readFileSync } from "node:fs";

const [file, flag] = process.argv.slice(2);
const apply = flag === "--apply";
if (!file) { console.error("Usage: import-users-to-clerk.mjs <users.json> [--apply]"); process.exit(1); }
const key = process.env.CLERK_SECRET_KEY;
if (!key) { console.error("CLERK_SECRET_KEY missing"); process.exit(1); }
const api = async (method, path, body) => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`https://api.clerk.com/v1${path}`, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); continue; }
    return { status: res.status, json: await res.json().catch(() => null) };
  }
  return { status: 429, json: null };
};

const users = JSON.parse(readFileSync(file, "utf8"));
const summary = { total: users.length, created: 0, skippedExisting: 0, skippedOwner: 0, skippedNoEmail: 0, failed: 0 };
for (const user of users) {
  const email = (user.email ?? "").trim().toLowerCase();
  if (!email) { summary.skippedNoEmail++; continue; }
  if (email.endsWith("@owners.hungry.invalid")) { summary.skippedOwner++; continue; }
  const byExternal = await api("GET", `/users?external_id=${encodeURIComponent(user.id)}&limit=1`);
  const byEmail = await api("GET", `/users?email_address=${encodeURIComponent(email)}&limit=1`);
  if (byExternal.json?.length || byEmail.json?.length) { summary.skippedExisting++; continue; }
  const meta = user.raw_user_meta_data ?? {};
  const [firstName, ...rest] = String(meta.full_name ?? "").trim().split(/\s+/);
  const body = {
    external_id: user.id,
    email_address: [email],
    first_name: firstName || undefined,
    last_name: rest.join(" ") || undefined,
    skip_password_checks: true,
    skip_password_requirement: true,
    ...(typeof user.encrypted_password === "string" && user.encrypted_password.startsWith("$2")
      ? { password_digest: user.encrypted_password, password_hasher: "bcrypt" } : {}),
    unsafe_metadata: { role: meta.role ?? "", full_name: meta.full_name ?? "", registration_number: meta.registration_number ?? "" },
    created_at: user.created_at,
  };
  if (!apply) { summary.created++; continue; }
  const res = await api("POST", "/users", body);
  if (res.status === 200) summary.created++;
  else { summary.failed++; console.error("failed", user.id, res.status, res.json?.errors?.[0]?.code); }
}
console.log(apply ? "IMPORT DONE" : "DRY RUN (nothing written). Re-run with --apply to import.", summary);

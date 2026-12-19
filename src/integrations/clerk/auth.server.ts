// Server-only Clerk ↔ HUNGRY Z identity bridge (replacement for Supabase Auth sessions).
//
// Clerk owns sign-in (email + password, Google, email verification, password reset, sessions).
// HUNGRY Z keeps its own user UUID (auth.users.id on Neon) because every profile, order, payment,
// refund and event row is keyed by it. This module maps one Clerk user to exactly one UUID:
//   1. auth.users.clerk_user_id = Clerk user id          (already linked)
//   2. else a migrated Supabase user: Clerk external_id = old UUID (set by the import script)
//   3. else an existing row with the same verified email (Supabase user signing in first time)
//   4. else a new auth.users row; the existing signup trigger creates the profile and role.
// clerk_user_id is UNIQUE and emails are unique case-insensitively, so duplicates cannot be created.
import { createClerkClient, verifyToken } from "@clerk/backend";
import { withService } from "@/integrations/neon/db.server";

type ClerkUserLike = {
  id: string;
  externalId?: string | null;
  primaryEmailAddressId?: string | null;
  emailAddresses: { id: string; emailAddress: string; verification?: { status?: string | null } | null }[];
  firstName?: string | null;
  lastName?: string | null;
  unsafeMetadata?: Record<string, unknown>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function secretKey(): string {
  const key = process.env["CLERK_SECRET_KEY"];
  if (!key) throw new Error("CLERK_SECRET_KEY is not configured on the server.");
  return key;
}

export function clerkConfigured(): boolean {
  return Boolean(process.env["CLERK_SECRET_KEY"]);
}

export function clerkClient() {
  return createClerkClient({ secretKey: secretKey() });
}

/** Verifies the Clerk session token from the Authorization header or __session cookie. */
export async function verifyClerkSession(request: Request): Promise<{ clerkUserId: string; sessionId: string } | null> {
  const header = request.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(header)?.[1];
  const cookie = /(?:^|;\s*)__session=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  const token = bearer ?? (cookie ? decodeURIComponent(cookie) : undefined);
  if (!token) return null;
  const origin = new URL(request.url).origin;
  try {
    const claims = await verifyToken(token, {
      secretKey: secretKey(),
      authorizedParties: [origin, "https://www.hungryz.in", "https://hungryz.in"],
    });
    return claims.sub && claims.sid ? { clerkUserId: claims.sub, sessionId: String(claims.sid) } : null;
  } catch {
    return null;
  }
}

function primaryVerifiedEmail(user: ClerkUserLike): string | null {
  const primary = user.emailAddresses.find((email) => email.id === user.primaryEmailAddressId) ?? user.emailAddresses[0];
  if (!primary || primary.verification?.status !== "verified") return null;
  return primary.emailAddress.trim().toLowerCase();
}

/** Signup metadata the existing database trigger expects (role, name, registration number, consent). */
function signupMetadata(user: ClerkUserLike): Record<string, string> {
  const meta = user.unsafeMetadata ?? {};
  const pick = (key: string) => (typeof meta[key] === "string" ? (meta[key] as string) : "");
  const fullName = pick("full_name") || [user.firstName, user.lastName].filter(Boolean).join(" ");
  return {
    role: pick("role"),
    full_name: fullName,
    registration_number: pick("registration_number"),
    accepted_terms: pick("accepted_terms"),
    terms_version: pick("terms_version"),
  };
}

/**
 * Returns the HUNGRY Z user UUID for a Clerk user, linking or creating exactly one auth.users row.
 * Returns null when the user has no verified email yet (Clerk email verification still pending).
 */
export async function resolveHungryUserId(user: ClerkUserLike): Promise<string | null> {
  const email = primaryVerifiedEmail(user);
  return withService(async (db) => {
    const linked = await db.query<{ id: string }>("select id from auth.users where clerk_user_id = $1 and deleted_at is null", [user.id]);
    if (linked.rows[0]) return linked.rows[0].id;
    if (!email) return null;

    const candidates: string[] = [];
    if (user.externalId && UUID.test(user.externalId)) candidates.push(user.externalId);
    const byEmail = await db.query<{ id: string }>("select id from auth.users where lower(email) = $1 and deleted_at is null and clerk_user_id is null", [email]);
    if (byEmail.rows[0]) candidates.push(byEmail.rows[0].id);
    for (const id of candidates) {
      const claimed = await db.query<{ id: string }>(
        "update auth.users set clerk_user_id = $1, email_confirmed_at = coalesce(email_confirmed_at, now()), last_sign_in_at = now(), updated_at = now() where id = $2 and clerk_user_id is null and deleted_at is null returning id",
        [user.id, id],
      );
      if (claimed.rows[0]) return claimed.rows[0].id;
    }

    // New HUNGRY Z account. The BEFORE/AFTER INSERT triggers on auth.users enforce signup consent
    // and create the profile with the chosen Student / Faculty / Guest role, exactly as before.
    const created = await db.query<{ id: string }>(
      "insert into auth.users (email, email_confirmed_at, last_sign_in_at, raw_user_meta_data, clerk_user_id) values ($1, now(), now(), $2::jsonb, $3) returning id",
      [email, JSON.stringify(signupMetadata(user)), user.id],
    );
    return created.rows[0]!.id;
  });
}

/** Convenience for server functions: verified request → HUNGRY Z user UUID (or null if signed out). */
export async function requireHungryUser(request: Request): Promise<{ userId: string; clerkUserId: string } | null> {
  const session = await verifyClerkSession(request);
  if (!session) return null;
  const user = await clerkClient().users.getUser(session.clerkUserId);
  const userId = await resolveHungryUserId(user);
  return userId ? { userId, clerkUserId: session.clerkUserId } : null;
}

/**
 * Canteen owner / admin sign-in without a personal email (keeps the 7-character Owner ID +
 * Password Code workflow). The caller has ALREADY verified the owner code (or ADMIN_PASSWORD) and
 * rate limits on the server. This finds or creates the Clerk user tied to the HUNGRY Z user UUID
 * (external_id) and returns a one-time Clerk sign-in token; the browser completes sign-in with
 * signIn.create({ strategy: "ticket", ticket }). Tokens expire after 5 minutes and work once.
 */
export async function createServiceSignInToken(input: { hungryUserId: string; email: string; fullName: string }): Promise<string> {
  if (!UUID.test(input.hungryUserId)) throw new Error("Invalid HUNGRY Z user id.");
  const clerk = clerkClient();
  const existing = await clerk.users.getUserList({ externalId: [input.hungryUserId], limit: 1 });
  let clerkUser = existing.data[0];
  if (!clerkUser) {
    clerkUser = await clerk.users.createUser({
      externalId: input.hungryUserId,
      emailAddress: [input.email],
      firstName: input.fullName.slice(0, 100) || undefined,
      skipPasswordRequirement: true,
      skipPasswordChecks: true,
    });
  }
  await withService((db) => db.query("update auth.users set clerk_user_id = $1, updated_at = now() where id = $2 and (clerk_user_id is null or clerk_user_id = $1)", [clerkUser!.id, input.hungryUserId]));
  const token = await clerk.signInTokens.createSignInToken({ userId: clerkUser.id, expiresInSeconds: 300 });
  return token.token;
}

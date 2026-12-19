// Server-only Neon PostgreSQL access for HUNGRY Z (replacement for Supabase Database).
// Never import this from client code: it reads DATABASE_URL, which holds the DB password.
//
// Two ways to query:
//   withUser(userId, fn)  – runs as role "authenticated" with auth.uid() = userId, so the existing
//                           Row Level Security policies and security-definer functions apply exactly
//                           as they did on Supabase. userId is the HUNGRY Z user UUID resolved from
//                           the verified Clerk session (see src/integrations/clerk/auth.server.ts).
//   withService(fn)       – trusted server work (webhooks, background tasks, admin), bypasses RLS
//                           like the old service-role client.
// Each call is one transaction on a pooled WebSocket connection (port 443, works on Vercel).
import { Pool, neonConfig, type PoolClient } from "@neondatabase/serverless";

if (typeof WebSocket !== "undefined" && !neonConfig.webSocketConstructor) {
  neonConfig.webSocketConstructor = WebSocket;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let pool: Pool | null = null;

export function neonConfigured(): boolean {
  return Boolean(process.env["DATABASE_URL"]);
}

function getPool(): Pool {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) throw new Error("DATABASE_URL is not configured on the server.");
  pool ??= new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
  return pool;
}

async function transaction<T>(setup: (client: PoolClient) => Promise<void>, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await setup(client);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Run queries as a signed-in HUNGRY Z user; RLS applies. */
export function withUser<T>(userId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) return Promise.reject(new Error("Invalid HUNGRY Z user id."));
  return transaction(async (client) => {
    await client.query("SET LOCAL ROLE authenticated");
    await client.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true)", [userId]);
  }, fn);
}

/** Trusted server-side work (webhooks, Trigger.dev tasks, admin). Bypasses RLS. */
export function withService<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  return transaction(async (client) => {
    await client.query("SET LOCAL ROLE service_role");
    await client.query("SELECT set_config('request.jwt.claim.role', 'service_role', true)");
  }, fn);
}

/** Lightweight connectivity check used by the health endpoint and tests. */
export async function neonHealth(): Promise<{ ok: true; database: string; serverTime: string } | { ok: false; error: string }> {
  try {
    const { rows } = await getPool().query<{ db: string; now: string }>("select current_database() as db, now()::text as now");
    return { ok: true, database: rows[0]!.db, serverTime: rows[0]!.now };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Neon connection failed" };
  }
}

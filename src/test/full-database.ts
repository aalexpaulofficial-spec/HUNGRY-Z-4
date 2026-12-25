// An in-memory Postgres with every HUNGRY Z script applied, in order. Supabase's own parts are stubbed.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8").replace(/^CREATE EXTENSION.*$/gm, "");

export async function fullDatabase() {
  const db = new PGlite();
  await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA net; CREATE SCHEMA cron; CREATE SCHEMA vault;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, email_confirmed_at timestamptz DEFAULT now(), encrypted_password text, created_at timestamptz DEFAULT now(), banned_until timestamptz, deleted_at timestamptz, last_sign_in_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public, storage TO anon, authenticated, service_role;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL DEFAULT false, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL);
CREATE FUNCTION storage.foldername(_name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(_name, '/') $$;
CREATE PUBLICATION supabase_realtime;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
CREATE TABLE public.http_posts (url text);
CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text, active boolean NOT NULL DEFAULT true);
CREATE FUNCTION net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.http_posts VALUES (url) RETURNING 1::bigint $$;
CREATE FUNCTION cron.schedule(n text, s text, c text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job (jobname,schedule,command) VALUES (n,s,c) ON CONFLICT (jobname) DO UPDATE SET schedule=excluded.schedule, command=excluded.command RETURNING jobid $$;
CREATE FUNCTION cron.unschedule(n text) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname = n RETURNING true $$;`);
  for (const file of readdirSync(path.join(root, "database")).filter((f) => /^0\d\d_.*\.sql$/.test(f)).sort()) await db.exec(read(`database/${file}`)).catch((e: Error) => { throw new Error(`${file}: ${e.message}`); });
  // 0065 is run by hand, after an admin has an authenticator app.
  // 0000–0003 set up a new project with the same content as the database/ folder.
  for (const file of readdirSync(path.join(root, "drizzle/migrations")).filter((f) => /^\d{4}_.*\.sql$/.test(f) && f > "0004" && !f.startsWith("0065")).sort()) await db.exec(read(`drizzle/migrations/${file}`)).catch((e: Error) => { throw new Error(`${file}: ${e.message}`); });
  return db;
}

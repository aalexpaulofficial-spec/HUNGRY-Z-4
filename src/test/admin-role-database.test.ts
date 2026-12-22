// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const sql = readFileSync("drizzle/migrations/0036_admin_account_role.sql", "utf8");
const ADMIN = "aalexpaulofficial@gmail.com";

describe("admin role migration", () => {
  it("grants the role only to the confirmed administrator account, once", async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, email_confirmed_at timestamptz);
      CREATE TYPE public.app_role AS ENUM ('admin');
      CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role public.app_role NOT NULL, UNIQUE (user_id, role));
      CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
      INSERT INTO auth.users (email, email_confirmed_at) VALUES ('student@example.com', now()), ('${ADMIN}', NULL);
    `);
    const run = async () => (await db.exec(sql)).at(-1)!.rows as { email_confirmed: boolean; is_admin: boolean; result: string }[];

    expect(await run()).toMatchObject([{ email_confirmed: false, is_admin: false, result: expect.stringContaining("EMAIL NOT CONFIRMED") }]);
    await db.exec(`UPDATE auth.users SET email_confirmed_at = now() WHERE email = '${ADMIN}'`);
    expect(await run()).toMatchObject([{ email_confirmed: true, is_admin: true, result: expect.stringContaining("READY") }]);
    await run();
    await db.exec("BEGIN; DELETE FROM auth.users WHERE email LIKE 'aalex%'");
    expect(await run()).toMatchObject([{ is_admin: false, result: expect.stringContaining("NO ACCOUNT") }]);
    await db.exec("ROLLBACK");
    const { rows } = await db.query("SELECT u.email FROM public.user_roles r JOIN auth.users u ON u.id = r.user_id");
    expect(rows).toEqual([{ email: ADMIN }]);
    await db.close();
  }, 30000);
});

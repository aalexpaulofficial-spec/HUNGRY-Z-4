# HUNGRY Z — Infrastructure migration plan (Supabase → Neon + Clerk + ImageKit + Trigger.dev + Sentry)

Status: **inspection done, nothing migrated yet.** No code, data or settings have been changed for this migration.
Target stack (7 services only): **Neon, Clerk, ImageKit, Trigger.dev, Sentry, Razorpay, Vercel.**

---

## 1. What the app uses Supabase for today (from the codebase)

| Area | What exists today | Size |
|---|---|---|
| Database | Postgres via `supabase-js` from the browser **and** server functions | 21 tables, ~250 query call sites in 28 files |
| Business logic in SQL | `hungry_place_order`, `hungry_mark_order_paid`, `hungry_release_order`, faculty-event, scanner and countdown functions | ~98 SQL functions (87 `security definer`), 35 triggers, 25 called via `.rpc()` |
| Security | Row Level Security on every table using `auth.uid()` | 96 policies, 113 `auth.uid()` uses |
| Auth | Email + password, Google OAuth, password reset, email change and reauthentication (OTP), admin-created canteen-owner users, account deletion, `has_role()` roles | 21 different `supabase.auth.*` calls; one trigger on `auth.users` that creates profiles |
| Auth emails | 8 Supabase Auth email templates sent via Resend SMTP | `supabase/templates` |
| Realtime | Live updates for orders, menu, canteens, refunds, events, notifications, profile | 12 channels on 11 tables |
| Storage | Private buckets with signed URLs | `canteen-menu-images`, `canteen-home-banners`, `faculty-event-logos`, `canteen-registration-documents` (+ planned avatars) |
| Edge Functions (Deno) | `manage-push-subscription`, `dispatch-push` (Web Push with VAPID) | 2 |
| DB → HTTP | `pg_net` + Vault trigger calls `dispatch-push` on every new notification | 1 trigger |
| Scheduled jobs | `pg_cron` `hungry-auto-ready-orders` every minute; Lovable cron (`LOVABLE_CRON_SECRET`) | 1 + 1 |

## 2. How each part maps onto the seven services

| Today | New home | Notes |
|---|---|---|
| Postgres tables, SQL functions, triggers | **Neon** (Postgres 17) | Plain Postgres, so tables, functions and triggers move almost as-is. Supabase-only items are removed: `auth` schema, `storage` schema, `supabase_realtime` publication, `pg_net`, Vault, `pg_cron`. |
| RLS with `auth.uid()` | **Neon** + server functions | Recommended: every read and write goes through Vercel server functions using the Neon serverless driver. Each request sets `app.user_id` from the Clerk session, and `auth.uid()` is replaced by a `hz_uid()` helper that reads it, so the SQL functions keep their checks. RLS stays on as a second layer. The browser never talks to the database directly. |
| Supabase Auth | **Clerk** | Email + password, Google, password reset, email change, reauthentication, sessions, account deletion. Roles live in our `user_roles` table (or Clerk `publicMetadata`). |
| Existing users | **Clerk** user import | Supabase exports bcrypt password hashes; Clerk imports bcrypt, so **users keep their passwords**. Each Clerk user gets `external_id` = old Supabase UUID, so all orders, payments and refunds stay linked. Google users are matched by verified email on their next Google sign-in. |
| `auth.users` insert trigger | **Clerk webhook** → server route | `user.created`, `user.updated` and `user.deleted` keep `profiles` in sync (signed with Svix, which is part of Clerk). |
| Auth emails (8 templates) | **Clerk** emails | Clerk sends verification, reset and OTP emails. The templates are re-created in Clerk's editor, sent from the hungryz.in domain once Clerk's DNS records are added. |
| Storage buckets + signed URLs | **ImageKit** | Private folders with signed, expiring URLs; uploads authenticated by our server. Existing files are copied by a one-time script and DB paths rewritten. PDFs and registration documents are also supported. |
| `pg_cron` every minute + Lovable cron | **Trigger.dev** scheduled tasks | `* * * * *` task calls the countdown/expiry functions on Neon. |
| `pg_net` → `dispatch-push` edge function | **Trigger.dev** task | When a notification row is inserted, the server enqueues a `dispatch-push` task that sends Web Push with the existing VAPID keys. The Deno edge functions are removed. |
| Errors / performance | **Sentry** | Browser and server SDKs, release + source maps uploaded from the Vercel build. |
| Hosting, env vars, domain | **Vercel** | Unchanged; functions region set next to the Neon region. |
| Payments, refunds, webhook | **Razorpay** | Unchanged logic; webhook URL stays `/api/public/razorpay-webhook`. |

## 3. Things the seven services cannot fully cover — **decision needed from you**

1. **Live realtime updates (12 channels).** None of the seven is a pub/sub service.
   - **A (recommended, no new service):** smart polling through server functions. Every 3 s on the canteen's Online Orders screen, 5–10 s elsewhere; paused when the tab is hidden; only changed rows returned. Combined with Web Push, new orders still alert the owner instantly.
   - **B:** Server-Sent Events from Vercel functions using Postgres `LISTEN/NOTIFY` on Neon. Closer to "instant", but costs Vercel function time and needs reconnect handling.
   - Trigger.dev Realtime only streams *task run* status, so it is not a general replacement.
2. **Transactional app emails (≈20 templates sent through Resend):** order confirmation, refunds, canteen decisions, admin alerts, support.
   - Clerk only sends auth emails; none of the seven sends arbitrary email.
   - Options: **(a)** keep Resend as an exception (it already exists, with `no-reply@hungryz.in` verified); **(b)** drop these emails and rely on in-app notifications + Web Push.
3. **HUNGRY AI food scanner:** uses **Google Gemini API** + **USDA FoodData Central** (plus the `@lovable.dev/ai-gateway` package).
   - Options: keep these two APIs as an exception, or switch HUNGRY AI off until later.
4. **Lovable.** The repo is Lovable-connected and its "Lovable Cloud" *is* the current Supabase project (`hpzllbhusihvkbkbowut`).
   - After migration the Lovable editor can still sync git, but Lovable Cloud (DB, auth, cron secret) is no longer used.
   - Decide whether to keep Lovable as the editor only, or disconnect it.
   - AGENTS.md rules that mention Lovable Cloud will need updating.
5. **Google sign-in** needs a Google Cloud OAuth client: an identity provider, not hosting. It stays, but its redirect URI moves from Supabase to Clerk.

## 4. Accounts, keys and settings you need to provide

**Never paste secret values into chat.** Enter them in Vercel → Project → Settings → Environment Variables, the Trigger.dev dashboard, or a local `.env.local` you create yourself. Tell me only *that* they are set.

### Neon
- Account + a project in the region closest to India (Singapore if Mumbai isn't offered), Postgres 17. The easiest route is Vercel → Storage/Marketplace → Neon, which auto-creates the variables below.
- Env vars:
  - `DATABASE_URL` (pooled, `-pooler` host)
  - `DATABASE_URL_UNPOOLED` (direct; used for migrations and the data restore)
- Manual: a `dev` branch for testing (Neon branches are free copies).

### Clerk
- Account + application "HUNGRY Z" with **Email + password** and **Google** enabled; email verification on.
- A **Production instance** for `hungryz.in`.
- Manual configuration:
  - Add the DNS records (CNAMEs) that Clerk shows to your domain's DNS.
  - Paste your **Google OAuth Client ID and Secret into the Clerk dashboard yourself**.
  - In Google Cloud Console, add Clerk's redirect URI.
- Env vars:
  - `VITE_CLERK_PUBLISHABLE_KEY` (public)
  - `CLERK_SECRET_KEY` (secret)
  - `CLERK_WEBHOOK_SIGNING_SECRET` (secret, from the webhook endpoint I will give you)
- Development-instance keys for preview/testing (same names).

### ImageKit
- Account; in Settings → Security, turn on "Restrict unsigned image URLs".
- Env vars:
  - `IMAGEKIT_URL_ENDPOINT` (public, e.g. `https://ik.imagekit.io/<id>`)
  - `IMAGEKIT_PUBLIC_KEY` (public)
  - `IMAGEKIT_PRIVATE_KEY` (secret)

### Trigger.dev
- Account + project "hungry-z"; send me the **project ref** (`proj_…`, not secret).
- Env vars:
  - `TRIGGER_SECRET_KEY` in Vercel (one for dev, one for prod)
  - `TRIGGER_ACCESS_TOKEN` only if deploying from CI; otherwise you run `npx trigger.dev@latest deploy` after logging in yourself
- In the Trigger.dev dashboard → Environment Variables (prod): `DATABASE_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (+ the mail variables if Resend is kept).

### Sentry
- Account + one project (platform: React; the server is covered by the same project or a second "Node" project).
- Env vars:
  - `VITE_SENTRY_DSN` (public)
  - `SENTRY_AUTH_TOKEN` (secret, scope `project:releases`, for source maps)
  - `SENTRY_ORG`
  - `SENTRY_PROJECT`

### Razorpay / Vercel (already exist; keep)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- `ADMIN_PASSWORD`, `ADMIN_EMAIL`, `ADMIN_ALERT_EMAIL`, `HZ_ROUTINE_ORDER_EMAILS`
- Only if you keep them: `SMTP_*` (Resend), `GEMINI_API_KEY`, `USDA_FDC_API_KEY`

### Removed after cut-over
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `LOVABLE_CRON_SECRET`, `LOVABLE_CRON_SECRET_PREVIOUS`

### Data export from Supabase (you run it; I give exact commands)
- Your Supabase **database connection string** (Project Settings → Database). Keep it in your own terminal or env file.
- Used for:
  - `pg_dump` of the `public` schema
  - export of `auth.users` (ids, emails, bcrypt hashes, providers) for the Clerk import
  - download of the 4 storage buckets for the ImageKit copy

## 5. Migration order (safe, reversible until cut-over)

1. **Accounts and keys** (section 4) on dev/test instances first.
2. **Schema port:** convert the 35 Drizzle migrations into one clean Neon baseline. Replace `auth.uid()` with `hz_uid()`, the `auth.users` foreign keys with `profiles(id)`, and drop the realtime/pg_net/vault/pg_cron pieces. Run it on a Neon `dev` branch.
3. **Rehearsal data copy:** restore a Supabase dump into the Neon dev branch and check row counts and totals per table (orders, payments, refunds).
4. **Server data layer:** replace the ~250 `supabase.from/rpc` calls with typed server functions (Drizzle + Neon). This is the largest step; no UI changes.
5. **Clerk:** sign-in/sign-up/reset/Google flows on the existing screens, webhook sync, user import script (bcrypt hashes + `external_id`), canteen-owner and admin login.
6. **ImageKit:** upload/signed-URL helpers and a file copy script.
7. **Trigger.dev:** the every-minute countdown/expiry schedule, the Web Push dispatch task and (if kept) the email-sending task with retries.
8. **Realtime replacement** (the option you choose in §3.1).
9. **Sentry** in browser + server.
10. **Full backend test on a Vercel preview + Neon dev branch:**
    - sign-up, login, Google, reset
    - order, Razorpay test payment, webhook, countdown, Print Bill, Mark Collected, refund
    - push, faculty events, offline POS sync, account deletion
11. **Cut-over** (short maintenance window, ideally when the canteens are closed):
    - pause ordering;
    - final dump/restore + user import + file copy;
    - switch env vars and deploy;
    - smoke test;
    - reopen.
    - Supabase stays untouched as the rollback until you're satisfied.

## 6. Open questions for you

1. Realtime: **A polling** (recommended) or **B Server-Sent Events**?
2. App emails: keep **Resend** as an exception, or drop non-auth emails?
3. HUNGRY AI: keep **Gemini + USDA**, or switch the scanner off for now?
4. Lovable: keep as editor only, or disconnect?
5. Can ordering be paused for a short cut-over window? If so, when (e.g. a late evening or Sunday)?
6. The **uncommitted redesign work** (user app and canteen styles) is sitting in the working tree. Should it be kept aside on a separate branch until the migration is done?

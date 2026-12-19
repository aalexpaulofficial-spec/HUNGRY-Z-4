# HUNGRY Z — Infrastructure migration report (Phases 1–5)

Date: 19 Dec 2026 · Status: **foundations built and tested; production still runs 100% on Supabase.**
Nothing was deleted, no production traffic was switched, Razorpay was not touched, and no dashboard was redesigned.

Legend: ✅ done and tested · 🟡 built, needs a step from you · ⛔ not started / blocked

---

## 1. Summary by service

| Service | Result | Evidence |
|---|---|---|
| **Neon** | ✅ Connected (PostgreSQL 18.7, Singapore, `neondb`, logical replication on) | Live queries over HTTPS/WebSocket; full schema rehearsal; RLS test |
| **Clerk** | ✅ Dev keys valid; 🟡 UI sign-in not switched yet | Backend API 200; instance = development; email+password, email code verification, Google, self-delete all enabled; bridge tested |
| **ImageKit** | ✅ Upload / optimise / private / delete all tested | 197 KB original → 58 KB delivered → 25 KB at 320 px; private file 403 unsigned, 200 signed; deleted → 404 |
| **Trigger.dev** | ✅ Dev key valid, 5 tasks written; 🟡 needs `trigger.dev dev` login to run | API 200; task SQL tested on Neon rehearsal DB |
| **Sentry** | ✅ Test event accepted; scrubbing verified; source-map upload wired | Event id `6a88b06161e14479a11503584fd793be` in project hungry-z; token can create releases |
| **Razorpay** | Unchanged | Only read by the new reconciliation task (Trigger.dev) |
| **Vercel** | ✅ 31 variables added (no existing variable changed); production build passes | See §4 |

## 2. Neon (Phase 1)

**Done**
- Connection: `src/integrations/neon/db.server.ts` (server-only).
  - `withUser(userId)` runs as role `authenticated` with `auth.uid()`, so every existing RLS policy and SQL function works unchanged.
  - `withService()` is for webhooks and tasks.
  - `neonHealth()` is a health check.
- Compatibility layer `scripts/neon/00_supabase_compat.sql`:
  - roles `anon`/`authenticated`/`service_role`;
  - `auth.users` + `auth.uid()`, with a `clerk_user_id` column and a case-insensitive unique email;
  - `storage.*` stubs and the `supabase_realtime` publication;
  - no-op `cron`/`net`/`vault` (jobs moved to Trigger.dev).
- **Schema rehearsal** in the scratch database `hz_rehearsal_b`: all **38 schema files applied with 0 errors**, in production's order (core → Lovable migrations 0001–0033 → 013/014):
  - 30 tables, 57 functions, 26 triggers, 57 policies.
  - Smoke test (rolled back):
    - signup trigger created Student/Faculty profiles;
    - `auth.uid()` correct;
    - a student sees only their own profile;
    - role escalation denied.
- Migration tooling:
  - `scripts/neon/02_post_restore.sql`
  - `scripts/migration/verify-row-counts.mjs` (compares Supabase vs Neon row counts and paid/payment/refund totals, read-only on Supabase)
- `neondb` (the real target) is still **empty**. It's reserved for the real data restore.

**Realtime evaluation**
- Neon's "Realtime" switch turns on **logical replication** (`wal_level=logical`, confirmed). That streams changes to a *server-side* subscriber; it does **not** push to browsers, and Vercel functions can't hold a replication connection open.
- Live dashboards therefore need one of:
  - **(A, recommended)** short polling (3 s on Online Orders, 5–10 s elsewhere; paused in background tabs) plus Web Push for new orders;
  - **(B)** Server-Sent Events from Vercel using `LISTEN/NOTIFY`.
- **Your decision is still needed** (see §7).

**Network note:** port 5432 timed out from this computer (the HTTPS driver works). If your network blocks 5432, `pg_dump`/`pg_restore` from this PC will fail too. Use another network (e.g. a phone hotspot) for the data copy.

## 3. Clerk (Phase 2)

**Done**
- `src/integrations/clerk/auth.server.ts`:
  - **Session verification:** verifies Clerk session tokens (Authorization header or `__session` cookie).
  - **Identity bridge:** maps each Clerk user to exactly one HUNGRY Z UUID. Tested on Neon:
    - unverified email → no account;
    - new signup → one account with the chosen role (via the existing signup/consent triggers);
    - repeat sign-in → same account;
    - existing Supabase user → linked by verified email or `external_id`;
    - second Clerk login with the same email → **rejected (no duplicates)**.
  - `createServiceSignInToken()` keeps the **7-character Canteen Owner ID + Password Code** login (and the admin login): the server checks the code as today, then issues a one-time Clerk sign-in token (5 min).
- Webhook `src/routes/api/public/clerk-webhook.ts`: `user.created`/`user.updated`/`user.deleted`, Svix-signature verified.
- User import `scripts/migration/import-users-to-clerk.mjs`:
  - keeps each user's UUID as Clerk `external_id`;
  - imports the **bcrypt password hash**, so passwords keep working;
  - skips owner service accounts;
  - idempotent; dry-run by default.
- Roles stay in Neon (`profiles.role`, `user_roles`, `has_role()`): Student, Faculty, Guest, Canteen Owner, Admin are unchanged.

**Not done yet (needs the data layer on Neon first)**
- Login, sign-up, Google, forgot/reset password, logout and delete account screens still use Supabase.
- Switching them to Clerk's frontend SDK only works once the app's ~250 database calls read and write Neon. That is the next big step (§6).
- Supabase Auth stays fully active.

## 4. Vercel environment variables added

| Variable | Production | Preview | Development | Type |
|---|---|---|---|---|
| `DATABASE_URL`, `DIRECT_URL` | ✓ | ✓ | ✓ | Sensitive |
| `IMAGEKIT_PRIVATE_KEY`, `SENTRY_AUTH_TOKEN` | ✓ | ✓ | ✓ | Sensitive |
| `VITE_IMAGEKIT_PUBLIC_KEY`, `VITE_IMAGEKIT_URL_ENDPOINT`, `IMAGEKIT_URL_ENDPOINT` | ✓ | ✓ | ✓ | Config (public) |
| `VITE_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT` | ✓ | ✓ | ✓ | Config (public) |
| `VITE_CLERK_PUBLISHABLE_KEY` | — | ✓ | ✓ | Config (public, test key) |
| `CLERK_SECRET_KEY`, `TRIGGER_SECRET_KEY` | — | ✓ | ✓ | Sensitive (dev keys — never Production) |

- Names use `VITE_` (this app is Vite / TanStack Start), not `NEXT_PUBLIC_`.
- Locally, the values live only in `.env.migration.local` (gitignored). No secret is in any source file; this was checked file by file.
- Not added (they come later): `CLERK_WEBHOOK_SIGNING_SECRET`, production Clerk keys, production `TRIGGER_SECRET_KEY`.

## 5. ImageKit (Phase 3), Trigger.dev (Phase 4), Sentry (Phase 5)

**ImageKit** — `src/integrations/imagekit/media.server.ts`
- Folders mirror the old buckets: menu, banners, event logos, avatars, and private registration documents.
- Type and size limits per folder.
- Every file is recorded in Neon `public.media_assets` (file ID, path, URL, uploader, canteen, legacy Supabase path).
- Delivery: automatic WebP/AVIF, quality 80, responsive `srcset` (320–1280 px).
- Private documents: signed URLs that expire after 10 minutes.
- Browser uploads get short-lived authentication parameters, issued only after the server authorises the user.
- HUNGRY Z logos in `/public` are untouched.
- Migration script: `scripts/migration/copy-storage-to-imagekit.ts`
  - reads Supabase Storage only;
  - copies originals without re-encoding;
  - idempotent; dry-run by default.
  - **Not run yet:** it needs your Supabase service-role key in your local env file.
- App screens still upload to Supabase Storage until the data layer switches.

**Trigger.dev** — `trigger.config.ts` (project `proj_kzonailtkwyifrnfotak`) + `src/trigger/`

| Task | Schedule | Replaces / does |
|---|---|---|
| `order-sweep` | every minute | Both Supabase pg_cron jobs: finishes due countdowns ("Ready for pickup"), expires unpaid orders after 30 min, pushes every new notification |
| `pickup-notification` | delayed to the exact countdown end | Pickup alert on time, not up to 60 s late; idempotency key per order + end time, so a delay creates a new run and the old one does nothing |
| `dispatch-push` | on demand | Port of the Deno `dispatch-push` function (same VAPID keys, same `hz_claim_push_delivery` once-per-device guarantee, expired devices removed) |
| `payment-reconciliation` | every 10 min | Finds orders still waiting whose Razorpay order has a captured payment of the exact amount and marks them paid with the same atomic `hungry_mark_order_paid` |
| `faculty-event-reminders` | 08:00 IST daily | Notifies organiser and canteen owner for events today and tomorrow (deduplicated) |

- Retries: 3 attempts with exponential backoff.
- A task that still fails after its final retry is reported to Sentry (scrubbed).
- The tasks work even when every user has closed the app.

**Notification delivery limits (Web Push, no extra service)**
- iPhone/iPad: only works once HUNGRY Z is **installed to the Home Screen** (iOS 16.4+) and permission is granted.
- Delivery is best-effort by Apple/Google/Mozilla. It can be delayed when a phone is offline or in battery saver, and a revoked permission silently stops it. The in-app notification panel stays the reliable record.

**Sentry**
- The Next.js wizard was **not** run: this app is TanStack Start + Vite, and the wizard would have generated Next.js files.
- Instead:
  - **Browser:** `@sentry/react`, loaded after hydration, plus every React error boundary.
  - **Server:** the SSR entry, server-function middleware and failed Trigger.dev tasks are reported, tagged by area (`auth`, `database`, `upload`, `trigger`, `payment`, `refund`, `api`, `ssr`).
  - **Privacy:** sending personal data is off. Emails, phone numbers, card/UPI/bank numbers, tokens, keys, passwords, cookies, Razorpay signatures and database URLs are scrubbed before sending (verified).
  - **Sampling:** performance 10% in production, 100% in dev/preview.
  - **Environments:** development / preview / production are separate.
  - **Source maps:** uploaded at build time only when `SENTRY_AUTH_TOKEN` is present, generated "hidden" and deleted after upload.

## 6. Remaining work (in order)

1. **Your data export** (§8):
   - restore into `neondb` → `02_post_restore.sql`;
   - `verify-row-counts.mjs` must show all ✓;
   - then copy Storage → ImageKit and import users → Clerk (dry runs first).
2. **Data layer switch:** replace the ~250 `supabase.from/rpc` calls (28 files) with server functions on `withUser`/`withService`. No UI change.
3. **Auth UI switch to Clerk:**
   - same screens: login, create account, Google, email code, forgot/reset password, logout, delete account;
   - canteen owner and admin logins via sign-in tokens;
   - Clerk webhook live.
4. **Uploads switch to ImageKit**; the order flow calls `schedulePickupNotification()`; live updates via the realtime option you choose.
5. **Full backend test on a Vercel Preview**: payments in Razorpay test mode, refunds, countdowns, Print Bill, Mark Collected, push, events, offline POS, account deletion.
6. **Cut-over** in a short window, then production keys (Clerk prod + hungryz.in DNS, Trigger.dev prod deploy). Supabase is kept as the rollback until you approve removal.

## 7. Decisions still needed from you

1. **Live updates:** polling (recommended) or Server-Sent Events?
2. **App emails** (~20 types via Resend): keep Resend as an exception, or replace them with in-app notifications + push?
3. **HUNGRY AI scanner** (Google Gemini + USDA): keep as an exception, or switch it off?
4. **Lovable:** keep as editor only, or disconnect?
5. **Cut-over window** (when ordering can pause briefly).

## 8. Manual steps for you

1. **Rotate the keys that were pasted into chat** once testing is done. Chat transcripts are stored.
   - Neon: Roles → `neondb_owner` → Reset password.
   - Sentry: revoke and recreate the org token.
   - ImageKit: regenerate the private key.
   - Clerk / Trigger.dev: dev keys, lower risk.
   - Then update Vercel. Next time, put keys straight into Vercel / the dashboards.
2. **Neon:** create a `dev` branch and point Preview/Development `DATABASE_URL` at it, so preview tests never write into production `neondb`.
3. **Clerk:**
   - Dashboard → Webhooks → add `https://<preview-or-www>/api/public/clerk-webhook` (user.created/updated/deleted).
   - Put its signing secret in Vercel as `CLERK_WEBHOOK_SIGNING_SECRET`.
   - Later: production instance + hungryz.in DNS records + your own Google OAuth credentials (entered by you in Clerk).
4. **Trigger.dev:**
   - Run once in your terminal:
     - `npx trigger.dev@latest login`
     - `npx trigger.dev@latest dev` (runs the tasks against the dev environment)
   - In Trigger.dev → Environment Variables (Dev), add `DATABASE_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `VITE_SENTRY_DSN`.
   - Point that `DATABASE_URL` at the Neon **dev branch** until cut-over.
5. **ImageKit:** Settings → Security → turn on "Restrict unsigned URLs" for the private folder (`/hungry-z/private`).
6. **Data export from Supabase:**
   - Install PostgreSQL 17 client tools: `winget install PostgreSQL.PostgreSQL.17`.
   - In your own local env file, add `SUPABASE_DB_URL` (Supabase → Project Settings → Database → connection string) and `SUPABASE_SERVICE_ROLE_KEY`. Never in chat.
   - I'll give you the exact dump/restore commands to run when you're ready.
7. **Scratch databases:** `hz_rehearsal` and `hz_rehearsal_b` on Neon contain only test schema. Tell me when I may drop them.

## 9. Files added or changed

- **New:**
  - `src/integrations/neon/db.server.ts`
  - `src/integrations/clerk/auth.server.ts`
  - `src/integrations/imagekit/media.server.ts`
  - `src/integrations/sentry/{client,server,scrub}.ts`
  - `src/routes/api/public/clerk-webhook.ts`
  - `src/trigger/{push,orders,payments,events,init}.ts`
  - `trigger.config.ts`
  - `scripts/neon/*`
  - `scripts/migration/*`
  - this report
- **Changed:**
  - `package.json` / `bun.lock`: @neondatabase/serverless, @clerk/backend, @imagekit/nodejs, @trigger.dev/sdk, web-push, @sentry/react; dev: trigger.dev, @sentry/vite-plugin, @types/web-push
  - `vite.config.ts`: Sentry source maps, only with the token
  - `src/routes/__root.tsx`: lazy Sentry init
  - `src/lib/lovable-error-reporting.ts`
  - `src/server.ts`
  - `src/start.ts`
- Not committed or deployed yet.

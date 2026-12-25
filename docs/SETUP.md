# Development and configuration

This guide is for maintainers and developers who have written authorization to access and use the proprietary HUNGRY Z source. See the root [LICENSE](../LICENSE).

## Prerequisites

- Node.js 24 and npm
- Authorized access to the project's Lovable workspace and configured Supabase backend
- Provider credentials only for the workflows you need to exercise locally

## Install and start the development server

From the repository root:

```bash
npm install
npm run dev
```

Vite starts the local development server. Stop it with `Ctrl+C`. A working browser and server build do not by themselves configure authentication, database access, payments, email or AI-backed scanning; those integrations need their corresponding backend values.

## Environment values

Use [`.env.example`](../.env.example) as the authoritative list of environment variable names. Add values to a local, ignored environment file or an approved secrets manager. Never commit `.env`, `.env.local` or populated environment files.

### Supabase

The browser needs the project URL and publishable key through `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY` for older projects). Server workflows use `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY` for older projects) and the server-only `SUPABASE_SERVICE_ROLE_KEY` as configured by the deployment environment.

Only public project configuration belongs in variables prefixed with `VITE_`. Never put the service-role key in a browser-visible variable or bundle.

### Optional integrations

Set only the provider secrets required by the workflow you are developing:

| Integration | Environment values |
| --- | --- |
| Razorpay payments and webhooks | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_URL`, `RAZORPAY_WEBHOOK_SECRET` |
| Transactional email via Resend | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` |
| AI food scan and nutrition lookup | `GEMINI_API_KEY`, `USDA_FDC_API_KEY` |

Configure the Razorpay webhook URL as `https://www.hungryz.in/api/public/razorpay-webhook` in Razorpay Dashboard → Settings → Webhooks. Store the matching webhook signing secret in the deployment environment as `RAZORPAY_WEBHOOK_SECRET`; do not use the Razorpay API key secret for webhook signature verification.

Keep `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` server-side and configure them in Vercel Environment Variables, not in source control. `RAZORPAY_KEY_ID` is a publishable checkout identifier; the server passes it to Razorpay Checkout. Set `RAZORPAY_WEBHOOK_URL` in Vercel to the deployed webhook endpoint (`/api/public/razorpay-webhook`) and configure the same URL and webhook secret in Razorpay Dashboard. The URL setting is deployment configuration; it is not used to verify webhook requests.

Never prefix Razorpay secrets with `VITE_` or expose them in browser code. The webhook handler reads `RAZORPAY_WEBHOOK_SECRET` from the server environment to verify each request signature.

## Database changes

The current schema is represented by [`drizzle/schema.ts`](../drizzle/schema.ts); incremental SQL changes live in [`drizzle/migrations/`](../drizzle/migrations/). This project is connected to Lovable Cloud: apply schema changes through its configured migration workflow and review the target environment before applying them. `LOVABLE_DB_MIGRATION_URL` is used by Drizzle Kit when generating migrations.

The older [`database/`](../database/) SQL files are historical references for the original schema. They are not the current migration sequence; do not run them as a fresh setup against an existing managed database. Do not manually apply or reorder a migration based only on the filenames. Confirm the migration state with the project maintainers and the target environment's migration history.

## Administrator account

The administrator signs in at `/admin` with Supabase Authentication; no admin password is stored in the code or in Vercel.

1. Create the account in Supabase → Authentication → Users (tick **Auto Confirm User**), or use **Forgot password?** on `/admin` if it already exists.
2. Run `drizzle/migrations/0036_admin_account_role.sql` in the SQL Editor. The result should show `is_admin = true`.

Every admin action is checked again on the server and by row-level security, so signing in without the role gives no access.

## Check the live database

Both files only read. Run them in Supabase → SQL Editor.

- [`database/release-check.sql`](../database/release-check.sql) compares every function, table and schedule with Version 1.0.
- [`database/health-check.sql`](../database/health-check.sql) looks for problems in daily running, such as failed emails or open refunds.

A new `canteens` column that a browser reads needs its own `GRANT SELECT (column) ON public.canteens TO authenticated`.

`0065_admin_two_step_login.sql` is run last, after the administrator has set up an authenticator app.

## Deploy to Vercel

1. Set the variables from `.env.example` in Vercel → Project → Settings → Environment Variables (Production).
2. Run new SQL migrations first, if the release has any.
3. Run `npm test` and `npm run build`.
4. Deploy with `npx vercel deploy --prod`, then check the pages, sign-in, and that an unsigned webhook call is refused with 401.

## Payments and email

- Razorpay online payment is available for Dine In and Parcel orders when the integration is configured. Pay at counter is also supported. Payment and refund state must come from server-side provider verification or a verified webhook.
- The public webhook route is `/api/public/razorpay-webhook`. Configure webhook URL and event subscriptions in Razorpay only for an authorized deployment, using the matching server-side webhook secret.
- Transactional mail is sent by the server mailer. Configure SMTP credentials server-side; delivery and status depend on the configured provider.
- HUNGRY Z transactional mail uses Resend SMTP at `smtp.resend.com` with username `resend` and a server-only Resend API key in `SMTP_PASS`. Use port `465` with `SMTP_SECURE=true` for implicit TLS, or port `587` with `SMTP_SECURE=false` for STARTTLS. Use `HUNGRY Z <no-reply@hungryz.in>` for `SMTP_FROM`. The mailer rejects other SMTP hosts and sender domains.
- Supabase Auth sends verification, recovery, sign-in, and email-change messages separately from the application mailer. In Supabase Dashboard → Authentication → SMTP Settings, use sender `HUNGRY Z <no-reply@hungryz.in>`, host `smtp.resend.com`, port `465`, username `resend`, and the Resend API key as the password. Keep the key in Supabase's secret SMTP field; never use Gmail as the sender.

## Useful project commands

```bash
npm test          # Run the Vitest suite
npm run build     # Build the application
npm run preview   # Preview a production build
npm run lint      # Run ESLint
```

## Security checklist

- Keep secrets out of Git, screenshots, browser variables and issue reports.
- Use the publishable Supabase key in the browser; keep the service-role key server-only.
- Preserve Row Level Security and ownership checks. Privileged writes should use the existing server/database workflows.
- Never treat a client payment callback as proof of payment; retain server verification and webhook signature checks.
- Keep sensitive registration documents in private storage with restrictive Storage policies and authorized review access.
- Use test-mode provider credentials for local payment exercises. Do not place real customer or government ID data in development fixtures.

For application boundaries and domain flows, see [Architecture](ARCHITECTURE.md). For product-facing data practices, see the live [Privacy Policy](https://www.hungryz.in/privacy).

## Browser push notifications

For in-app notification history and browser push setup, follow [NOTIFICATIONS.md](NOTIFICATIONS.md). The migration is manual and must be reviewed and applied in the intended Supabase project.

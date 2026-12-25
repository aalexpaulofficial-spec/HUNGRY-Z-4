# HUNGRY Z — Version 1.0 architecture

How the application, Supabase, Razorpay, Resend and Vercel work together. For what each role does, see [Workflows](WORKFLOWS.md). For settings, see [Setup](SETUP.md).

## System map

```mermaid
flowchart LR
  subgraph People
    Customer[Student, faculty, guest]
    Owner[Canteen owner]
    Staff[Canteen staff]
    Admin[Administrator]
  end
  subgraph Vercel
    Pages[React pages]
    Server[Server functions]
    API[Webhook and scheduled endpoints]
  end
  subgraph Supabase
    Auth[Auth]
    DB[(PostgreSQL + Row Level Security)]
    RT[Realtime]
    Store[Storage]
    Jobs[Scheduled jobs]
    Edge[Edge Functions: push]
  end
  Razorpay[Razorpay]
  Mail[Resend email]

  Customer --> Pages
  Owner --> Pages
  Staff --> Pages
  Admin --> Pages
  Pages --> Server
  Pages --> Auth
  Pages -- own data only --> DB
  DB --> RT --> Pages
  Server --> DB
  Server --> Store
  Server <--> Razorpay
  Razorpay -- signed webhook --> API --> DB
  Jobs --> DB
  Jobs --> API
  DB --> Edge
  Server --> Mail
```

## Supabase

| Part | Used for |
| --- | --- |
| Auth | Sign-in for customers and the administrator, email verification, Google sign-in, the administrator's authenticator app |
| PostgreSQL | All records. Orders, payments, refunds, stock and event tokens change only inside database functions, so two simultaneous taps can't both count |
| Row Level Security | Each person reads only their own rows; owners read their own canteen |
| Realtime | Live orders, notifications and event updates |
| Storage | Food photos, logos and application documents |
| Scheduled jobs (`pg_cron`, `pg_net`) | Time limits, reminders and waiting emails |
| Edge Functions | `manage-push-subscription` and `dispatch-push` |

Canteen owners and staff sign in with an ID and code that the server checks. Staff never read tables directly: their dashboard uses server functions only.

### Scheduled jobs

| Job | Every | Does |
| --- | --- | --- |
| `hungry-unpaid-orders` | 5 seconds | Asks the server to check and end unpaid online orders |
| `hungry-counter-payments` | 10 seconds | Ends counter orders that nobody confirmed in 10 minutes |
| `hungry-pickup-notices` | 15 seconds | Food-time notices and collection reminders |
| `hungry-late-orders` | 1 minute | Cancels paid orders that were not marked Ready in time and opens the refund request |
| `hungry-uncollected-orders` | 1 minute | Closes uncollected orders when the canteen closes |
| `hungry-expire-stale-payment-orders` | 1 minute | Safety net for unpaid orders |
| `hungry-admin-mail` | 1 minute | Sends waiting administrator emails |
| `hungry-forgotten-orders` | 5 minutes | Finds paid orders that nobody finished |
| `hungry-subscription-reminders` | 10 minutes | Subscription reminders |

Where the database can't run a job every few seconds, it runs every minute instead. Clean-up jobs run at night.

## Razorpay

1. The server creates the Razorpay order with the amount from the database, never from the browser.
2. Razorpay Checkout takes the payment. HUNGRY Z never sees card or bank details.
3. The server checks the signature **and** reads the payment from Razorpay before the order counts as paid.
4. The webhook `/api/public/razorpay-webhook` does the same if the customer closes the app. Every event is checked with the webhook secret, saved once, and safe to receive again.

Events handled: `payment.authorized`, `payment.captured`, `order.paid`, `payment.failed`, `refund.created`, `refund.processed`, `refund.failed`.

## Vercel

Vercel hosts the site at `www.hungryz.in` (region Dublin, close to the database), keeps the secret settings, and sends other addresses to the main one ([`vercel.json`](../vercel.json)). Releases are deployed with the Vercel CLI; pushing to GitHub does not deploy.

## Application layout

- `src/routes/` defines the public landing page, authentication, role dashboards, legal pages and API endpoints.
- `src/components/` contains the landing and customer parts (`foodexa/`), the owner and staff dashboards (`canteen/`), the admin dashboard (`admin/`) and events (`events/`).
- `src/lib/` contains shared domain logic, typed server functions, validation and service integrations.
- `drizzle/schema.ts` and `drizzle/migrations/` define the PostgreSQL model and incremental database changes.
- Supabase Auth identifies users. Database access is scoped through Row Level Security policies and server-side authorization checks.

The browser uses the Supabase client for user-scoped reads and realtime subscriptions where appropriate. Privileged operations are handled by server functions or API routes, with secrets kept in server environment configuration.

## Main workflows

### Food ordering

`pending_payment` → `placed`/`preparing` → `ready` → `collected`, or `cancelled` / `uncollected`. The rules are in [`src/lib/order-rules.ts`](../src/lib/order-rules.ts) and are enforced again in the database.

1. `hungry_checkout_order` checks prices, stock, coupons, opening hours and the subscription, and creates the order once per attempt.
2. The countdown starts when the payment is confirmed. It is an estimate: only the canteen can mark food Ready.
3. The pickup code is checked on the server when the order is handed over.

### Faculty events

Request → quotation → confirmation → published with an event code → tokens → serving. Only approved faculty can send requests. Students, faculty and guests of the canteen can join with the event code. Wrong codes are limited.

### Refunds

Nothing refunds a payment by itself. A customer asks in the app, an admin opens a request from an email, or the system opens one: when paid food was not ready in time or can't be made, when a payment arrives after its order was cancelled, or when one subscription was paid twice. Only an admin can approve it (`hungry_approve_refund`, enforced again by the `hz_guard_refund` trigger); `AUTOMATIC_REFUNDS` in `src/lib/refund-mode.ts` then decides who sends the money. It is on: an approved refund is sent through Razorpay at once. If Razorpay does not allow that for the account, or when it is off, the admin refunds the payment in the Razorpay Dashboard, `refund.created` marks the approved refund as initiated (matched by payment ID, because a Dashboard refund carries no note) and `refund.processed` completes it with Razorpay's own amount. When the server sends it, it sends the refund with its own ID as Razorpay's `receipt` (so asking twice pays once). Before approving in that mode, the server reads the payment's refunds: a 403 there means Razorpay gives this account's key no access to refunds, so nothing is approved or announced. It stays in progress until the verified webhook, or a status check with Razorpay, confirms it (`hungry_finish_refund`). Refunds made directly in Razorpay are recorded too, and money under refund is held back from the canteen's balance. The code is in `src/lib/refunds.server.ts`. The student-facing order details expose refund status, and configured transactional email updates are sent for refund events.

### Website help and HUNGRY AI Scan

The landing page has a help assistant with English, Hindi and Kannada answers. HUNGRY AI Scan is in the code but hidden from customers in Version 1.0 (`src/routes/_authenticated/app.tsx`).

## Data and trust boundaries

| Boundary | Responsibility |
| --- | --- |
| Browser | Render interfaces, collect user input and call user-scoped reads or server functions. Do not treat browser state as authorization or payment proof. |
| Authentication | Supabase Auth provides user identity; role and canteen ownership checks gate dashboard access and actions. |
| PostgreSQL | Stores application records. RLS policies restrict authenticated reads and writes; server workflows enforce multi-step domain rules. |
| Server functions/API | Validate input and authorization, run privileged integrations and keep secret keys out of browser code. |
| Payment provider | Razorpay handles online payment/refund processing. Verified callbacks/webhooks determine the confirmed provider state. |
| Storage | Supabase Storage serves configured product assets. Private documents require private buckets, object-level policies and authorized server-side access. |

Review the relevant SQL migration and Supabase policy before enabling a new data flow. Never expose Supabase service-role credentials, Razorpay secrets, SMTP passwords or personal government documents in public buckets or client bundles.

## Repository conventions

- Add schema changes as incremental SQL migrations under `drizzle/migrations/` and keep `drizzle/schema.ts` aligned.
- Keep privileged writes and third-party secrets on the server; use RLS and explicit role/ownership checks.
- Treat payment and refund status as provider-confirmed state and make webhook handling safe to retry.
- The owner and staff dashboards support English, Hindi, Kannada, Tamil and Malayalam. New texts need all five.
- Use the [setup guide](SETUP.md) for local environment and service configuration. Historical SQL files under `database/` are not a substitute for the current Drizzle migration history.

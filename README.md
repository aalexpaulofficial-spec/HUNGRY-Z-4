<p align="center">
  <img src="public/HUNGRY%20Z%20Q%20LOGO.png" alt="HUNGRY Z" width="104" />
</p>

<h1 align="center">HUNGRY Z — Version 1.0</h1>

<p align="center"><strong>Smart campus food ordering, canteen operations and faculty events in one platform.</strong></p>

<p align="center">A <a href="https://www.flamesone.com/"><strong>FLAMESONE</strong></a> Product</p>

<p align="center">
  <a href="https://www.hungryz.in/">Live product</a> ·
  <a href="docs/RELEASE-NOTES-v1.0.0.md">Release notes</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="docs/WORKFLOWS.md">Workflows</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/SETUP.md">Setup</a>
</p>

<p align="center">
  <img alt="HUNGRY Z version 1.0.0" src="https://img.shields.io/badge/HUNGRY%20Z-v1.0.0-c8101e">
  <a href="LICENSE"><img alt="Proprietary license" src="https://img.shields.io/badge/License-PROPRIETARY-red"></a>
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white">
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-PostgreSQL-3fcf8e?logo=supabase&logoColor=white">
  <img alt="Razorpay" src="https://img.shields.io/badge/Razorpay-Payments-0c2451">
  <img alt="Vercel" src="https://img.shields.io/badge/Vercel-Hosting-000000?logo=vercel&logoColor=white">
</p>

Customers see their canteen's live menu, order ahead, pay online or at the counter, and collect with a pickup code. Canteens run their orders, staff, menu and billing from one dashboard. Faculty arrange events with their canteen. HUNGRY Z adds **₹0 platform fee** to food orders.

<p align="center">
  <img src="docs/screenshots/landing-desktop.png" alt="HUNGRY Z landing page on desktop" width="780" />
</p>
<p align="center">
  <img src="docs/screenshots/landing-mobile.png" alt="HUNGRY Z landing page on a phone" width="260" />
</p>

## The six user roles

| Role | Where | What they do |
| --- | --- | --- |
| **Student** | `/app` | Order Dine In or Parcel, pay, follow the order, collect it, join events with an event code |
| **Faculty** | `/app` | Everything a student does; once approved by an administrator, also request events from the canteen |
| **Guest** | `/app` | Order and join events, like a student |
| **Canteen owner** | `/canteen` | Run orders, menu, staff, counters, opening hours, offline billing, events and reports |
| **Canteen staff** | `/canteen` | Prepare and hand over the orders of their own counter, and serve event tokens |
| **Administrator** | `/admin` | Approve canteens and faculty, decide refunds, manage subscriptions, support and reports |

Step-by-step flows for each role are in [docs/WORKFLOWS.md](docs/WORKFLOWS.md).

## Features

**Ordering**
- Live menu, stock and opening hours; favourites; coupons; optional parcel charge.
- Online payment through Razorpay, or Pay at Counter with a live 10-minute payment timer for the customer, owner and staff.
- One countdown from payment to ready, and a pickup code with QR for collection.
- Orders split over several counters, collected at one common counter or at each counter.

**Payments, cancellations and refunds**
- Unpaid online orders end after 5 minutes, and unconfirmed counter orders after 10 minutes. The canteen has 30 more minutes to record a counter payment that was really made.
- A paid order that is not marked Ready within 10 minutes after its food time is cancelled, and a full refund request opens by itself.
- An administrator decides every refund. No refund is sent without that approval.

**Canteen operations**
- Order board, bill printing, menu with photos, opening hours, staff accounts, analytics and PDF reports.
- Offline POS that keeps bills on the device and syncs them when the internet is back.
- Owner and staff dashboards in English, Hindi, Kannada, Tamil and Malayalam.

**Faculty events**
- Request, quotation, approval, publishing, access codes, event tokens and serving counts.

**Platform**
- Customer subscriptions with invoices. Canteens pay no subscription.
- In-app and push notifications, transactional email, and installable apps for customers, owners and staff.

HUNGRY AI Scan (food recognition) is in the code but is **not switched on for customers** in Version 1.0.

## Technology

| Area | Used |
| --- | --- |
| Application | React 19, TypeScript, TanStack Start and Router, Vite |
| Interface | Tailwind CSS, Radix UI, Lucide, GSAP, Motion |
| Data, sign-in, files, live updates | Supabase: PostgreSQL, Auth, Row Level Security, Realtime, Storage, Edge Functions |
| Payments | Razorpay Checkout, Payments API and signed webhooks |
| Email | Resend over SMTP |
| Hosting | Vercel |
| Tests | Vitest, Testing Library, PGlite (a real PostgreSQL in memory) |

## Project structure

```text
src/
  routes/               Pages: landing, sign-in, dashboards, legal pages
  routes/api/public/    Razorpay webhook and scheduled endpoints
  components/
    foodexa/            Landing page and shared customer parts
    canteen/            Owner and staff dashboards
    admin/              Admin dashboard
    events/             Faculty events
    maps/  ui/          Maps and base controls
  lib/                  Business rules, server functions and integrations
  content/              Website and legal text
  integrations/         Supabase clients and generated types
  test/                 Automated tests
drizzle/migrations/     Database changes, in order
database/               Original schema, health check and release check (SQL)
supabase/               Edge Functions and sign-in email templates
public/                 Icons, app manifests, service worker
docs/                   Workflows, architecture, setup, notifications, release notes
```

## Installation

For authorised developers only. See [LICENSE](LICENSE).

You need Node.js 24, access to the Supabase project, and test keys for the services you want to try.

```bash
git clone https://github.com/aalexpaulofficial-spec/HUNGRY-Z-4.git
cd HUNGRY-Z-4
npm install
cp .env.example .env.local   # then fill in your own values
npm run dev
```

| Command | Does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm test` | Run all automated tests |
| `npm run build` | Build for production |
| `npm run preview` | Open the production build locally |

Every setting, and how Supabase, Razorpay, Resend and Vercel are connected, is explained in [docs/SETUP.md](docs/SETUP.md).

## Security

- Row Level Security limits every table. Orders, payments, refunds and approvals change only through server functions and database functions.
- A payment counts only after the server has checked Razorpay's signature and read the payment from Razorpay.
- The administrator needs a password and a code from an authenticator app.
- Secrets live only in Vercel and Supabase settings. This repository contains variable names, never values.

Report a security problem privately: see [SECURITY.md](SECURITY.md).

## Support and licence

Support: **official@flamesone.com**

HUNGRY Z is proprietary software. No permission to use, copy, change or distribute it is given without written authorisation. See [LICENSE](LICENSE).

**Copyright © 2026 HUNGRY Z — A FLAMESONE Product. All Rights Reserved.**

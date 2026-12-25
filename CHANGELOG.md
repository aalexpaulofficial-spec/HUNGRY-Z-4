# Changelog

Notable changes to HUNGRY Z are recorded here. Versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-25

The first official, stable release. Full summary: [release notes](docs/RELEASE-NOTES-v1.0.0.md).

### Ordering and payments
- Dine In and Parcel orders with live menu, stock, coupons and optional parcel charge.
- Online payment through Razorpay with signature checks, payment lookup and signed webhooks.
- Pay at Counter: the canteen confirms the payment first. Live 10-minute timer for customers, owners and staff.
- 30 minutes to recover a counter payment that was made but confirmed late.
- One countdown to the food time, a pickup code with QR, reminders and invoices.
- Paid orders not marked Ready within 10 minutes after the food time are cancelled, and a full refund request opens.
- Refunds decided by an administrator, with tracking and emails.
- Customer subscriptions with invoices and reminders.

### Canteens
- Owner dashboard: order board, menu, opening hours, bills, analytics, PDF reports and search.
- Several counters with common or individual collection.
- Staff accounts limited to their counter, with optional payment rights.
- Offline POS with bills kept on the device until they sync.
- English, Hindi, Kannada, Tamil and Malayalam.

### Faculty events
- One-time faculty approval, requests, quotations, publishing, event codes, tokens and serving counts.
- Limits on wrong event codes and pickup codes.

### Administration
- Approvals, refunds, coupons, subscriptions, support inbox, alerts and business reports.
- Two-step login with an authenticator app.

### Platform
- In-app and push notifications, transactional email, and installable customer, owner and staff apps.
- "A product of FLAMESONE" shown first on the landing page, linked to flamesone.com.
- New icons and names for the three installed apps: HUNGRY Z, HUNGRY Z Canteen and HUNGRY Z Staff.
- Smaller downloads and faster loading.

### Repository
- New README, workflows, architecture, setup, release notes and verification report.
- Read-only SQL check that compares the live database with this version.
- Removed unused video frame archives (14 MB), duplicate icons and outdated planning notes.

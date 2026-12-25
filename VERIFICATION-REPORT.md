# HUNGRY Z — Version 1.0 verification report

25 December 2026. Checks were made on the Version 1.0 code and, read-only, on the live site. No live order, payment or customer record was used or changed.

## Result

| Check | Result |
| --- | --- |
| Automated tests | 894 of 894 passed |
| Type check and production build | Passed |
| Public pages: 18 pages at 320, 375, 768, 1024 and 1440 px | 90 of 90 passed: nothing runs off the screen, no page errors |
| Three apps in Chrome: name, icon, start page, install check | Passed, no install errors |
| Live site: 21 addresses | All answer normally |
| Live payment webhook without a signature | Refused (401) |
| Live security headers and secure redirect | Present |
| Keys, passwords or private emails in files sent to the browser | None found |
| Keys or passwords in the repository and its whole history | None found |

In the previous full run one test (printing a bill before completing the order) failed: the button it waits for did not appear within the test's one-second limit while other checks were running on the same computer. It then passed twice on its own, and the full run was repeated with nothing changed: all 894 passed. That repeat is the result shown here.

## Automated tests by area

Payment, order, staff, event and refund rules are tested against a real PostgreSQL in memory with the HUNGRY Z database scripts applied. Razorpay and email are simulated.

| Area | Tests | Result |
| --- | --- | --- |
| Security, roles and sign-in | 82 | Passed |
| Payments, cancellations and refunds | 292 | Passed |
| Orders, billing and offline POS | 70 | Passed |
| Subscriptions and business reports | 37 | Passed |
| Faculty events | 91 | Passed |
| Staff | 56 | Passed |
| Notifications and email | 71 | Passed |
| Database synchronisation | 11 | Passed |
| Languages | 38 | Passed |
| Installed app and offline use | 57 | Passed |
| Screens, website and other rules | 89 | Passed |
| **Total** | **894** | **Passed** |

## The six roles

| Role | Checked by automated tests |
| --- | --- |
| Student, faculty, guest | Ordering, payment limits, countdown, pickup code, cancellation, refund requests, events, invoices |
| Canteen owner | Login, order board, payment confirmation and recovery, Ready, collection, bills, menu, hours, offline POS, languages |
| Canteen staff | Login, own counter only, payment rights, Ready, collection, event tokens |
| Administrator | Two-step login, approvals, refunds, support, alerts, reports |

## Changed in the final step

- The landing page opens with "A product of FLAMESONE", then HUNGRY Z and Smart Campus Food Ordering. FLAMESONE links to flamesone.com. The rest of the page is unchanged.
- New installed app icons: the red H on white with ORDER, CANTEEN or STAFF. The apps install as HUNGRY Z, HUNGRY Z Canteen and HUNGRY Z Staff.
- Unused files removed: video frame archives (14 MB), duplicate icons and old planning notes. Nothing used them.
- Documentation rewritten.
- No change to orders, payments, refunds, subscriptions, the database or the dashboards.

## Not checked, needs a real person or account

1. A real online payment, and a real refund through Razorpay
2. The logged-in dashboards on the live site, for each of the six roles
3. Emails arriving in real inboxes, and push notifications on real phones
4. Two people tapping at the same moment on two real devices
5. Hindi, Kannada, Tamil and Malayalam wording by native speakers
6. The live database against this version: run [`database/release-check.sql`](database/release-check.sql) in Supabase. It only reads.
7. Installing and updating the three apps on a real Android phone, iPhone and computer

## Known points

- HUNGRY AI Scan is hidden from customers.
- The refund policy says an administrator makes each refund "by hand". In the app, the administrator approves it and HUNGRY Z then sends it through Razorpay. The decision is still always made by an administrator.

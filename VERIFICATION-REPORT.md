# HUNGRY Z: verification report

24 December 2026. All order, payment, email and event tests ran on a local copy of the site with a test database, a mock Razorpay and a mock mail server. No live data was used or changed. **Nothing in this report is deployed yet.**

## Testing summary

| Testing Summary | Actual Count |
|---|---|
| Total test cases | 1393 |
| Initially passed | 1306 |
| Initially failed | 40 |
| Issues identified | 53 |
| Issues fixed | 53 |
| Issues remaining | 0 known |
| Final passed | 1381 |
| Final failed | 0 |
| Pending or blocked tests | 12 |
| Not executed | 12 (the same pending tests) |
| Final pass percentage | 100% of the 1381 tests run; 99.1% of all 1393 |

35 automated tests were written after the first full run, so they are in the total but not in "initially passed" or "initially failed".

| Kind of test | Run | Initially failed | Finally passed |
|---|---|---|---|
| Automated tests | 590 | 11 | 590 |
| Manual workflow checks in the browser | 90 | 15 | 90 |
| Screen layout checks measured in the browser | 695 | 14 | 695 |
| Read-only checks of the live site and domains | 6 | 0 | 6 |
| Tests needing outside access | 0 of 12 | – | – |

The 11 automated failures were old tests that still expected the previous order flow. They were updated, not product faults. Type check and production build also pass. The code style checker still reports many formatting differences; they do not affect the site.

## Tests that need outside access (not run)

1. Real UPI payment through Razorpay
2. Real Razorpay refund and its webhook
3. Delivery to real inboxes (Gmail, Outlook)
4. Push notifications on real phones
5. Installing the Staff App on Android and iPhone
6. Photo upload to Supabase storage, including event pictures
7. Real sign-up, verification, reset emails and Google login
8. Two separate physical devices at the same time
9. Razorpay Dashboard webhook settings
10. Forwarding of official@flamesone.com
11. Indian-language wording checked by native speakers
12. Migrations 0046, 0048 and 0047 on the live database

## Issues found and fixed

Every fix below was retested, by an automated test, in the browser, or both, and passed. Final status of each: **Fixed, waiting for deployment**.

| # | Dashboard or feature | Original problem | Root cause | Fix | Retest |
|---|---|---|---|---|---|
| 1 | Counter orders | Food was prepared before payment | The countdown started when the order was placed | Orders wait under Awaiting Payment until the owner confirms | Passed |
| 2 | Counter orders | No 10-minute payment limit | No deadline existed | Database cancels, notifies and returns stock after 10 minutes | Passed |
| 3 | Counter orders | Pickup code shown before payment | The code was sent with every order | Code is hidden until payment is confirmed | Passed |
| 4 | Staff Dashboard | Staff could take or collect unpaid counter orders | The staff rule allowed counter payment | Staff see and hand over paid orders of their own counter only | Passed |
| 5 | Checkout | No parcel charge | Not built | Owner sets a charge; shown before confirming and on the bill | Passed |
| 6 | Refunds | Counter payments could not be refunded | Only Razorpay refunds existed | Admin approves, canteen gives the money and confirms | Passed |
| 7 | Analytics | UPI and counter totals were mixed | One total for all payments | Separate totals; Razorpay fees on Razorpay payments only | Passed |
| 8 | Analytics | Unpaid orders counted; refund state wrong | Status was not checked | Only confirmed payments count | Passed |
| 9 | Owner Dashboard | Order sections depended on bill printing | Sections used the print state | Sections use payment and collection state | Passed |
| 10 | Owner Dashboard | Today's count included unpaid orders | No payment check | Paid orders only | Passed |
| 11 | Support | Messages were only emailed; no status, reply or admin page; staff could not write | Not built | Live Support page in Admin with replies by email and app | Passed |
| 12 | Support | Error shown although the message was saved | A mail failure was treated as a failed save | Saving and mailing are separate | Passed |
| 13 | Support | Owners could read customers' support messages | Database read rule too wide | Rule narrowed | Passed |
| 14 | Staff login | Staff were signed out after 12 hours | Fixed session length | 30 days, or until logout or revocation | Passed |
| 15 | Staff email | Link opened the web login | Old link | Button opens the Staff App page with install steps | Passed |
| 16 | Razorpay | Endless retries for a payment that matches no order | The webhook answered with an error | Recorded and answered normally | Passed |
| 17 | Bills | Bill could be downloaded for unpaid orders | No payment check | Blocked until paid | Passed |
| 18 | Registration email | Wrong details in the email | A value was passed in the wrong place | Corrected | Passed |
| 19 | Help and legal pages | Described the old order flow | Not updated | Rewritten for the current flow | Passed |
| 20 | Admin alerts | False "pages are crashing" alert | Normal closed page loads were counted | Only real failures count | Passed |
| 21 | Staff Dashboard | Completed list included cancelled orders | Everything finished was counted | Collected orders only | Passed |
| 22 | Order label | Cancelled unpaid order said Pending | Payment state shown without order state | Says Not paid | Passed |
| 23 | Reminders | "1 minutes" | Plural always used | Corrected | Passed |
| 24 | Payments | One order paid twice was never reported | Second payment was ignored | Admin is told once and can refund it | Passed |
| 25 | Parcel charge | Field showed two boxes | Two styles applied | One box | Passed |
| 26 | Owner Dashboard | Selected order section off the phone screen | The row did not scroll | Scrolls into view | Passed |
| 27 | Analytics chart | Axis showed ₹1 twice | Rounded steps | Whole, distinct steps | Passed |
| 28 | Languages | Some owner texts stayed in English | Texts built from parts | Translated, and a test now checks them | Passed |
| 29 | Privacy | Any signed-in user could read a canteen's contact email | Whole table was readable | That column is private (0047) | Passed |
| 30 | Emails | Ten email layouts ran off a phone screen | Long words did not wrap | They wrap | Passed |
| 31 | Install page | Two back buttons overlapped | General button drawn on top | One button | Passed |
| 32 | Installed apps | iPhone used the customer icon for Staff and Canteen apps | One shared icon | Own name and icon for each app | Passed |
| 33 | Faculty Events | Canteen owners could not create events | Not built | Create event form; appears for faculty at once | Passed |
| 34 | Faculty Events | Students and guests could see events, get notices and tokens | Access rule included them | Faculty only, in the page, the server and the database | Passed |
| 35 | Faculty Events | Events hard to find | Only in the menu and profile | Own tab, Home section and side menu, for faculty only | Passed |
| 36 | Faculty Events | Quotation answers went to the faculty member, not the canteen | Wrong recipient | Sent to the canteen | Passed |
| 37 | Faculty Events | Organizer got two "published" notices | Two rules both applied | One notice | Passed |
| 38 | Faculty Events | No way to complete an event | Not built | Complete event button; nothing is issued or served afterwards | Passed |
| 39 | Faculty Events | Approving extra places failed or wiped the agreed food | Only current menu prices were accepted | Agreed food and prices are kept and the budget updated | Passed |
| 40 | Faculty Events | Editing a published event said "updated" but changed nothing | No check that anything was saved | Refused with a clear message, or saved for the canteen's own events | Passed |
| 41 | Faculty Events | A message-only request could not be edited | The form demanded a dish | Dish or message is enough | Passed |
| 42 | Faculty Events | Owner not told about extra-place requests | No notice existed | Notice added | Passed |
| 43 | Faculty Events | List updated only every 15–60 seconds | It was only refreshed on a timer | Live updates | Passed |
| 44 | Faculty Events | Past dates accepted | No check | Refused | Passed |
| 45 | Faculty Events | Token holders not told of a cancellation; tokens still usable | No notice or check | Both added | Passed |
| 46 | Faculty Events | Token counts wrong above 1,000 tokens; no search | The database returns 1,000 rows at a time | All tokens loaded, search added | Passed |
| 47 | Faculty Events | Messages vanished within 15 seconds | The refresh cleared them | Kept | Passed |
| 48 | Faculty Events | Text promised a QR code that is not shown | Old text | Says token number | Passed |
| 49 | Faculty Events | Publishing could be refused by the database | The server's right to number events was only implied | Granted in 0048 | Passed |
| 50 | Faculty Events | Revised quotation lost hand-added dishes and special prices after a refresh | Kept only in the open page | Starts from the last quotation sent | Passed |
| 51 | Faculty Events | Two fast clicks showed "code already in use" | The form was sent twice | Second click ignored | Passed |
| 52 | Faculty Events | "Events" label spilled out of the bottom bar at 320 px | Sixth button left too little room | Tighter spacing on small phones | Passed |
| 53 | Owner Events page | Token count ran off a 320 px screen in Kannada, Tamil and Malayalam | The row could not wrap | It wraps | Passed |

## Manual workflow checks

"First run" shows the result before any fix. All passed on the final run.

### Login and access

| # | Check | First run | Final |
|---|---|---|---|
| 1 | Wrong customer login refused | Passed | Passed |
| 2 | Customer login | Passed | Passed |
| 3 | Admin login refuses a student account | Passed | Passed |
| 4 | Wrong owner code refused | Passed | Passed |
| 5 | Owner login | Passed | Passed |
| 6 | Staff first login forces a new code | Passed | Passed |
| 7 | Revoking a staff member signs them out | Passed | Passed |
| 8 | Staff calling the server directly (14 attempts) refused | Passed | Passed |
| 9 | Another student calling the server directly (15 attempts) refused | Failed | Passed |
| 10 | Visitor without login (5 attempts) refused | Passed | Passed |

### Checkout and subscription

| # | Check | First run | Final |
|---|---|---|---|
| 11 | Order Type and Payment Method are separate; parcel charge shown before confirming (₹60 → ₹70) | Passed | Passed |
| 12 | No subscription: UPI order blocked | Passed | Passed |
| 13 | No subscription: counter order blocked | Passed | Passed |
| 14 | Buy a plan and get the invoice | Passed | Passed |
| 15 | Expired subscription blocks ordering | Passed | Passed |
| 16 | Connection lost during payment recovers | Passed | Passed |

### Orders

| # | Check | First run | Final |
|---|---|---|---|
| 17 | Dine In + UPI, start to finish | Passed | Passed |
| 18 | Parcel + UPI, start to finish | Passed | Passed |
| 19 | Dine In + Counter, start to finish; the other counter's staff cannot see it | Passed | Passed |
| 20 | Parcel + Counter, start to finish | Passed | Passed |
| 21 | Failed payment, email, retry | Passed | Passed |
| 22 | Duplicate webhooks give one order and one notice | Passed | Passed |
| 23 | Confirm Payment pressed twice counts once | Passed | Passed |
| 24 | Wrong pickup code refused | Passed | Passed |
| 25 | Mark Collected pressed twice counts once; collector recorded | Passed | Passed |
| 26 | Notice when the countdown ends | Passed | Passed |
| 27 | Reminder after 10 minutes | Passed | Passed |
| 28 | Wording of remaining minutes | Failed | Passed |
| 29 | Unpaid UPI order expires and returns stock | Passed | Passed |
| 30 | Counter order not paid in 10 minutes is cancelled and returns stock | Passed | Passed |
| 31 | Label of a cancelled, never-paid order | Failed | Passed |
| 32 | Payment arriving after cancellation creates a refund request | Passed | Passed |
| 33 | Same order really paid twice is reported to the admin | Failed | Passed |
| 34 | Mark Uncollected after closing | Passed | Passed |
| 35 | Closed canteen | Passed | Passed |
| 36 | Countdown correct after a reload | Passed | Passed |
| 37 | Order sections reachable on a phone | Failed | Passed |

### Money and refunds

| # | Check | First run | Final |
|---|---|---|---|
| 38 | Three Razorpay refund webhooks give one completion email with tracking link | Passed | Passed |
| 39 | Counter refund: request, approval, money given, email | Passed | Passed |
| 40 | Totals exact: UPI ₹250, counter ₹70, never-paid ₹0 | Passed | Passed |
| 41 | Offline POS ₹80 kept separate | Passed | Passed |
| 42 | Analytics chart scale | Failed | Passed |

### Owner, staff, admin, install

| # | Check | First run | Final |
|---|---|---|---|
| 43 | Owner credentials created and emailed | Passed | Passed |
| 44 | Staff created; welcome email with ID, code, canteen, counter, app button | Passed | Passed |
| 45 | Staff Completed list shows collected orders only | Failed | Passed |
| 46 | Support messages from student, owner and staff appear live in Admin | Passed | Passed |
| 47 | Admin reply by email and in the app | Passed | Passed |
| 48 | Parcel charge: 500 refused, 15 saved | Passed | Passed |
| 49 | Parcel charge field display | Failed | Passed |
| 50 | Canteen registration with map pin, approval, credentials | Passed | Passed |
| 51 | Switch canteen | Passed | Passed |
| 52 | Admin alert only for real page failures | Failed | Passed |
| 53 | Landing page: 8 menu targets and 11 internal links | Passed | Passed |
| 54 | Installed name and icon differ for Customer, Canteen and Staff apps | Failed | Passed |
| 55 | Back button on install page | Failed | Passed |
| 56 | Dashboard texts in five languages | Failed | Passed |
| 57 | Dark theme | Passed | Passed |

### Faculty Events

| # | Check | First run | Final |
|---|---|---|---|
| 58 | Owner creates and publishes an event | Failed | Passed |
| 59 | Faculty Home and Events show it at once, with a notice | Passed | Passed |
| 60 | Student sees no event, notice or menu item, even with an event link | Passed | Passed |
| 61 | Wrong access code refused | Passed | Passed |
| 62 | Right access code opens the details | Passed | Passed |
| 63 | Token requested twice gives one token | Passed | Passed |
| 64 | Owner sees the token live | Passed | Passed |
| 65 | Token served once; the faculty member's open screen changes to Served | Passed | Passed |
| 66 | Served quantities saved | Passed | Passed |
| 67 | Owner edits a published event; faculty see it live | Passed | Passed |
| 68 | Capacity 0 refused | Passed | Passed |
| 69 | Past date refused | Passed | Passed |
| 70 | Request without food or message refused | Passed | Passed |
| 71 | Faculty request reaches the owner | Passed | Passed |
| 72 | Owner accepts the request | Passed | Passed |
| 73 | Quotation with dishes added by hand | Passed | Passed |
| 74 | Incomplete quotation line refused | Passed | Passed |
| 75 | Faculty asks for changes; the owner gets the note | Passed | Passed |
| 76 | Owner revises the quotation after a refresh | Failed | Passed |
| 77 | Faculty approves | Passed | Passed |
| 78 | Owner publishes | Passed | Passed |
| 79 | Extra places keep the agreed food and price | Passed | Passed |
| 80 | Owner completes the event; faculty see it live | Passed | Passed |
| 81 | Each notice reaches the right person once | Passed | Passed |
| 82 | No token after completion | Passed | Passed |
| 83 | Student calling the server directly (18 attempts) refused | Passed | Passed |
| 84 | Another faculty member calling organizer actions directly (10 attempts) refused | Passed | Passed |
| 85 | Extra tokens approved and issued | Passed | Passed |
| 86 | Access code already in use refused | Passed | Passed |
| 87 | Publish pressed twice creates one event | Failed | Passed |
| 88 | Deleting an event tells people who hold a token | Passed | Passed |
| 89 | Notice link opens the event | Passed | Passed |
| 90 | No unexpected browser or server errors | Passed | Passed |

## Screen layout checks

| Area | Checks | Failed first | Final |
|---|---|---|---|
| Public pages, 15 × 8 widths | 120 | 0 | Passed |
| Staff login, 8 widths | 8 | 0 | Passed |
| Owner Dashboard, 12 sections × 5 languages × 5 widths | 300 | 0 | Passed |
| Admin Dashboard, 13 tabs × 7 widths | 91 | 0 | Passed |
| Customer Dashboard, 12 screens × 4 widths | 48 | 0 | Passed |
| Emails, 24 types × 4 widths | 96 | 10 | Passed |
| Faculty Events page, 7 widths | 7 | 1 | Passed |
| Owner Events page with every event state, 5 languages × 5 widths | 25 | 3 | Passed |

## Live site and domain checks (read-only)

- Live pages answer normally
- Unsigned Razorpay webhook is refused (401)
- Unpaid-order cleanup address answers
- Test preview page is not public (404)
- Sender domain hungryz.in has DKIM and DMARC records
- flamesone.com has a mail server and SPF record

## Supabase SQL: what to run and when

Run each file complete, in Supabase > SQL Editor. None deletes data, and each can be run again safely.

| Order | File | When | Expected result |
|---|---|---|---|
| 1 | [0046_counter_payment_confirmation_and_support.sql](drizzle/migrations/0046_counter_payment_confirmation_and_support.sql) | Before deployment | Every line says READY |
| 2 | [0048_faculty_events_for_faculty_only.sql](drizzle/migrations/0048_faculty_events_for_faculty_only.sql) | Before deployment, after 0046 | READY |
| – | Deploy the new version | After 1 and 2 | – |
| 3 | [0047_canteen_email_private.sql](drizzle/migrations/0047_canteen_email_private.sql) | After deployment | `email_is_private` and `name_still_readable` are true |

0047 comes last because the version that is live now still reads that column.

## Settings

- **Razorpay:** nothing to change. Keep the webhook address, secret and events. The site never starts a refund itself.
- **Vercel:** nothing new to add.
- **official@flamesone.com:** mail sent straight to this address goes to your Hostinger mailbox, not to the Admin Dashboard. Messages sent from inside HUNGRY Z do reach the dashboard. If you want forwarding, set it in Hostinger and send a test mail.
- **After deployment:** make one small real payment and one real refund, and install the Staff App on one Android phone and one iPhone.

## Faculty Events: good to know

- Events have no online payment in HUNGRY Z. The app shows the budget; the faculty member and canteen settle it directly.
- Anyone can choose "Faculty" when signing up; there is no proof of it. The 7-digit event code is the second check, so share it only with invited people.
- Students can no longer get a token, even with the code. Tokens already given stay valid while the event runs.
- A person holding a direct token link can still open that token page.

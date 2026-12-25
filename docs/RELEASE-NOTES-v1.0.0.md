# HUNGRY Z — Version 1.0 (`v1.0.0`)

**25 December 2026.** The first official, stable release of HUNGRY Z, a [FLAMESONE](https://www.flamesone.com/) Product.

## What it does

HUNGRY Z connects students, faculty and guests with their campus canteen. Customers order ahead, pay online or at the counter, and collect with a pickup code. The canteen runs everything from one dashboard, and an administrator oversees payments, refunds and approvals.

## Highlights

- **Six roles:** student, faculty, guest, canteen owner, canteen staff and administrator.
- **Ordering:** live menu and stock, Dine In and Parcel, coupons, one countdown, pickup code and QR.
- **Payments:** Razorpay with server checks, or Pay at Counter with a live 10-minute timer on every screen.
- **Fair cancellations:** late paid orders are cancelled by themselves and a full refund request opens. An administrator decides every refund.
- **Counters:** collect everything at one counter, or each part at its own.
- **Staff accounts** limited to their own counter.
- **Offline POS** that syncs when the internet is back.
- **Faculty events** with quotations, event codes and tokens.
- **Five dashboard languages:** English, Hindi, Kannada, Tamil and Malayalam.
- **Subscriptions** with invoices for customers; free for canteens.
- **Security:** Row Level Security, server-checked payments and two-step administrator login.
- **FLAMESONE** leads the landing page and links to flamesone.com.
- **New app icons:** the red H logo with ORDER, CANTEEN or STAFF for the three installed apps.

## Good to know

- HUNGRY AI Scan is in the code but not switched on for customers.
- Events have no online payment in HUNGRY Z.
- The customer app is in English.

## Installed app icons and names

| App | Icon | Name | Opens |
| --- | --- | --- | --- |
| Student, faculty, guest | H logo + ORDER | HUNGRY Z | Customer app |
| Canteen owner | H logo + CANTEEN | HUNGRY Z Canteen | Canteen owner login |
| Canteen staff | H logo + STAFF | HUNGRY Z Staff | Staff login |

New installations show the new icon at once. Apps that are already installed:

- **iPhone and iPad:** the icon never changes by itself. Delete the app from the home screen, open the site in Safari, then Share → Add to Home Screen.
- **Android:** Chrome updates it by itself after the app has been opened, usually within a few days, and may ask first. To get it now, uninstall the app and install it again.
- **Computer:** Chrome and Edge update it after the app has been opened, and may ask first. Or uninstall and install again.

Before a canteen reinstalls its app, all Offline POS bills must be synced. Bills that are not synced exist only on that device.

## Upgrading

All database changes up to `0066` must be in place. `database/release-check.sql` confirms it. There is no new SQL in this release beyond that.

See the [changelog](../CHANGELOG.md) and the [verification report](../VERIFICATION-REPORT.md).

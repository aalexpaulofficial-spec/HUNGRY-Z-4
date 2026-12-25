# HUNGRY Z — Version 1.0 workflows

How each of the six roles uses HUNGRY Z, and the rules that apply. The rules are enforced by the server and the database, not only by the screens.

## Student, faculty and guest: ordering food

1. Sign up, verify the email address (or use Google), and choose a canteen from the public list or with its canteen code.
2. Add food, choose **Dine In** or **Parcel**, and choose **online payment** or **Pay at Counter**.
3. The first 3 food orders need no subscription. After that an active subscription is needed to place a new order, when an administrator has switched subscriptions on.
4. When the payment is confirmed, the countdown to the food time starts and the pickup code appears.
5. The canteen taps **Ready**. The customer is told, goes to the counter and shows the pickup code or QR.
6. The canteen checks the code and hands over the food. The customer can download the invoice and rate the order.

### Payment time limits

| Order | Time to pay | Then |
| --- | --- | --- |
| Online | 5 minutes | Cancelled. Nothing is charged. |
| Pay at Counter | 10 minutes, shown as a live timer to the customer, owner and staff | Cancelled. For 30 more minutes the canteen can tap **Payment received** if the customer did pay. |

Counter orders are prepared only after the canteen confirms the payment.

### When something goes wrong

| Situation | What happens |
| --- | --- |
| Paid, but not marked Ready within 10 minutes after the food time | The order is cancelled and a full refund request opens by itself |
| Paid, but the canteen can't make it | The canteen taps **Can't make this** and a refund request opens |
| Ready, but not collected | Reminders are sent. The order waits until the canteen closes, then becomes **Uncollected**. No automatic refund. |
| Money arrives after the order was cancelled | The order continues if possible, or a refund request opens |
| Any other problem after payment | The customer asks for a refund in the order |

A paid order can't be cancelled by the customer or the canteen, and an order that is Ready or Collected is never cancelled automatically.

## Canteen owner

1. Apply at `/register-canteen`. After approval, the owner ID and password code arrive by email.
2. Set opening hours, counters, menu, prices, stock and photos.
3. Work through the order board:

| List | Meaning | Next step |
| --- | --- | --- |
| Pay at Counter | Waiting for the customer to pay | **Confirm Payment** |
| Paid Orders | Being prepared | **Ready** |
| Awaiting Collection | Waiting for the customer | Check the pickup code, then complete the order |
| Completed, Cancelled, Uncollected | Finished | — |

4. With several counters, choose how food is collected: everything at one common counter, or each part at its own counter.
5. Use **Offline POS** for walk-in customers. Bills are saved on the device and synced when online.
6. Manage staff, faculty events, analytics and PDF reports.

## Canteen staff

1. The owner creates the account and the counter. Staff sign in with their staff ID and code, and choose a new code at the first login.
2. Staff see only the paid orders of their own counter: **Ready**, then **Mark Collected** with the customer's code.
3. Only staff the owner has allowed can see unpaid counter orders and confirm payments.
4. Staff can check and serve event tokens.
5. The owner can reset a code or remove access at any time.

## Faculty: events

1. An administrator approves the faculty member once.
2. The faculty member sends the canteen a request: date, place, number of people, and dishes or a message.
3. The canteen declines, or sends a quotation. The faculty member asks for changes or confirms.
4. Confirming publishes the event and creates its 7-digit event code.
5. Students, faculty and guests of that canteen enter the code and get one token each, up to the approved number. Wrong codes are limited.
6. The canteen checks each token and records what was served.

Events have no online payment in HUNGRY Z: the faculty member and the canteen settle the cost directly. A canteen can also publish its own event. Drafts, requests and quotations are visible only to the organiser and the canteen.

## Administrator

1. Sign in at `/admin` with a password and a code from an authenticator app.
2. Approve or reject canteens, faculty members and map locations.
3. Decide refund requests. A rejection needs a reason.
4. Manage subscriptions, coupons, support messages and the canteens' visibility.
5. Watch alerts, emails, payments and business reports.

## Refunds

```mermaid
flowchart LR
  A[Request: customer, admin or automatic] --> B{Administrator decides}
  B -- Reject, with a reason --> C[Customer is told why]
  B -- Approve --> D{How was it paid?}
  D -- Online --> E[Sent through Razorpay] --> F[Razorpay confirms] --> G[Completed]
  D -- At the counter --> H[Canteen gives the money back and records it] --> G
```

A refund is shown as completed only after Razorpay, or the canteen for counter money, has confirmed it.

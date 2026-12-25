/**
 * Every HUNGRY Z policy, in one place. The website pages, the pop-ups in the apps, the footer and the sitemap test
 * all read this file. Each statement describes what the service does today: change it together with the feature.
 */
export type LegalSection = { title: string; paragraphs: string[] };
export type LegalDocument = { title: string; intro: string; sections: LegalSection[]; path?: string; description?: string };

export const LEGAL_EMAIL = "official@flamesone.com";

export const privacyPolicy = {
  path: "/privacy",
  title: "Privacy Policy",
  description: "How HUNGRY Z handles account, order, payment, location, event and support information.",
  intro: "This notice explains what information HUNGRY Z, a FLAMESONE Product, handles when you order campus food, pay, run a canteen, take part in a faculty event or ask for support. It applies to students, faculty, guests, canteen owners and website visitors.",
  sections: [
    { title: "1. Who this policy covers", paragraphs: ["HUNGRY Z is operated by FLAMESONE as a website and installable web app for people who use a participating campus canteen. Canteens receive the information they need to prepare, manage and hand over orders."] },
    { title: "2. Information we handle", paragraphs: [
      "Account: your name, email address, role (student, faculty or guest), registration number if you are a student or faculty member, the canteen you choose, favourites and language. If you continue with Google, Google gives us your name, email address and basic profile details. Passwords are handled by our sign-in provider; HUNGRY Z staff cannot see them.",
      "Orders: order number, items, quantities, prices, discount, order type, counter, pickup code, times, status and payment status.",
      "Payments: online payments are made through Razorpay. We receive the payment and refund references, amount and status. Your card, UPI and bank details are entered with Razorpay and are not stored by HUNGRY Z.",
      "Subscriptions: your plan, its dates, invoice number, amount and Razorpay payment reference.",
      "Faculty events: event name, description, date, venue, participant count, seven-digit event access code, requested food and instructions, and an optional logo. The canteen's reply can include quantities, prices and an estimated budget. Participants receive a four-digit token, and we record its status and times.",
      "Canteen owners: the owner's name, email address, phone number, canteen name, institution, address, map position, canteen photo and notes, and later the menu, prices, opening hours, visibility and bills. The owner password code is stored only in a scrambled form that cannot be read back.",
      "Support: messages, reports and ratings you send, with your name and email address.",
      "Technical: our providers process your IP address and browser details to deliver and protect the service. We use a scrambled form of the IP address to limit repeated owner sign-in and upload attempts.",
    ] },
    { title: "3. Location", paragraphs: ["If you allow it, your device's location is used on the Payment and Track Order pages to show where you are and the walking route to your canteen. It is used only while that page is open and is not saved by HUNGRY Z. To find the route, a position rounded to about 11 metres is sent through our server to the OpenStreetMap-based routing service run by FOSSGIS e.V., without your name or account details. Map images load directly from OpenStreetMap, which receives your IP address. You can refuse or turn off location at any time and still order."] },
    { title: "4. Notifications and emails", paragraphs: ["If you turn on notifications, your browser gives us a notification address for that device so we can send order and event updates. You can turn them off in HUNGRY Z or in your browser. We also send emails about your account, orders, payments, refunds and events. These are service messages, not advertising."] },
    { title: "5. How information is used", paragraphs: [
      "We use information to sign you in, connect you to a canteen, take and track orders, confirm payments, handle cancellations and refunds, run faculty events, review canteens, give support, prevent misuse and meet legal duties. Refund amount and status are shown in order details.",
      "The website help chat works inside your browser. Its messages are not sent to HUNGRY Z's server or saved as chat history.",
      "We do not sell personal information, and we do not use advertising or tracking analytics on HUNGRY Z.",
    ] },
    { title: "6. When information is shared", paragraphs: [
      "With your canteen: your name, role and order details, so staff can prepare and hand over the order. For events, the faculty member and the canteen see the event, quotation and participation details.",
      "With service providers who process it for us: Supabase (database, sign-in and file storage), Vercel (website hosting), Razorpay (payments and refunds), Resend (email delivery), Google (Google sign-in and fonts), and OpenStreetMap and FOSSGIS (maps and routes). Your browser's own push service delivers notifications.",
      "With authorities, when the law requires it.",
      "Some of these providers may process information outside India, under their own terms and the law that applies to them.",
    ] },
    { title: "7. Retention and security", paragraphs: ["We keep records while your account is open and afterwards only as described in the Account Deletion & Data Retention Policy. Access is limited by account and canteen: a canteen can see only its own orders, and a customer only their own. No online service can promise complete security, so keep your password and one-time codes private."] },
    { title: "8. Your choices and rights", paragraphs: [
      "You can ask to see, correct, update or delete your personal information, withdraw a permission you gave, or raise a complaint. Students, faculty and guests can delete their account in the app. For anything else, email official@flamesone.com from your account's email address. We may need to confirm who you are.",
      "Withdrawing a permission does not undo what was already done with it, and some records must be kept for payments, disputes or legal reasons. Nothing here limits your rights under Indian law, including the Digital Personal Data Protection Act, 2023 as its provisions come into force.",
    ] },
    { title: "9. Young users", paragraphs: ["HUNGRY Z is meant for people allowed to use a participating campus canteen. If you are under 18, use it only with the permission of your parent or guardian. If you believe a child's information was given to us without that permission, contact us and we will review and remove it where required."] },
    { title: "10. Earlier food-scan feature", paragraphs: ["An earlier version offered a food-photo scan. It is not available now, so no food photos are collected. Usage records from that feature may still exist in some accounts and are removed when the account is deleted."] },
    { title: "11. Changes and contact", paragraphs: ["We update this notice when the service or its data practices change, and the text on this page is the current one. For privacy questions or complaints, email official@flamesone.com or see the Grievance & Customer Support Policy."] },
  ],
} satisfies LegalDocument;

export const termsConditions = {
  path: "/terms",
  title: "Terms & Conditions",
  description: "The rules for using HUNGRY Z for campus ordering, payments, faculty events and participation tokens.",
  intro: "These terms apply when you use HUNGRY Z, a FLAMESONE Product, as a student, faculty member, guest, canteen owner or visitor. The other HUNGRY Z policies form part of them.",
  sections: [
    { title: "1. Using HUNGRY Z", paragraphs: [
      "HUNGRY Z lets people who may use a participating campus canteen see its menu, place orders, pay, follow their order and collect it. Faculty can also arrange events with their canteen, and participants can request event tokens.",
      "Give accurate details, use only your own account, and keep your password, pickup codes and event codes private. You are responsible for what is done through your account. Tell us quickly if you think someone else has used it.",
    ] },
    { title: "2. Who sells the food", paragraphs: ["HUNGRY Z is the platform. The canteen you order from prepares and sells the food and is responsible for its menu, prices, ingredients, quality, availability and handover. Always ask the canteen directly about allergies or dietary needs before you order."] },
    { title: "3. Orders and collection", paragraphs: [
      "Choose Dine In or Parcel, and check the canteen, items, quantities, total and payment method before you order. HUNGRY Z does not deliver food: you collect your order at the canteen counter.",
      "An online order reaches the canteen after its payment is confirmed. A Pay at Counter order is prepared only after the canteen confirms that you paid; it is held for 10 minutes and then cancelled. The ready time shown is an estimate. Show your pickup code or QR at the counter when you collect, and do not share it with anyone else.",
      "A canteen can be closed, private or under maintenance. New orders are not accepted while it is closed or under maintenance; orders already placed continue.",
    ] },
    { title: "4. Payments", paragraphs: ["You can pay online through Razorpay when that option is shown, or at the counter. A screenshot or a returned payment screen is not proof of payment: an order is paid only when Razorpay's confirmation is verified or the canteen owner confirms the counter payment. A canteen can add a packaging charge to parcel orders, which is shown before you order. The Payment Policy has the details."] },
    { title: "5. Subscriptions", paragraphs: [
      "Creating an account, signing in and browsing menus are free. Your first 3 food orders need no subscription. After that, students, faculty and guests need an active subscription to place a new food order, whether it is paid online or at the counter. The current plans and prices are shown on the website and in the app before you pay.",
      "A plan is one payment for one fixed period. It starts when Razorpay's confirmation is verified, or when your current plan ends if you renew early. It does not renew by itself and we never charge you automatically. When it ends you cannot place new orders until you renew; orders you have already placed are not affected.",
      "A subscription is for one person and cannot be shared or transferred. It gives access to ordering and does not include the price of food. A canteen can be closed or sold out during your plan. We may change prices or plans, but never for a period you have already paid for.",
    ] },
    { title: "6. Cancellations and refunds", paragraphs: ["Once payment is successful, orders cannot be cancelled directly. If the canteen does not confirm your food in time, the order is cancelled and a full refund request opens by itself. Uncollected orders are not refunded automatically. For other refund requests, contact official@flamesone.com.", "This does not take away a refund the law gives you, for example when the canteen cannot supply your order or the food is unsafe or not what you ordered. A HUNGRY Z administrator reviews each refund request, and an order is shown as refunded only after Razorpay confirms it. The Refund & Cancellation Policy has the details."] },
    { title: "7. Faculty events and tokens", paragraphs: [
      "Only faculty members approved by HUNGRY Z can send a canteen an event request, with the participant count and food needs. The canteen may decline or send a quotation. Faculty may request quotation changes or confirm the quotation. Confirming publishes the event and creates its seven-digit event code. A canteen can also publish its own event.",
      "Students, faculty and guests of that canteen can see a published event. With its event code they get one four-digit token, up to the event's approved capacity. Event tokens are for taking part in the event: they are not food orders, payment or a replacement for checkout. Budgets shown are estimates, not payment requests: event costs are settled directly between faculty and the canteen.",
    ] },
    { title: "8. Coupons", paragraphs: ["A coupon works only while it is active and only under the conditions shown with it, such as a minimum order value, dates or number of uses. It cannot be exchanged for cash."] },
    { title: "9. Fair use", paragraphs: ["Do not place false orders, try to reach another person's or canteen's account, use someone else's payment details without permission, copy or interfere with the service, or use it for anything unlawful. We may limit or close an account that does this."] },
    { title: "10. Availability", paragraphs: ["We work to keep HUNGRY Z running, but maintenance, internet problems or a provider's outage can interrupt it. Features may change over time."] },
    { title: "11. Liability and law", paragraphs: ["To the extent the law allows, HUNGRY Z is not responsible for a canteen's food or conduct, for third-party services, or for losses that could not reasonably be expected. Nothing in these terms removes a right or remedy that the law gives you as a consumer. These terms follow the laws of India."] },
    { title: "12. Changes and contact", paragraphs: ["We may update these terms as the service changes. The text on this page is the current one, and we will ask for your agreement again where the law requires it. Questions: official@flamesone.com."] },
  ],
} satisfies LegalDocument;

export const refundPolicy = {
  path: "/refund-policy",
  title: "Refund & Cancellation Policy",
  description: "When HUNGRY Z orders can be cancelled, how refunds are made and how long they take.",
  intro: "How cancellations and refunds work for food orders and subscriptions on HUNGRY Z, a FLAMESONE Product.",
  sections: [
    { title: "1. Unpaid orders", paragraphs: ["You can cancel an order from its details while it is waiting for payment. An online order that is not paid within 5 minutes, and a Pay at Counter order that the canteen has not confirmed as paid within 10 minutes, are cancelled automatically. Nothing is charged for an order that was never paid. If you paid at the counter but the canteen confirmed it too late, show your Order ID there within 30 minutes: the canteen can continue your order, or record your payment and give the money back after the refund is approved."] },
    { title: "2. Money taken after an order was cancelled", paragraphs: ["If your bank completes a payment after its order was cancelled or expired, we either confirm the order, if the canteen can still make it, or owe you a full refund. Our team approves that refund after Razorpay confirms the payment. You do not need to pay again or send a request.", "A payment that Razorpay or your bank never completed is reversed by them under their own rules. HUNGRY Z does not control or delay those reversals."] },
    { title: "3. After payment", paragraphs: ["Once payment is successful, orders cannot be cancelled directly. If the canteen does not confirm your food in time, the order is cancelled and a full refund request opens by itself. Uncollected orders are not refunded automatically. For other refund requests, contact official@flamesone.com.", "There is one exception: if the canteen does not mark a paid order ready within 10 minutes after its food time, the order is cancelled automatically. A full refund request is then opened for you, and you do not need to do anything. An administrator reviews it, and gives the reason if it is rejected.", "The canteen cannot cancel a paid order either. If it cannot supply what you paid for, tell us at official@flamesone.com and an administrator will approve your refund."] },
    { title: "4. Uncollected orders", paragraphs: ["When the canteen marks your food ready, we notify you and you should collect it soon, while it is fresh. We remind you if you have not come. The order waits at the counter until the canteen closes. Then it closes as Uncollected and can no longer be handed over. The food was made for you, so an uncollected order does not start a refund automatically. If the canteen was closed early, did not have your food or could not hand it over, ask for a refund in the order or write to us and we will review it."] },
    { title: "5. How to ask for a refund", paragraphs: [
      "Open the paid order, or My Subscription, in the app, choose Request a refund and tell us what went wrong. HUNGRY Z already has the payment reference and amount.",
      "You can also email official@flamesone.com with your Order ID (or subscription invoice number), the invoice you downloaded from HUNGRY Z, your payment reference and the reason. Use email to send photos or other proof, or if your request was rejected and you have new details.",
      "HUNGRY Z does not send refunds automatically. An authorised HUNGRY Z administrator reviews every request and approves or rejects it; canteens cannot. After approval, an administrator makes the refund through Razorpay. We tell you in the app and by email when your request is received, when it is approved or rejected, with the reason if it is rejected, and when it is completed or delayed.",
      "If you cannot find your invoice or payment reference, write to us anyway and we will help you find it.",
    ] },
    { title: "6. Problems after collection", paragraphs: ["If food was wrong, missing or unsafe, tell the canteen at the counter straight away and email official@flamesone.com with your Order ID and, if you can, a photo. We will review it with the canteen, and refund you where you are entitled to it."] },
    { title: "7. Orders paid at the counter", paragraphs: ["You can cancel a Pay at Counter order yourself until the canteen confirms your payment. After that it is a paid order, and the rules for paid and uncollected orders above apply. If HUNGRY Z approves a refund, the canteen gives the money back at its counter, not through Razorpay."] },
    { title: "8. How long a refund takes", paragraphs: ["An administrator makes each approved refund by hand through Razorpay, and it goes back to the payment method you used. We aim to complete an approved refund within 1–5 business days after approval. This depends on Razorpay and your bank, which can take longer. Order details show the amount and status: Requested, Approved, Initiated, Processing, Completed, Failed or Rejected. A refund is shown as completed only after Razorpay confirms it, never because we approved it. If a refund fails, it stays owed to you and we try again."] },
    { title: "9. Faculty events", paragraphs: ["Event tokens are not paid for in HUNGRY Z, so they have no refund. Event costs and changes are agreed between the faculty member and the canteen."] },
    { title: "10. Subscriptions", paragraphs: [
      "A subscription starts as soon as it is paid, so it is not refunded because you changed your mind, ordered less than you expected or deleted your account. You do not need to cancel it: it simply ends, and nothing more is charged.",
      "If you were charged twice for the same purchase, the second payment is refunded in full once our team has approved it; you do not need to ask. If you paid but could not use your subscription because of a fault on our side, or were charged in error, request a refund in My Subscription, or email official@flamesone.com with your invoice, payment reference and reason, and we will put it right or refund you. A refunded subscription ends straight away; food you have already ordered is not affected.",
      "Approved refunds go back through Razorpay to your original payment method, in the time given in section 8. Nothing here limits a refund the law gives you.",
    ] },
    { title: "11. Help", paragraphs: ["Email official@flamesone.com with your Order ID and payment reference. Nothing in this policy reduces a refund or any other right you have under Indian consumer law, including for food that is defective, unsafe or never supplied."] },
  ],
} satisfies LegalDocument;

export const paymentPolicy = {
  path: "/payment-policy",
  title: "Payment Policy",
  description: "How online and counter payments work on HUNGRY Z, and what to do if a payment fails.",
  intro: "How you pay for orders on HUNGRY Z, a FLAMESONE Product, and how each payment is confirmed.",
  sections: [
    { title: "1. Ways to pay", paragraphs: ["Online: UPI, cards and other methods that Razorpay offers for your payment. At the counter: place the order, then go to the counter and pay the canteen directly within 10 minutes. Your food is prepared after the canteen confirms your payment. The app shows which options are available for your order."] },
    { title: "2. Prices and charges", paragraphs: ["Prices are in Indian Rupees and are set by the canteen. The total, including any discount, is shown before you pay. HUNGRY Z does not add a platform fee to food orders. Ask the canteen if you need a tax invoice for food.", "HUNGRY Z subscriptions are charged separately from food. The plan, its length and the full price, including any GST that applies, are shown before you pay."] },
    { title: "3. Online payments", paragraphs: ["Razorpay handles online payments on its own secure checkout. HUNGRY Z never sees or stores your full card number, UPI PIN, CVV or bank password, and will never ask for them or for a one-time code."] },
    { title: "4. When an order counts as paid", paragraphs: ["We mark an online order as paid only after checking Razorpay's confirmation on our server. Then the order goes to the canteen. A screenshot, a message from your bank or the end of the payment screen is not enough. A counter order is paid when the canteen owner confirms that the money was received."] },
    { title: "5. If a payment fails or is unclear", paragraphs: ["Do not pay again straight away. Open the order and check its status first, because confirmation can take a moment. If money left your account but the order is not confirmed, it is either confirmed automatically, refunded after our team approves it, or returned by your bank. If none of these happens, email official@flamesone.com with your Order ID and payment or UPI reference."] },
    { title: "6. After you have paid", paragraphs: ["Once payment is successful, orders cannot be cancelled directly. If the canteen does not confirm your food in time, the order is cancelled and a full refund request opens by itself. Uncollected orders are not refunded automatically. For other refund requests, contact official@flamesone.com."] },
    { title: "7. Bills", paragraphs: ["The canteen can print a bill for your order. A bill shows what was ordered and the payment status recorded at that time."] },
    { title: "8. Subscription payments", paragraphs: ["Subscriptions are paid online through Razorpay, once for each period, with no automatic payments. Ordering opens as soon as our server has verified the payment. Your invoice and payment history are in Profile, under My Subscription, and we email you a receipt. We remind you in the app, and by push notification if you turned those on, before your plan ends."] },
    { title: "9. Unauthorised payments", paragraphs: ["If you see a payment you did not make, contact your bank or payment app at once, then tell us."] },
  ],
} satisfies LegalDocument;

export const cookiePolicy = {
  path: "/cookie-policy",
  title: "Cookie Policy",
  description: "What HUNGRY Z stores in your browser, why, and how to clear it.",
  intro: "HUNGRY Z, a FLAMESONE Product, keeps small pieces of information in your browser so the website and apps work. We do not use advertising or tracking cookies.",
  sections: [
    { title: "1. What we store in your browser", paragraphs: [
      "Mostly we use your browser's local storage, which works like a cookie but stays on your device.",
      "Needed to work: your sign-in session, cart, open page, unfinished forms and any payment waiting to be confirmed.",
      "Your choices: language, theme, printer paper size, and whether the app is installed.",
      "Working offline: app files, fonts and logos, the last menu, and, for canteen owners, Offline POS bills that have not yet been sent to our database.",
      "Notifications: if you turn them on, your browser keeps a notification address for that device.",
    ] },
    { title: "2. Other services", paragraphs: ["Razorpay's checkout and Google sign-in may set their own cookies when you use them. Fonts load from Google and map images from OpenStreetMap, which receive your IP address. YouTube opens only if you follow its link. Each has its own policy."] },
    { title: "3. Your control", paragraphs: ["You can clear this information in your browser's site settings at any time. You will be signed out, and your cart and choices will be reset. Canteen owners should connect to the internet and let Offline POS bills finish syncing first, because bills that have not synced would be lost."] },
    { title: "4. Changes and contact", paragraphs: ["If we ever add optional cookies, we will update this policy and ask for your choice first. Questions: official@flamesone.com."] },
  ],
} satisfies LegalDocument;

export const canteenOwnerTerms = {
  path: "/canteen-owner-terms",
  title: "Canteen Owner Terms",
  description: "The responsibilities of canteens that take orders through HUNGRY Z.",
  intro: "These terms apply to canteens that apply to join or use the HUNGRY Z Canteen Dashboard, a FLAMESONE Product. They add to the Terms & Conditions.",
  sections: [
    { title: "1. Joining", paragraphs: ["Apply with true details about yourself, your canteen, its address and map position. HUNGRY Z reviews each application and may ask for more information, approve it or decline it. You must have the right to run the canteen and your institution's permission to sell there. Canteens pay no subscription fee and no platform fee."] },
    { title: "2. Your login", paragraphs: ["Keep your Canteen Owner ID and password code private and share them only with staff you trust. You are responsible for what is done with them. If they may have been seen by someone else, ask us at once for a reset: the old password code stops working."] },
    { title: "3. Food, licences and law", paragraphs: ["You prepare and sell the food. You must hold the licences or registrations you need, including under the Food Safety and Standards Act, 2006, and follow food-safety, hygiene, labelling, consumer, labour and tax laws. You are responsible for telling customers truthfully about ingredients and allergens."] },
    { title: "4. Menu, prices and availability", paragraphs: ["Keep dishes, photos, prices, stock, preparation times and opening hours correct. Use only photos you are allowed to use. The price shown when a customer orders is the price you must honour."] },
    { title: "5. Visibility and maintenance", paragraphs: ["You choose whether your canteen is public, private or under maintenance. Private hides it from the public list and new customers need your canteen code. Maintenance pauses new orders only: you must still complete orders already placed."] },
    { title: "6. Orders", paragraphs: ["Prepare confirmed orders on time, check the pickup code before handing over food, and mark an order collected only when it has been. You can cancel an order only while it is unpaid, and only when you have a real reason. Tap Ready as soon as the food is ready: if you don't within 10 minutes after the food time, the paid order is cancelled automatically and a full refund request is opened for the customer. Its amount is not settled to you until the request is decided. These 10 minutes cannot be extended. Otherwise a paid order cannot be cancelled by you or the customer.", "If you cannot supply a paid order, tell the customer and email official@flamesone.com straight away so that HUNGRY Z can review and approve the refund. You cannot promise or make a refund for an online payment yourself. After closing time you can mark a ready order that nobody collected as Uncollected. Do this only if you were open and able to hand it over."] },
    { title: "7. Payments", paragraphs: [
      "Confirm a counter payment only after you have received the money, and start the food only after confirming it. If HUNGRY Z approves a refund for an order paid at your counter, give the money back there and then record it. Never tell a customer to pay again for an order that already shows as paid.",
      "You receive the full price of your eligible online food sales: what customers paid for your food, less refunds. HUNGRY Z pays Razorpay's fees on those payments from its own income and does not deduct them from you. Customer subscriptions are HUNGRY Z's income and are kept in separate accounts from your food sales.",
      "Online payments are collected through HUNGRY Z's Razorpay account. Money for an order whose refund is requested or in progress is held back until the refund is completed or rejected. The app does not pay canteens automatically: how and when online sales, less refunds, are paid to you is set out in your separate written arrangement with FLAMESONE.",
    ] },
    { title: "8. Offline POS and bills", paragraphs: ["Offline POS bills are saved on your device and sent to our database when it is online. Do not clear the browser before they sync. HUNGRY Z bills are order receipts. If tax law requires you to issue a tax invoice, you must issue it yourself."] },
    { title: "9. Faculty events", paragraphs: ["Reply to event requests fairly, quote prices you can honour, publish only events you can serve, and check each token when serving."] },
    { title: "10. Customer information", paragraphs: ["You see customer names and orders only to prepare, hand over and support those orders. Do not copy, sell, share or use them for advertising, and tell us immediately if they may have leaked."] },
    { title: "11. Pausing or ending", paragraphs: ["You can stop using HUNGRY Z at any time by emailing us after completing open orders and refunds. We may pause or remove a canteen for unsafe food, false details, misuse or breaking the law or these terms, and will tell you the reason unless the law prevents it."] },
    { title: "12. Contact", paragraphs: ["Email official@flamesone.com or use Feedback & Report in your dashboard."] },
  ],
} satisfies LegalDocument;

export const dataRetentionPolicy = {
  path: "/data-retention",
  title: "Account Deletion & Data Retention Policy",
  description: "How to delete a HUNGRY Z account, what is removed and what is kept.",
  intro: "How to delete your HUNGRY Z account, what is removed, and what must be kept. HUNGRY Z is a FLAMESONE Product.",
  sections: [
    { title: "1. Deleting a student, faculty or guest account", paragraphs: ["Sign in, open You, choose Delete Account and confirm. Deletion is immediate and cannot be undone. We email you a confirmation."] },
    { title: "2. When you must wait", paragraphs: ["You cannot delete the account while you have an order in progress, a refund being processed, an upcoming faculty event you created, or an unused event token or pending token request. Finish or cancel these first."] },
    { title: "3. What is deleted", paragraphs: ["Your sign-in, name, email address and registration number in your profile, favourites, language choice, notifications and notification addresses, support messages, event tokens and past faculty events you created."] },
    { title: "4. What is kept", paragraphs: ["Order, payment, subscription, refund and coupon-use records are kept for accounts, disputes and legal duties, with your name on orders replaced by “Deleted account” and subscription records no longer linked to you. Days left on a subscription end with the account and are not refunded. Bill-print records and records of the emails we sent can also remain. Razorpay and your bank keep their own payment records."] },
    { title: "5. Canteen accounts", paragraphs: ["Canteen owners can ask for deletion by emailing official@flamesone.com from the registered address, after completing open orders and refunds. Order and payment records are kept as above."] },
    { title: "6. How long we keep records", paragraphs: ["Information stays while your account is open. Records kept after deletion are held only as long as they are needed for accounts, tax, disputes, security or the law. The administrators' activity log is cleared after 180 days; other records are not deleted on an automatic schedule today. You can email us to ask about a record."] },
    { title: "7. Information on your own device", paragraphs: ["Clear HUNGRY Z's site data in your browser, or uninstall the app, to remove what is stored on your device. The Cookie Policy explains what that includes."] },
    { title: "8. If you cannot sign in", paragraphs: ["Email official@flamesone.com from your account's email address. We will confirm it is you before deleting anything."] },
  ],
} satisfies LegalDocument;

export const disclaimer = {
  path: "/disclaimer",
  title: "Disclaimer",
  description: "The limits of the information shown on HUNGRY Z.",
  intro: "Please keep these points in mind when you use HUNGRY Z, a FLAMESONE Product.",
  sections: [
    { title: "1. Food and allergies", paragraphs: ["Food is prepared and sold by the canteen, not by HUNGRY Z or FLAMESONE. Menus, photos and vegetarian or non-vegetarian labels come from the canteen. A photo may differ from the dish you receive. If you have an allergy or medical condition, ask the canteen before you order."] },
    { title: "2. Times and availability", paragraphs: ["Preparation and ready times are estimates, and a dish can sell out."] },
    { title: "3. Maps and walking routes", paragraphs: ["Maps and routes use OpenStreetMap data and your device's location, which can be wrong or out of date. Follow signs, campus rules and your own judgement."] },
    { title: "4. Verified canteens", paragraphs: ["“Verified” means HUNGRY Z reviewed the canteen's application. It is not a food-safety certificate or a guarantee of quality."] },
    { title: "5. Event budgets", paragraphs: ["Event quotations, budgets and served quantities are planning figures from the faculty member and the canteen."] },
    { title: "6. Other services", paragraphs: ["Razorpay, Google, OpenStreetMap, YouTube and other linked services are run by others under their own terms."] },
    { title: "7. Your legal rights", paragraphs: ["Nothing here excludes responsibility that the law does not allow us to exclude, or any consumer right you have in India."] },
    { title: "8. Contact", paragraphs: ["Questions about this disclaimer: official@flamesone.com."] },
  ],
} satisfies LegalDocument;

export const grievancePolicy = {
  path: "/grievance",
  title: "Grievance & Customer Support Policy",
  description: "How to get help from HUNGRY Z or raise a complaint.",
  intro: "How to get help with HUNGRY Z, a FLAMESONE Product, and how to raise a complaint.",
  sections: [
    { title: "1. Contact", paragraphs: ["Email: official@flamesone.com. In the app: Report an Issue or Feedback in the You page, or Feedback & Report in the Canteen Dashboard. Company website: www.flamesone.com."] },
    { title: "2. What to include", paragraphs: ["Your name, Order ID, canteen, what happened and, for a payment, the payment or UPI reference. Never send a password, one-time code, UPI PIN or full card number."] },
    { title: "3. Food and counter problems", paragraphs: ["Speak to the canteen first when you can: staff can usually put things right at once. If that does not work, or food was unsafe, write to us. We will take it up with the canteen."] },
    { title: "4. Formal complaints", paragraphs: ["Write “Grievance” in the subject of an email to official@flamesone.com. We work to the time limits in the Consumer Protection (E-Commerce) Rules, 2020: complaints are acknowledged within 48 hours and resolved within one month of being received."] },
    { title: "5. Privacy complaints", paragraphs: ["Use the same address for a complaint about your personal information, and write “Privacy” in the subject."] },
    { title: "6. If you are not satisfied", paragraphs: ["You can use any remedy the law gives you, including the National Consumer Helpline (1915 or consumerhelpline.gov.in), a consumer commission, or the authority responsible for data protection."] },
  ],
} satisfies LegalDocument;

/** Order used in the footer, on every legal page and inside the policy pop-ups. */
export const LEGAL_DOCUMENTS = [privacyPolicy, termsConditions, refundPolicy, paymentPolicy, cookiePolicy, canteenOwnerTerms, dataRetentionPolicy, disclaimer, grievancePolicy] as const;
export type LegalPath = (typeof LEGAL_DOCUMENTS)[number]["path"];
const paths = new Set<string>(LEGAL_DOCUMENTS.map(({ path }) => path));
export const isLegalPath = (pathname: string) => paths.has(pathname);

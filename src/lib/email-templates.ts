// Email content for every HUNGRY Z notification. Pure functions: all dynamic values are HTML-escaped.
import { firstName } from "./first-name";
import { HUNGRY_SOCIAL_LINKS } from "@/lib/social-links";

/** Customers write to this address, and replies to every email arrive here. */
export const SUPPORT_EMAIL = "official@flamesone.com";
/** Only urgent alerts and new refund requests go here. */
export const ADMIN_ALERT_EMAIL = "aalexpaulofficial@gmail.com";

export type EmailKind =
  | "registration_confirmation"
  | "welcome"
  | "order_confirmation"
  | "payment_pending"
  | "order_status"
  | "order_cancelled"
  | "canteen_order"
  | "canteen_order_status"
  | "support_request"
  | "support_confirmation"
  | "support_reply"
  | "payment_failed"
  | "refund_requested"
  | "refund_processing"
  | "refund_initiated"
  | "refund_processed"
  | "refund_failed"
  | "refund_rejected"
  | "admin_alert"
  | "canteen_approved"
  | "canteen_rejected"
  | "account_deleted"
  | "subscription_paid"
  | "staff_welcome"
  | "staff_code_reset"
  | "event_request"
  | "event_quotation"
  | "event_changes"
  | "event_confirmed"
  | "event_declined"
  | "event_cancelled"
  | "event_completed";

export type EmailContent = { subject: string; text: string; html: string };

export const HUNGRY_Z_SITE_URL = "https://www.hungryz.in";

export function withEmailTextFooter(content: EmailContent): EmailContent {
  const footer = [
    "— Team HUNGRY Z",
    `YouTube: ${HUNGRY_SOCIAL_LINKS.youtube}`,
    `Privacy Policy: ${HUNGRY_Z_SITE_URL}/privacy`,
    `Terms & Conditions: ${HUNGRY_Z_SITE_URL}/terms`,
  ].join("\n");
  if (content.text.includes(`YouTube: ${HUNGRY_SOCIAL_LINKS.youtube}`)) return content;
  const message = content.text.replace(/(?:\r?\n)+\s*(?:—)?\s*Team HUNGRY Z\s*$/u, "").trimEnd();
  return { ...content, text: `${message}\n\n${footer}` };
}

export const esc = (s: string | number | null | undefined) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Admin emails: the red header, white card and black button of the Admin Dashboard. Titles arrive already escaped. */
const adminWrap = (title: string, body: string) =>
  `<style>@import url('https://fonts.googleapis.com/css2?family=Aclonica&family=Inter:wght@400;500;600;700&display=swap');</style>` +
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f6f6f6" style="border-collapse:collapse;background:#f6f6f6;color:#0a0a0b;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:separate"><tr><td bgcolor="#d92400" style="padding:24px 26px 28px;background:#d92400;border-radius:28px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td><img src="https://www.hungryz.in/hungryz-email-logo.png?v=4" alt="Official HUNGRY Z logo" width="64" height="64" style="display:block;width:64px;height:64px;border:0;border-radius:50%;background:#ffffff"></td><td style="padding-left:12px;color:#ffffff;font-size:15px;font-weight:600">HUNGRY Z Admin</td></tr></table><h1 style="margin:22px 0 0;color:#ffffff;font-family:Aclonica,Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif;font-size:27px;line-height:1.25;font-weight:400">${title}</h1></td></tr><tr><td style="height:14px;font-size:0;line-height:0">&nbsp;</td></tr><tr><td bgcolor="#ffffff" style="padding:26px;background:#ffffff;border:1px solid #ebebee;border-radius:24px;color:#0a0a0b;font-size:15px;line-height:1.65">${body}</td></tr><tr><td align="center" style="padding:22px 20px 8px;color:#6f6f73;font-size:12px;line-height:1.7"><img src="https://www.hungryz.in/hungryz-email-logo.png?v=4" alt="Official HUNGRY Z logo" width="42" height="42" style="display:block;width:42px;height:42px;border:0;margin:0 auto 10px"><p style="margin:0 0 6px;color:#0a0a0b;font-size:13px;font-weight:700">— Team HUNGRY Z</p><p style="margin:0">Internal message for HUNGRY Z administrators. Please do not forward it.</p><p style="margin:6px 0 0"><a href="mailto:official@flamesone.com" style="color:#d92400;text-decoration:underline">official@flamesone.com</a> &nbsp;·&nbsp; <a href="${HUNGRY_SOCIAL_LINKS.youtube}" style="color:#444;text-decoration:underline">YouTube</a> &nbsp;·&nbsp; <a href="https://www.hungryz.in/privacy" style="color:#555;text-decoration:underline">Privacy Policy</a> &nbsp;·&nbsp; <a href="https://www.hungryz.in/terms" style="color:#555;text-decoration:underline">Terms &amp; Conditions</a></p></td></tr></table></td></tr></table>`;
/** Canteen owner emails: the same red and white look as the Canteen Dashboard. */
const CANTEEN_LOGO = "https://www.hungryz.in/icons/canteen-192.png?v=1";
const canteenWrap = (title: string, body: string, area = "Canteen Dashboard", chip = "") =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f6f1f1" style="border-collapse:collapse;background:#f6f1f1;color:#1c1213;font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;border-collapse:separate"><tr><td bgcolor="#ffffff" style="padding:26px 28px 22px;background:#ffffff;border-radius:10px 10px 0 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td><img src="${CANTEEN_LOGO}" alt="Official HUNGRY Z logo" width="64" height="64" style="display:block;width:64px;height:64px;border:0;border-radius:50%"></td><td style="padding-left:12px;line-height:1.3"><b style="color:#1a0f10;font-size:18px">HUNGRY Z</b><br/><span style="color:#756d6e;font-size:12px">${area}</span></td></tr></table></td></tr><tr><td bgcolor="#fdecee" style="padding:22px 28px;background:#fdecee;border-left:4px solid #e60012"><h1 style="margin:0;color:#1a0f10;font-size:24px;line-height:1.3;font-weight:700">${esc(title)}</h1>${chip}</td></tr><tr><td bgcolor="#ffffff" style="padding:26px 28px 30px;background:#ffffff;border-radius:0 0 10px 10px;color:#1c1213;font-size:15px;line-height:1.65">${body}</td></tr><tr><td align="center" style="padding:24px 20px 8px;color:#756d6e;font-size:12px;line-height:1.7"><img src="${CANTEEN_LOGO}" alt="Official HUNGRY Z logo" width="42" height="42" style="display:block;width:42px;height:42px;border:0;border-radius:50%;margin:0 auto 10px"><p style="margin:0 0 6px;color:#1a0f10;font-size:13px;font-weight:700">— Team HUNGRY Z</p><p style="margin:0 0 6px">HUNGRY Z — A <a href="https://www.flamesone.com/" style="color:#c4000f;font-weight:700;text-decoration:none">FLAMESONE</a> Product</p><p style="margin:0 0 10px">Need help? <a href="mailto:official@flamesone.com" style="color:#c4000f;text-decoration:underline">official@flamesone.com</a> &nbsp;·&nbsp; <a href="https://www.hungryz.in" style="color:#c4000f;text-decoration:underline">hungryz.in</a> &nbsp;·&nbsp; <a href="${HUNGRY_SOCIAL_LINKS.youtube}" style="color:#444;text-decoration:underline">YouTube</a></p><p style="margin:0"><a href="https://www.hungryz.in/privacy" style="color:#555;text-decoration:underline">Privacy Policy</a><span style="color:#999"> &nbsp;|&nbsp; </span><a href="https://www.hungryz.in/terms" style="color:#555;text-decoration:underline">Terms &amp; Conditions</a></p><p style="margin:10px 0 0;color:#c4000f;font-size:11px;font-weight:700">NO QUEUES. SAVE TIME. SAVE FOOD.</p></td></tr></table></td></tr></table>`;
/** Canteen staff emails: the Staff Dashboard's header, with the worker's counter in it. */
const staffWrap = (title: string, body: string, counter = "") => canteenWrap(title, body, "Staff Dashboard",
  counter ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px"><tr><td bgcolor="#ffffff" style="padding:9px 16px;background:#ffffff;border-radius:8px;color:#756d6e;font-size:12px;line-height:1.4">Assigned counter<br/><b style="color:#d3000f;font-size:16px">${esc(counter)}</b></td></tr></table>` : "");
const canteenButton = (href: string, label: string) => `<p style="margin:26px 0"><a href="${esc(href)}" style="display:block;background:#e60012;color:#ffffff;padding:15px 26px;border-radius:6px;text-align:center;text-decoration:none;font-size:16px;font-weight:600">${esc(label)}</a></p>`;
const ownerCode = (code: string) => `<p style="margin:8px 0;font-size:28px;letter-spacing:7px;font-family:'SF Mono',Menlo,Consolas,monospace;font-weight:700;background:#fdecee;color:#1a0f10;padding:14px 20px;border-radius:8px;text-align:center">${code}</p>`;
const HERO_ART = `<img src="https://www.hungryz.in/email-burger.png?v=1" alt="" width="220" height="167" style="display:block;width:220px;height:auto;max-width:70%;border:0;margin:18px auto 0">`;
/** Customer emails: red gradient hero with the headline (and burger on happy news), white card below.
 *  Titles arrive already escaped. Admins get `adminWrap`, owners `canteenWrap`, canteen staff `staffWrap`. */
const userWrap = (title: string, body: string, art = false) =>
  `<style>@import url('https://fonts.googleapis.com/css2?family=Aclonica&family=Inter:wght@400;500;600;700&display=swap');</style>` +
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f6f6f6" style="border-collapse:collapse;background:#f6f6f6;color:#0a0a0b;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;border-collapse:separate"><tr><td align="center" bgcolor="#d92400" style="padding:34px 24px ${art ? 0 : 38}px;background:#d92400;background:linear-gradient(180deg,#d92400 0%,#e8583c 100%);border-radius:28px 28px 0 0"><img src="https://www.hungryz.in/hungryz-email-logo.png?v=4" alt="Official HUNGRY Z logo" width="64" height="64" style="display:block;width:64px;height:64px;max-width:100%;border:4px solid #ffffff;border-radius:50%;background:#ffffff;-ms-interpolation-mode:bicubic;margin:0 auto 12px"><p style="margin:0;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:1px;line-height:1.3">HUNGRY Z</p><h1 style="margin:14px 0 0;color:#ffffff;font-family:Aclonica,Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif;font-size:32px;line-height:1.2;font-weight:400;text-align:center">${title.replace(/[A-Z]+-\w+/, '<span style="white-space:nowrap">$&</span>')}</h1>${art ? HERO_ART : ""}</td></tr><tr><td bgcolor="#ffffff" style="padding:30px 28px 32px;background:#ffffff;border-radius:0 0 28px 28px;color:#0a0a0b;font-size:15px;line-height:1.65">${body.replace(/<a href="([^"]*)">/g, '<a href="$1" style="color:#d92400;text-decoration:underline">')}</td></tr><tr><td align="center" style="padding:26px 20px 12px;color:#6f6f73;font-size:12px;line-height:1.6"><img src="https://www.hungryz.in/hungryz-email-logo.png?v=4" alt="Official HUNGRY Z logo" width="42" height="42" style="display:block;width:42px;height:42px;max-width:100%;border:0;-ms-interpolation-mode:bicubic;margin:0 auto 10px"><p style="margin:0 0 6px;color:#0a0a0b;font-size:13px;font-weight:700;line-height:1.5">— Team HUNGRY Z</p><p style="margin:0 0 16px;color:#6f6f73;font-size:12px;line-height:1.6">Need help? <a href="mailto:official@flamesone.com" style="color:#d92400;text-decoration:underline">official@flamesone.com</a> &nbsp;·&nbsp; <a href="https://www.hungryz.in" style="color:#d92400;text-decoration:underline">hungryz.in</a></p><p style="margin:0 0 10px;color:#0a0a0b;font-size:13px;font-weight:700">Subscribe on YouTube</p><table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 auto"><tr><td align="center" style="padding:0;font-size:12px;line-height:1.5"><a href="${HUNGRY_SOCIAL_LINKS.youtube}" aria-label="FLAMESONE on YouTube" style="text-decoration:none"><img src="https://www.hungryz.in/social-youtube-email.png?v=1" alt="YouTube" width="48" height="48" style="display:block;width:48px;height:48px;border:0;margin:0 auto 2px"></a><a href="${HUNGRY_SOCIAL_LINKS.youtube}" style="color:#444;text-decoration:underline">YouTube</a></td></tr></table><p style="margin:14px 0 0;font-size:12px;line-height:1.6"><a href="https://www.hungryz.in/privacy" style="color:#555;text-decoration:underline">Privacy Policy</a><span style="color:#999"> &nbsp;|&nbsp; </span><a href="https://www.hungryz.in/terms" style="color:#555;text-decoration:underline">Terms &amp; Conditions</a></p><p style="margin:10px 0 0;color:#d92400;font-size:11px;font-weight:700">NO QUEUES. SAVE TIME. SAVE FOOD.</p></td></tr></table></td></tr></table>`;
const userButton = (href: string, label: string) => `<p style="margin:24px 0 0"><a href="${esc(href)}" style="display:block;background:#0a0a0b;color:#ffffff;padding:17px 24px;border-radius:999px;text-align:center;text-decoration:none;font-size:16px;font-weight:600">${esc(label)}</a></p>`;
/** YouTube coupon giveaway: only for promotional (welcome) emails, never order, payment, refund or security ones. */
const GIVEAWAY_COPY = "Subscribe to our official FLAMESONE YouTube channel and leave a comment on our giveaway video for a chance to win exclusive FLARE EDIT coupon codes.";
const GIVEAWAY_TEXT = `Subscribe, Comment & Win!\n${GIVEAWAY_COPY}\nSubscribe Now: ${HUNGRY_SOCIAL_LINKS.youtube}`;
const giveawayBlock = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;margin:28px 0 0"><tr><td align="center" bgcolor="#ffe8e3" style="padding:26px 22px 24px;background:#ffe8e3;border-radius:22px;color:#0a0a0b;font-size:14px;line-height:1.6"><img src="https://www.hungryz.in/social-youtube-email.png?v=1" alt="YouTube" width="56" height="56" style="display:block;width:56px;height:56px;border:0;margin:0 auto 6px"><h2 style="margin:0 0 8px;color:#d92400;font-size:21px;line-height:1.3;font-weight:700">Subscribe, Comment &amp; Win!</h2><p style="margin:0 0 18px">${GIVEAWAY_COPY}</p><a href="${HUNGRY_SOCIAL_LINKS.youtube}" style="display:block;background:#d92400;color:#ffffff;padding:15px 24px;border-radius:999px;text-align:center;text-decoration:none;font-size:15px;font-weight:600">Subscribe Now</a></td></tr></table>`;
const codeBlock = (label: string, code: string, note: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;margin:20px 0"><tr><td align="center" bgcolor="#d92400" style="padding:20px 16px;background:#d92400;background:linear-gradient(180deg,#d92400 0%,#e8583c 100%);border-radius:22px;color:#ffffff;font-size:13px;line-height:1.5">${esc(label)}<br/><span style="font-size:36px;font-weight:700;letter-spacing:8px;line-height:1.3">${esc(code)}</span><br/>${esc(note)}</td></tr></table>`;
/** Label and value rows; a third item marks the red total row. */
const detailRows = (rows: [string, string, true?][]) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;margin:16px 0;background:#f6f6f6;border-radius:22px;font-size:14px">${rows
    .map(([label, value, total], index) => {
      const [top, bottom] = [index ? 7 : 18, index === rows.length - 1 ? 18 : 7];
      const look = total ? "color:#d92400;font-size:18px;font-weight:700" : "color:#0a0a0b;font-weight:500";
      return `<tr><td style="padding:${top}px 0 ${bottom}px 20px;${label.length > 14 ? "" : "white-space:nowrap;"}vertical-align:top;${total ? look : "color:#6f6f73"}">${esc(label)}</td><td align="right" style="padding:${top}px 20px ${bottom}px 12px;word-break:break-word;overflow-wrap:anywhere;${look}">${esc(value)}</td></tr>`;
    })
    .join("")}</table>`;
const rupee = (n: number) => `₹${n}`;

export type OrderEmailData = {
  customerName: string;
  orderNumber: string;
  canteenName: string;
  lines: { name: string; qty: number; price: number }[];
  subtotal: number;
  discount: number;
  parcelCharge?: number;
  total: number;
  orderType: string;
  paymentMethod: string;
  paymentStatus: string;
  pickupCode: string;
  counter: string;
  prepMinutes: number;
};

export function registrationConfirmationEmail(d: { name: string; registrationType?: "customer" | "canteen_owner" }): EmailContent {
  const greeting = d.name.trim() ? `Hi ${d.name.trim()},` : "Hello,";
  const canteenOwner = d.registrationType === "canteen_owner";
  const confirmation = canteenOwner
    ? "Thank you for applying to register your canteen with HUNGRY Z. Your application has been received and is pending admin verification. We will email you when a decision is made."
    : "Your HUNGRY Z account registration was successful. You can now sign in and continue setting up your account.";
  return {
    subject: canteenOwner ? "HUNGRY Z canteen application received" : "Your HUNGRY Z account is ready",
    text: `${greeting}\n\n${confirmation}${canteenOwner ? "" : `\n\n${GIVEAWAY_TEXT}`}\n\n— Team HUNGRY Z`,
    html: canteenOwner
      ? canteenWrap("Canteen application received", `<p>${esc(greeting)}</p><p>${esc(confirmation)}</p>`)
      : userWrap("Your account is ready", `<p>${esc(greeting)}</p><p>${esc(confirmation)}</p>${userButton(HUNGRY_Z_SITE_URL, "Open HUNGRY Z")}${giveawayBlock}`, true),
  };
}

function linesHtml(lines: OrderEmailData["lines"]) {
  return `<table role="presentation" style="width:100%;border-collapse:collapse;margin:16px 0;font-size:15px">${lines
    .map((l) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e5e5ea;color:#1d1d1f">${esc(l.qty)}× ${esc(l.name)}</td><td style="padding:10px 0;border-bottom:1px solid #e5e5ea;text-align:right;color:#1d1d1f">${esc(rupee(l.price * l.qty))}</td></tr>`)
    .join("")}</table>`;
}

function userLinesHtml(lines: OrderEmailData["lines"]) {
  return `<table role="presentation" style="width:100%;border-collapse:collapse;margin:16px 0;font-size:15px">${lines
    .map((l) => `<tr><td style="padding:12px 0;border-bottom:1px solid #ededed;color:#0a0a0b;font-weight:500">${esc(l.qty)}× ${esc(l.name)}</td><td style="padding:12px 0;border-bottom:1px solid #ededed;text-align:right;color:#d92400;font-weight:700">${esc(rupee(l.price * l.qty))}</td></tr>`)
    .join("")}</table>`;
}

export function welcomeEmail(d: { name: string }): EmailContent {
  const first = firstName(d.name);
  return {
    subject: "Welcome to HUNGRY Z 🍽️",
    text: `Hi ${first},\n\nYour HUNGRY Z account is ready. Log in and enter your campus canteen's 7-character code to browse its menu. Place an available order, follow its status and show your pickup code at the counter when it is ready. HUNGRY Z charges ₹0 platform fee on orders.\n\n${GIVEAWAY_TEXT}\n\n— Team HUNGRY Z`,
    html: userWrap(`Welcome, ${esc(first)}!`, `<p>Your HUNGRY Z account is ready.</p><ol><li>Log in to HUNGRY Z.</li><li>Enter your campus canteen's 7-character code.</li><li>Browse the menu, place an available order and track its status.</li><li>When it is ready, show your pickup code at the listed counter.</li></ol><p>HUNGRY Z charges ₹0 platform fee on orders.</p>${userButton(HUNGRY_Z_SITE_URL, "Find Your Food")}${giveawayBlock}`, true),
  };
}

export function orderConfirmationEmail(d: OrderEmailData): EmailContent {
  const method = d.paymentMethod === "razorpay" ? "UPI / Online Payment" : "Pay at Counter";
  const paymentStatus = d.paymentStatus === "paid"
    ? d.paymentMethod === "counter" ? "Paid at the counter (confirmed by the canteen)" : "Paid (verified by Razorpay)"
    : d.paymentMethod === "counter"
      ? "Payment Pending \u2014 Pay at Counter"
      : "Payment Pending - awaiting Razorpay confirmation";
  const paid = `Payment method: ${method}\nPayment status: ${paymentStatus}`;
  const type = d.orderType === "parcel" ? "Parcel" : "Dine In";
  return {
    subject: `Order ${d.orderNumber} confirmed — pickup code ${d.pickupCode}`,
    text: `Hi ${d.customerName},\n\nYour order ${d.orderNumber} at ${d.canteenName} is confirmed.\n\n${d.lines.map((l) => `${l.qty}x ${l.name} — ₹${l.price * l.qty}`).join("\n")}\n\nSubtotal: ₹${d.subtotal}\nDiscount: ₹${d.discount}${d.parcelCharge ? `\nParcel charge: ₹${d.parcelCharge}` : ""}\nTotal: ₹${d.total}\nType: ${type}\nPayment: ${paid}\n\nPickup code: ${d.pickupCode} at ${d.counter} (about ${d.prepMinutes} min).\n\n— Team HUNGRY Z`,
    html: userWrap(
      `Order ${esc(d.orderNumber)} confirmed`,
      `<p>Hi ${esc(d.customerName)}, your order at <b>${esc(d.canteenName)}</b> is confirmed.</p>${userLinesHtml(d.lines)}${detailRows([["Subtotal", rupee(d.subtotal)], ...(d.discount ? [["Discount", `−${rupee(d.discount)}`] as [string, string]] : []), ...(d.parcelCharge ? [["Parcel charge", rupee(d.parcelCharge)] as [string, string]] : []), ["Total", rupee(d.total), true]])}${detailRows([["Order type:", type], ["Payment method:", method], ["Payment status:", paymentStatus]])}${codeBlock("Pickup code", d.pickupCode, `${d.counter} · ready in about ${d.prepMinutes} min.`)}`,
      true,
    ),
  };
}

export function paymentPendingEmail(d: OrderEmailData): EmailContent {
  const type = d.orderType === "parcel" ? "Parcel" : "Dine In";
  return {
    subject: `Payment pending for order ${d.orderNumber}`,
    text: `Hi ${d.customerName},\n\nYour order ${d.orderNumber} at ${d.canteenName} is awaiting UPI / online payment confirmation.\nOrder type: ${type}\nPayment method: UPI / Online Payment\nPayment status: Pending - awaiting Razorpay confirmation\nTotal: Rs ${d.total}\n\nDo not pay again if you were already charged. Contact official@flamesone.com with your Order ID and payment reference if the status does not update.\n\nTeam HUNGRY Z`,
    html: userWrap("Payment pending", `<p>Hi ${esc(d.customerName)}, your order <b>${esc(d.orderNumber)}</b> at <b>${esc(d.canteenName)}</b> is awaiting payment confirmation.</p>${detailRows([["Order type:", type], ["Payment method:", "UPI / Online Payment"], ["Payment status:", "Pending - awaiting Razorpay confirmation"], ["Total", rupee(d.total), true]])}<p>If you were charged, do not pay again. Contact <a href="mailto:official@flamesone.com">official@flamesone.com</a> with your Order ID and payment reference.</p>`),
  };
}

export function orderStatusEmail(d: { customerName: string; orderNumber: string; canteenName: string; status: string; lines: OrderEmailData["lines"]; total: number; orderType: string; paymentMethod: string; paymentStatus: string; pickupCode: string; counter: string }): EmailContent {
  const status = d.status.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
  const type = d.orderType === "parcel" ? "Parcel" : "Dine In";
  const method = d.paymentMethod === "razorpay" ? "UPI / Online Payment" : "Pay at Counter";
  const payment = d.paymentStatus === "paid" ? "Paid" : d.paymentMethod === "counter" ? "Payment Pending - Pay at Counter" : "Pending";
  const pickup = d.status === "ready" ? `\nCollection code: ${d.pickupCode}\nCounter: ${d.counter}` : "";
  return {
    subject: `Order ${d.orderNumber}: ${status}`,
    text: `Hi ${d.customerName},\n\nYour order ${d.orderNumber} at ${d.canteenName} is now ${status}.\n${d.lines.map((line) => `${line.qty}x ${line.name} — ₹${line.price * line.qty}`).join("\n")}\nTotal: ₹${d.total}\nOrder type: ${type}\nPayment method: ${method}\nPayment status: ${payment}${pickup ? `\n${pickup}` : ""}\n\nTeam HUNGRY Z`,
    html: userWrap(`Order ${esc(d.orderNumber)}: ${esc(status)}`, `<p>Hi ${esc(d.customerName)}, your order at <b>${esc(d.canteenName)}</b> is now <b>${esc(status)}</b>.</p>${userLinesHtml(d.lines)}${detailRows([["Order type:", type], ["Payment method:", method], ["Payment status:", payment], ["Total", rupee(d.total), true]])}${d.status === "ready" ? codeBlock("Collection code", d.pickupCode, `Counter: ${d.counter}`) : ""}`, ["ready", "completed", "collected"].includes(d.status)),
  };
}

export function canteenOrderEmail(d: { customerName: string; orderNumber: string; canteenName: string; lines: OrderEmailData["lines"]; total: number; orderType: string; paymentMethod: string; paymentStatus: string; pickupCode: string; counter: string; status?: string }): EmailContent {
  const type = d.orderType === "parcel" ? "Parcel" : "Dine In";
  const method = d.paymentMethod === "razorpay" ? "UPI / Online Payment" : "Pay at Counter";
  const payment = d.paymentStatus === "paid" ? "Paid" : d.paymentMethod === "counter" ? "Payment Pending - Pay at Counter" : "Pending";
  return {
    subject: `HUNGRY Z order ${d.orderNumber}${d.status ? ` - ${d.status}` : " received"}`,
    text: `New order update for ${d.canteenName}.\nOrder: ${d.orderNumber}\nCustomer: ${d.customerName}\nItems:\n${d.lines.map((line) => `${line.qty}x ${line.name} - Rs ${line.price * line.qty}`).join("\n")}\nTotal: Rs ${d.total}\nOrder type: ${type}\nPayment method: ${method}\nPayment status: ${payment}\nCode: ${d.pickupCode}\nCounter: ${d.counter}${d.status ? `\nOrder status: ${d.status}` : ""}`,
    html: canteenWrap(`Order ${esc(d.orderNumber)}${d.status ? ` - ${esc(d.status)}` : " received"}`, `<p>Customer: <b>${esc(d.customerName)}</b><br/>Order type: ${esc(type)}<br/>Payment method: ${esc(method)}<br/>Payment status: <b>${esc(payment)}</b></p>${linesHtml(d.lines)}<p><b>Total: ${esc(rupee(d.total))}</b><br/>Collection code: <b>${esc(d.pickupCode)}</b><br/>Counter: ${esc(d.counter)}${d.status ? `<br/>Order status: ${esc(d.status)}` : ""}</p>`),
  };
}

const inIndia = (iso: string) => { const at = new Date(iso); return Number.isNaN(at.getTime()) ? iso : `${at.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST`; };
const quote = (text: string) => `<p style="margin:16px 0;padding:16px 18px;background:#f6f6f6;border-radius:16px;overflow-wrap:anywhere">${esc(text).replaceAll("\n", "<br/>")}</p>`;

/** To the administrators. The answer is written in the Admin Dashboard, so the sender and the record both get it. */
export function supportRequestEmail(d: { senderName: string; senderEmail: string; role: string; canteen: string; category: string; rating?: number | null; orderId: string; orderItems?: string; description: string; submittedAt: string }): EmailContent {
  const role = d.role.replace(/^./, (letter) => letter.toUpperCase());
  const what = d.rating ? `${d.rating}-star rating` : d.category;
  const facts: [string, string][] = [
    ["From", d.senderName], ["Account", role], ["Email", d.senderEmail || "Not given"], ["Category", d.rating ? "Rating" : d.category],
    ...(d.rating ? [["Rating", `${"★".repeat(d.rating)}${"☆".repeat(5 - d.rating)} ${d.rating} out of 5`] as [string, string]] : []),
    ["Order ID", d.orderId || "Not given"], ...(d.orderItems ? [["Order", d.orderItems] as [string, string]] : []),
    ["Canteen", d.canteen || "None"], ["Received", inIndia(d.submittedAt)],
  ];
  const link = `${HUNGRY_Z_SITE_URL}/admin?tab=support`;
  return {
    subject: `[HUNGRY Z support] ${what} from ${d.senderName}`,
    text: `${what} from ${d.senderName}\n\n${facts.map(([label, value]) => `${label}: ${value}`).join("\n")}\n\n${d.description}\n\nAnswer it in the Admin Dashboard: ${link}`,
    html: adminWrap(`${esc(what)} from ${esc(d.senderName)}`, `${quote(d.description)}${detailRows(facts)}${userButton(link, "Answer in Admin")}<p style="margin:14px 0 0;color:#6f6f73;font-size:13px">Answer in the Admin Dashboard. Replies to this email do not reach the sender.</p>`),
  };
}

export function refundRequestAdminEmail(d: { senderName: string; senderEmail: string; reference: string; about: string; canteen: string; amount: number; reason: string; submittedAt: string }): EmailContent {
  const facts: [string, string][] = [["From", d.senderName], ["Email", d.senderEmail || "Not given"], ["Order or invoice", d.reference || "Not given"], ["For", d.about || "Not given"], ["Amount", `₹${d.amount}`], ["Canteen", d.canteen || "None"], ["Received", inIndia(d.submittedAt)]];
  const link = `${HUNGRY_Z_SITE_URL}/admin?tab=refunds`;
  return {
    subject: `[HUNGRY Z refund] ₹${d.amount} for ${d.reference || d.senderName}`,
    text: `New refund request from ${d.senderName}\n\n${facts.map(([label, value]) => `${label}: ${value}`).join("\n")}\n\nReason: ${d.reason}\n\nApprove or decline it in the Admin Dashboard: ${link}`,
    html: adminWrap("New refund request", `${quote(d.reason)}${detailRows(facts)}${userButton(link, "Open refunds in Admin")}<p style="margin:14px 0 0;color:#6f6f73;font-size:13px">No money moves until you approve it.</p>`),
  };
}

/** Each sender gets the design of the dashboard they wrote from. */
const forRole = (role = "") => role === "Canteen owner" ? canteenWrap : role === "Canteen staff" ? staffWrap : (title: string, body: string) => userWrap(esc(title), body);

/** Security notice after a customer deletes their own account. */
export function accountDeletedEmail(d: { name: string }): EmailContent {
  return {
    subject: "Your HUNGRY Z account has been deleted",
    text: `Hi ${d.name},\n\nYour HUNGRY Z account and its personal details have been deleted as you requested. You have been signed out on all devices.\n\nOrder, payment and refund records that we must keep for accounting and disputes are retained without your name, as described in our Privacy Policy.\n\nIf you did not request this, contact ${SUPPORT_EMAIL} immediately.\n\n— Team HUNGRY Z`,
    html: userWrap(
      "Your account has been deleted",
      `<p>Hi ${esc(d.name)}, your HUNGRY Z account and its personal details have been deleted as you requested. You have been signed out on all devices.</p><p>Order, payment and refund records that we must keep for accounting and disputes are retained without your name, as described in our <a href="${HUNGRY_Z_SITE_URL}/privacy">Privacy Policy</a>.</p><p>If you did not request this, contact <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> immediately.</p>`,
    ),
  };
}

export function supportConfirmationEmail(d: { senderName: string; role?: string; category: string; submittedAt: string; orderId: string }): EmailContent {
  const what = d.category.toLowerCase();
  return {
    subject: `HUNGRY Z received your ${what}`,
    text: `Hi ${d.senderName},\n\nWe received your ${what} on ${inIndia(d.submittedAt)}.${d.orderId ? `\nOrder ID: ${d.orderId}` : ""}\nOur support team will read it and answer you by email and in the app.\n\n— Team HUNGRY Z`,
    html: forRole(d.role)("We received your message", `<p>Hi ${esc(d.senderName)}, we received your ${esc(what)} on ${esc(inIndia(d.submittedAt))}.</p>${d.orderId ? `<p>Order ID: <b>${esc(d.orderId)}</b></p>` : ""}<p>Our support team will read it and answer you by email and in the app.</p>`),
  };
}

export function supportReplyEmail(d: { senderName: string; role: string; category: string; orderId: string; message: string; reply: string }): EmailContent {
  const about = `${d.category}${d.orderId ? ` · ${d.orderId}` : ""}`;
  return {
    subject: `HUNGRY Z support: ${about}`,
    text: `Hi ${d.senderName},\n\n${d.reply}\n\nYour message:\n${d.message}\n\nNeed more help? Reply to this email.\n\n— Team HUNGRY Z`,
    html: forRole(d.role)("We answered your message", `<p>Hi ${esc(d.senderName)},</p><p style="overflow-wrap:anywhere">${esc(d.reply).replaceAll("\n", "<br/>")}</p><p style="margin:24px 0 0;color:#6f6f73;font-size:13px">Your message (${esc(about)})</p>${quote(d.message)}<p>Need more help? Reply to this email.</p>`),
  };
}

export function paymentFailedEmail(d: { customerName: string; orderNumber: string; total: number; reason: string }): EmailContent {
  return {
    subject: `Payment failed for order ${d.orderNumber}`,
    text: `Hi ${d.customerName},\n\nYour payment of ₹${d.total} for order ${d.orderNumber} didn't go through (${d.reason}). No money was taken for this attempt. You can retry from the Orders tab in HUNGRY Z, or cancel the order.\n\nIf money was debited, it will be returned automatically by your bank or reach out to us by replying to this email.\n\n— Team HUNGRY Z`,
    html: userWrap(
      "Payment didn't go through",
      `<p>Hi ${esc(d.customerName)}, your payment of <b>${esc(rupee(d.total))}</b> for order <b>${esc(d.orderNumber)}</b> failed.</p>${detailRows([["Order ID", d.orderNumber], ["Reason", d.reason], ["Amount", rupee(d.total), true]])}<p>You can retry from the <b>Orders</b> tab, or cancel the order. If money was debited, it will be returned automatically — or reply to this email.</p>`,
    ),
  };
}

export type RefundData = {
  customerName: string; amount: number;
  /** "order HG-1" or "your Monthly subscription (HZS…)". */
  about: string;
  /** Order ID or invoice number. */
  reference: string;
  source?: string; note?: string; refundReference?: string | null; refundId?: string | null;
  /** Paid at the canteen counter, so the money also comes back there. */
  atCounter?: boolean;
};
const REFUND_HELP = "Need help? Reply to this email with your Order ID or invoice number.";
const REFUND_TIME = "We aim to complete approved refunds within 1–5 business days. Your bank and Razorpay can take longer.";
const refundRows = (d: RefundData) => detailRows([[d.reference.startsWith("HZS") ? "Invoice" : "Order ID", d.reference], ...(d.refundId ? [["Razorpay Refund ID", d.refundId] as [string, string]] : []), ...(d.refundReference ? [["Bank reference (RRN/ARN/UTR)", d.refundReference] as [string, string]] : []), ["Refund amount", rupee(d.amount), true]]);
const TRACK_NOTE = "You can track your refund status directly through Razorpay using the link above.";
/** Razorpay's own page for this one refund. Null when there is no real refund ID, so no email ever has a broken link. */
export const refundTrackingUrl = (refundId?: string | null) => refundId && /^rfnd_[A-Za-z0-9]+$/.test(refundId)
  ? `https://razorpay.com/support/?utm_source=customer_mailer&utm_medium=email&utm_campaign=payment_refund#refund/${refundId}` : null;
const trackRefund = (url: string) => `<p style="margin:28px 0 12px"><b>Track Your Refund</b></p><p style="margin:0"><a href="${esc(url)}" style="display:block;background:#d92400;color:#ffffff;padding:17px 24px;border-radius:999px;text-align:center;text-decoration:none;font-size:16px;font-weight:600">Track Refund Status</a></p><p style="margin:12px 0 24px;font-size:14px">${TRACK_NOTE}</p>`;
/** Every refund email has the same parts: one paragraph, the amount, what happens next. */
const refundEmail = (d: RefundData, subject: string, title: string, message: string, next: string, trackUrl: string | null = null): EmailContent => ({
  subject,
  text: `Hi ${d.customerName},\n\n${message}\n${d.refundId ? `\nRazorpay Refund ID: ${d.refundId}\n` : ""}${d.refundReference ? `\nBank reference (RRN/ARN/UTR): ${d.refundReference}\n` : ""}${trackUrl ? `\nTrack Refund Status: ${trackUrl}\n${TRACK_NOTE}\n` : ""}${next ? `\n${next}\n` : ""}\n${REFUND_HELP}\n\n— Team HUNGRY Z`,
  html: userWrap(title, `<p>Hi ${esc(d.customerName)},</p><p>${esc(message)}</p>${refundRows(d)}${trackUrl ? trackRefund(trackUrl) : ""}${next ? `<p>${esc(next)}</p>` : ""}<p>${REFUND_HELP}</p>`),
});

/** The canteen or the system ended an order. Sent once, and never when the customer cancelled it. */
export function orderCancelledEmail(d: { customerName: string; orderNumber: string; canteenName: string; total: number; reason: "ready_timeout" | "payment_timeout" | "canteen"; atCounter: boolean }): EmailContent {
  const message = d.reason === "ready_timeout" ? `We sincerely apologise. Order ${d.orderNumber} at ${d.canteenName} was cancelled automatically because the canteen did not confirm in time that your food was ready.`
    : d.reason === "canteen" ? `${d.canteenName} cancelled order ${d.orderNumber}. You were not charged.`
    : `Order ${d.orderNumber} at ${d.canteenName} was cancelled because its payment was not confirmed at the counter in time.`;
  const next = d.reason === "ready_timeout" ? (d.total > 0 ? `A full refund request of ${rupee(d.total)} is already open and our team is checking it. You don't need to do anything. We will email you the decision.${d.atCounter ? " If it is approved, the canteen gives the money back at the counter." : ` ${REFUND_TIME}`}` : "")
    : d.reason === "payment_timeout" ? "If you already paid, show this Order ID at the counter within 30 minutes of the cancellation. If you did not pay, nothing was charged and you can order again." : "You can order again at any time.";
  return {
    subject: `Order cancelled — ${d.orderNumber}`,
    text: `Hi ${d.customerName},\n\n${message}\n${next ? `\n${next}\n` : ""}\nNeed help? Reply to this email with your Order ID.\n\n— Team HUNGRY Z`,
    html: userWrap("Order cancelled", `<p>Hi ${esc(d.customerName)},</p><p>${esc(message)}</p>${detailRows([["Order ID", d.orderNumber], ["Canteen", d.canteenName], [d.reason === "ready_timeout" ? "Refund under review" : "Order total", rupee(d.total), true]])}${next ? `<p>${esc(next)}</p>` : ""}<p>Need help? Reply to this email with your Order ID.</p>`),
  };
}

export function refundRequestedEmail(d: RefundData): EmailContent {
  const next = `${d.source === "request" || !d.source ? "We will tell you the decision." : "You don't need to send a request or pay again."} ${REFUND_TIME}`;
  const message = d.source === "late_payment" ? `Your payment of ${rupee(d.amount)} for ${d.about} arrived after the order was cancelled, so the order was not made. Our team will approve its refund.`
    : d.source === "canteen_cancelled" ? `We are sorry. The canteen could not make ${d.about} and cancelled it. Our team will approve the refund of ${rupee(d.amount)}.`
    : d.source === "duplicate_payment" ? `We received a second payment of ${rupee(d.amount)} for ${d.about}. Our team will approve its refund. Your plan is not affected.`
    : `We have received your refund request of ${rupee(d.amount)} for ${d.about}. A HUNGRY Z administrator will review it.`;
  if (d.atCounter) return refundEmail(d, `Refund request received — ${d.reference}`, "Refund request received", message, d.source === "canteen_cancelled" ? "You don't need to do anything. We will tell you when you can collect the money at the canteen counter." : "We will tell you the decision. If it is approved, the canteen gives the money back at the counter.");
  return refundEmail(d, `${d.source === "request" || !d.source ? "Refund request received" : "Refund under review"} — ${d.reference}`, d.source === "request" || !d.source ? "Refund request received" : "Refund under review", message, next);
}

export function refundApprovedEmail(d: RefundData): EmailContent {
  if (d.atCounter) return refundEmail(d, `Refund approved — ${d.reference}`, "Refund approved", `Your refund of ${rupee(d.amount)} for ${d.about} has been approved. You paid at the canteen counter, so the canteen gives the money back there.`, "Go to the canteen counter and show your Order ID. We will email you when the canteen confirms it.");
  return refundEmail(d, `Refund approved — ${d.reference}`, "Refund approved", `Your refund of ${rupee(d.amount)} for ${d.about} has been approved. Our team is processing it through Razorpay. It goes back to the payment method you used.`, `${REFUND_TIME} We will email you when Razorpay confirms it.`);
}

export function refundInitiatedEmail(d: RefundData): EmailContent {
  return refundEmail(d, `Refund initiated — ${d.reference}`, "Refund initiated", `Your refund of ${rupee(d.amount)} for ${d.about} has been started in Razorpay. It is on its way to the payment method you used.`, `${REFUND_TIME} We will email you when Razorpay confirms it.`);
}

export function refundProcessedEmail(d: RefundData): EmailContent {
  if (d.atCounter) return refundEmail(d, `Refund completed — ${d.reference}`, "Refund completed", `The canteen confirmed that it gave you ${rupee(d.amount)} for ${d.about} at the counter.`, "If you did not receive this money, reply to this email straight away.");
  return refundEmail(d, `Refund completed — ${d.reference}`, "Refund completed", `Razorpay has confirmed your refund of ${rupee(d.amount)} for ${d.about} to the payment method you used.`, `Your bank may take a little longer to show it.${d.refundReference ? " You can use the bank reference to track it." : ""}`, refundTrackingUrl(d.refundId));
}

export function refundFailedEmail(d: RefundData): EmailContent {
  return refundEmail(d, `Refund delayed — ${d.reference}`, "Refund delayed", `Razorpay could not complete the refund of ${rupee(d.amount)} for ${d.about} yet.`, "Our team has been told and will try again. You don't need to do anything.");
}

export function refundRejectedEmail(d: RefundData): EmailContent {
  return refundEmail(d, `Refund request rejected — ${d.reference}`, "Refund request rejected", `We reviewed your refund request for ${d.about} and could not approve it.${d.note ? ` Reason: ${d.note}` : ""}`, "If you think this is wrong, reply with any details we should see. This decision does not take away your legal rights.");
}

/** The only email a subscription sends: the receipt. Reminders are in-app and push notifications. */
export function subscriptionPaidEmail(d: { customerName: string; plan: string; amount: number; invoiceNumber: string; starts: string; ends: string; paymentId: string; gst: number; gstRate: number; gstin: string }): EmailContent {
  const tax = d.gst > 0 ? ` Includes ₹${d.gst.toFixed(2)} GST (${d.gstRate}%). GSTIN ${d.gstin}.` : "";
  return {
    subject: `Your HUNGRY Z ${d.plan} subscription — ${d.invoiceNumber}`,
    text: `Hi ${d.customerName},\n\nYour ${d.plan} subscription is paid and active. You can order food until ${d.ends}.\n\nInvoice: ${d.invoiceNumber}\nPeriod: ${d.starts} to ${d.ends}\nPaid: ₹${d.amount}\nPayment ID: ${d.paymentId}${tax ? `\n${tax.trim()}` : ""}\n\nIt does not renew by itself and we never charge you automatically. Your invoice is in Profile > My Subscription.\n\n— Team HUNGRY Z`,
    html: userWrap("Subscription active", `<p>Hi ${esc(d.customerName)}, your <b>${esc(d.plan)}</b> subscription is paid. You can order food until <b>${esc(d.ends)}</b>.</p>${detailRows([["Invoice", d.invoiceNumber], ["Starts", d.starts], ["Ends", d.ends], ["Payment ID", d.paymentId], ["Paid", rupee(d.amount), true]])}${tax ? `<p>${esc(tax.trim())}</p>` : ""}<p>It does not renew by itself and we never charge you automatically. Your invoice is in Profile &gt; My Subscription.</p>${userButton(`${HUNGRY_Z_SITE_URL}/app?subscription=1`, "View Subscription")}`, true),
  };
}

/** One short email per serious problem. The dashboard keeps the count and the latest detail. */
export function systemAlertEmail(d: { title: string; detail: string; once?: boolean }): EmailContent {
  const more = d.once ? "You get one email for each request." : "If it happens again in the next 12 hours, it is counted in the Admin Dashboard instead of sending another email.";
  return {
    subject: `[HUNGRY Z alert] ${d.title}`,
    text: `${d.title}\n\n${d.detail}\n\nOpen the Admin Dashboard: ${HUNGRY_Z_SITE_URL}/admin\n${more}`,
    html: adminWrap(esc(d.title), `<p style="margin:0;overflow-wrap:anywhere">${esc(d.detail)}</p>${userButton(`${HUNGRY_Z_SITE_URL}/admin`, "Open the Admin Dashboard")}<p style="margin:14px 0 0;color:#6f6f73;font-size:13px">${more}</p>`),
  };
}

export function canteenDecisionEmail(kind: "approved" | "rejected", d: { canteenName: string; university: string; code?: string; ownerLoginId?: string; ownerLoginCode?: string; installUrl?: string }): EmailContent {
  const name = esc(d.canteenName);
  const uni = esc(d.university);
  if (kind === "approved") {
    const code = esc(d.code ?? "");
    const ownerLoginId = esc(d.ownerLoginId ?? "");
    const ownerLoginCode = esc(d.ownerLoginCode ?? "");
    const installUrl = esc(d.installUrl ?? `${HUNGRY_Z_SITE_URL}/install/canteen`);
    const installLink = `<p><a href="${installUrl}" style="display:inline-block;background:#e60012;color:#ffffff;padding:14px 26px;border-radius:6px;text-decoration:none;font-size:16px;font-weight:600;letter-spacing:-0.1px">Download HUNGRY Z Canteen Dashboard</a></p>`;
    return {
      subject: `Your HUNGRY Z canteen is approved`,
      text: `Great news! ${d.canteenName} (${d.university}) has been approved on HUNGRY Z.\n\nDownload HUNGRY Z Canteen Dashboard: ${d.installUrl ?? `${HUNGRY_Z_SITE_URL}/install/canteen`}\n\nCanteen Owner ID (7 characters): ${d.ownerLoginId}\nUse this ID to identify your owner account at Canteen Owner Login.\n\nCanteen Owner Password Code (7 characters): ${d.ownerLoginCode}\nThis is your separate secret code for signing in to your owner dashboard. Keep it private. No account signup, password creation, or email verification is required.\n\nStudent/Faculty/Guest Canteen Code (7 characters): ${d.code}\nStudents, faculty, and guests enter this shared code in their HUNGRY Z account to join your canteen. It cannot access the owner dashboard.\n\n— Team HUNGRY Z`,
      html: canteenWrap(
        "You're approved on HUNGRY Z!",
        `<p><b>${name}</b> (${uni}) has been verified.</p>${installLink}<p><b>Canteen Owner ID (7 characters)</b></p>${ownerCode(ownerLoginId)}<p>Use this ID to identify your owner account at Canteen Owner Login.</p><p><b>Canteen Owner Password Code (7 characters)</b></p>${ownerCode(ownerLoginCode)}<p>This is your separate secret code for signing in to your owner dashboard. Keep it private. No account signup, password creation, or email verification is required.</p><hr style="border:0;border-top:1px solid #e5e5ea;margin:28px 0"/><p><b>Student/Faculty/Guest Canteen Code (7 characters)</b></p>${ownerCode(code)}<p>Students, faculty, and guests enter this shared code in their HUNGRY Z account to join your canteen. It cannot access the owner dashboard.</p>`,
      ),
    };
  }
  return {
    subject: `Update on your HUNGRY Z canteen application`,
    text: `Thank you for applying to HUNGRY Z with ${d.canteenName} (${d.university}).\n\nAfter review, we're unable to approve your application at this time. You're welcome to re-apply with updated details.\n\n— Team HUNGRY Z`,
    html: canteenWrap("Application update", `<p>Thank you for applying to HUNGRY Z with <b>${name}</b> (${uni}).</p><p>After review, we're unable to approve your application at this time. You're welcome to re-apply with updated details.</p>`),
  };
}

/** A new staff login, or a new temporary code. Only ever sent to the worker's own address. */
export function staffAccountEmail(kind: "welcome" | "reset", d: { staffName: string; canteenName: string; counter: string; staffId: string; code: string }): EmailContent {
  const first = kind === "welcome";
  const intro = first ? `${d.canteenName} has added you to its canteen team on HUNGRY Z.` : `Your canteen owner made a new temporary password code for your staff login at ${d.canteenName}. The old code no longer works.`;
  // A new worker installs the app first. It opens the Staff Login and nothing else.
  const link = first ? { url: `${HUNGRY_Z_SITE_URL}/install/staff`, label: "Download HUNGRY Z Staff App" } : { url: `${HUNGRY_Z_SITE_URL}/canteen?login=staff`, label: "Open Staff Login" };
  const install = first ? ["Open the button in this email on the phone you use at work.", "Android: tap Install App, then Install. In Chrome you can also use the ⋮ menu, then Add to Home screen.", "iPhone or iPad: open it in Safari, tap Share, then Add to Home Screen.", "Computer: open it in Chrome or Edge and choose Install in the address bar."] : [];
  const steps = [first ? "Open the HUNGRY Z Staff app. It starts at the Canteen Staff Login." : "Open the Staff Login with the button in this email.", "Enter your Staff ID and temporary Staff Password Code.", "Choose your own 7-character Password Code. This is needed before you can see orders.", "Check each customer's pickup code, then mark the order as collected."];
  const safety = "The temporary code works for 7 days. Keep your code private. HUNGRY Z will never ask you for it.";
  const plain = (list: string[]) => list.map((step, index) => `${index + 1}. ${step.replace("the button in this email", "the link above")}`).join("\n");
  const listed = (title: string, list: string[]) => `<p><b>${title}</b></p><ol style="margin:8px 0 18px;padding-left:20px">${list.map((step) => `<li style="margin:0 0 8px">${esc(step)}</li>`).join("")}</ol>`;
  const row = (label: string, value: string) => `<tr><td style="padding:9px 12px 9px 0;color:#8a8485;font-size:14px;vertical-align:top">${label}</td><td align="right" style="padding:9px 0;color:#1a0f10;font-size:14px;font-weight:600">${esc(value)}</td></tr>`;
  return {
    subject: first ? `Your staff login for ${d.canteenName}` : `Your new staff password code for ${d.canteenName}`,
    text: `Hi ${d.staffName},\n\n${intro}\n\nStaff name: ${d.staffName}\nCanteen: ${d.canteenName}\nAssigned counter: ${d.counter}\n\nStaff ID: ${d.staffId}\nTemporary Staff Password Code: ${d.code}\n\n${link.label}: ${link.url}\n\n${first ? `Install the app\n${plain(install)}\n\nHow to log in\n` : ""}${plain(steps)}\n\n${safety}\n\n— Team HUNGRY Z`,
    html: staffWrap(first ? "Welcome to the team!" : "Your new password code",
      `<p>Hi <b>${esc(d.staffName)}</b>,</p><p>${esc(intro)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:18px 0;border-top:1px solid #f2eded;border-bottom:1px solid #f2eded">${row("Staff name", d.staffName)}${row("Canteen", d.canteenName)}${row("Assigned counter", d.counter)}</table><p><b>Staff ID</b></p>${ownerCode(esc(d.staffId))}<p><b>Temporary Staff Password Code</b></p>${ownerCode(esc(d.code))}${canteenButton(link.url, link.label)}${first ? listed("Install the app", install) : ""}${listed("How to log in", steps)}<p style="color:#8a8485;font-size:13px">${esc(safety)}</p>`, d.counter),
  };
}

/* ---------------- Faculty Events ---------------- */
export type EventEmailData = {
  facultyName: string; canteenName: string; eventId: string; serial: string; name: string; category: string; date: string; time: string; venue: string; people: number;
  request: string; food: { name: string; qty: number; price?: number }[]; budget: number | null; total: number; code: string | null; facultyNote: string; canteenNote: string;
  tokensServed: number; tokensIssued: number;
};
const eventRows = (d: EventEmailData): [string, string, true?][] => [
  ["Event", d.name], ["Number", d.serial], ["Kind", d.category], ["Date", [d.date, d.time].filter(Boolean).join(", ")], ["Venue", d.venue], ["Participants", String(d.people)],
];
const inRupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
/** Written once for both sides: `rows` is the summary, `food` its dishes, and each side keeps its own design. */
function eventEmail(d: EventEmailData, to: "faculty" | "canteen", e: { subject: string; title: string; intro: string; button: string; rows?: [string, string, true?][]; food?: EventEmailData["food"]; note?: string; code?: string | null; art?: boolean }): EmailContent {
  const rows = [...eventRows(d), ...(e.rows ?? [])];
  const url = `${HUNGRY_Z_SITE_URL}/${to === "faculty" ? "app" : "canteen"}?eventId=${encodeURIComponent(d.eventId)}`;
  const greeting = to === "faculty" ? `Hi ${d.facultyName},` : `Hello ${d.canteenName},`;
  const food = e.food ?? [];
  const line = (item: EventEmailData["food"][number]) => `${item.qty} × ${item.name}${item.price === undefined ? "" : ` (${inRupees(item.price)} each)`}`;
  const foodHtml = food.length ? `<p style="margin:20px 0 6px"><b>Food</b></p><table role="presentation" style="width:100%;border-collapse:collapse;font-size:15px">${food.map((item) => `<tr><td style="padding:10px 0;border-bottom:1px solid #ededed;overflow-wrap:anywhere">${esc(item.qty)} × ${esc(item.name)}</td><td style="padding:10px 0 10px 12px;border-bottom:1px solid #ededed;text-align:right;white-space:nowrap"><b>${item.price === undefined ? "" : esc(inRupees(item.price * item.qty))}</b></td></tr>`).join("")}</table>` : "";
  const code = e.code ? to === "faculty" ? codeBlock("Event Access Code", e.code, "Share it only with the people you invite") : ownerCode(esc(e.code)) : "";
  const body = `<p>${esc(greeting)}</p><p>${esc(e.intro)}</p>${code}${detailRows(rows)}${foodHtml}${e.note ? quote(e.note) : ""}${to === "faculty" ? userButton(url, e.button) : canteenButton(url, e.button)}`;
  return {
    subject: e.subject,
    text: [greeting, "", e.intro, ...(e.code ? ["", `Event Access Code: ${e.code}`] : []), "", ...rows.map(([label, value]) => `${label}: ${value}`), ...(food.length ? ["", "Food:", ...food.map((item) => `- ${line(item)}`)] : []), ...(e.note ? ["", e.note] : []), "", `${e.button}: ${url}`, "", "— Team HUNGRY Z"].join("\n"),
    html: to === "faculty" ? userWrap(esc(e.title), body, e.art) : canteenWrap(esc(e.title), body),
  };
}
export const eventRequestEmail = (d: EventEmailData) => eventEmail(d, "canteen", {
  subject: `New event request: ${d.name}`, title: "New event request", intro: `${d.facultyName} is planning an event and asks for your quotation.`, button: "Prepare Quotation",
  rows: d.budget ? [["Faculty budget", inRupees(d.budget)]] : [], food: d.food, note: d.request,
});
export const eventQuotationEmail = (d: EventEmailData) => eventEmail(d, "faculty", {
  subject: `Quotation for ${d.name}`, title: "Your quotation is ready", intro: `${d.canteenName} can prepare the food for your event. Confirm the quotation to publish the event, or ask for changes.`, button: "Review Quotation",
  rows: [["Total", inRupees(d.total), true]], food: d.food, note: d.canteenNote,
});
export const eventChangesEmail = (d: EventEmailData) => eventEmail(d, "canteen", {
  subject: `Change the quotation for ${d.name}`, title: "Faculty asked for changes", intro: `${d.facultyName} read your quotation and asks for changes before confirming.`, button: "Revise Quotation",
  rows: [["Your last total", inRupees(d.total)]], note: d.facultyNote,
});
export const eventConfirmedEmail = (d: EventEmailData, to: "faculty" | "canteen") => eventEmail(d, to, {
  subject: `Confirmed: ${d.name}`, title: "Event confirmed", button: to === "faculty" ? "Manage Tokens" : "View Event",
  intro: to === "faculty" ? "Your event is confirmed and published. Students, faculty and guests of your canteen open it with the access code below. You can also create tokens and hand them out." : `${d.facultyName} confirmed your quotation. The event is published, and tokens can now be given out.`,
  rows: [["Total", inRupees(d.total), true]], food: d.food, code: to === "faculty" ? d.code : null, art: to === "faculty",
});
export const eventDeclinedEmail = (d: EventEmailData) => eventEmail(d, "faculty", {
  subject: `Event request declined: ${d.name}`, title: "Request declined", intro: `${d.canteenName} cannot prepare food for this event. You can send a new request with another date or menu.`, button: "Open My Events", note: d.canteenNote,
});
export const eventCancelledEmail = (d: EventEmailData, to: "faculty" | "canteen") => eventEmail(d, to, {
  subject: `Cancelled: ${d.name}`, title: "Event cancelled", button: "Open HUNGRY Z",
  intro: to === "faculty" ? "You cancelled this event. The canteen and everyone who holds a token have been told." : `${d.facultyName} cancelled this event. Please do not prepare food for it.`,
});
export const eventCompletedEmail = (d: EventEmailData) => eventEmail(d, "faculty", {
  subject: `Completed: ${d.name}`, title: "Event completed", intro: `${d.canteenName} marked your event as completed. This is what was served.`, button: "View Summary",
  rows: [["Tokens served", `${d.tokensServed} of ${d.tokensIssued}`], ["Final expenditure", inRupees(d.total), true]], food: d.food,
});

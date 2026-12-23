// Email content for every HUNGRY Z notification. Pure functions: all dynamic values are HTML-escaped.
import { HUNGRY_SOCIAL_LINKS } from "@/lib/social-links";

export const ADMIN_ALERT_EMAIL = "official@flamesone.com";

export type EmailKind =
  | "registration_confirmation"
  | "welcome"
  | "order_confirmation"
  | "payment_pending"
  | "order_status"
  | "canteen_order"
  | "canteen_order_status"
  | "support_request"
  | "support_confirmation"
  | "payment_failed"
  | "refund_requested"
  | "refund_processing"
  | "refund_processed"
  | "refund_failed"
  | "refund_rejected"
  | "admin_alert"
  | "canteen_approved"
  | "canteen_rejected"
  | "account_deleted"
  | "subscription_paid";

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

const wrap = (title: string, body: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:#ffffff;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','SF Pro Text','Segoe UI',Poppins,'Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased"><tr><td align="center" style="padding:0 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;border-collapse:collapse;background:#ffffff"><tr><td align="center" style="padding:44px 24px 4px"><img src="https://www.hungryz.in/hungryz-email-logo.png?v=4" alt="Official HUNGRY Z logo" width="64" height="64" style="display:block;width:64px;height:64px;max-width:100%;border:0;-ms-interpolation-mode:bicubic;margin:0 auto 12px"><p style="margin:0;color:#1d1d1f;font-size:13px;font-weight:600;letter-spacing:4px;line-height:1.4">HUNGRY Z</p></td></tr><tr><td style="padding:28px 32px 12px;color:#1d1d1f;font-size:16px;line-height:1.65"><h1 style="margin:0 0 18px;color:#1d1d1f;font-size:28px;line-height:1.2;font-weight:600;letter-spacing:-0.5px">${esc(title)}</h1>${body}</td></tr><tr><td style="padding:20px 32px 0"><div style="border-top:1px solid #e5e5ea;font-size:0;line-height:0">&nbsp;</div></td></tr><tr><td align="center" style="padding:26px 24px 44px;color:#6e6e73;font-size:12px;line-height:1.6"><img src="https://www.hungryz.in/hungryz-email-logo.png?v=4" alt="Official HUNGRY Z logo" width="42" height="42" style="display:block;width:42px;height:42px;max-width:100%;border:0;-ms-interpolation-mode:bicubic;margin:0 auto 10px"><p style="margin:0 0 6px;color:#1d1d1f;font-size:13px;line-height:1.5">— Team HUNGRY Z</p><p style="margin:0 0 16px;color:#6e6e73;font-size:12px;line-height:1.6">Need help? <a href="mailto:official@flamesone.com" style="color:#6e6e73;text-decoration:underline">official@flamesone.com</a> &nbsp;·&nbsp; <a href="https://www.hungryz.in" style="color:#6e6e73;text-decoration:underline">hungryz.in</a></p><p style="margin:0;font-size:12px;line-height:1.8"><a href="${HUNGRY_SOCIAL_LINKS.youtube}" style="color:#444;text-decoration:underline">YouTube</a></p><p style="margin:14px 0 0;font-size:12px;line-height:1.6"><a href="https://www.hungryz.in/privacy" style="color:#555;text-decoration:underline">Privacy Policy</a><span style="color:#999"> &nbsp;|&nbsp; </span><a href="https://www.hungryz.in/terms" style="color:#555;text-decoration:underline">Terms &amp; Conditions</a></p><p style="margin:10px 0 0;color:#a1a1a6;font-size:11px">NO QUEUES. SAVE TIME. SAVE FOOD.</p></td></tr></table></td></tr></table>`;
/** Canteen owner emails: the same red and white look as the Canteen Dashboard. */
const CANTEEN_LOGO = "https://www.hungryz.in/icons/canteen-192.png?v=1";
const canteenWrap = (title: string, body: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f6f1f1" style="border-collapse:collapse;background:#f6f1f1;color:#1c1213;font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;border-collapse:separate"><tr><td bgcolor="#ffffff" style="padding:26px 28px 22px;background:#ffffff;border-radius:10px 10px 0 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td><img src="${CANTEEN_LOGO}" alt="Official HUNGRY Z logo" width="64" height="64" style="display:block;width:64px;height:64px;border:0;border-radius:50%"></td><td style="padding-left:12px;line-height:1.3"><b style="color:#1a0f10;font-size:18px">HUNGRY Z</b><br/><span style="color:#756d6e;font-size:12px">Canteen Dashboard</span></td></tr></table></td></tr><tr><td bgcolor="#fdecee" style="padding:22px 28px;background:#fdecee;border-left:4px solid #e60012"><h1 style="margin:0;color:#1a0f10;font-size:24px;line-height:1.3;font-weight:700">${esc(title)}</h1></td></tr><tr><td bgcolor="#ffffff" style="padding:26px 28px 30px;background:#ffffff;border-radius:0 0 10px 10px;color:#1c1213;font-size:15px;line-height:1.65">${body}</td></tr><tr><td align="center" style="padding:24px 20px 8px;color:#756d6e;font-size:12px;line-height:1.7"><img src="${CANTEEN_LOGO}" alt="Official HUNGRY Z logo" width="42" height="42" style="display:block;width:42px;height:42px;border:0;border-radius:50%;margin:0 auto 10px"><p style="margin:0 0 6px;color:#1a0f10;font-size:13px;font-weight:700">— Team HUNGRY Z</p><p style="margin:0 0 6px">HUNGRY Z — A <a href="https://www.flamesone.com/" style="color:#c4000f;font-weight:700;text-decoration:none">FLAMESONE</a> Product</p><p style="margin:0 0 10px">Need help? <a href="mailto:official@flamesone.com" style="color:#c4000f;text-decoration:underline">official@flamesone.com</a> &nbsp;·&nbsp; <a href="https://www.hungryz.in" style="color:#c4000f;text-decoration:underline">hungryz.in</a> &nbsp;·&nbsp; <a href="${HUNGRY_SOCIAL_LINKS.youtube}" style="color:#444;text-decoration:underline">YouTube</a></p><p style="margin:0"><a href="https://www.hungryz.in/privacy" style="color:#555;text-decoration:underline">Privacy Policy</a><span style="color:#999"> &nbsp;|&nbsp; </span><a href="https://www.hungryz.in/terms" style="color:#555;text-decoration:underline">Terms &amp; Conditions</a></p><p style="margin:10px 0 0;color:#c4000f;font-size:11px;font-weight:700">NO QUEUES. SAVE TIME. SAVE FOOD.</p></td></tr></table></td></tr></table>`;
const ownerCode = (code: string) => `<p style="margin:8px 0;font-size:28px;letter-spacing:7px;font-family:'SF Mono',Menlo,Consolas,monospace;font-weight:700;background:#fdecee;color:#1a0f10;padding:14px 20px;border-radius:8px;text-align:center">${code}</p>`;
const HERO_ART = `<img src="https://www.hungryz.in/email-burger.png?v=1" alt="" width="220" height="167" style="display:block;width:220px;height:auto;max-width:70%;border:0;margin:18px auto 0">`;
/** Customer emails: red gradient hero with the headline (and burger on happy news), white card below.
 *  Titles arrive already escaped. Admin emails keep `wrap`; owner emails use `canteenWrap`. */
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
      return `<tr><td style="padding:${top}px 0 ${bottom}px 20px;white-space:nowrap;vertical-align:top;${total ? look : "color:#6f6f73"}">${esc(label)}</td><td align="right" style="padding:${top}px 20px ${bottom}px 12px;${look}">${esc(value)}</td></tr>`;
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
    html: (canteenOwner ? canteenWrap : userWrap)(canteenOwner ? "Canteen application received" : "Your account is ready", `<p>${esc(greeting)}</p><p>${esc(confirmation)}</p>${canteenOwner ? "" : userButton(HUNGRY_Z_SITE_URL, "Open HUNGRY Z") + giveawayBlock}`, !canteenOwner),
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
  const first = d.name.split(" ")[0] ?? d.name;
  return {
    subject: "Welcome to HUNGRY Z 🍽️",
    text: `Hi ${first},\n\nYour HUNGRY Z account is ready. Log in and enter your campus canteen's 7-character code to browse its menu. Place an available order, follow its status and show your pickup code at the counter when it is ready. HUNGRY Z charges ₹0 platform fee on orders.\n\n${GIVEAWAY_TEXT}\n\n— Team HUNGRY Z`,
    html: userWrap(`Welcome, ${esc(first)}!`, `<p>Your HUNGRY Z account is ready.</p><ol><li>Log in to HUNGRY Z.</li><li>Enter your campus canteen's 7-character code.</li><li>Browse the menu, place an available order and track its status.</li><li>When it is ready, show your pickup code at the listed counter.</li></ol><p>HUNGRY Z charges ₹0 platform fee on orders.</p>${userButton(HUNGRY_Z_SITE_URL, "Find Your Food")}${giveawayBlock}`, true),
  };
}

export function orderConfirmationEmail(d: OrderEmailData): EmailContent {
  const method = d.paymentMethod === "razorpay" ? "UPI / Online Payment" : "Pay at Counter";
  const paymentStatus = d.paymentStatus === "paid"
    ? "Paid (verified by Razorpay)"
    : d.paymentMethod === "counter"
      ? "Payment Pending \u2014 Pay at Counter"
      : "Payment Pending - awaiting Razorpay confirmation";
  const paid = `Payment method: ${method}\nPayment status: ${paymentStatus}`;
  const type = d.orderType === "parcel" ? "Parcel" : "Dine In";
  return {
    subject: `Order ${d.orderNumber} confirmed — pickup code ${d.pickupCode}`,
    text: `Hi ${d.customerName},\n\nYour order ${d.orderNumber} at ${d.canteenName} is confirmed.\n\n${d.lines.map((l) => `${l.qty}x ${l.name} — ₹${l.price * l.qty}`).join("\n")}\n\nSubtotal: ₹${d.subtotal}\nDiscount: ₹${d.discount}\nTotal: ₹${d.total}\nType: ${type}\nPayment: ${paid}\n\nPickup code: ${d.pickupCode} at ${d.counter} (about ${d.prepMinutes} min).\n\n— Team HUNGRY Z`,
    html: userWrap(
      `Order ${esc(d.orderNumber)} confirmed`,
      `<p>Hi ${esc(d.customerName)}, your order at <b>${esc(d.canteenName)}</b> is confirmed.</p>${userLinesHtml(d.lines)}${detailRows([["Subtotal", rupee(d.subtotal)], ...(d.discount ? [["Discount", `−${rupee(d.discount)}`] as [string, string]] : []), ["Total", rupee(d.total), true]])}${detailRows([["Order type:", type], ["Payment method:", method], ["Payment status:", paymentStatus]])}${codeBlock("Pickup code", d.pickupCode, `${d.counter} · ready in about ${d.prepMinutes} min.`)}`,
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

export function supportRequestEmail(d: { senderName: string; senderEmail: string; role: string; canteen: string; category: string; orderId: string; description: string; submittedAt: string; rating?: number }): EmailContent {
  const title = d.category === "Rate Us" ? `HUNGRY Z rating - ${d.rating ?? ""}/5` : `HUNGRY Z support - ${d.category}`;
  const details = `<p>Submitted: ${esc(d.submittedAt)}<br/>Name: ${esc(d.senderName)}<br/>Email: ${esc(d.senderEmail)}<br/>Role: ${esc(d.role)}<br/>Canteen: ${esc(d.canteen || "N/A")}<br/>Order ID: ${esc(d.orderId || "N/A")}${d.rating ? `<br/>Rating: ${esc(d.rating)}/5` : ""}</p><p>${esc(d.description).replaceAll("\n", "<br/>")}</p>`;
  return { subject: title, text: `${title}\nSubmitted: ${d.submittedAt}\nName: ${d.senderName}\nEmail: ${d.senderEmail}\nRole: ${d.role}\nCanteen: ${d.canteen || "N/A"}\nOrder ID: ${d.orderId || "N/A"}${d.rating ? `\nRating: ${d.rating}/5` : ""}\n\n${d.description}`, html: wrap(title, details) };
}

/** Security notice after a customer deletes their own account. */
export function accountDeletedEmail(d: { name: string }): EmailContent {
  return {
    subject: "Your HUNGRY Z account has been deleted",
    text: `Hi ${d.name},\n\nYour HUNGRY Z account and its personal details have been deleted as you requested. You have been signed out on all devices.\n\nOrder, payment and refund records that we must keep for accounting and disputes are retained without your name, as described in our Privacy Policy.\n\nIf you did not request this, contact ${ADMIN_ALERT_EMAIL} immediately.\n\n— Team HUNGRY Z`,
    html: userWrap(
      "Your account has been deleted",
      `<p>Hi ${esc(d.name)}, your HUNGRY Z account and its personal details have been deleted as you requested. You have been signed out on all devices.</p><p>Order, payment and refund records that we must keep for accounting and disputes are retained without your name, as described in our <a href="${HUNGRY_Z_SITE_URL}/privacy">Privacy Policy</a>.</p><p>If you did not request this, contact <a href="mailto:${ADMIN_ALERT_EMAIL}">${ADMIN_ALERT_EMAIL}</a> immediately.</p>`,
    ),
  };
}

export function supportConfirmationEmail(d: { senderName: string; category: string; submittedAt: string; orderId: string }): EmailContent {
  return { subject: `HUNGRY Z received your ${d.category.toLowerCase()}`, text: `Hi ${d.senderName},\n\nWe received your ${d.category.toLowerCase()} on ${d.submittedAt}.${d.orderId ? `\nOrder ID: ${d.orderId}` : ""}\nOur support team will review it.\n\nTeam HUNGRY Z`, html: userWrap("We received your message", `<p>Hi ${esc(d.senderName)}, we received your ${esc(d.category.toLowerCase())} on ${esc(d.submittedAt)}.</p>${d.orderId ? `<p>Order ID: <b>${esc(d.orderId)}</b></p>` : ""}<p>Our support team will review it.</p>`) };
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

type RefundData = { customerName: string; orderNumber: string; amount: number; reason?: string; note?: string; refundReference?: string | null; cancelledByCanteen?: boolean };

export function refundRequestedEmail(d: RefundData): EmailContent {
  return {
    subject: `Refund request received — ${d.orderNumber}`,
    text: `Hi ${d.customerName},\n\nWe've received your refund request of ₹${d.amount} for order ${d.orderNumber}. Our team will review it shortly and email you once it's processed.\n\n— Team HUNGRY Z`,
    html: userWrap("Refund request received", `<p>Hi ${esc(d.customerName)}, we've received your refund request of <b>${esc(rupee(d.amount))}</b> for order <b>${esc(d.orderNumber)}</b>.</p>${detailRows([["Order ID", d.orderNumber], ["Refund amount", rupee(d.amount), true]])}<p>We'll email you as soon as it's processed.</p>`),
  };
}

export function refundProcessingEmail(d: RefundData): EmailContent {
  return {
    subject: `Refund initiated for ${d.orderNumber} | HUNGRY Z`,
    text: `Hi ${d.customerName},\n\nYour refund of ₹${d.amount} for order ${d.orderNumber} has been initiated through Razorpay to your original payment method. It usually reaches your account within 5-7 business days; your bank and payment provider may affect the timing. We’ll email you with updates.\n${d.refundReference ? `Refund reference (RRN/ARN/UTR): ${d.refundReference}\n` : ""}\nNeed help? Email official@flamesone.com and include your Order ID.\n\n— Team HUNGRY Z`,
    html: userWrap("Refund initiated", `<p>Hi ${esc(d.customerName)}, your refund of <b>${esc(rupee(d.amount))}</b> for order <b>${esc(d.orderNumber)}</b> has been initiated through Razorpay to your original payment method.</p>${detailRows([["Order ID", d.orderNumber], ["Refund amount", rupee(d.amount), true]])}<p>It usually reaches your account within <b>5-7 business days</b>. Your bank and payment provider may affect the timing. We’ll email you with updates.</p>${d.refundReference ? `<p>Refund reference (RRN/ARN/UTR): <b>${esc(d.refundReference)}</b></p>` : ""}<p>Need help? Email <a href="mailto:official@flamesone.com">official@flamesone.com</a> and include your Order ID.</p>`),
  };
}

export function canteenCancelledRefundEmail(d: RefundData): EmailContent {
  const email = refundProcessingEmail(d);
  const message = "Your order was cancelled by the canteen. Your refund has been initiated and will be credited to your original payment method.";
  return {
    ...email,
    subject: `Order cancelled and refund initiated for ${d.orderNumber} | HUNGRY Z`,
    text: email.text.replace(/Your refund of .*? to your original payment method\./, message),
    html: email.html.replace(/your refund of <b>.*? to your original payment method\.<\/p>/, `${message}</p>`),
  };
}

export function refundFailedEmail(d: RefundData): EmailContent {
  return {
    subject: `Refund initiation update for ${d.orderNumber}`,
    text: `Hi ${d.customerName},\n\nRazorpay could not initiate the refund of ₹${d.amount} for order ${d.orderNumber}. Our team has been alerted and will email you with an update. Need help? Email official@flamesone.com and include your Order ID.\n\n— Team HUNGRY Z`,
    html: userWrap("Refund update", `<p>Hi ${esc(d.customerName)}, Razorpay could not initiate the refund of <b>${esc(rupee(d.amount))}</b> for order <b>${esc(d.orderNumber)}</b>.</p>${detailRows([["Order ID", d.orderNumber], ["Refund amount", rupee(d.amount), true]])}<p>Our team has been alerted and will email you with an update. Need help? Email <a href="mailto:official@flamesone.com">official@flamesone.com</a> and include your Order ID.</p>`),
  };
}

export function refundProcessedEmail(d: RefundData): EmailContent {
  return {
    subject: `Refund successful for HUNGRY Z order ${d.orderNumber}`,
    text: `Hi ${d.customerName},\n\nYour refund of ₹${d.amount} for order ${d.orderNumber} has been successfully processed by Razorpay to your original payment method. Your bank may take a little longer to show the credit.\n${d.refundReference ? `Refund reference (RRN/ARN/UTR): ${d.refundReference}\nUse this reference to track the credit with your bank.\n` : ""}\nNeed help? Email official@flamesone.com with your Order ID. Our team is here to help.\n\n— Team HUNGRY Z`,
    html: userWrap("Refund successful", `<p>Hi ${esc(d.customerName)}, your refund of <b>${esc(rupee(d.amount))}</b> for order <b>${esc(d.orderNumber)}</b> has been successfully processed by Razorpay to your original payment method. Your bank may take a little longer to show the credit.</p>${detailRows([["Order ID", d.orderNumber], ["Refund amount", rupee(d.amount), true]])}${d.refundReference ? `<p>Refund reference (RRN/ARN/UTR): <b>${esc(d.refundReference)}</b><br/>Use this reference to track the credit with your bank.</p>` : ""}<p>Need help? Email <a href="mailto:official@flamesone.com">official@flamesone.com</a> with your Order ID. Our team is here to help.</p>`),
  };
}

export function refundRejectedEmail(d: RefundData): EmailContent {
  return {
    subject: `Update on your refund request — ${d.orderNumber}`,
    text: `Hi ${d.customerName},\n\nAfter review, we couldn't approve the refund for order ${d.orderNumber}.${d.note ? `\nNote: ${d.note}` : ""}\n\nReply to this email if you have questions.\n\n— Team HUNGRY Z`,
    html: userWrap("Refund request update", `<p>Hi ${esc(d.customerName)}, after review we couldn't approve the refund for order <b>${esc(d.orderNumber)}</b>.</p>${d.note ? `<p>Note: ${esc(d.note)}</p>` : ""}<p>Reply to this email if you have questions.</p>`),
  };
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

export function subscriptionRefundedEmail(d: { customerName: string; plan: string; amount: number; invoiceNumber: string }): EmailContent {
  return {
    subject: `Subscription refund — ${d.invoiceNumber}`,
    text: `Hi ${d.customerName},\n\n₹${d.amount} for your ${d.plan} subscription (${d.invoiceNumber}) has been refunded to your original payment method. Banks usually take 5–7 business working days to show it. The subscription has ended; food you have already ordered is not affected.\n\n— Team HUNGRY Z`,
    html: userWrap("Subscription refunded", `<p>Hi ${esc(d.customerName)}, your subscription has been refunded to your original payment method. Banks usually take 5–7 business working days to show it.</p>${detailRows([["Invoice", d.invoiceNumber], ["Plan", d.plan], ["Refunded", rupee(d.amount), true]])}<p>The subscription has ended. Food you have already ordered is not affected.</p>`),
  };
}

/** One short email per serious problem. The dashboard keeps the count and the latest detail. */
export function systemAlertEmail(d: { title: string; detail: string }): EmailContent {
  const more = "If it happens again in the next 12 hours, it is counted in the Admin Dashboard instead of sending another email.";
  return {
    subject: `[HUNGRY Z alert] ${d.title}`,
    text: `${d.title}\n\n${d.detail}\n\nOpen the Admin Dashboard: ${HUNGRY_Z_SITE_URL}/admin\n${more}`,
    html: wrap(esc(d.title), `<p>${esc(d.detail)}</p><p><a href="${HUNGRY_Z_SITE_URL}/admin">Open the Admin Dashboard</a></p><p>${more}</p>`),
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

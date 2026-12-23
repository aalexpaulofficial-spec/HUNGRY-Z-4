// The subscription invoice, drawn with the same look as the order bill.
import { FONT, HEADER_HEIGHT, LINE, MARGIN, PAGE_HEIGHT, PAGE_WIDTH, RED, createCanvas, downloadPdfBlob, drawPageHeading, fillRounded, pagesToPdf, wrapText } from "@/lib/order-bill-pdf";
import { rupees, subscriptionDate, type SubscriptionRow, type SubscriptionSeller } from "@/lib/subscription-plans";

const exact = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function invoiceFacts(row: SubscriptionRow, customer: { name: string; email: string }, seller: SubscriptionSeller) {
  const taxed = row.gst_paise > 0;
  return {
    heading: taxed ? "TAX INVOICE" : "INVOICE",
    meta: [
      ["Invoice number", row.invoice_number ?? ""], ["Paid on (IST)", row.paid_at ? subscriptionDate(row.paid_at) : ""],
      ["Customer", customer.name], ["Email", customer.email],
      ["Payment ID", row.razorpay_payment_id ?? ""], ["Status", row.status === "refunded" ? `Refunded${row.refunded_at ? ` on ${subscriptionDate(row.refunded_at)}` : ""}` : row.status === "refund_pending" ? "Refund in progress" : "Paid"],
    ] as [string, string][],
    item: `${row.plan_name} subscription`,
    period: row.starts_at && row.ends_at ? `${subscriptionDate(row.starts_at)} to ${subscriptionDate(row.ends_at)}` : "",
    totals: (taxed ? [["Price before GST", exact(row.amount * 100 - row.gst_paise)], [`GST included (${Number(row.gst_rate)}%)`, exact(row.gst_paise)]] : []) as [string, string][],
    total: rupees(row.amount),
    seller: [seller.name, seller.address, taxed && seller.gstin ? `GSTIN ${seller.gstin}` : ""].filter(Boolean),
  };
}

export function generateSubscriptionInvoicePdf(row: SubscriptionRow, customer: { name: string; email: string }, seller: SubscriptionSeller, canvasFactory = () => document.createElement("canvas"), logo?: HTMLImageElement) {
  const f = invoiceFacts(row, customer, seller);
  const { canvas, context: c } = createCanvas(canvasFactory);
  drawPageHeading(c, f.heading, logo);
  const right = PAGE_WIDTH - MARGIN;
  const text = (value: string, x: number, y: number, font: string, color = "#1a1a1a", align: CanvasTextAlign = "left", max?: number) => {
    c.font = `${font} ${FONT}`; c.fillStyle = color; c.textAlign = align;
    if (max) c.fillText(value, x, y, max); else c.fillText(value, x, y);
    c.textAlign = "left";
  };
  const rule = (y: number) => { c.strokeStyle = LINE; c.beginPath(); c.moveTo(MARGIN, y); c.lineTo(right, y); c.stroke(); };
  let y = HEADER_HEIGHT + 74;
  const half = (right - MARGIN - 32) / 2;
  f.meta.forEach(([label, value], i) => {
    const x = MARGIN + (i % 2) * (half + 32);
    text(label, x, y, "17px", "#7a7a7a");
    text(value, x, y + 34, "600 23px", "#1a1a1a", "left", half);
    if (i % 2) y += 92;
  });
  rule(y - 10);
  y += 50;
  text("SUBSCRIPTION", MARGIN, y, "700 24px", RED);
  y += 58;
  text(f.item, MARGIN, y, "600 26px");
  text(f.total, right, y, "600 26px", "#1a1a1a", "right");
  text(f.period, MARGIN, y + 36, "20px", "#555555");
  text("Access to place food orders on HUNGRY Z. Food is paid for separately.", MARGIN, y + 68, "18px", "#7a7a7a");
  y += 120;
  rule(y);
  y += 52;
  for (const [label, value] of f.totals) {
    text(label, right - 440, y, "21px", "#555555");
    text(value, right, y, "21px", "#555555", "right");
    y += 38;
  }
  y += 34;
  c.fillStyle = "#0a0a0b";
  fillRounded(c, right - 460, y - 44, 460, 68, 34);
  text("TOTAL PAID", right - 430, y, "700 27px", "#ffffff");
  text(f.total, right - 30, y, "700 27px", "#ffffff", "right");
  y += 130;
  text("Sold by", MARGIN, y, "17px", "#7a7a7a");
  y += 34;
  for (const part of f.seller) {
    c.font = `600 20px ${FONT}`;
    for (const line of wrapText(c, part, right - MARGIN)) { text(line, MARGIN, y, "600 20px"); y += 30; }
  }
  rule(PAGE_HEIGHT - 112);
  text("This subscription does not renew by itself.  ·  hungryz.in", PAGE_WIDTH / 2, PAGE_HEIGHT - 72, "600 18px", RED, "center");
  text("Questions: official@flamesone.com", PAGE_WIDTH / 2, PAGE_HEIGHT - 42, "15px", "#8a8a8a", "center");
  return pagesToPdf([canvas]);
}

export async function downloadSubscriptionInvoice(row: SubscriptionRow, customer: { name: string; email: string }, seller: SubscriptionSeller) {
  try {
    const logo = new Image();
    logo.src = "/hungryz-logo-h.webp";
    await logo.decode();
    return downloadPdfBlob(generateSubscriptionInvoicePdf(row, customer, seller, undefined, logo), `HUNGRYZ-${row.invoice_number}.pdf`);
  } catch {
    return false;
  }
}

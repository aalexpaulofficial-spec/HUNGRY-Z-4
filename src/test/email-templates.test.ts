import { describe, expect, it } from "vitest";
import { canteenDecisionEmail, canteenOrderEmail, orderConfirmationEmail, orderStatusEmail, paymentPendingEmail, refundFailedEmail, refundApprovedEmail, registrationConfirmationEmail, staffAccountEmail, supportRequestEmail, welcomeEmail, withEmailTextFooter } from "@/lib/email-templates";

const order = {
  customerName: "Asha Student",
  orderNumber: "HG-123456",
  canteenName: "Campus Cafe",
  lines: [{ id: "item-1", name: "Masala Dosa", price: 60, qty: 2 }],
  subtotal: 120,
  discount: 10,
  total: 110,
  orderType: "dine_in",
  paymentMethod: "counter",
  paymentStatus: "unpaid",
  pickupCode: "4821",
  counter: "Counter 2",
  prepMinutes: 8,
};

describe("HUNGRY Z order email content", () => {
  it("clearly states Dine In and pending Pay at Counter in the student confirmation", () => {
    const email = orderConfirmationEmail(order);
    expect(email.text).toContain("Type: Dine In");
    expect(email.text).toContain("Payment method: Pay at Counter");
    expect(email.text).toContain("Payment status: Payment Pending — Pay at Counter");
    expect(email.text).toContain("110");
    expect(email.html).toContain("Payment method:");
  });

  it("lets long labels and values wrap, so no email is wider than a phone", () => {
    const { html } = orderConfirmationEmail({ ...order, orderNumber: "HG-123456" });
    expect(html).toContain("overflow-wrap:anywhere");
    for (const [cell, label] of html.matchAll(/<td style="[^"]*white-space:nowrap[^"]*">([^<]*)<\/td>/g)) expect(label!.length, cell).toBeLessThan(15);
  });

  it("shows only verified paid status for a captured online payment", () => {
    const email = orderConfirmationEmail({ ...order, orderType: "parcel", paymentMethod: "razorpay", paymentStatus: "paid" });
    expect(email.text).toContain("Type: Parcel");
    expect(email.text).toContain("Payment method: UPI / Online Payment");
    expect(email.text).toContain("Paid (verified by Razorpay)");
  });

  it("reports a pending online payment without implying that the canteen received it", () => {
    const email = paymentPendingEmail({ ...order, paymentMethod: "razorpay", paymentStatus: "pending" });
    expect(email.text).toContain("Payment status: Pending - awaiting Razorpay confirmation");
    expect(email.text.toLowerCase()).toContain("do not pay again");
  });

  it("includes event status and payment state in both student and canteen messages", () => {
    const status = orderStatusEmail({ customerName: order.customerName, orderNumber: order.orderNumber, canteenName: order.canteenName, status: "ready", lines: order.lines, total: order.total, orderType: order.orderType, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus, pickupCode: order.pickupCode, counter: order.counter });
    const owner = canteenOrderEmail({ customerName: order.customerName, orderNumber: order.orderNumber, canteenName: order.canteenName, lines: order.lines, total: order.total, orderType: order.orderType, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus, pickupCode: order.pickupCode, counter: order.counter, status: "ready" });
    expect(status.text).toContain("now Ready");
    expect(status.text).toContain("Payment Pending - Pay at Counter");
    expect(status.text).toContain("2x Masala Dosa");
    expect(status.text).toContain("Total: ₹110");
    expect(status.text).toContain("Collection code: 4821");
    expect(owner.text).toContain("Order status: ready");
    expect(owner.text).toContain("Payment status: Payment Pending - Pay at Counter");
  });

  it("only includes the pickup code in the ready notification and gives qualified refund timing", () => {
    const placed = orderStatusEmail({ customerName: order.customerName, orderNumber: order.orderNumber, canteenName: order.canteenName, status: "preparing", lines: order.lines, total: order.total, orderType: order.orderType, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus, pickupCode: order.pickupCode, counter: order.counter });
    expect(placed.text).not.toContain("4821");
    const about = { customerName: order.customerName, amount: 110, about: `order ${order.orderNumber}`, reference: order.orderNumber };
    const refund = refundApprovedEmail(about);
    expect(refund.text).toContain("1–5 business days");
    expect(refund.text).toContain("Your bank and Razorpay can take longer");
    expect(refund.text).toContain(order.orderNumber);
    expect(refundFailedEmail(about).text).toContain("could not complete the refund");
  });

  it("escapes user submitted support content in the HTML email", () => {
    const email = supportRequestEmail({ senderName: "<script>", senderEmail: "a@example.com", role: "student", canteen: "Campus Cafe", category: "Payment issue", orderId: "HG-123456", description: "<script>alert(1)</script>", submittedAt: "2026-11-02T10:00:00.000Z" });
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.text).toContain("HG-123456");
  });

  it("adds the official logo, text social links and legal footer to transactional emails", () => {
    const emails = [
      orderConfirmationEmail({ ...order, paymentMethod: "razorpay", paymentStatus: "paid" }),
      paymentPendingEmail({ ...order, paymentMethod: "razorpay", paymentStatus: "pending" }),
      supportRequestEmail({ senderName: "Asha", senderEmail: "asha@example.com", role: "student", canteen: "Campus Cafe", category: "General", orderId: "", description: "Help", submittedAt: "2026-11-04T10:00:00.000Z" }),
      canteenDecisionEmail("approved", { canteenName: "Campus Cafe", university: "Campus University", code: "ABC1234", ownerLoginId: "OWNER01", ownerLoginCode: "PASS123" }),
    ];
    for (const email of emails) {
      expect(email.html.match(/alt="Official HUNGRY Z logo"/g)).toHaveLength(2);
      expect(email.html.indexOf("Official HUNGRY Z logo")).toBeLessThan(email.html.indexOf("<h1"));
      expect(email.html).toContain("HUNGRY Z</p>");
      expect(email.html).toContain('href="https://www.youtube.com/@FLAMESONEOFFICIAL"');
      expect(email.html).not.toMatch(/instagram|whatsapp|linkedin/i);
      expect(email.html).not.toContain("Subscribe, Comment");
      expect(email.html).toContain('href="https://www.hungryz.in/privacy" style="color:#555;text-decoration:underline">Privacy Policy</a>');
      expect(email.html).toContain('href="https://www.hungryz.in/terms" style="color:#555;text-decoration:underline">Terms &amp; Conditions</a>');
      expect(email.html).toContain('style="color:#444;text-decoration:underline">YouTube</a>');
      expect(email.html).not.toContain("background-image");
      expect(email.html).toContain('width="64" height="64"');
      expect(email.html).toContain('width="42" height="42"');
    }
  });

  it("adds social and legal destinations to plain-text email fallbacks only once", () => {
    const email = withEmailTextFooter({ subject: "Order", text: "Order confirmed", html: "<p>Order confirmed</p>" });
    expect(email.text).toContain("YouTube: https://www.youtube.com/@FLAMESONEOFFICIAL");
    expect(email.text).toContain("Privacy Policy: https://www.hungryz.in/privacy");
    expect(email.text).toContain("Terms & Conditions: https://www.hungryz.in/");
    expect(withEmailTextFooter(email).text).toBe(email.text);
  });

  it("shows the YouTube coupon giveaway in promotional customer emails only", () => {
    for (const email of [welcomeEmail({ name: "Asha" }), registrationConfirmationEmail({ name: "Asha" })]) {
      expect(email.html).toContain("Subscribe, Comment &amp; Win!");
      expect(email.text).toContain("Subscribe Now: https://www.youtube.com/@FLAMESONEOFFICIAL");
      expect(withEmailTextFooter(email).text).toContain("YouTube: https://www.youtube.com/@FLAMESONEOFFICIAL");
    }
    expect(registrationConfirmationEmail({ name: "Asha", registrationType: "canteen_owner" }).html).not.toContain("Subscribe, Comment");
  });
});

describe("canteen staff emails", () => {
  const worker = { staffName: "Ravi <b>K</b>", canteenName: "South Canteen", counter: "Counter 2", staffId: "KP4RW7T", code: "TESTPW9" };
  it("gives a new worker everything needed to log in", () => {
    const email = staffAccountEmail("welcome", worker);
    for (const part of [email.text, email.html]) for (const value of ["South Canteen", "Counter 2", "KP4RW7T", "TESTPW9", "https://www.hungryz.in/install/staff", "Choose your own 7-character Password Code"]) expect(part).toContain(value);
    expect(email.html).toContain("FLAMESONE");
    expect(email.html).not.toContain("<b>K</b>");
    expect(email.subject).not.toContain("TESTPW9");
  });
  it("says that the old code stopped working after a reset", () => {
    expect(staffAccountEmail("reset", worker).text).toContain("The old code no longer works");
  });
});

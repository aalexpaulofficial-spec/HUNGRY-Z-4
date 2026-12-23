import { describe, expect, it } from "vitest";
import { refundInitiatedEmail, refundProcessedEmail, refundTrackingUrl } from "@/lib/email-templates";

const refund = { customerName: "Asha", amount: 120, about: "order HG-1", reference: "HG-1", refundReference: "ARN9", refundId: "rfnd_AbCdEf12345678" };
const BASE = "https://razorpay.com/support/?utm_source=customer_mailer&utm_medium=email&utm_campaign=payment_refund#refund/";

describe("Track Your Refund", () => {
  it("links each customer to their own refund", () => {
    for (const refundId of ["rfnd_AbCdEf12345678", "rfnd_ZyXwVu87654321"]) {
      const mail = refundProcessedEmail({ ...refund, refundId });
      const page = new DOMParser().parseFromString(mail.html, "text/html");
      const button = [...page.querySelectorAll("a")].find((a) => a.textContent === "Track Refund Status")!;
      expect(button.getAttribute("href")).toBe(BASE + refundId);
      expect(button.getAttribute("style")).toContain("background:#d92400");
      expect(page.body.textContent).toContain("Track Your Refund");
      expect(page.body.textContent).toContain("You can track your refund status directly through Razorpay using the link above.");
      for (const value of ["HG-1", refundId, "ARN9", "₹120"]) expect(page.body.textContent).toContain(value);
      expect(mail.text).toContain(BASE + refundId);
    }
  });
  it("shows no button without a real refund ID, and none before the refund is confirmed", () => {
    for (const refundId of [null, "", "pay_1", 'rfnd_1"><script>']) {
      expect(refundTrackingUrl(refundId)).toBeNull();
      expect(refundProcessedEmail({ ...refund, refundId }).html).not.toContain("Track Refund Status");
    }
    expect(refundInitiatedEmail(refund).html).not.toContain("Track Refund Status");
  });
});

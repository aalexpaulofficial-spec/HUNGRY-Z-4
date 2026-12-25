import { describe, it, expect } from "vitest";
import { allowedPaymentMethods, canOwnerMove, canOpenRefund, friendlyOrderError, isPaymentAllowed, isPaymentLocked, mergeLines, orderPaymentStatusLabel, rupeesToPaise, PAYMENT_NOTICE } from "@/lib/order-rules";

describe("order & payment rules", () => {
  it("parcel orders can pay online with Razorpay or at the counter", () => {
    expect(allowedPaymentMethods("parcel")).toEqual(["razorpay", "counter"]);
    expect(isPaymentAllowed("parcel", "razorpay")).toBe(true);
    expect(isPaymentAllowed("parcel", "counter")).toBe(true);
  });
  it("dine-in orders can pay online with Razorpay or at the counter", () => {
    expect(isPaymentAllowed("dine_in", "razorpay")).toBe(true);
    expect(isPaymentAllowed("dine_in", "counter")).toBe(true);
  });
  it("never calls a cancelled order that was not paid pending", () => {
    for (const status of ["unpaid", "pending"]) expect(orderPaymentStatusLabel(status, "cancelled")).toBe("Not paid");
    expect(orderPaymentStatusLabel("unpaid", "pending_payment")).not.toBe("Not paid");
    expect(orderPaymentStatusLabel("refunded", "cancelled")).not.toBe("Not paid");
  });
  it("Razorpay amounts are in paise", () => {
    expect(rupeesToPaise(225)).toBe(22500);
    expect(() => rupeesToPaise(-1)).toThrow();
  });
  it("a refund can be opened only for a paid order, online or at the counter", () => {
    expect(canOpenRefund({ payment_method: "razorpay", payment_status: "paid" })).toBe(true);
    expect(canOpenRefund({ payment_method: "razorpay", payment_status: "refunded" })).toBe(false);
    expect(canOpenRefund({ payment_method: "counter", payment_status: "paid" })).toBe(true);
    expect(canOpenRefund({ payment_method: "counter", payment_status: "unpaid" })).toBe(false);
  });
  it("a successful payment locks the order against cancellation", () => {
    for (const payment_status of ["paid", "refund_pending", "refunded"]) expect(isPaymentLocked({ payment_status })).toBe(true);
    for (const payment_status of ["pending", "unpaid", "failed"]) expect(isPaymentLocked({ payment_status })).toBe(false);
  });
  it("shows the exact notice agreed for the payment page", () => {
    expect(PAYMENT_NOTICE).toBe("Once payment is successful, orders cannot be cancelled directly. If the canteen does not confirm your food in time, the order is cancelled and a full refund request opens by itself. Uncollected orders are not refunded automatically. For other refund requests, contact official@flamesone.com.");
  });
  it("kitchens can move an order to cancelled only before collection, and to uncollected only when ready", () => {
    expect(canOwnerMove("placed", "cancelled")).toBe(true);
    expect(canOwnerMove("ready", "cancelled")).toBe(true);
    expect(canOwnerMove("collected", "cancelled")).toBe(false);
    expect(canOwnerMove("pending_payment", "preparing")).toBe(false);
    expect(canOwnerMove("ready", "collected")).toBe(false);
    expect(canOwnerMove("ready", "uncollected")).toBe(true);
    expect(canOwnerMove("placed", "uncollected")).toBe(false);
    expect(canOwnerMove("uncollected", "cancelled")).toBe(false);
  });
  it("duplicate cart lines are merged", () => {
    expect(mergeLines([{ id: "a", qty: 1 }, { id: "a", qty: 2 }, { id: "b", qty: 1 }])).toEqual([{ id: "a", qty: 3 }, { id: "b", qty: 1 }]);
  });
  it("database rule errors become friendly messages", () => {
    expect(friendlyOrderError("HUNGRY Z:parcel_counter_only")).toBe("Parcel orders are paid at the counter.");
    expect(friendlyOrderError("something else")).toBeNull();
  });
});

describe("subscription rule message", () => {
  it("reads the database's own error text", async () => {
    const { friendlyOrderError } = await import("@/lib/order-rules");
    const { isSubscriptionNeeded } = await import("@/lib/subscription-plans");
    expect(isSubscriptionNeeded(friendlyOrderError("HUNGRY:subscription_required"))).toBe(true);
    expect(friendlyOrderError("HUNGRY:out_of_stock")).toContain("sold out");
  });
});

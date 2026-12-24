import { describe, expect, it } from "vitest";
import { ORDER_LANES, canOwnerMove, clockText, collectSecondsLeft, counterSecondsLeft, orderCountdownEnd, orderLane } from "@/lib/order-rules";

describe("automatic countdown → time to collect → mark collected flow", () => {
  it("only lets the canteen mark collected or cancel; there is no approve, preparing or ready button", () => {
    expect(canOwnerMove("placed", "preparing")).toBe(false);
    expect(canOwnerMove("placed", "ready")).toBe(false);
    expect(canOwnerMove("preparing", "ready")).toBe(false);
    for (const from of ["placed", "preparing", "ready"]) {
      expect(canOwnerMove(from, "collected")).toBe(true);
      expect(canOwnerMove(from, "cancelled")).toBe(true);
    }
    expect(canOwnerMove("collected", "cancelled")).toBe(false);
    // Waiting for its payment: it can only be cancelled. Only Confirm Payment starts it.
    expect(canOwnerMove("pending_payment", "collected")).toBe(false);
    expect(canOwnerMove("pending_payment", "placed")).toBe(false);
    expect(canOwnerMove("pending_payment", "cancelled")).toBe(true);
  });

  it("sorts orders into the six lanes by payment and status; printing a bill never moves an order", () => {
    const paid = { payment_status: "paid", payment_method: "counter" }, unpaid = { payment_status: "unpaid", payment_method: "counter" };
    expect(orderLane({ status: "pending_payment", ...unpaid })).toBe("payment");
    // An older counter order that started before this rule still needs its payment first.
    expect(orderLane({ status: "ready", ...unpaid })).toBe("payment");
    expect(orderLane({ status: "placed", ...paid })).toBe("new");
    expect(orderLane({ status: "preparing", payment_status: "paid", payment_method: "razorpay" })).toBe("new");
    expect(orderLane({ status: "ready", ...paid })).toBe("awaiting");
    expect(orderLane({ status: "collected", ...paid })).toBe("completed");
    expect(orderLane({ status: "cancelled", ...unpaid })).toBe("cancelled");
    expect(orderLane({ status: "uncollected", ...paid })).toBe("uncollected");
    expect(ORDER_LANES.map((lane) => lane.label)).toEqual(["Awaiting Payment", "New Paid Orders", "Awaiting Collection", "Completed Orders", "Cancelled Orders", "Uncollected Orders"]);
  });

  it("counts the 10 minutes from the server's deadline, so a refresh never restarts it", () => {
    const created_at = "2026-12-23T10:00:00.000Z", now = Date.parse(created_at) + 4 * 60_000;
    expect(counterSecondsLeft({ created_at, payment_due_at: "2026-12-23T10:10:00.000Z" }, now)).toBe(360);
    expect(counterSecondsLeft({ created_at }, now)).toBe(360);
    expect(counterSecondsLeft({ created_at }, now + 60 * 60_000)).toBe(0);
  });

  it("gives 10 minutes to collect from the moment the food is ready, then says late", () => {
    const start = "2026-12-18T10:00:00.000Z", at = (minutes: number) => Date.parse(start) + minutes * 60_000;
    const cooking = { status: "preparing", preparing_started_at: start, prep_minutes: 10 }, ready = { ...cooking, status: "ready", ready_at: "2026-12-18T10:10:05.000Z" };
    expect(collectSecondsLeft(cooking, at(9))).toBeNull();
    // The countdown ended on this phone a moment before the server said so.
    expect(collectSecondsLeft(cooking, at(10))).toBe(600);
    expect(collectSecondsLeft(ready, at(11))).toBe(545);
    expect(collectSecondsLeft(ready, at(21))).toBe(0);
    // A phone whose clock runs behind never shows more than 10 minutes.
    expect(collectSecondsLeft(ready, at(5))).toBe(600);
    for (const status of ["collected", "uncollected", "cancelled", "pending_payment"]) expect(collectSecondsLeft({ ...ready, status }, at(11))).toBeNull();
    expect(clockText(545)).toBe("09:05");
  });

  it("times the countdown from the server start time and includes any delay minutes", () => {
    expect(orderCountdownEnd({ status: "placed", preparing_started_at: null, prep_minutes: 10 })).toBeNull();
    const start = "2026-12-18T10:00:00.000Z";
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 10, prep_delay_minutes: 0 })).toBe(Date.parse(start) + 10 * 60_000);
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 10, prep_delay_minutes: 5 })).toBe(Date.parse(start) + 15 * 60_000);
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 0 })).toBe(Date.parse(start) + 60_000);
  });
});

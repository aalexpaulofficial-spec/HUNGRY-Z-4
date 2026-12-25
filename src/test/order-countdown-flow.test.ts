import { describe, expect, it } from "vitest";
import { lateFood, canAskMoreTime, ORDER_LANES, canOwnerMove, clockText, collectSecondsLeft, counterSecondsLeft, orderCountdownEnd, orderLane } from "@/lib/order-rules";

describe("automatic countdown → time to collect → mark collected flow", () => {
  it("only lets the canteen mark collected or cancel; ready has its own function", () => {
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

  it("counts the holding time from the server's deadline, so a refresh never restarts it", () => {
    const created_at = "2026-12-23T10:00:00.000Z", now = Date.parse(created_at) + 4 * 60_000;
    expect(counterSecondsLeft({ created_at, payment_due_at: "2026-12-23T10:10:00.000Z" }, now)).toBe(360);
    expect(counterSecondsLeft({ created_at }, now)).toBe(1560);
    expect(counterSecondsLeft({ created_at }, now + 60 * 60_000)).toBe(0);
  });

  it("gives 10 minutes to collect from the moment the food is ready, then says late", () => {
    const start = "2026-12-18T10:00:00.000Z", at = (minutes: number) => Date.parse(start) + minutes * 60_000;
    const cooking = { status: "preparing", preparing_started_at: start, prep_minutes: 10 }, ready = { ...cooking, status: "ready", ready_at: "2026-12-18T10:10:05.000Z" };
    expect(collectSecondsLeft(cooking, at(9))).toBeNull();
    // The estimate is over, but nobody has said that the food is ready.
    expect(collectSecondsLeft(cooking, at(10))).toBeNull();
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

describe("late food", () => {
  const start = Date.parse("2026-12-25T07:00:00Z"), at = (minutes: number) => start + minutes * 60_000;
  const order = { status: "placed", payment_status: "paid", preparing_started_at: new Date(start).toISOString(), prep_minutes: 10, prep_delay_minutes: 0 };
  const iso = (minutes: number) => new Date(at(minutes)).toISOString();
  it("gives 10 extra minutes, then the choice", () => {
    expect(lateFood(order, at(9))).toBeNull();
    expect(lateFood(order, at(10))).toEqual({ phase: "extra", left: 600 });
    expect(lateFood(order, at(15))).toEqual({ phase: "extra", left: 300 });
    expect(lateFood(order, at(20))).toEqual({ phase: "choose", left: 0 });
    expect(lateFood({ ...order, late_since: iso(20) }, at(25))).toEqual({ phase: "choose", left: 0 });
  });
  it("lets the canteen ask for more time once, and not after the customer may cancel", () => {
    expect([at(4), at(5), at(10), at(19), at(20)].map((now) => canAskMoreTime(order, now))).toEqual([false, true, true, true, false]);
    expect(canAskMoreTime(order, at(1), Infinity)).toBe(true);
    for (const change of [{ prep_delay_minutes: 5 }, { late_since: iso(8) }, { status: "ready" }, { status: "pending_payment" }, { payment_status: "pending" }]) expect(canAskMoreTime({ ...order, ...change }, at(8))).toBe(false);
  });
  it("keeps the choice when the canteen adds time after it was late, and ends with Ready", () => {
    expect(lateFood({ ...order, prep_delay_minutes: 15 }, at(12))).toBeNull();
    expect(lateFood({ ...order, prep_delay_minutes: 15, late_since: iso(20) }, at(21))).toEqual({ phase: "more-time", left: 240 });
    for (const status of ["ready", "collected", "cancelled"]) expect(lateFood({ ...order, status }, at(60))).toBeNull();
    expect(lateFood({ ...order, payment_status: "pending" }, at(60))).toBeNull();
  });
});

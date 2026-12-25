import { describe, expect, it } from "vitest";
import { lateFood, canAskMoreTime, ORDER_LANES, canOwnerMove, clockText, completionProblem, counterSecondsLeft, orderCountdownEnd, orderLane } from "@/lib/order-rules";

describe("automatic countdown → ready → complete flow", () => {
  it("only lets the canteen cancel; ready and complete have their own functions", () => {
    expect(canOwnerMove("placed", "preparing")).toBe(false);
    expect(canOwnerMove("placed", "ready")).toBe(false);
    expect(canOwnerMove("preparing", "ready")).toBe(false);
    for (const from of ["placed", "preparing", "ready"]) {
      expect(canOwnerMove(from, "collected")).toBe(false);
      expect(canOwnerMove(from, "cancelled")).toBe(true);
    }
    expect(canOwnerMove("collected", "cancelled")).toBe(false);
    // Waiting for its payment: it can only be cancelled. Only Confirm Payment starts it.
    expect(canOwnerMove("pending_payment", "collected")).toBe(false);
    expect(canOwnerMove("pending_payment", "placed")).toBe(false);
    expect(canOwnerMove("pending_payment", "cancelled")).toBe(true);
  });

  it("sorts orders into the six lanes by payment and status; reprinting a bill never moves an order", () => {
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
    expect(ORDER_LANES.map((lane) => lane.label)).toEqual(["Pay at Counter", "Paid Orders", "Awaiting Collection", "Completed Orders", "Cancelled Orders", "Uncollected Orders"]);
  });

  it("counts the holding time from the server's deadline, so a refresh never restarts it", () => {
    const created_at = "2026-12-23T10:00:00.000Z", now = Date.parse(created_at) + 4 * 60_000;
    expect(counterSecondsLeft({ created_at, payment_due_at: "2026-12-23T10:10:00.000Z" }, now)).toBe(360);
    expect(counterSecondsLeft({ created_at }, now)).toBe(1560);
    expect(counterSecondsLeft({ created_at }, now + 60 * 60_000)).toBe(0);
  });

  it("completes only a paid, ready order with the right pickup code, and only once", () => {
    const ready = { status: "ready", payment_status: "paid", pickup_code: "4821" };
    expect(completionProblem(ready, " 4821 ")).toBe("");
    expect(completionProblem(ready, "4822")).toContain("doesn't match");
    expect(completionProblem({ ...ready, pickup_code: "" }, "")).toContain("doesn't match");
    for (const status of ["placed", "preparing"]) expect(completionProblem({ ...ready, status }, "4821")).toBe("Tap Ready first.");
    // A second tap, or staff who were faster: nothing happens again.
    expect(completionProblem({ ...ready, status: "collected" }, "4821")).toBe("done");
    for (const status of ["cancelled", "uncollected"]) expect(completionProblem({ ...ready, status }, "4821")).toBe("This order is already closed.");
    expect(completionProblem({ ...ready, payment_status: "unpaid" }, "4821")).toBe("Confirm the counter payment first.");
    expect(completionProblem({ ...ready, payment_status: "refund_pending" }, "4821")).toContain("being refunded");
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

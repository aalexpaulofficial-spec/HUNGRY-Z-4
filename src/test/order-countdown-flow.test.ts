import { describe, expect, it } from "vitest";
import { canOwnerMove, orderCountdownEnd, orderLane } from "@/lib/order-rules";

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
    expect(canOwnerMove("pending_payment", "collected")).toBe(false);
  });

  it("sorts orders into New, Awaiting Collection and Completed; printing never completes an order", () => {
    expect(orderLane({ status: "placed", bill_print_confirmed_at: null })).toBe("new");
    expect(orderLane({ status: "ready", bill_print_confirmed_at: null })).toBe("new");
    expect(orderLane({ status: "placed", bill_print_confirmed_at: "2026-12-18T10:00:00Z" })).toBe("awaiting");
    expect(orderLane({ status: "ready", bill_print_confirmed_at: "2026-12-18T10:00:00Z" })).toBe("awaiting");
    expect(orderLane({ status: "collected", bill_print_confirmed_at: null })).toBe("completed");
    expect(orderLane({ status: "cancelled" })).toBe("completed");
  });

  it("times the countdown from the server start time and includes any delay minutes", () => {
    expect(orderCountdownEnd({ status: "placed", preparing_started_at: null, prep_minutes: 10 })).toBeNull();
    const start = "2026-12-18T10:00:00.000Z";
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 10, prep_delay_minutes: 0 })).toBe(Date.parse(start) + 10 * 60_000);
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 10, prep_delay_minutes: 5 })).toBe(Date.parse(start) + 15 * 60_000);
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 0 })).toBe(Date.parse(start) + 60_000);
  });
});

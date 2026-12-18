import { describe, expect, it } from "vitest";
import { canOwnerMove, orderCountdownEnd } from "@/lib/order-rules";

describe("approve → countdown → auto-ready order flow", () => {
  it("lets the canteen approve or cancel a new order and mark a ready order collected, with no manual ready step", () => {
    expect(canOwnerMove("placed", "preparing")).toBe(true);
    expect(canOwnerMove("placed", "cancelled")).toBe(true);
    expect(canOwnerMove("preparing", "ready")).toBe(false);
    expect(canOwnerMove("ready", "collected")).toBe(true);
  });

  it("starts the countdown only after approval and includes any delay minutes", () => {
    expect(orderCountdownEnd({ status: "placed", preparing_started_at: null, prep_minutes: 10 })).toBeNull();
    const start = "2026-12-18T10:00:00.000Z";
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 10, prep_delay_minutes: 0 })).toBe(Date.parse(start) + 10 * 60_000);
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 10, prep_delay_minutes: 5 })).toBe(Date.parse(start) + 15 * 60_000);
    expect(orderCountdownEnd({ status: "preparing", preparing_started_at: start, prep_minutes: 0 })).toBe(Date.parse(start) + 60_000);
  });
});

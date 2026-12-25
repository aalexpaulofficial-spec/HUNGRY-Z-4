import type { ComponentProps } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const h = vi.hoisted(() => ({ check: vi.fn(async (..._: unknown[]): Promise<unknown> => null), sync: vi.fn(async (..._: unknown[]) => ({ ok: true })), refund: vi.fn(async (..._: unknown[]) => ({ ok: true })) }));
vi.mock("@tanstack/react-start", async (original) => ({ ...(await original<object>()), useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hungry.functions", async (original) => ({ ...(await original<object>()), syncDueOrders: h.sync, requestRefund: h.refund, checkOrderPayment: h.check }));
import { OrderDetail } from "@/routes/_authenticated/app";

type Props = ComponentProps<typeof OrderDetail>;
const started = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const show = (extra: object, refund: Props["refund"] = null) => render(<OrderDetail canteenName="Main" refund={refund} refundStatusReady notice="" onNotice={() => undefined} onBack={() => undefined} order={{
  id: "o1", order_number: "HG-LATE1", pickup_code: "4821", customer_name: "Asha", lines: [{ id: "d", name: "Dosa", qty: 1, price: 60 }], subtotal: 60, discount: 0, parcel_charge: 0, total: 60, coupon_code: null, payment: "online",
  payment_method: "razorpay", payment_status: "paid", order_type: "dine_in", created_at: started(21), prep_minutes: 10, prep_delay_minutes: 0, preparing_started_at: started(21), counter: "Counter 1", status: "placed", canteen_id: "c1", ...extra } as unknown as Props["order"]} />);

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("Pay at Counter timer", () => {
  const unpaid = (secondsLeft: number) => ({ status: "pending_payment", payment_method: "counter", payment_status: "unpaid", preparing_started_at: null, payment_due_at: new Date(Date.now() + secondsLeft * 1000).toISOString() });
  afterEach(() => { vi.useRealTimers(); });
  it("counts down live, also when the server does not answer", () => {
    vi.useFakeTimers();
    show(unpaid(600));
    expect(screen.getByText("Time left to pay")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("10:00");
    act(() => { vi.advanceTimersByTime(65_000); });
    expect(screen.getByRole("timer")).toHaveTextContent("08:55");
  });
  it("stops at zero and says that the time is over", () => {
    vi.useFakeTimers();
    show(unpaid(2));
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getByText("Time is over")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("00:00");
  });
  it("uses the time the server gives when the phone's clock is wrong", async () => {
    h.check.mockResolvedValue({ state: "unpaid", secondsLeft: 300 });
    show(unpaid(900));
    await vi.waitFor(() => expect(screen.getByRole("timer").textContent).toMatch(/^0(5:00|4:5\d)$/));
  });
});

describe("late food on the customer's order", () => {
  it("counts the 10 extra minutes down and offers no Continue Waiting", () => {
    show({ preparing_started_at: started(12) });
    expect(screen.getAllByRole("timer")[0]!.textContent).toMatch(/^0(8:0[01]|7:5\d)$/);
    expect(screen.getByText(/the order is cancelled automatically and a full refund request is opened for you/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /continue waiting|cancel/i })).toBeNull();
    expect(h.sync).toHaveBeenCalled();
  });
  it("says why it was cancelled, and leaves nothing to do because the refund request opens by itself", () => {
    show({ status: "cancelled", cancel_reason: "ready_timeout" });
    expect(screen.getByText("Order Cancelled")).toBeInTheDocument();
    expect(screen.getByText("We sincerely apologise. Your order has been automatically cancelled because the canteen could not confirm food readiness within the allotted time.")).toBeInTheDocument();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.queryByRole("button", { name: /refund/i })).toBeNull();
    expect(h.refund).not.toHaveBeenCalled();
  });
  it("shows the refund instead of the button once there is one, and no refund for a free order", () => {
    show({ status: "cancelled", cancel_reason: "ready_timeout" }, { id: "r", order_id: "o1", amount: 60, status: "requested", requested_by: "system", source: "ready_timeout", razorpay_refund_id: null, admin_note: null, refund_reference: null, created_at: "" } as Props["refund"]);
    expect(screen.getByText(/Refund under review · ₹60/)).toBeInTheDocument();
    expect(screen.getByText(/We opened this full refund request for you/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request Refund" })).toBeNull();
    cleanup();
    show({ status: "cancelled", cancel_reason: "ready_timeout", total: 0 });
    expect(screen.queryByRole("button", { name: "Request Refund" })).toBeNull();
  });
  it("lists every counter with its own dishes when they are collected one by one", () => {
    const at = started(1);
    show({ status: "ready", ready_at: at, collection_mode: "individual", lines: [{ id: "d", name: "Dosa", qty: 1, price: 60 }, { id: "t", name: "Tea", qty: 2, price: 10 }],
      counter_parts: [{ counter: "Counter 1", items: ["d"], ready_at: at, collected_at: at }, { counter: "Drinks", items: ["t"], ready_at: at, collected_at: null }] });
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent).filter((text) => /Counter 1|Drinks/.test(text!) && /×/.test(text!));
    expect(rows).toEqual(["Counter 11 × DosaCollected", "Drinks2 × TeaCollect now"]);
    expect(screen.getByText("Show the same pickup code at each counter.")).toBeInTheDocument();
  });
  it("tells someone who paid at the counter how to save a cancelled order", () => {
    show({ status: "cancelled", cancel_reason: "payment_timeout", payment_method: "counter", payment_status: "unpaid" });
    expect(screen.getByText(/show this Order ID at the counter within 30 minutes/)).toBeInTheDocument();
  });
});

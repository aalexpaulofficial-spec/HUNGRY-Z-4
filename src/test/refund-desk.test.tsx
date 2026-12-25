import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], calls: [] as [string, unknown][], auto: false }));
vi.mock("@/lib/refund-mode", () => ({ get AUTOMATIC_REFUNDS() { return h.auto; }, BY_HAND: "Refund it in the Razorpay Dashboard." }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hungry.functions", () => {
  const fn = (name: string, result: unknown) => (input?: { data: unknown }) => { h.calls.push([name, input?.data]); return Promise.resolve(result); };
  return new Proxy({
    approveRefund: (input: { data: unknown }) => { h.calls.push(["approve", input.data]); return Promise.resolve({ status: h.auto ? "processing" : "approved" }); }, rejectRefund: fn("reject", { emailed: true }), checkRefundStatus: fn("check", { status: "processed" }), inspectRefund: fn("inspect", { facts: [["Access to refunds", "Refused: 403"]], verdict: "Razorpay refuses" }),
    checkOpenRefunds: fn("catchUp", { changed: 0 }), openRefundRequest: fn("open", { ok: true, orderNumber: "HZ-1", emailed: true }),
  } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (k === "then" ? undefined : fn(k, {})), has: () => true });
});
vi.mock("@/integrations/supabase/client", () => {
  const list = () => { const q = { select: () => q, order: () => q, limit: () => Promise.resolve({ data: h.rows, error: null }), in: () => Promise.resolve({ data: [{ id: "u1", full_name: "Ravi" }] }) }; return q; };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: { from: list, channel: () => channel, removeChannel: vi.fn() } };
});
vi.mock("@/components/maps/LocationPreview", () => ({ LocationPreview: () => null }));

import { RefundsPanel } from "@/components/admin/AdminPanels";

const row = (id: string, status: string, more: object = {}) => ({ id, order_id: "o", subscription_id: null, user_id: "u1", amount: 120, reason: "Unsafe food", status, source: "request", razorpay_refund_id: null, refund_reference: null, admin_note: null, retry_of: null, created_at: "2026-12-01T10:00:00Z", orders: { order_number: `HZ-${id}`, customer_name: "Asha", status: "placed" }, subscriptions: null, ...more });
const show = async (rows: Record<string, unknown>[], invoice?: string) => { h.rows = rows; render(<RefundsPanel onChanged={async () => undefined} {...(invoice ? { invoice } : {})} />); await waitFor(() => expect(screen.queryByLabelText("Loading")).not.toBeInTheDocument()); };
const called = (name: string) => h.calls.filter(([n]) => n === name).map(([, data]) => data);
beforeEach(() => { h.calls.length = 0; h.auto = false; });

describe("the refund desk", () => {
  it("approves without sending money, then points to the Razorpay Dashboard", async () => {
    const copy = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText: copy }, configurable: true });
    await show([row("a", "requested", { razorpay_payment_id: "pay_ABC", payment_reference: "pay_ABC" }), row("b", "processing", { razorpay_payment_id: "pay_DEF" }), row("c", "processing", { razorpay_refund_id: "rfnd_1" })]);
    expect(screen.queryByText("Payment reference", { selector: "dt" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy Razorpay payment ID" }));
    expect(copy).toHaveBeenCalledWith("pay_ABC");
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(screen.getByText(/HUNGRY Z sends no money/)).toBeInTheDocument();
    expect(called("approve")).toHaveLength(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" }).at(-1)!);
    expect(await screen.findByText("Approved. Now refund ₹120 in the Razorpay Dashboard.")).toBeInTheDocument();
    expect(called("approve")).toEqual([{ id: "a" }]);
    // Only the refund nobody has made yet offers the way to make it.
    const links = screen.getAllByRole("link", { name: "Open Razorpay Dashboard" });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://dashboard.razorpay.com/app/payments");
    expect(screen.getByText("Initiated")).toBeInTheDocument();
  });
  it("asks before sending money automatically, then sends one approval", async () => {
    h.auto = true;
    await show([row("a", "requested")]);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(called("approve")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Approve and refund" }));
    await waitFor(() => expect(called("approve")).toEqual([{ id: "a" }]));
    expect(await screen.findByText(/Approved and sent to Razorpay/)).toBeInTheDocument();
  });
  it("offers the Razorpay Dashboard when Razorpay does not let HUNGRY Z send an approved refund", async () => {
    h.auto = true;
    await show([row("a", "processing", { razorpay_payment_id: "pay_ABC", failure_reason: "Refund it in the Razorpay Dashboard." })]);
    fireEvent.click(screen.getByRole("button", { name: /In progress/ }));
    expect(screen.getByRole("link", { name: "Open Razorpay Dashboard" })).toBeInTheDocument();
    expect(screen.queryByText("Approved, not sent")).not.toBeInTheDocument();
  });
  it("says that the canteen could not make an order, which can only be approved", async () => {
    await show([row("a", "requested", { source: "canteen_cancelled", reason: "The canteen ran out of: Dosa" })]);
    expect(screen.getByText("The canteen could not make it")).toBeInTheDocument();
    expect(screen.getByText(/ran out of: Dosa/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });
  it("sends a counter payment's refund to the canteen's counter, never to Razorpay", async () => {
    await show([row("a", "requested", { channel: "counter" }), row("b", "processing", { channel: "counter" })]);
    expect(screen.queryByRole("link", { name: "Open Razorpay Dashboard" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check with Razorpay" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(screen.getByText(/the canteen gives the money back at its counter/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" }).at(-1)!);
    expect(await screen.findByText("Approved. The canteen now gives ₹120 back at its counter.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm money returned" }));
    expect(called("confirmCounterRefund")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Money returned" }));
    await waitFor(() => expect(called("confirmCounterRefund")).toEqual([{ orderId: "o" }]));
  });
  it("needs a reason to reject", async () => {
    await show([row("a", "requested")]);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const confirm = screen.getAllByRole("button", { name: "Reject" }).at(-1)!;
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Reason, at least 10 letters/), { target: { value: "No" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Reason, at least 10 letters/), { target: { value: "Food was collected" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(called("reject")).toEqual([{ id: "a", note: "Food was collected" }]));
  });
  it("shows why Razorpay refused, and what it says now", async () => {
    h.auto = true;
    await show([row("a", "requested", { failure_reason: "Razorpay does not let this account's API key use refunds." })]);
    expect(screen.getByText("Requested")).toBeInTheDocument();
    expect(screen.getByText(/does not let this account/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(await screen.findByText("Refused: 403")).toBeInTheDocument();
    expect(screen.getByText("Razorpay refuses")).toBeInTheDocument();
    expect(called("approve")).toHaveLength(0);
  });
  it("offers no rejection for money that is owed", async () => {
    await show([row("a", "requested", { source: "late_payment" })]);
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    expect(screen.getByText(/can only be approved/)).toBeInTheDocument();
  });
  it("keeps a retried failure as history and flags an overdue or unclear refund", async () => {
    await show([row("retry", "processing", { retry_of: "old", razorpay_refund_id: "rfnd_1", due_on: "2020-01-01" }), row("old", "failed"), row("unclear", "processing")]);
    expect(screen.getByText("Nothing needs a decision")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /In progress/ }));
    expect(screen.getByText("Initiated, late")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Check with Razorpay" })[0]!);
    expect(await screen.findByText("Razorpay has completed this refund.")).toBeInTheDocument();
  });
  it("opens a request with the invoice from Subscriptions", async () => {
    await show([], "HZS2026-000012");
    expect(screen.getByLabelText(/Order ID or subscription invoice/)).toHaveValue("HZS2026-000012");
    fireEvent.change(screen.getByLabelText("Payment reference"), { target: { value: "pay_1" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Charged in error" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Open request" }));
    await waitFor(() => expect(called("open")).toEqual([{ orderNumber: "HZS2026-000012", paymentReference: "pay_1", reason: "Charged in error", invoiceReceived: true }]));
  });
});

describe("refund messages for customers", () => {
  it("exist in every app language", async () => {
    const { refundMessage } = await import("@/lib/order-rules");
    const { loadDashboardLanguage, translateDashboardText } = await import("@/lib/dashboard-language");
    await Promise.all([loadDashboardLanguage("hi"), loadDashboardLanguage("ta")]);
    const texts = [...["requested", "approved", "initiated", "processed", "failed", "rejected"].map((s) => refundMessage(s)), refundMessage("requested", true), refundMessage("requested", "canteen_cancelled"), "Refund under review",
      "This payment is with our team for a refund. Please don't pay again.", "Refund initiated", "Refund rejected", "Refund request rejected", "Request a refund", "What went wrong?", "Send request", "To send photos or other proof, email", "If you have new details, email", "Could not use your plan, or charged by mistake? HUNGRY Z reviews every refund request.", "Uncollected orders are not refunded automatically. If something went wrong, ask for a refund here. HUNGRY Z reviews every request and tells you the decision.", "Your payment arrived after the time limit. Our team will refund it, so please don't pay again.",
      "Payment wasn't received. If money was deducted, don't pay again. We'll confirm your order, or our team will refund you."];
    for (const language of ["hi", "kn", "ta", "ml"] as const) for (const text of texts) expect(translateDashboardText(text, language), `${language}: ${text}`).not.toBe(text);
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const h = vi.hoisted(() => ({ sent: [] as unknown[], fail: "" }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hungry.functions", () => ({ requestRefund: async (input: { data: unknown }) => { if (h.fail) throw new Error(h.fail); h.sent.push(input.data); return { ok: true }; } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { RefundProgress, RefundRequest, type Refund } from "@/components/foodexa/RefundRequest";

const refund = (more: Partial<Refund>): Refund => ({ id: "r", order_id: "o", amount: 120, status: "processing", requested_by: "customer", razorpay_refund_id: null, admin_note: null, refund_reference: null, created_at: "", ...more });

describe("asking for a refund", () => {
  it("needs a reason, shows a refusal, and sends once", async () => {
    render(<RefundRequest purchase={{ orderId: "o1" }} number="HZ-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Request a refund" }));
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(screen.getByRole("alert")).toHaveTextContent("a few more words");
    fireEvent.change(screen.getByLabelText("What went wrong?"), { target: { value: "The food was never made" } });
    h.fail = "There is already a refund for this payment.";
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("already a refund"));
    h.fail = "";
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByRole("status")).toHaveTextContent("We are reviewing your request");
    expect(h.sent).toEqual([{ orderId: "o1", reason: "The food was never made" }]);
  });
  it("needs one tap when the reason is known, and sends it once", async () => {
    h.sent.length = 0;
    render(<RefundRequest purchase={{ orderId: "o2" }} number="HZ-2" oneTapReason="The canteen did not confirm the food." />);
    const button = screen.getByRole("button", { name: "Request Refund" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent("We are reviewing your request");
    expect(h.sent).toEqual([{ orderId: "o2", reason: "The canteen did not confirm the food." }]);
  });
  it("shows the exact stage and the reason for a rejection", () => {
    const view = render(<RefundProgress refund={refund({})} number="HZ-1" />);
    const shows = (more: Partial<Refund>, text: RegExp) => { view.rerender(<RefundProgress refund={refund(more)} number="HZ-1" />); expect(screen.getByText(text)).toBeInTheDocument(); };
    shows({ status: "requested" }, /Refund requested/);
    shows({}, /Refund approved/);
    shows({ razorpay_refund_id: "rfnd_1" }, /Refund initiated/);
    shows({ razorpay_refund_id: "rfnd_1", processing_at: "2026-12-23" }, /Refund processing/);
    shows({ status: "processed" }, /Refund completed/);
    shows({ status: "failed" }, /Refund failed/);
    shows({ status: "rejected", admin_note: "Food was collected" }, /Refund rejected/);
    expect(screen.getByText("Food was collected")).toBeInTheDocument();
  });
});

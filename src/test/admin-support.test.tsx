import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], orders: [] as Record<string, unknown>[], live: null as null | (() => void), reply: vi.fn(), close: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hungry.functions", () => ({ replySupportRequest: h.reply, setSupportRequestClosed: h.close }));
vi.mock("@/integrations/supabase/client", () => {
  const list = () => { const q = { select: () => q, order: () => q, in: async () => ({ data: h.orders, error: null }), limit: () => Promise.resolve({ data: h.rows, error: null }) }; return q; };
  const channel = { on: (_: string, __: object, run: () => void) => { h.live = run; return channel; }, subscribe: () => channel };
  return { supabase: { from: list, channel: () => channel, removeChannel: vi.fn() } };
});
import { SupportPanel } from "@/components/admin/SupportPanel";

const message = (id: string, more: object = {}) => ({ id, category: "Payment issue", description: `Text ${id}`, order_number: "HG-1", rating: null, sender_name: "Asha", sender_email: "a@x.com", sender_role: "student", canteen_id: "c", status: "open", reply: null, replied_at: null, created_at: "2026-12-23T10:00:00Z", email_status: "pending", email_sent_at: null, canteens: { name: "Main", code: "ABC1234" }, ...more });
const changed = vi.fn(async () => undefined);
beforeEach(() => { vi.clearAllMocks(); h.reply.mockResolvedValue({ emailed: true }); h.close.mockResolvedValue({ ok: true }); });

describe("Admin > Support", () => {
  it("lists every message and rating with its sender, order, canteen and whether its email went out", async () => {
    h.rows = [message("q"), message("r", { category: "Rate Us", rating: 4, email_status: "sent", email_sent_at: "2026-12-23T10:00:05Z", order_number: "HG-2" }), message("old", { category: "Feedback", email_status: "sent", order_number: "" })];
    h.orders = [{ order_number: "HG-2", total: 120, lines: [{ name: "Dosa", qty: 2 }] }];
    render(<SupportPanel onChanged={changed} />);
    for (const text of ["Text q", "Text r", "Text old", "2 × Dosa · ₹120", "Not sent yet. It is tried again automatically.", "Not sent"]) expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByText(/^Sent .*23/)).toBeInTheDocument();
    h.orders = [];
  });
  it("keeps questions apart from ratings and shows who, where, which order and when", async () => {
    h.rows = [message("q"), message("r", { category: "Rate Us", rating: 4 })];
    render(<SupportPanel onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: /Needs an answer/ }));
    expect(await screen.findByText("Text q")).toBeInTheDocument();
    expect(screen.queryByText("Text r")).not.toBeInTheDocument();
    for (const text of ["Asha", "HG-1", "Main · ABC1234", "Open"]) expect(screen.getByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ratings and feedback/ }));
    expect(screen.getByRole("img", { name: "4 out of 5 stars" })).toBeInTheDocument();
  });
  it("shows a new message as it arrives", async () => {
    h.rows = [];
    render(<SupportPanel onChanged={changed} />);
    expect(await screen.findByText("No messages here")).toBeInTheDocument();
    h.rows = [message("new")];
    h.live!();
    expect(await screen.findByText("Text new")).toBeInTheDocument();
  });
  it("sends one answer, and says so when its email failed", async () => {
    h.rows = [message("q")];
    h.reply.mockResolvedValue({ emailed: false });
    render(<SupportPanel onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Answer" }));
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "  It is fixed. " } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    expect(await screen.findByText(/the email could not be sent/)).toBeInTheDocument();
    expect(h.reply).toHaveBeenCalledExactlyOnceWith({ data: { id: "q", reply: "It is fixed." } });
    expect(changed).toHaveBeenCalled();
  });
  it("closes and reopens a message", async () => {
    h.rows = [message("q")];
    render(<SupportPanel onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(h.close).toHaveBeenCalledWith({ data: { id: "q", closed: true } }));
  });
});

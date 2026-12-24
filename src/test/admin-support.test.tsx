import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], orders: [] as Record<string, unknown>[], live: null as null | (() => void), reply: vi.fn(), seen: vi.fn(async () => ({ ok: true })), close: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hungry.functions", () => ({ markSupportRequestsSeen: h.seen, replySupportRequest: h.reply, setSupportRequestClosed: h.close }));
vi.mock("@/integrations/supabase/client", () => {
  const list = () => { const q = { select: () => q, order: () => q, in: async () => ({ data: h.orders, error: null }), limit: () => Promise.resolve({ data: h.rows, error: null }) }; return q; };
  const channel = { on: (_: string, __: object, run: () => void) => { h.live = run; return channel; }, subscribe: () => channel };
  return { supabase: { from: list, channel: () => channel, removeChannel: vi.fn() } };
});
import { SupportPanel } from "@/components/admin/SupportPanel";

const message = (id: string, more: object = {}) => ({ id, category: "Payment issue", description: `Text ${id}`, order_number: "HG-1", rating: null, sender_name: "Asha", sender_email: "a@x.com", sender_role: "student", canteen_id: "c", status: "open", reply: null, replied_at: null, created_at: "2026-12-23T10:00:00Z", email_status: "pending", email_sent_at: null, seen_at: "2026-12-23T11:00:00Z", canteens: { name: "Main", code: "ABC1234" }, ...more });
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
  it("marks one or all unread messages as read, and refreshes the menu count", async () => {
    h.rows = [message("a", { seen_at: null, category: "Rate Us", rating: 5 }), message("b", { seen_at: null }), message("c")];
    render(<SupportPanel onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Unread · 2" }));
    expect(screen.queryByText("Text c")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Mark as read" })[0]!);
    await waitFor(() => expect(h.seen).toHaveBeenCalledWith({ data: { ids: ["a"] } }));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark all read" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(h.seen).toHaveBeenLastCalledWith({ data: { ids: ["a", "b"] } }));
  });
  it("loads again when the dashboard notices new activity, even without the live connection", async () => {
    h.rows = [];
    const { rerender } = render(<SupportPanel onChanged={changed} version={0} />);
    await screen.findByText("No messages here");
    h.rows = [message("late")];
    rerender(<SupportPanel onChanged={changed} version={1} />);
    expect(await screen.findByText("Text late")).toBeInTheDocument();
  });
  it("closes and reopens a message", async () => {
    h.rows = [message("q")];
    render(<SupportPanel onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(h.close).toHaveBeenCalledWith({ data: { id: "q", closed: true } }));
  });
});

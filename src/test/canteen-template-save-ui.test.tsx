import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";

const mocks = vi.hoisted(() => ({
  saveVisibility: vi.fn(async ({ data }: { data: { visibility: string } }) => ({ id: "canteen-1", visibility: data.visibility })),
}));

vi.mock("@/integrations/supabase/client", () => {
  const builders = () => {
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = () => builder;
    builder.or = () => builder;
    builder.is = () => builder;
    builder.order = () => builder;
    builder.limit = () => builder;
    builder.maybeSingle = async () => ({ data: null, error: null });
    return builder;
  };
  const subscription = { on: () => subscription, subscribe: () => subscription };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: "owner-1" } }, error: null }) },
      from: () => builders(),
      channel: () => subscription,
      removeChannel: () => undefined,
    },
  };
});

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ to, children, ...props }: ComponentProps<typeof actual.Link>) => <a href={to as string} {...props}>{children as React.ReactNode}</a>,
  };
});
vi.mock("@/lib/hungry.functions", () => ({
  createCanteenMenuImageUpload: vi.fn(),
  saveOwnCanteenVisibility: mocks.saveVisibility,
  getCanteenOwnerAccess: vi.fn(),
  ownerRecordConfirmedBillPrint: vi.fn(),
  saveCanteenAvailability: vi.fn(),
  submitSupportRequest: vi.fn(),
  requestCanteenLocationChange: vi.fn(),
  ownerUpdateOrderStatus: vi.fn(),
  ownerDelayOrder: vi.fn(),
  ownerMarkReady: vi.fn(),
  ownerUndoReady: vi.fn(),
  ownerCannotMakeOrder: vi.fn(),
  ownerCompleteOrder: vi.fn(),
  ownerConfirmCounterPayment: vi.fn(),
  ownerRecoverPayment: vi.fn(),
  saveCollectionMode: vi.fn(),
  confirmCounterRefund: vi.fn(),
  saveParcelCharge: vi.fn(),
  syncDueOrders: vi.fn(async () => ({ advanced: 0 })),
}));
vi.mock("@/lib/staff.functions", () => ({ createStaff: vi.fn(), updateStaff: vi.fn(), setStaffStatus: vi.fn(), resetStaffCode: vi.fn(), loginCanteenStaff: vi.fn(), changeStaffCode: vi.fn(), endStaffSession: vi.fn(), getStaffAccess: vi.fn(), staffCollectOrder: vi.fn(), staffMarkReady: vi.fn(), staffConfirmPayment: vi.fn(), setStaffPayments: vi.fn() }));
vi.mock("@/lib/maps.functions", () => ({ locateCanteenAddress: vi.fn() }));
vi.mock("@/lib/back-nav", () => ({ BackButton: () => null, useBackStep: () => undefined }));

import { Dashboard } from "@/routes/canteen";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

// These tests mount the entire canteen dashboard (a very large DOM). They pass in
// ~1–5 s alone but slow down several times when the whole suite runs in parallel.
describe("canteen dashboard", { timeout: 30_000 }, () => {
  it("has no Change Template page, and saves public, private and maintenance from Settings", async () => {
    render(<Dashboard canteen={{ id: "canteen-1", code: "ABC1234", name: "Main Canteen", university_name: "Campus", visibility: "public", is_active: true, availability_mode: "schedule", timezone: "Asia/Kolkata", operating_hours: { mon: { open: "00:00", close: "24:00" }, tue: { open: "00:00", close: "24:00" }, wed: { open: "00:00", close: "24:00" }, thu: { open: "00:00", close: "24:00" }, fri: { open: "00:00", close: "24:00" }, sat: { open: "00:00", close: "24:00" }, sun: { open: "00:00", close: "24:00" } } }} ownerUserId="owner-1" language="en" onLanguageChange={() => undefined} onSignOut={() => undefined} />);
    expect(screen.queryByText(/change template/i)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /^Settings/i })[0]!);
    const panel = within(await screen.findByRole("group", { name: "Canteen visibility" }));
    expect(panel.getByRole("button", { name: /^PUBLIC/ })).toHaveAttribute("aria-pressed", "true");
    for (const [name, value, saved] of [[/^MAINTENANCE/, "maintenance", "Maintenance mode is on. New orders are paused."], [/^PRIVATE/, "private", "Your canteen is now private."], [/^PUBLIC/, "public", "Your canteen is now public."]] as const) {
      fireEvent.click(panel.getByRole("button", { name }));
      expect(await screen.findByText(saved)).toBeInTheDocument();
      expect(mocks.saveVisibility).toHaveBeenLastCalledWith({ data: { visibility: value } });
      expect(panel.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    }
    mocks.saveVisibility.mockRejectedValueOnce(new Error("Could not save canteen visibility. Please try again."));
    fireEvent.click(panel.getByRole("button", { name: /^MAINTENANCE/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save canteen visibility");
    expect(panel.getByRole("button", { name: /^PUBLIC/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("uses one editable search field for physical and on-screen input and closes the keypad on cancel", async () => {
    localStorage.setItem("hungry:offline-menu:canteen-1", JSON.stringify([{ id: "item-1", name: "Lime Soda", price: 30, image: null, category: "Drinks", description: "Fresh lime", stock: 0, available: false }]));
    render(<Dashboard canteen={{ id: "canteen-1", code: "ABC1234", name: "Main Canteen", university_name: "Campus", visibility: "public", is_active: true, availability_mode: "schedule", timezone: "Asia/Kolkata", operating_hours: { mon: { open: "00:00", close: "24:00" }, tue: { open: "00:00", close: "24:00" }, wed: { open: "00:00", close: "24:00" }, thu: { open: "00:00", close: "24:00" }, fri: { open: "00:00", close: "24:00" }, sat: { open: "00:00", close: "24:00" }, sun: { open: "00:00", close: "24:00" } } }} ownerUserId="owner-1" language="en" onLanguageChange={() => undefined} onSignOut={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /^OFFLINE POS$/i }));

    const search = screen.getByRole("searchbox", { name: "Search POS menu" });
    // Scope lookups to the POS areas: whole-page role queries over the full dashboard are slow in jsdom.
    const keypad = () => within(screen.getByRole("group", { name: "On-screen search keyboard" }));
    const searchField = within(search.closest("label")!);
    const menuPanel = within(search.closest(".hz-pos-menu-panel") as HTMLElement);
    expect(search).not.toHaveAttribute("readonly");
    // Closed until the search is used, so the dishes are at the top.
    expect(screen.queryByRole("group", { name: "On-screen search keyboard" })).toBeNull();
    fireEvent.focus(search);
    expect(screen.getByRole("group", { name: "On-screen search keyboard" })).toBeInTheDocument();
    fireEvent.click(keypad().getByRole("button", { name: "A" }));
    fireEvent.click(keypad().getByRole("button", { name: "2" }));
    expect(search).toHaveValue("A2");
    fireEvent.click(keypad().getByRole("button", { name: "Backspace" }));
    expect(search).toHaveValue("A");
    fireEvent.click(keypad().getByRole("button", { name: "Space" }));
    expect(search).toHaveValue("A ");
    fireEvent.click(keypad().getByRole("button", { name: "123" }));
    fireEvent.click(keypad().getByRole("button", { name: "!" }));
    expect(search).toHaveValue("A !");
    fireEvent.click(keypad().getByRole("button", { name: "ABC" }));
    fireEvent.click(searchField.getByRole("button", { name: "Clear search" }));
    expect(search).toHaveValue("");
    fireEvent.click(keypad().getByRole("button", { name: "A" }));

    fireEvent.click(keypad().getByRole("button", { name: "Hide keypad" }));
    expect(screen.queryByRole("group", { name: "On-screen search keyboard" })).not.toBeInTheDocument();
    fireEvent.focus(search);
    expect(screen.getByRole("group", { name: "On-screen search keyboard" })).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole("heading", { name: "Offline POS" }));
    expect(screen.queryByRole("group", { name: "On-screen search keyboard" })).not.toBeInTheDocument();
    expect(search).toHaveValue("A");
    fireEvent.focus(search);
    expect(screen.getByRole("group", { name: "On-screen search keyboard" })).toBeInTheDocument();
    fireEvent.click(searchField.getByRole("button", { name: "Clear search" }));
    expect(search).toHaveValue("");

    const searchBounds = { top: -60, bottom: -20, left: 0, right: 300, width: 300, height: 40, x: 0, y: -60, toJSON: () => ({}) };
    vi.spyOn(search, "getBoundingClientRect").mockReturnValue(searchBounds as DOMRect);
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(screen.queryByRole("group", { name: "On-screen search keyboard" })).not.toBeInTheDocument();
    vi.restoreAllMocks();

    fireEvent.focus(search);
    fireEvent.click(menuPanel.getByRole("button", { name: "Add Lime Soda, ₹30" }));
    expect(screen.queryByRole("group", { name: "On-screen search keyboard" })).not.toBeInTheDocument();
    const currentBill = screen.getByRole("complementary", { name: "Current counter bill" });
    expect(currentBill).toHaveTextContent("Lime Soda");
    fireEvent.click(within(currentBill).getByRole("button", { name: "Increase Lime Soda" }));
    expect(currentBill).toHaveTextContent("2");
    expect(currentBill).toHaveTextContent(/60/);

    expect(search).not.toHaveAttribute("readonly");
    fireEvent.change(search, { target: { value: "lime" } });
    expect(search).toHaveValue("lime");
    expect(menuPanel.getByRole("button", { name: "Add Lime Soda, ₹30" })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "tea" } });
    expect(menuPanel.queryByRole("button", { name: "Add Lime Soda, ₹30" })).not.toBeInTheDocument();
  });

  it("shows complete held-order cards without a nested scroller and resumes the saved bill", () => {
    localStorage.setItem("hungry:offline-pos:canteen-1", JSON.stringify({
      current: [],
      held: [{ id: "H-12345678", createdAt: "2026-11-09T10:00:00.000Z", paymentMethod: "upi", paymentStatus: "paid", lines: [{ id: "item-1", name: "Lime Soda", price: 30, image: null, category: "Drinks", stock: 0, qty: 2 }] }],
      completed: [], paymentMethod: "cash", paymentStatus: "unpaid",
    }));
    render(<Dashboard canteen={{ id: "canteen-1", code: "ABC1234", name: "Main Canteen", university_name: "Campus", visibility: "public", is_active: true, availability_mode: "schedule", timezone: "Asia/Kolkata", operating_hours: { mon: { open: "00:00", close: "24:00" }, tue: { open: "00:00", close: "24:00" }, wed: { open: "00:00", close: "24:00" }, thu: { open: "00:00", close: "24:00" }, fri: { open: "00:00", close: "24:00" }, sat: { open: "00:00", close: "24:00" }, sun: { open: "00:00", close: "24:00" } } }} ownerUserId="owner-1" language="en" onLanguageChange={() => undefined} onSignOut={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /^OFFLINE POS$/i }));

    const heldSection = screen.getByRole("region", { name: "Held orders" });
    expect(heldSection).toHaveTextContent("H-12345678");
    expect(heldSection).toHaveTextContent("Lime Soda");
    expect(heldSection).toHaveTextContent("2 ×");
    expect(heldSection).toHaveTextContent("9 Nov 2026");
    expect(heldSection).toHaveTextContent("₹60");
    expect(heldSection).toHaveTextContent("UPI");
    expect(heldSection).toHaveTextContent("PAID");
    expect(heldSection.querySelector(".overflow-y-auto")).toBeNull();
    fireEvent.click(within(heldSection).getByRole("button", { name: "RESUME" }));
    const currentBill = screen.getByRole("complementary", { name: "Current counter bill" });
    expect(currentBill).toHaveTextContent("Lime Soda");
    expect(currentBill).toHaveTextContent("₹30 × 2 = ₹60");
    expect(screen.getByText("No held bills on this device.")).toBeInTheDocument();
  });
});

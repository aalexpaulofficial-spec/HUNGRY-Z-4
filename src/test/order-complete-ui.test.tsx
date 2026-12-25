import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";

const mocks = vi.hoisted(() => ({
  orders: [] as Record<string, unknown>[],
  complete: vi.fn(async () => ({ alreadyDone: false, left: [] as string[] })),
  recover: vi.fn(async () => ({ result: "paid" })),
  saveMode: vi.fn(async ({ data }: { data: { mode: string } }) => data),
  recordPrint: vi.fn(async () => ({ ok: true, alreadyConfirmed: false, confirmedAt: "2026-12-25T10:20:00.000Z" })),
  saveVisibility: vi.fn(async ({ data }: { data: { visibility: string } }) => ({ id: "canteen-1", visibility: data.visibility })),
}));

vi.mock("@/integrations/supabase/client", () => {
  const builders = (table: string) => {
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = () => builder;
    builder.or = () => builder;
    builder.is = () => builder;
    builder.order = () => builder;
    builder.limit = () => builder;
    for (const step of ["neq", "gte", "lte", "in", "not", "range", "lt", "gt"]) builder[step] = () => builder;
    builder.then = (done: (value: unknown) => unknown) => Promise.resolve({ data: table === "orders" ? mocks.orders : [], error: null, count: 0 }).then(done);
    builder.maybeSingle = async () => ({ data: null, error: null });
    return builder;
  };
  const subscription = { on: () => subscription, subscribe: () => subscription };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: "owner-1" } }, error: null }) },
      from: (table: string) => builders(table),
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
  ownerRecordConfirmedBillPrint: mocks.recordPrint,
  saveCanteenAvailability: vi.fn(),
  submitSupportRequest: vi.fn(),
  requestCanteenLocationChange: vi.fn(),
  ownerUpdateOrderStatus: vi.fn(),
  ownerDelayOrder: vi.fn(),
  ownerMarkReady: vi.fn(),
  ownerUndoReady: vi.fn(),
  ownerCannotMakeOrder: vi.fn(),
  ownerCompleteOrder: mocks.complete,
  ownerConfirmCounterPayment: vi.fn(),
  ownerRecoverPayment: mocks.recover,
  saveCollectionMode: mocks.saveMode,
  confirmCounterRefund: vi.fn(),
  saveParcelCharge: vi.fn(),
  syncDueOrders: vi.fn(async () => ({ advanced: 0 })),
}));
vi.mock("@/lib/staff.functions", () => ({ createStaff: vi.fn(), updateStaff: vi.fn(), setStaffStatus: vi.fn(), resetStaffCode: vi.fn(), loginCanteenStaff: vi.fn(), changeStaffCode: vi.fn(), endStaffSession: vi.fn(), getStaffAccess: vi.fn(), staffCollectOrder: vi.fn(), staffMarkReady: vi.fn(), staffConfirmPayment: vi.fn(), setStaffPayments: vi.fn() }));
vi.mock("@/lib/maps.functions", () => ({ locateCanteenAddress: vi.fn() }));
vi.mock("@/lib/back-nav", () => ({ BackButton: () => null, useBackStep: () => undefined }));

import { Dashboard } from "@/routes/canteen";

const order = (extra: Record<string, unknown>) => ({ id: "order-1", order_number: "HG-TEST01", customer_name: "Asha", customer_role: "student", lines: [{ name: "Tea", qty: 1, price: 10 }], subtotal: 10, total: 10, discount: 0, pickup_code: "4821", counter: "Counter 1",
  status: "placed", created_at: new Date().toISOString(), order_type: "dine_in", payment_method: "razorpay", payment_status: "paid", bill_print_confirmed_at: null, completion_workflow: null, food_received_confirmed_at: null, prep_minutes: 10, preparing_started_at: new Date().toISOString(), prep_delay_minutes: 0, ...extra });
const show = () => { render(<Dashboard canteen={{ id: "canteen-1", code: "ABC1234", name: "Main Canteen", university_name: "Campus", visibility: "public", is_active: true, availability_mode: "schedule", timezone: "Asia/Kolkata", operating_hours: { mon: { open: "00:00", close: "24:00" }, tue: { open: "00:00", close: "24:00" }, wed: { open: "00:00", close: "24:00" }, thu: { open: "00:00", close: "24:00" }, fri: { open: "00:00", close: "24:00" }, sat: { open: "00:00", close: "24:00" }, sun: { open: "00:00", close: "24:00" } } }} ownerUserId="owner-1" language="en" onLanguageChange={() => undefined} onSignOut={() => undefined} />); fireEvent.click(screen.getAllByRole("button", { name: /^Online Orders/i })[0]!); };
const lane = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const print = vi.fn(() => { window.dispatchEvent(new Event("afterprint")); });

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  window.print = print;
  // jsdom loads no pictures: the receipt waits for its logo.
  for (const [key, value] of [["complete", true], ["naturalWidth", 100], ["naturalHeight", 100]] as const) Object.defineProperty(HTMLImageElement.prototype, key, { configurable: true, get: () => value });
});

describe("Ready, then Print Bill & Complete Order", { timeout: 30_000 }, () => {
  it("prints a bill early without completing anything, and then completes without printing it twice", async () => {
    mocks.orders = [order({})];
    show();
    lane(/^Paid Orders/);
    const card = within(await screen.findByRole("article", { name: "Order HG-TEST01" }));
    expect(card.getByRole("button", { name: "Ready" })).toBeInTheDocument();
    expect(card.queryByRole("button", { name: /Complete|Collected/ })).toBeNull();
    fireEvent.click(card.getByRole("button", { name: "Print Bill" }));
    expect(await card.findByRole("button", { name: "Reprint bill" })).toBeInTheDocument();
    expect(print).toHaveBeenCalledTimes(1);
    expect(mocks.recordPrint).toHaveBeenCalledTimes(1);
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(card.getByRole("button", { name: "Ready" })).toBeInTheDocument();
    cleanup();

    mocks.orders = [order({ status: "ready", ready_at: new Date().toISOString(), ready_by: "owner-1", bill_print_confirmed_at: new Date().toISOString() })];
    show();
    lane(/^Awaiting Collection/);
    fireEvent.click(within(await screen.findByRole("article", { name: "Order HG-TEST01" })).getByRole("button", { name: "Complete Order" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Check the pickup code" }));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "4821" } });
    fireEvent.click(dialog.getByRole("button", { name: "Complete Order" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.complete).toHaveBeenCalledTimes(1);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("hands over one counter's food first and completes the order, with its bill, only at the last one", async () => {
    const at = new Date().toISOString(), part = (counter: string, item: string) => ({ counter, items: [item], ready_at: at, collected_at: null });
    mocks.orders = [order({ status: "ready", ready_at: at, ready_by: "owner-1", collection_mode: "individual", lines: [{ id: "d", name: "Dosa", qty: 1, price: 10 }, { id: "t", name: "Tea", qty: 1, price: 10 }], counter_parts: [part("Counter 1", "d"), part("Drinks", "t")] })];
    show();
    lane(/^Awaiting Collection/);
    fireEvent.click(within(await screen.findByRole("article", { name: "Order HG-TEST01" })).getByRole("button", { name: /Complete Order/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Check the pickup code" }));
    fireEvent.click(dialog.getByRole("checkbox", { name: "Drinks" }));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "4821" } });
    mocks.complete.mockResolvedValueOnce({ alreadyDone: false, left: ["Drinks"] });
    fireEvent.click(dialog.getByRole("button", { name: "Hand over this food" }));
    expect(await screen.findByText("HG-TEST01: food handed over. Still to collect: Drinks")).toBeInTheDocument();
    expect(mocks.complete).toHaveBeenCalledWith({ data: { orderId: "order-1", pickupCode: "4821", counters: ["Counter 1"] } });
    expect(print).not.toHaveBeenCalled();
    expect(screen.getByRole("article", { name: "Order HG-TEST01" })).toBeInTheDocument();
  });

  it("saves a counter payment that was confirmed too late, and records the money when the food ran out", async () => {
    const now = new Date().toISOString();
    mocks.orders = [order({ status: "cancelled", cancel_reason: "payment_timeout", payment_method: "counter", payment_status: "unpaid", payment_due_at: now, updated_at: now })];
    const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
    mocks.recover.mockResolvedValueOnce({ result: "sold_out" }).mockResolvedValueOnce({ result: "refund" });
    show();
    lane(/^Cancelled Orders/);
    fireEvent.click(within(await screen.findByRole("article", { name: "Order HG-TEST01" })).getByRole("button", { name: "Payment received" }));
    expect(await screen.findByText("HG-TEST01: the payment is recorded. Give the money back after HUNGRY Z approves the refund.")).toBeInTheDocument();
    expect(mocks.recover.mock.calls).toEqual([[{ data: { orderId: "order-1", refund: false } }], [{ data: { orderId: "order-1", refund: true } }]]);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("lists an automatically cancelled order under Cancelled Orders with the reason, without Ready or a countdown", async () => {
    mocks.orders = [order({ status: "cancelled", cancel_reason: "ready_timeout", preparing_started_at: new Date(Date.now() - 21 * 60_000).toISOString() })];
    show();
    lane(/^Cancelled Orders/);
    const element = await screen.findByRole("article", { name: "Order HG-TEST01" }), card = within(element);
    expect(element).toHaveTextContent("Food readiness was not confirmed within the 10-minute deadline.");
    expect(card.queryByRole("timer")).toBeNull();
    for (const name of ["Ready", "Print Bill", /Complete Order/]) expect(card.queryByRole("button", { name })).toBeNull();
  });

  it("shows the owner the 10 extra minutes with Ready, and no way to add time", async () => {
    mocks.orders = [order({ preparing_started_at: new Date(Date.now() - 12 * 60_000).toISOString() })];
    show();
    lane(/^Paid Orders/);
    const element = await screen.findByRole("article", { name: "Order HG-TEST01" }), card = within(element);
    expect(card.getByRole("timer").textContent).toMatch(/^0(8:0[01]|7:5\d)$/);
    expect(element).toHaveTextContent("Tap Ready before the 10 minutes end, or the order is cancelled automatically.");
    expect(card.getByRole("button", { name: "Ready" })).toBeEnabled();
    fireEvent.click(card.getByRole("button", { name: "HG-TEST01" }));
    fireEvent.click(await screen.findByRole("button", { name: "More actions for HG-TEST01" }));
    expect(screen.queryByRole("menuitem", { name: /Running late/ })).toBeNull();
  });

  it("stops every countdown at Ready, checks the code, completes once, prints, and moves the order to Completed Orders", async () => {
    // Long after the food time, and long after Ready: still no countdown and no late note.
    const long = new Date(Date.now() - 40 * 60_000).toISOString();
    mocks.orders = [order({ status: "ready", ready_at: long, ready_by: "owner-1", preparing_started_at: long })];
    show();
    lane(/^Awaiting Collection/);
    const element = await screen.findByRole("article", { name: "Order HG-TEST01" }), card = within(element);
    expect(card.queryByRole("timer")).toBeNull();
    expect(element.querySelector(".co-late-note")).toBeNull();
    expect(card.queryByRole("button", { name: "Ready" })).toBeNull();
    expect(card.queryByRole("button", { name: /more minutes/ })).toBeNull();

    fireEvent.click(card.getByRole("button", { name: "Print Bill & Complete Order" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Check the pickup code" }));
    expect(dialog.getByRole("button", { name: "Print Bill & Complete Order" })).toBeDisabled();
    mocks.complete.mockRejectedValueOnce(new Error("That pickup code doesn't match this order. Ask the customer to show it again."));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "1111" } });
    fireEvent.click(dialog.getByRole("button", { name: "Print Bill & Complete Order" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("doesn't match");
    expect(print).not.toHaveBeenCalled();

    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "4821" } });
    const submit = dialog.getByRole("button", { name: "Print Bill & Complete Order" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(mocks.complete).toHaveBeenCalledTimes(2); // The wrong code and the right one. The double tap was not sent.
    expect(mocks.complete).toHaveBeenLastCalledWith({ data: { orderId: "order-1", pickupCode: "4821" } });
    await waitFor(() => expect(mocks.recordPrint).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("article", { name: "Order HG-TEST01" })).toBeNull();

    // Reprinting only prints.
    lane(/^Completed Orders/);
    expect(within(await screen.findByRole("article", { name: "Order HG-TEST01" })).queryByRole("button", { name: /Ready|Complete Order|minutes/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More actions for HG-TEST01" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reprint bill" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
    expect(mocks.complete).toHaveBeenCalledTimes(2);
    expect(mocks.recordPrint).toHaveBeenCalledTimes(1);
  });
});

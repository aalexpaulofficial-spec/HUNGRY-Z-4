import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  login: vi.fn(), change: vi.fn(), collect: vi.fn(), serve: vi.fn(), events: [] as unknown[], create: vi.fn(), update: vi.fn(), status: vi.fn(), reset: vi.fn(), setSession: vi.fn(),
  elsewhere: [] as { counter: string; count: number }[],
  tables: {} as Record<string, unknown[]>, handlers: [] as { table: string; run: (payload: unknown) => void }[],
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/staff.functions", () => ({
  loginCanteenStaff: m.login, changeStaffCode: m.change, staffCollectOrder: m.collect, staffCollectEventToken: m.serve, getStaffEvents: async () => m.events,
  getStaffOrders: async () => ({ orders: m.tables["orders"] ?? [], elsewhere: m.elsewhere }),
  createStaff: m.create, updateStaff: m.update, setStaffStatus: m.status, resetStaffCode: m.reset,
}));
vi.mock("@/lib/hungry.functions", () => new Proxy({ syncDueOrders: vi.fn(async () => ({})) } as Record<string, unknown>, {
  get: (target, key) => key === "then" ? undefined : target[key as string] ?? vi.fn(), has: () => true,
}));
vi.mock("@/lib/back-nav", () => ({ useBackStep: () => {} }));
vi.mock("@/components/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const query = (table: string) => {
    const q: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve({ data: m.tables[table] ?? [], error: null }).then(done) };
    for (const name of ["select", "eq", "order", "limit", "gte", "in"]) q[name] = () => q;
    return q;
  };
  const channel = { on: (_: string, options: { table: string }, run: (payload: unknown) => void) => { m.handlers.push({ table: options.table, run }); return channel; }, subscribe: () => channel };
  return { supabase: { auth: { setSession: m.setSession }, from: query, channel: () => channel, removeChannel: async () => {} } };
});
import { StaffCodeForm, StaffLoginForm } from "@/components/canteen/StaffAuth";
import { StaffDashboard } from "@/components/canteen/StaffDashboard";
import { StaffPanel, UnstaffedCounters } from "@/components/canteen/StaffPanel";
import { staffCodeProblem, type StaffAccess } from "@/lib/canteen-staff";

const staff: StaffAccess = { status: "ok", staffId: "s1", staffCode: "KP4RW7T", name: "Ravi", counter: "Counter 1", canteenId: "c1", canteenName: "South Canteen", universityName: "Uni" };
const order = { id: "11111111-1111-4111-8111-111111111111", order_number: "HG-AB5", customer_name: "Asha", lines: [{ name: "Dosa", qty: 2, price: 60 }], total: 120, pickup_code: "4821", counter: "Counter 1", status: "ready", created_at: new Date().toISOString(), order_type: "dine_in", payment_method: "razorpay", payment_status: "paid", preparing_started_at: null, prep_minutes: 10, prep_delay_minutes: null, bill_print_confirmed_at: null, completion_workflow: null, food_received_confirmed_at: null };
const access = vi.fn();
const board = () => render(<StaffDashboard staff={staff} language="en" onLanguageChange={() => {}} onSignOut={() => {}} onAccessChange={access} />);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  for (const f of [m.login, m.change, m.collect, m.serve, m.create, m.update, m.status, m.reset, m.setSession, access]) f.mockReset();
  m.setSession.mockResolvedValue({ error: null });
  m.tables = { orders: [order] };
  m.handlers = [];
  m.elsewhere = [];
  m.events = [];
  sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("staff login", () => {
  it("explains what to do with a forgotten code, at login and when changing it", () => {
    render(<StaffLoginForm onSignedIn={() => {}} />);
    expect(screen.getByText("Forgot your code?")).toBeInTheDocument();
    expect(screen.getByText(/^Ask your canteen owner to open Staff Management/)).toBeInTheDocument();
    cleanup();
    render(<StaffCodeForm staffCode="KP4RW7T" first={false} onDone={() => {}} onCancel={() => {}} />);
    expect(screen.getByText("Forgot your code?")).toBeInTheDocument();
  });

  it("signs in with a 7-character Staff ID and Password Code", async () => {
    const done = vi.fn();
    m.login.mockResolvedValue({ accessToken: "a", refreshToken: "r" });
    render(<StaffLoginForm onSignedIn={done} />);
    type(/^Staff ID/, "kp4rw7t");
    fireEvent.click(screen.getByRole("button", { name: "Log in as staff" }));
    type(/^Staff Password Code/, "testpw9");
    expect(m.login).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Log in as staff" }));
    await waitFor(() => expect(done).toHaveBeenCalledWith("TESTPW9"));
    expect(m.login).toHaveBeenCalledWith({ data: { staffCode: "KP4RW7T", code: "TESTPW9" } });
    expect(m.setSession).toHaveBeenCalledWith({ access_token: "a", refresh_token: "r" });
  });

  it("shows why the server refused and keeps the person logged out", async () => {
    const done = vi.fn();
    m.login.mockRejectedValue(new Error("This account is not active."));
    render(<StaffLoginForm onSignedIn={done} />);
    type(/^Staff ID/, "KP4RW7T");
    type(/^Staff Password Code/, "TESTPW9");
    fireEvent.click(screen.getByRole("button", { name: "Log in as staff" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not active");
    expect(done).not.toHaveBeenCalled();
    expect(m.setSession).not.toHaveBeenCalled();
  });

  it("asks for a good new code at first login", async () => {
    const done = vi.fn();
    m.change.mockResolvedValue({ ok: true });
    render(<StaffCodeForm current="TESTPW9" staffCode="KP4RW7T" first onDone={done} onCancel={() => {}} />);
    const save = (next: string, again = next) => { type("New Password Code", next); type("New Password Code again", again); fireEvent.click(screen.getByRole("button", { name: "Save new code" })); };
    save("AB12CDE", "AB12CDF");
    expect(screen.getByRole("alert")).toHaveTextContent("not the same");
    save("TESTPW9");
    expect(screen.getByRole("alert")).toHaveTextContent("different from the current one");
    expect(m.change).not.toHaveBeenCalled();
    save("AB12CDE");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(m.change).toHaveBeenCalledWith({ data: { current: "TESTPW9", next: "AB12CDE" } });
  });

  it("refuses weak codes", () => {
    for (const bad of ["", "ABC123", "ABCDEFG", "1234567", "AAAA111", "KP4RW7T"]) expect(staffCodeProblem(bad, "KP4RW7T")).toBeTruthy();
    expect(staffCodeProblem("AB12CDE", "KP4RW7T")).toBeNull();
  });
});

describe("staff dashboard", () => {
  it("shows the order and none of the owner's tools", async () => {
    board();
    fireEvent.click(await screen.findByRole("button", { name: /Awaiting Collection/ }));
    const card = await screen.findByRole("article", { name: "HG-AB5" });
    for (const text of ["Asha", "Dosa", "2×", "4821", "Paid online", "Counter 1"]) expect(card).toHaveTextContent(text);
    expect(document.body.textContent).not.toMatch(/print bill|offline pos|analytics|settlement|refund|staff management|settings|revenue/i);
  });

  it("counts only collected orders as completed, and hides cancelled and uncollected ones", async () => {
    m.tables = { orders: ["collected", "cancelled", "uncollected"].map((status, i) => ({ ...order, id: `o${i}`, order_number: `HG-${status}`, status })) };
    board();
    const lane = await screen.findByRole("button", { name: /Completed/ });
    await waitFor(() => expect(lane).toHaveTextContent("1"));
    fireEvent.click(lane);
    await waitFor(() => expect(screen.getAllByRole("article").map((card) => card.getAttribute("aria-label"))).toEqual(["HG-collected"]));
  });

  it("finds an order by Order ID or pickup code", async () => {
    m.tables = { orders: [order, { ...order, id: "o2", order_number: "HG-ZZ9", pickup_code: "7777" }] };
    board();
    await waitFor(() => expect(m.handlers.length).toBeGreaterThan(0));
    for (const [query, found] of [["zz9", "HG-ZZ9"], ["4821", "HG-AB5"]] as const) {
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
      await waitFor(() => expect(screen.getAllByRole("article").map((card) => card.getAttribute("aria-label"))).toEqual([found]));
    }
  });

  it("sends the typed code once, however often the button is tapped", async () => {
    let finish = (_: unknown) => {};
    m.collect.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    board();
    fireEvent.click(await screen.findByRole("button", { name: /Awaiting Collection/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark Collected" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Mark Collected" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Pickup code/), { target: { value: "4821" } });
    fireEvent.submit(dialog);
    fireEvent.submit(dialog);
    expect(m.collect).toHaveBeenCalledTimes(1);
    expect(m.collect).toHaveBeenCalledWith({ data: { orderId: order.id, pickupCode: "4821" } });
    finish({ ok: true });
    expect(await screen.findByText("Order collected")).toBeInTheDocument();
  });

  it("keeps the order open after a wrong code", async () => {
    m.collect.mockRejectedValue(new Error("That pickup code doesn't match this order."));
    board();
    fireEvent.click(await screen.findByRole("button", { name: /Awaiting Collection/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark Collected" }));
    fireEvent.change(screen.getByLabelText(/Pickup code/), { target: { value: "0000" } });
    fireEvent.submit(screen.getByRole("dialog"));
    expect(await screen.findByRole("alert")).toHaveTextContent("doesn't match");
    expect(screen.queryByText("Order collected")).not.toBeInTheDocument();
  });

  it("never shows a counter order before the owner confirmed its payment, then shows it at once", async () => {
    const waiting = { ...order, order_number: "HG-WAIT01", payment_method: "counter", payment_status: "unpaid", status: "pending_payment", order_type: "parcel" };
    m.tables = { orders: [waiting] };
    board();
    await waitFor(() => expect(m.handlers.some((h) => h.table === "orders")).toBe(true));
    const orders = m.handlers.find((h) => h.table === "orders")!;
    orders.run({ eventType: "INSERT", new: waiting });
    expect(screen.queryByText(/HG-WAIT01/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirm Payment|Print Bill|Cancel/ })).not.toBeInTheDocument();
    orders.run({ eventType: "UPDATE", new: { ...waiting, payment_status: "paid", status: "preparing", preparing_started_at: new Date().toISOString(), prep_minutes: 15 } });
    fireEvent.click(await screen.findByRole("button", { name: /Live Online Orders/ }));
    expect(await screen.findByText(/HG-WAIT01/)).toBeInTheDocument();
    expect(screen.getAllByText("Parcel").length).toBeGreaterThan(0);
  });

  it("keeps a paid order that arrives live while an older list is still loading", async () => {
    m.tables = { orders: [] };
    board();
    await waitFor(() => expect(m.handlers.some((h) => h.table === "orders")).toBe(true));
    m.tables = { orders: [{ ...order, counter: "counter1" }] };
    m.handlers.find((h) => h.table === "orders")!.run({ eventType: "UPDATE", new: { ...order, counter: "counter1" } });
    fireEvent.click(await screen.findByRole("button", { name: /Awaiting Collection/ }));
    expect(await screen.findByText("HG-AB5")).toBeInTheDocument();
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.getByText("HG-AB5")).toBeInTheDocument();
  });

  it("says which counter has paid orders waiting instead of only being empty", async () => {
    m.tables = { orders: [] };
    m.elsewhere = [{ counter: "Counter 3", count: 2 }];
    board();
    expect((await screen.findByText(/waiting at another counter/)).parentElement).toHaveTextContent("Counter 3 (2)");
  });

  it("checks access again at once when the owner deactivates the account", async () => {
    board();
    await waitFor(() => expect(m.handlers.some((h) => h.table === "canteen_staff")).toBe(true));
    m.handlers.find((h) => h.table === "canteen_staff")!.run({ new: { status: "inactive", counter: "Counter 1", full_name: "Ravi" } });
    expect(access).toHaveBeenCalled();
  });
});

describe("staff management for owners", () => {
  const member = { id: "s1", canteen_id: "c1", staff_code: "KP4RW7T", full_name: "Ravi", email: "ravi@example.com", counter: "Counter 1", status: "active", must_change_code: false, last_sign_in_at: null, created_at: new Date().toISOString() };
  beforeEach(() => { m.tables = { canteen_staff: [member] }; });
  const panel = () => render(<StaffPanel canteenId="c1" counters={["Counter 1", "Counter 2"]} search="" />);

  it("creates an account and shows the login once", async () => {
    m.create.mockResolvedValue({ staffCode: "NEW2ID7", code: "TESTPW9", emailSent: true });
    panel();
    await screen.findByRole("article", { name: "Ravi" });
    fireEvent.click(screen.getByRole("button", { name: "Add staff" }));
    type("Staff name", "Meera");
    type("Email address", "meera@example.com");
    type("Assigned counter", "Counter 2");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("TESTPW9")).toBeInTheDocument();
    expect(m.create).toHaveBeenCalledWith({ data: { name: "Meera", email: "meera@example.com", counter: "Counter 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(document.body.textContent).not.toContain("TESTPW9"));
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("TESTPW9");
  });

  it("warns on Online Orders when a paid order's counter has no staff", async () => {
    const manage = vi.fn();
    render(<UnstaffedCounters canteenId="c1" counters={["Counter 1", "Counter 3", "counter3"]} onManage={manage} />);
    expect((await screen.findByText(/No active staff here/)).parentElement).toHaveTextContent(/^Counter 3:/);
    fireEvent.click(screen.getByRole("button", { name: "Staff Management" }));
    expect(manage).toHaveBeenCalled();
  });

  it("tells the owner which counter has no staff, and moves a worker there", async () => {
    m.update.mockResolvedValue({ ok: true });
    panel();
    const warning = await screen.findByText(/No active staff here/);
    expect(warning.parentElement).toHaveTextContent("Counter 2");
    expect(warning.parentElement).not.toHaveTextContent("Counter 1");
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    type("Assigned counter", "Counter 2");
    m.tables = { canteen_staff: [{ ...member, counter: "Counter 2" }] };
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(m.update).toHaveBeenCalledWith({ data: { id: "s1", name: "Ravi", email: "ravi@example.com", counter: "Counter 2" } }));
    await waitFor(() => expect(screen.getByText(/No active staff here/).parentElement).toHaveTextContent("Counter 1"));
  });

  it("deactivates, revokes and resets only after a confirmation", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    m.status.mockResolvedValue({ ok: true });
    m.reset.mockResolvedValue({ staffCode: "KP4RW7T", code: "TESTPW8", emailSent: false });
    panel();
    const press = async (name: string) => { const button = await screen.findByRole("button", { name }); await waitFor(() => expect(button).toBeEnabled()); fireEvent.click(button); };
    await press("Deactivate"); await press("Revoke access"); await press("Reset code");
    expect(ask).toHaveBeenCalledTimes(3);
    expect(m.status).not.toHaveBeenCalled();
    expect(m.reset).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    await press("Deactivate");
    await waitFor(() => expect(m.status).toHaveBeenLastCalledWith({ data: { id: "s1", status: "inactive" } }));
    await press("Revoke access");
    await waitFor(() => expect(m.status).toHaveBeenLastCalledWith({ data: { id: "s1", status: "revoked" } }));
    await press("Reset code");
    expect(await screen.findByText("TESTPW8")).toBeInTheDocument();
  });
});

describe("event tokens for staff", () => {
  const event = { id: "22222222-2222-4222-8222-222222222222", name: "Science Day", event_date: "2099-01-10", event_time: "16:30:00", venue: "Main Hall", dishes: ["Dosa"], given: 12, served: 3 };
  const openEvents = async () => { board(); fireEvent.click(await screen.findByRole("button", { name: /Events$/ })); };

  it("serves a token once by its number, and shows the answer", async () => {
    m.events = [event];
    await openEvents();
    const card = await screen.findByRole("article", { name: "Science Day" });
    expect(card).toHaveTextContent("Main Hall");
    expect(card).toHaveTextContent("3 / 12");
    expect(card).not.toHaveTextContent(/₹|code|budget/i);
    m.serve.mockResolvedValueOnce({ tokenNumber: "0007" });
    type("Token number", "7");
    fireEvent.click(within(card).getByRole("button", { name: "Mark Collected" }));
    fireEvent.submit(card.querySelector("form")!);
    expect(await within(card).findByRole("status")).toHaveTextContent("Token 0007 is served.");
    expect(m.serve).toHaveBeenCalledTimes(1);
    expect(m.serve).toHaveBeenCalledWith({ data: { eventId: event.id, tokenNumber: "7" } });
    m.serve.mockRejectedValueOnce(new Error("Already served. Do not serve it again."));
    type("Token number", "0007");
    fireEvent.click(within(card).getByRole("button", { name: "Mark Collected" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent("Already served");
  });

  it("says so when no event is open", async () => {
    await openEvents();
    expect(await screen.findByText("No events are open now.")).toBeInTheDocument();
  });
});

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  events: [] as Record<string, unknown>[], tokens: [] as Record<string, unknown>[], places: [] as Record<string, unknown>[], changed: [] as Array<() => unknown>,
  upload: vi.fn(async (..._args: unknown[]) => ({ data: { path: "" }, error: null as Error | null })), signed: vi.fn(async () => ({ data: [] as { path: string; signedUrl: string }[], error: null })), remove: vi.fn(async () => ({ data: [], error: null })),
}));
vi.mock("@tanstack/react-start", async (original) => ({ ...(await original<object>()), useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hungry.functions", () => Object.fromEntries([
  "cancelFacultyEventToken", "collectFacultyEventToken", "completeFacultyEvent", "createCanteenEvent", "createFacultyEvent", "deleteFacultyEvent", "distributeFacultyEventTokens", "listMyFacultyEventTokens",
  "publishFacultyEvent", "requestFacultyEventCapacity", "resolveAdditionalFacultyEventTokens", "resolveFacultyEventCapacity", "reviewFacultyEventQuotation", "reviewFacultyEventRequest", "submitFacultyEventQuotation",
  "updateFacultyEvent", "updateFacultyEventLogo", "listPublishedFacultyEvents", "openFacultyEvent", "askFacultyApproval", "getFacultyApproval",
].map((name) => [name, vi.fn(async () => name === "getFacultyApproval" ? "approved" : ({}))])));
vi.mock("@/components/foodexa/PublishedEventsTab", () => ({ PublishedEventsTab: () => <p>Published list</p> }));
vi.mock("@/lib/use-faculty-events", () => ({ useFacultyEvents: () => ({ revision: 0 }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const rows: Record<string, unknown[]> = { faculty_events: db.events, faculty_event_capacity_requests: db.places, menu_items: [{ id: "d", name: "Dosa", price: 40, image: null, category: "Breakfast" }, { id: "t", name: "Tea", price: 10, image: null, category: "Drinks" }] };
    let data = rows[table] ?? [];
    const query: Record<string, unknown> = {};
    for (const name of ["select", "eq", "is", "order", "limit"]) query[name] = () => query;
    // The database never gives more than 1,000 rows at a time.
    query.range = (from: number, to: number) => { data = db.tokens.slice(from, Math.min(to + 1, from + 1000)); return query; };
    query.then = (yes: (value: unknown) => unknown, no: (reason: unknown) => unknown) => Promise.resolve({ data, error: null }).then(yes, no);
    return query;
  },
  channel: () => ({ on(_a: unknown, _b: unknown, callback: () => unknown) { db.changed.push(callback); return this; }, subscribe() { return this; } }),
  storage: { from: () => ({ upload: db.upload, createSignedUrls: db.signed, remove: db.remove }) }, removeChannel: vi.fn(),
} }));

import { EventsPromo } from "@/components/events/EventsPromo";
import { FacultyEvents, ParticipantEvents } from "@/components/events/FacultyEvents";
import { OwnerEvents } from "@/components/events/OwnerEvents";
import * as server from "@/lib/hungry.functions";

const event = (more: Record<string, unknown> = {}) => ({
  id: "e1", faculty_user_id: "f1", organizer: "faculty", canteen_id: "c1", name: "Science Day", event_code: null, serial_number: 1, category: "seminar", description: "", event_date: "2099-01-10", event_time: "16:30:00", venue: "Main Hall",
  food_requirements: { Dosa: 10 }, custom_food_request: "", food_request_message: "", faculty_budget: null, faculty_note: "", canteen_note: "", initial_capacity: 10, approved_capacity: 10, estimated_budget: 0,
  food_confirmation: {}, served_food_quantities: {}, served_food_updated_at: null, event_logo_path: null, status: "requested", completed_at: null, created_at: "", updated_at: "", ...more,
});
const quoted = { food_confirmation: { quantities: { Dosa: 10 }, prices: { Dosa: 35 } } };
const token = (number: string, status = "issued") => ({ id: `t-${number}`, event_id: "e1", status, token_number: number, distributed: true, collected_at: status === "collected" ? "2099-01-10T05:00:00Z" : null });
const faculty = (focusEventId?: string) => render(<FacultyEvents canteenId="c1" canteenName="FLAMES" userId="f1" {...(focusEventId ? { focusEventId } : {})} />);
const owner = (focus: { id: string } | null = { id: "e1" }) => render(<OwnerEvents canteenId="c1" canteenName="FLAMES" userId="o1" focus={focus} />);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saved = <T,>(fn: T, value: unknown) => vi.mocked(fn as () => Promise<unknown>).mockResolvedValue(value);

beforeEach(() => { URL.createObjectURL = vi.fn(() => "blob:picture"); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); sessionStorage.clear(); Object.assign(db, { events: [], tokens: [], places: [], changed: [] }); });

function aboutStep() {
  fireEvent.click(screen.getByRole("radio", { name: "Seminars & Conferences" }));
  type("Event name", "Science Day"); type("Date", "2099-01-10"); type("Start time", "16:30"); type("Venue", "Main Hall"); type("Expected participants", "20");
}

describe("faculty side", () => {
  it("welcomes with eight categories and four sections", async () => {
    faculty();
    expect(screen.getByRole("heading", { name: "Great Events. Effortless Food Management." })).toBeInTheDocument();
    expect(within(screen.getByRole("navigation")).getAllByRole("button").map((button) => button.textContent)).toEqual(["Create Event", "My Events", "Published Events", "My Tokens"]);
    press(/^College Festivals/);
    expect(screen.getByRole("button", { name: "Change the kind of event" })).toHaveTextContent("College Festivals");
  });

  it("asks HUNGRY Z for approval once before the first event", async () => {
    vi.mocked(server.getFacultyApproval).mockResolvedValueOnce("none" as never);
    vi.mocked(server.askFacultyApproval).mockResolvedValueOnce("waiting" as never);
    vi.mocked(server.getFacultyApproval).mockResolvedValueOnce("waiting" as never);
    faculty();
    fireEvent.click(await screen.findByRole("button", { name: "Ask for approval" }));
    expect(await screen.findByRole("heading", { name: "We are checking your account" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create an Event" })).not.toBeInTheDocument();
  });

  it("sends a request in three steps, keeps it on Back, and stops at what is missing", async () => {
    saved(server.createFacultyEvent, { id: "e1" });
    faculty();
    press("Create an Event");
    press(/Continue/);
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(6);
    aboutStep(); press(/Continue/);
    press(/Continue/);
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one dish");
    await waitFor(() => screen.getByRole("button", { name: "Add Dosa" }));
    press("Add Dosa");
    expect(screen.getByLabelText("Dosa quantity")).toHaveValue("20");
    fireEvent.click(screen.getAllByRole("button", { name: "Back" })[1]!);
    expect(screen.getByLabelText("Event name")).toHaveValue("Science Day");
    press(/Continue/); press(/Continue/);
    expect(server.createFacultyEvent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Send to Canteen/ })); fireEvent.click(screen.getByRole("button", { name: /Sending/ }));
    expect(await screen.findByRole("heading", { name: "Sent to FLAMES" })).toBeInTheDocument();
    expect(server.createFacultyEvent).toHaveBeenCalledOnce();
    expect(server.createFacultyEvent).toHaveBeenCalledWith({ data: expect.objectContaining({ category: "seminar", name: "Science Day", eventDate: "2099-01-10", eventTime: "16:30", initialCapacity: 20, foodRequirements: { Dosa: 20 }, facultyBudget: null }) });
  });

  it("keeps the event when only its picture could not be saved, and says so", async () => {
    saved(server.createFacultyEvent, { id: "e1" });
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("broken"); }));
    faculty();
    press("Create an Event"); aboutStep();
    fireEvent.change(screen.getByLabelText("Event picture"), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    press(/Continue/); await waitFor(() => screen.getByRole("button", { name: "Add Tea" })); press("Add Tea"); press(/Continue/); press(/Send to Canteen/);
    expect(await screen.findByText("The picture could not be saved. You can add it again from My Events.")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("refuses a file that is not a picture or is too large", () => {
    faculty();
    press("Create an Event");
    const input = screen.getByLabelText("Event picture");
    fireEvent.change(input, { target: { files: [new File(["x"], "a.pdf", { type: "application/pdf" })] } });
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a JPG, PNG, WebP or AVIF picture.");
    const big = new File(["x"], "a.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 9 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(screen.getByRole("alert")).toHaveTextContent("8 MB or smaller");
  });

  it("confirms a quotation, or asks for changes with a message", async () => {
    db.events = [event({ status: "quotation_received", faculty_budget: 300, ...quoted })];
    faculty("e1");
    expect(await screen.findByRole("heading", { name: "Quotation from FLAMES" })).toBeInTheDocument();
    expect(screen.getByText(/₹50 over/)).toBeInTheDocument();
    press("Request Changes");
    expect(screen.getByRole("button", { name: "Send Message" })).toBeDisabled();
    type("What should change?", "Less oil"); press("Send Message");
    await waitFor(() => expect(server.reviewFacultyEventQuotation).toHaveBeenLastCalledWith({ data: { eventId: "e1", approve: false, note: "Less oil" } }));
    await waitFor(() => screen.getByRole("button", { name: "Confirm Event" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm Event" })).toBeEnabled());
    press("Confirm Event");
    await waitFor(() => expect(server.reviewFacultyEventQuotation).toHaveBeenLastCalledWith({ data: { eventId: "e1", approve: true, note: "" } }));
  });

  it("creates tokens only up to the places that are left, and cancels one after asking", async () => {
    db.events = [event({ status: "published", event_code: "1234567", ...quoted })];
    db.tokens = [token("0001"), token("0002", "collected"), token("0003", "cancelled")];
    saved(server.distributeFacultyEventTokens, { made: 3 });
    faculty("e1");
    expect(await screen.findByText("1234567")).toBeInTheDocument();
    type("How many tokens", "9");
    expect(screen.getByRole("button", { name: "Create Tokens" })).toBeDisabled();
    type("How many tokens", "3"); press("Create Tokens");
    await waitFor(() => expect(server.distributeFacultyEventTokens).toHaveBeenCalledWith({ data: { eventId: "e1", count: 3 } }));
    expect(screen.queryByRole("button", { name: "Cancel token 0002" })).not.toBeInTheDocument();
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel token 0001" })).toBeEnabled());
    press("Cancel token 0001");
    expect(server.cancelFacultyEventToken).not.toHaveBeenCalled();
    press("Cancel token 0001");
    await waitFor(() => expect(server.cancelFacultyEventToken).toHaveBeenCalledWith({ data: { tokenId: "t-0001" } }));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("edits a request, and offers no edit once it is quoted", async () => {
    db.events = [event()];
    const { unmount } = faculty("e1");
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    type("Venue", "New Hall"); press(/Continue/); press(/Continue/); press("Save Changes");
    await waitFor(() => expect(server.updateFacultyEvent).toHaveBeenCalledWith({ data: expect.objectContaining({ eventId: "e1", venue: "New Hall", eventTime: "16:30", capacity: 10 }) }));
    expect(server.updateFacultyEventLogo).not.toHaveBeenCalled();
    unmount();
    db.events = [event({ status: "quotation_received", ...quoted })];
    faculty("e1");
    await screen.findByRole("heading", { name: "Quotation from FLAMES" });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("follows the event live", async () => {
    db.events = [event()];
    faculty("e1");
    expect(await screen.findByText("Waiting for quotation")).toBeInTheDocument();
    db.events = [event({ status: "quotation_received", ...quoted })];
    act(() => { db.changed.forEach((changed) => changed()); });
    expect(await screen.findByRole("button", { name: "Confirm Event" })).toBeInTheDocument();
  });
});

describe("canteen side", () => {
  it("sorts events into four sections with the right button", async () => {
    db.events = [event(), event({ id: "e2", name: "Two", status: "quotation_received", ...quoted }), event({ id: "e3", name: "Three", status: "published", ...quoted }), event({ id: "e4", name: "Four", status: "rejected" })];
    owner(null);
    expect(await screen.findByRole("button", { name: /Prepare Quotation/ })).toBeInTheDocument();
    const tabs = within(screen.getByRole("navigation", { name: "Event sections" })).getAllByRole("button");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["New Requests1", "Awaiting Faculty Confirmation1", "Upcoming Events1", "Completed Events1"]);
    fireEvent.click(tabs[1]!);
    expect(screen.getByRole("button", { name: /View Quotation/ })).toBeInTheDocument();
  });

  it("sends one quotation with the canteen's prices, without a separate acceptance", async () => {
    db.events = [event()];
    owner();
    expect(await screen.findByLabelText("Price of one Dosa")).toHaveValue("40");
    type("Price of one Dosa", ""); press("Send Quotation");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a price for every dish.");
    type("Price of one Dosa", "35");
    type("Name of another dish", "Sweet"); press("Add"); type("Price of one Sweet", "15");
    type(/Note for faculty/, "Ready by 4"); press("Send Quotation");
    await waitFor(() => expect(server.submitFacultyEventQuotation).toHaveBeenCalledWith({ data: { eventId: "e1", quantities: { Dosa: 10, Sweet: 10 }, prices: { Dosa: 35, Sweet: 15 }, note: "Ready by 4" } }));
    expect(server.reviewFacultyEventRequest).not.toHaveBeenCalled();
  });

  it("keeps what was typed when the list refreshes, and warns when faculty changed the request", async () => {
    db.events = [event()];
    owner();
    await screen.findByLabelText("Price of one Dosa"); type("Price of one Dosa", "33");
    db.events = [event({ initial_capacity: 30 })];
    act(() => { db.changed.forEach((changed) => changed()); });
    expect(await screen.findByText(/Faculty just changed this request/)).toBeInTheDocument();
    expect(screen.getByLabelText("Price of one Dosa")).toHaveValue("33");
  });

  it("revises the last quotation and shows what faculty asked for", async () => {
    db.events = [event({ status: "changes_requested", faculty_note: "Less oil", ...quoted })];
    owner();
    expect(await screen.findByText("Less oil")).toBeInTheDocument();
    expect(screen.getByLabelText("Price of one Dosa")).toHaveValue("35");
  });

  it("declines with a reason", async () => {
    db.events = [event()];
    owner();
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    type("Why can you not take this event?", "Closed"); press("Decline Request");
    await waitFor(() => expect(server.reviewFacultyEventRequest).toHaveBeenCalledWith({ data: { eventId: "e1", accept: false, note: "Closed" } }));
  });

  it("serves a token once, and refuses used, cancelled and unknown ones", async () => {
    db.events = [event({ status: "published", ...quoted })];
    db.tokens = [token("0001"), token("0002", "collected"), token("0003", "cancelled")];
    owner();
    await screen.findByLabelText("Token number");
    type("Token number", "0002"); expect(screen.getByRole("alert")).toHaveTextContent("Already served");
    type("Token number", "0003"); expect(screen.getByRole("alert")).toHaveTextContent("cancelled");
    type("Token number", "9999"); expect(screen.getByRole("alert")).toHaveTextContent("No token of this event");
    type("Token number", "0001");
    const serve = screen.getByRole("button", { name: "Mark as Served" });
    // The event is on another day, so it asks first.
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    fireEvent.click(serve);
    expect(server.collectFacultyEventToken).not.toHaveBeenCalled();
    fireEvent.click(serve); fireEvent.click(serve);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("Token 0001 is served.")).toBeInTheDocument();
    expect(server.collectFacultyEventToken).toHaveBeenCalledOnce();
  });

  it("counts every token of a large event and finds the last one", async () => {
    db.events = [event({ status: "published", approved_capacity: 1500, ...quoted })];
    db.tokens = Array.from({ length: 1203 }, (_, index) => token(String(index + 1).padStart(4, "0")));
    owner();
    expect(await screen.findByText("0 of 1203 tokens served")).toBeInTheDocument();
    type("Token number", "1203"); expect(screen.getByText("Valid. Ready to serve.")).toBeInTheDocument();
  });

  it("answers a request for more places with the new food", async () => {
    db.events = [event({ status: "published", ...quoted })];
    db.places = [{ id: "p1", event_id: "e1", additional_tokens: 5, proposed_capacity: 15, revised_food_quantities: {}, status: "pending", canteen_note: "", created_at: "" }];
    const { unmount } = owner();
    fireEvent.click(await screen.findByRole("button", { name: "Add 5 to every dish" })); press("Add Places");
    await waitFor(() => expect(server.resolveFacultyEventCapacity).toHaveBeenCalledWith({ data: { requestId: "p1", approve: true, confirmedFoodQuantities: { Dosa: 15 }, confirmedFoodPrices: { Dosa: 35 } } }));
    unmount(); owner();
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(() => expect(server.resolveFacultyEventCapacity).toHaveBeenLastCalledWith({ data: { requestId: "p1", approve: false, confirmedFoodQuantities: {}, confirmedFoodPrices: {} } }));
  });

  it("completes with what was really served, only after asking", async () => {
    db.events = [event({ status: "published", ...quoted })];
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    owner();
    fireEvent.click(await screen.findByRole("button", { name: "Complete Event" }));
    type("Dosa quantity", "8"); expect(screen.getByText("₹280")).toBeInTheDocument();
    press("Complete Event"); expect(server.completeFacultyEvent).not.toHaveBeenCalled();
    press("Complete Event");
    await waitFor(() => expect(server.completeFacultyEvent).toHaveBeenCalledWith({ data: { eventId: "e1", quantities: { Dosa: 8 } } }));
  });

  it("still finishes events approved before the update", async () => {
    db.events = [event({ status: "approved", ...quoted })];
    owner();
    await screen.findByRole("heading", { name: "Faculty approved your quotation" }); press("Confirm Event");
    await waitFor(() => expect(server.publishFacultyEvent).toHaveBeenCalledWith({ data: { eventId: "e1", confirmedFoodQuantities: { Dosa: 10 }, confirmedFoodPrices: { Dosa: 35 }, note: "" } }));
  });

  it("shows the picture the faculty chose, never another one", async () => {
    const path = "f1/e1/550e8400-e29b-41d4-a716-446655440000.png";
    db.events = [event({ event_logo_path: path })];
    db.signed.mockResolvedValue({ data: [{ path, signedUrl: "https://storage.example/signed" }], error: null });
    owner();
    expect(await screen.findByAltText("Science Day event image")).toHaveAttribute("src", "https://storage.example/signed");
  });
});

describe("students and guests", () => {
  it("see published events and their own tokens, and nothing to create or manage", async () => {
    render(<ParticipantEvents canteenId="c1" canteenName="FLAMES" />);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Published Events", "My Tokens"]);
    expect(screen.getByText("Published list")).toBeInTheDocument();
    saved(server.listMyFacultyEventTokens, []);
    press("My Tokens");
    await waitFor(() => expect(server.listMyFacultyEventTokens).toHaveBeenCalled());
    expect(screen.queryByText("Published list")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Create Event|My Events|quotation/i);
  });
});

describe("the promotion on the home page", () => {
  const cards = ["a", "b", "c", "d"].map((id) => ({ id, serial_number: 1, name: `Event ${id}`, description: "", event_date: "2099-01-10", venue: "Hall", event_logo_url: null, category: "seminar" })) as unknown as Parameters<typeof EventsPromo>[0]["events"];

  it("offers creating an event to faculty only", () => {
    const open = vi.fn();
    const view = render(<EventsPromo events={[]} canCreate onOpen={open} />);
    expect(screen.getByText("NEW")).toBeInTheDocument();
    press("Create Event");
    expect(open).toHaveBeenLastCalledWith();
    view.rerender(<EventsPromo events={[]} canCreate={false} onOpen={open} />);
    expect(screen.getByText("NEW")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create Event" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explore Events" })).toBeInTheDocument();
  });

  it("opens the chosen event, and shows three at most", () => {
    const open = vi.fn();
    render(<EventsPromo events={cards} canCreate={false} onOpen={open} />);
    expect(screen.getByText("4 events are open now")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    press(/Event b/);
    expect(open).toHaveBeenLastCalledWith("b");
  });
});

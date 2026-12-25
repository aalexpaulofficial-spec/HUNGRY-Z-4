import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ list: vi.fn(), faculty: vi.fn(async () => [] as unknown[]), decide: vi.fn(async () => ({ ok: true })), served: [] as unknown[] }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/hungry.functions", () => ({ listAdminEvents: m.list, listFacultyApprovals: m.faculty, decideFacultyApproval: m.decide }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve({ data: m.served, error: null }).then(done) };
  for (const name of ["select", "eq", "order", "limit"]) q[name] = () => q;
  return { supabase: { from: () => q } };
});
import { EventsPanel } from "@/components/admin/EventsPanel";

const event = (more: object) => ({ id: "a", name: "Science Day", organizer: "faculty", organizer_name: "Meera", status: "published", archived: false, event_date: "2099-01-10", event_time: "16:30:00", venue: "Hall", canteen_name: "Main", university_name: "Uni", places: 20, given: 12, served: 5, served_by_staff: 4, created_at: "2098-12-01T10:00:00Z", completed_at: null, ...more });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("shows admins what is open, how many tokens were served and by whom", async () => {
  m.list.mockResolvedValue([event({}), event({ id: "b", name: "Quiz", status: "requested", given: 0, served: 0, served_by_staff: 0 }), event({ id: "c", name: "Old Fest", archived: true })]);
  m.served = [{ token_id: "t", token_number: "0007", staff_name: "Ravi", counter: "Counter 1", collected_at: "2099-01-10T11:00:00Z" }];
  render(<EventsPanel version={0} />);
  const card = await screen.findByRole("article", { name: "Science Day" });
  expect(card).toHaveTextContent("Meera");
  expect(card).toHaveTextContent("5 (4 by staff)");
  expect(screen.getByRole("list", { name: "Events now" })).toHaveTextContent("1Open now1In discussion12Tokens given5Tokens served");
  expect(screen.getByRole("article", { name: "Old Fest" })).toHaveTextContent("Cancelled");
  const details = card.querySelector("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  expect(await screen.findByText("Token 0007 · Ravi · Counter 1")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "In discussion" }));
  expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["Quiz"]);
});

it("lets an admin approve or reject a faculty member who is waiting", async () => {
  m.list.mockResolvedValue([]);
  const who = { user_id: "u", full_name: "Prof Rao", email: "rao@x.com", registration_number: "F1", canteen_name: "Main", university_name: "Uni", status: "waiting", requested_at: "2099-01-10T11:00:00Z", decided_at: null };
  m.faculty.mockResolvedValueOnce([who]).mockResolvedValueOnce([{ ...who, status: "approved" }]);
  render(<EventsPanel version={0} />);
  expect(await screen.findByRole("heading", { name: "Faculty members waiting for approval" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByText("Faculty members (1)")).toBeInTheDocument();
  expect(m.decide).toHaveBeenCalledWith({ data: { userId: "u", approve: true } });
  fireEvent.click(screen.getByRole("button", { name: "Reject", hidden: true }));
  expect(m.decide).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alertdialog")).toHaveTextContent("Reject Prof Rao?");
});

it("says when the events could not be loaded", async () => {
  m.list.mockRejectedValue(new Error("no"));
  render(<EventsPanel version={0} />);
  expect(await screen.findByText("Events could not be loaded")).toBeInTheDocument();
});

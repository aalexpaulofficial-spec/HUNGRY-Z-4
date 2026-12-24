/** The rules of Faculty Events that both dashboards share: categories, the four stages, and what comes next. */

export const EVENT_CATEGORIES = [
  { id: "seminar", label: "Seminars & Conferences", hint: "Talks, panels and guest lectures" },
  { id: "workshop", label: "Workshops & Training", hint: "Hands-on sessions and courses" },
  { id: "meeting", label: "Faculty Meetings", hint: "Staff, board and review meetings" },
  { id: "cultural", label: "Cultural Programmes", hint: "Music, dance, drama and art" },
  { id: "festival", label: "College Festivals", hint: "Big days for the whole campus" },
  { id: "department", label: "Department Events", hint: "Exhibitions, visits and open days" },
  { id: "celebration", label: "Celebrations & Special Occasions", hint: "Farewells, birthdays and awards" },
  { id: "other", label: "Other Events", hint: "Anything else you are planning" },
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number]["id"];
export const EVENT_CATEGORY_IDS = EVENT_CATEGORIES.map(({ id }) => id) as [EventCategory, ...EventCategory[]];
export const eventCategory = (id: string | null | undefined) => EVENT_CATEGORIES.find((category) => category.id === id) ?? EVENT_CATEGORIES[EVENT_CATEGORIES.length - 1]!;

/** The progress tracker. "accepted" and "approved" only exist on events from the earlier version. */
export const EVENT_STAGES = ["Requested", "Quotation Received", "Confirmed", "Completed"] as const;
export function eventStage(status: string): 0 | 1 | 2 | 3 | null {
  if (["requested", "accepted", "changes_requested"].includes(status)) return 0;
  if (status === "quotation_received") return 1;
  if (["approved", "published"].includes(status)) return 2;
  return status === "closed" ? 3 : null;
}

export type EventTone = "wait" | "act" | "ok" | "done" | "no";
/** The same status reads differently to the two sides: whoever has to act next is told so. */
export function eventStatus(status: string, side: "faculty" | "canteen"): { label: string; tone: EventTone } {
  const faculty = side === "faculty";
  switch (status) {
    case "requested": case "accepted": return faculty ? { label: "Waiting for quotation", tone: "wait" } : { label: "New request", tone: "act" };
    case "changes_requested": return faculty ? { label: "Changes requested", tone: "wait" } : { label: "Changes requested", tone: "act" };
    case "quotation_received": return faculty ? { label: "Quotation ready", tone: "act" } : { label: "Waiting for faculty", tone: "wait" };
    case "approved": return { label: "Approved", tone: "ok" };
    case "published": return { label: "Confirmed", tone: "ok" };
    case "closed": return { label: "Completed", tone: "done" };
    case "rejected": return { label: "Declined", tone: "no" };
    default: return { label: "Cancelled", tone: "no" };
  }
}

export const OWNER_SECTIONS = [
  { id: "new", label: "New Requests", empty: "No new requests", hint: "When a faculty member asks for event food, the request appears here." },
  { id: "awaiting", label: "Awaiting Faculty Confirmation", empty: "Nothing is waiting for faculty", hint: "Quotations you have sent stay here until faculty confirm them." },
  { id: "upcoming", label: "Upcoming Events", empty: "No upcoming events", hint: "Confirmed events appear here with their tokens." },
  { id: "completed", label: "Completed Events", empty: "No completed events yet", hint: "Finished and declined events are kept here with their final expenditure." },
] as const;
export type OwnerSection = (typeof OWNER_SECTIONS)[number]["id"];
export function ownerSection(status: string): OwnerSection {
  if (["requested", "accepted", "changes_requested"].includes(status)) return "new";
  if (status === "quotation_received") return "awaiting";
  return ["approved", "published"].includes(status) ? "upcoming" : "completed";
}

type ActionEvent = { status: string; event_date: string | null };
/** The one button that matters most on a card. Opening the event is always possible. */
export function facultyAction({ status }: ActionEvent): string {
  if (status === "quotation_received") return "Review Quotation";
  if (status === "published") return "Manage Tokens";
  if (status === "closed") return "View Summary";
  return ["requested", "accepted", "changes_requested"].includes(status) ? "View Request" : "View Details";
}
export function ownerAction({ status, event_date }: ActionEvent, today: string): string {
  if (["requested", "accepted"].includes(status)) return "Prepare Quotation";
  if (status === "changes_requested") return "Revise Quotation";
  if (status === "quotation_received") return "View Quotation";
  if (status === "approved") return "Confirm Event";
  if (status === "published") return event_date && event_date < today ? "Complete Event" : event_date === today ? "Verify Tokens" : "View Event";
  return "View Summary";
}

export type FoodAmounts = Record<string, number>;
export const foodTotal = (quantities: FoodAmounts, prices: FoodAmounts) => Object.entries(quantities).reduce((sum, [food, quantity]) => sum + quantity * (prices[food] ?? 0), 0);

export const formatINR = (amount: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
/** "16:30:00" as people read it: 4:30 PM. */
export function formatEventTime(time: string | null | undefined): string {
  const [hour, minute] = (time ?? "").split(":").map(Number);
  if (hour === undefined || minute === undefined || Number.isNaN(hour) || Number.isNaN(minute)) return "";
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
export const todayInIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export type EventDraft = {
  category: EventCategory | ""; name: string; description: string; date: string; time: string; venue: string; people: string;
  food: FoodAmounts; custom: string; request: string; budget: string;
};
export const emptyDraft: EventDraft = { category: "", name: "", description: "", date: "", time: "", venue: "", people: "", food: {}, custom: "", request: "", budget: "" };
export type DraftField = "category" | "name" | "date" | "time" | "venue" | "people" | "food" | "budget";
const whole = (value: string, max: number) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= max;

/** What is missing in a step, by field, in the order of the page. */
export function draftProblems(draft: EventDraft, step: 0 | 1, options: { today: string; keptDate?: string | null; foodNeeded: boolean }): Partial<Record<DraftField, string>> {
  const problems: Partial<Record<DraftField, string>> = {};
  if (step === 0) {
    if (!draft.category) problems.category = "Choose the kind of event.";
    if (draft.name.trim().length < 2) problems.name = "Give your event a name.";
    if (!draft.date) problems.date = "Choose a date.";
    else if (draft.date < options.today && draft.date !== options.keptDate) problems.date = "Choose today or a later date.";
    if (!draft.time) problems.time = "Choose a start time.";
    if (draft.venue.trim().length < 2) problems.venue = "Say where the event is held.";
    if (!whole(draft.people, 9999)) problems.people = "Enter a number from 1 to 9,999.";
  } else {
    if (options.foodNeeded && !Object.keys(draft.food).length && !draft.custom.trim() && !draft.request.trim()) problems.food = "Choose at least one dish, or write what you need.";
    if (draft.budget && !whole(draft.budget, 100000000)) problems.budget = "Enter the budget in whole rupees, or leave it empty.";
  }
  return problems;
}

type SavedEvent = { category: string; name: string; description: string; event_date: string | null; event_time: string | null; venue: string; initial_capacity: number; food_requirements: FoodAmounts; custom_food_request: string; food_request_message: string; faculty_budget: number | null };
/** A saved event as the form shows it. */
export const eventDraft = (event: SavedEvent): EventDraft => ({
  category: eventCategory(event.category).id, name: event.name, description: event.description, date: event.event_date ?? "", time: event.event_time?.slice(0, 5) ?? "", venue: event.venue,
  people: String(event.initial_capacity), food: event.food_requirements, custom: event.custom_food_request, request: event.food_request_message, budget: event.faculty_budget ? String(event.faculty_budget) : "",
});

export type QuotationLine = { name: string; quantity: number; price: string };
/** Where a quotation starts: the last one when it is being revised, otherwise the request at today's menu prices. */
export function startQuotation(event: { food_requirements: FoodAmounts; food_confirmation: { quantities?: FoodAmounts; prices?: FoodAmounts } }, menuPrices: FoodAmounts): QuotationLine[] {
  const { quantities = {}, prices = {} } = event.food_confirmation;
  const earlier = Object.keys(quantities).length > 0;
  return Object.entries(earlier ? quantities : event.food_requirements).filter(([, quantity]) => quantity > 0)
    .map(([name, quantity]) => { const price = (earlier ? prices : menuPrices)[name]; return { name, quantity, price: price === undefined ? "" : String(price) }; });
}
export function quotationProblem(lines: QuotationLine[]): string {
  if (!lines.length) return "Add at least one dish to the quotation.";
  if (lines.some(({ price }) => price === "")) return "Enter a price for every dish.";
  if (lines.some(({ price }) => Number(price) > 10000000)) return "One of the prices is too high.";
  return lines.reduce((sum, { quantity, price }) => sum + quantity * Number(price), 0) > 2147483647 ? "The total is too high." : "";
}

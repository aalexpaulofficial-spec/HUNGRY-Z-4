import { describe, expect, it } from "vitest";
import * as F from "@/lib/faculty-event-flow";

const good: F.EventDraft = { ...F.emptyDraft, category: "seminar", name: "Science Day", date: "2027-01-10", time: "10:00", venue: "Hall", people: "50", food: { Dosa: 50 } };
const rules = { today: "2027-01-01", foodNeeded: true };

describe("the rules of a faculty event", () => {
  it("has the eight categories, and shows an unknown one as Other", () => {
    expect(F.EVENT_CATEGORIES).toHaveLength(8);
    expect(F.eventCategory("no-such").id).toBe("other");
  });

  it.each([
    ["requested", 0, "new", "View Request", "Prepare Quotation"],
    ["accepted", 0, "new", "View Request", "Prepare Quotation"],
    ["changes_requested", 0, "new", "View Request", "Revise Quotation"],
    ["quotation_received", 1, "awaiting", "Review Quotation", "View Quotation"],
    ["approved", 2, "upcoming", "View Details", "Confirm Event"],
    ["published", 2, "upcoming", "Manage Tokens", "View Event"],
    ["closed", 3, "completed", "View Summary", "View Summary"],
    ["rejected", null, "completed", "View Details", "View Summary"],
  ] as const)("knows the stage, section and next step of %s", (status, stage, section, faculty, owner) => {
    const event = { status, event_date: "2027-01-10" };
    expect([F.eventStage(status), F.ownerSection(status), F.facultyAction(event), F.ownerAction(event, "2027-01-01")]).toEqual([stage, section, faculty, owner]);
  });

  it("changes the owner's button on the day of the event and after it", () => {
    const event = { status: "published", event_date: "2027-01-10" };
    expect(F.ownerAction(event, "2027-01-10")).toBe("Verify Tokens");
    expect(F.ownerAction(event, "2027-01-11")).toBe("Complete Event");
  });

  it("tells whoever has to act", () => {
    expect(F.eventStatus("requested", "canteen")).toEqual({ label: "New request", tone: "act" });
    expect(F.eventStatus("requested", "faculty").tone).toBe("wait");
    expect(F.eventStatus("quotation_received", "faculty")).toEqual({ label: "Quotation ready", tone: "act" });
    expect(F.eventStatus("quotation_received", "canteen").tone).toBe("wait");
  });

  it("finds everything that is missing in the first step", () => {
    expect(Object.keys(F.draftProblems(F.emptyDraft, 0, rules))).toEqual(["category", "name", "date", "time", "venue", "people"]);
    expect(F.draftProblems(good, 0, rules)).toEqual({});
    for (const people of ["0", "10000", "1.5"]) expect(F.draftProblems({ ...good, people }, 0, rules).people).toBeTruthy();
  });

  it("refuses a past date, but keeps the date an event already had", () => {
    const past = { ...good, date: "2026-12-30" };
    expect(F.draftProblems(past, 0, rules).date).toBe("Choose today or a later date.");
    expect(F.draftProblems(past, 0, { ...rules, keptDate: "2026-12-30" })).toEqual({});
  });

  it("needs a dish or a written request from faculty, but not from the canteen itself", () => {
    const none = { ...good, food: {} };
    expect(F.draftProblems(none, 1, rules).food).toBeTruthy();
    expect(F.draftProblems({ ...none, custom: "Packed lunch" }, 1, rules)).toEqual({});
    expect(F.draftProblems(none, 1, { ...rules, foodNeeded: false })).toEqual({});
    expect(F.draftProblems({ ...good, budget: "0" }, 1, rules).budget).toBeTruthy();
  });

  it("starts a quotation from menu prices, and a revision from the last quotation", () => {
    const request = { food_requirements: { Dosa: 5, Juice: 2 }, food_confirmation: {} };
    expect(F.startQuotation(request, { Dosa: 40 })).toEqual([{ name: "Dosa", quantity: 5, price: "40" }, { name: "Juice", quantity: 2, price: "" }]);
    expect(F.startQuotation({ ...request, food_confirmation: { quantities: { Dosa: 4 }, prices: { Dosa: 35 } } }, { Dosa: 40 })).toEqual([{ name: "Dosa", quantity: 4, price: "35" }]);
  });

  it("does not send an empty, unpriced or impossible quotation", () => {
    expect(F.quotationProblem([])).toMatch(/at least one dish/);
    expect(F.quotationProblem([{ name: "Dosa", quantity: 1, price: "" }])).toMatch(/price for every dish/);
    expect(F.quotationProblem([{ name: "Dosa", quantity: 100000, price: "9999999" }])).toMatch(/total is too high/);
    expect(F.quotationProblem([{ name: "Dosa", quantity: 1, price: "0" }])).toBe("");
  });

  it("writes times and money as people read them", () => {
    expect(["00:05:00", "12:00", "16:30:00", null].map(F.formatEventTime)).toEqual(["12:05 AM", "12:00 PM", "4:30 PM", ""]);
    expect(F.formatINR(123456)).toBe("₹1,23,456");
    expect(F.foodTotal({ Dosa: 3, Tea: 2 }, { Dosa: 40 })).toBe(120);
  });
});

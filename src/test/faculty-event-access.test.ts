import { describe, expect, it } from "vitest";
import { canEditFacultyEvent, canViewPublishedEventsInCanteen } from "@/lib/faculty-event-access";

const selectedCanteen = "canteen-one";

describe("published event canteen visibility", () => {
  it("lets faculty members list the published events of their selected canteen", () => {
    expect(canViewPublishedEventsInCanteen("faculty", selectedCanteen, selectedCanteen)).toBe(true);
  });

  it.each(["student", "guest", "canteen_owner", "", null])("never lists events for %s", (role) => {
    expect(canViewPublishedEventsInCanteen(role as string, selectedCanteen, selectedCanteen)).toBe(false);
  });

  it("lets an organizer edit only before the event is agreed, and a canteen while it is published", () => {
    expect(canEditFacultyEvent({ organizer: "faculty", status: "requested" })).toBe(true);
    expect(canEditFacultyEvent({ organizer: "faculty", status: "published" })).toBe(false);
    expect(canEditFacultyEvent({ organizer: "canteen", status: "published" })).toBe(true);
    expect(canEditFacultyEvent({ organizer: "canteen", status: "closed" })).toBe(false);
  });

  it("never lists events from a different canteen", () => {
    expect(canViewPublishedEventsInCanteen("faculty", selectedCanteen, "canteen-two")).toBe(false);
    expect(canViewPublishedEventsInCanteen("faculty", null, selectedCanteen)).toBe(false);
  });
});

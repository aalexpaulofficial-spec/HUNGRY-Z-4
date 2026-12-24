import { describe, expect, it } from "vitest";
import { canCreateFacultyEvent, canEditFacultyEvent, canViewPublishedEventsInCanteen } from "@/lib/faculty-event-access";

const selectedCanteen = "canteen-one";

describe("published event canteen visibility", () => {
  it.each(["student", "faculty", "guest"])("lets a %s list the published events of their selected canteen only", (role) => {
    expect(canViewPublishedEventsInCanteen(role, selectedCanteen, selectedCanteen)).toBe(true);
    expect(canViewPublishedEventsInCanteen(role, selectedCanteen, "canteen-two")).toBe(false);
  });

  it("lets only faculty create an event", () => {
    expect(["student", "guest", "faculty", "canteen_owner", "", null].filter(canCreateFacultyEvent)).toEqual(["faculty"]);
  });

  it.each(["canteen_owner", "", null])("never lists events for %s", (role) => {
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

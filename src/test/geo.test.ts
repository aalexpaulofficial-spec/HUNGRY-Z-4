import { describe, expect, it } from "vitest";
import { addressSearches, formatDistance, formatWalk, metresBetween, routeProgress, type WalkRoute } from "@/lib/geo";

const route: WalkRoute = { path: [[12.97, 77.59], [12.97, 77.6], [12.98, 77.6]], distance: 2000, duration: 1600 };

describe("walking map helpers", () => {
  it("measures distance", () => expect(metresBetween([12.97, 77.59], [12.98, 77.59])).toBeCloseTo(1112, -1));
  it("shortens the walk as the customer moves along the route", () => {
    const start = routeProgress(route, [12.97, 77.59]);
    const corner = routeProgress(route, [12.97, 77.6]);
    const end = routeProgress(route, [12.98, 77.6]);
    expect(start.distance).toBeCloseTo(2000, 0);
    expect(corner.distance).toBeGreaterThan(900);
    expect(corner.distance).toBeLessThan(1100);
    expect(corner.duration / 1600).toBeCloseTo(corner.distance / 2000, 5);
    expect(end.distance).toBeCloseTo(0, 0);
    expect(start.off).toBeLessThan(1);
  });
  it("notices when the customer leaves the route", () => expect(routeProgress(route, [12.96, 77.595]).off).toBeGreaterThan(1000));
  it("formats walking distance and time", () => {
    expect([formatDistance(3), formatDistance(448), formatDistance(1540), formatWalk(20), formatWalk(479), formatWalk(4000)]).toEqual(["10 m", "450 m", "1.5 km", "1 min", "8 min", "1 hr 7 min"]);
  });
  it("drops the leading parts of an address when the exact building is unknown", () => {
    expect(addressSearches("Block 4,  College Road, Bengaluru, Karnataka 560029")).toEqual(["Block 4, College Road, Bengaluru, Karnataka 560029", "College Road, Bengaluru, Karnataka 560029", "Bengaluru, Karnataka 560029"]);
  });
});

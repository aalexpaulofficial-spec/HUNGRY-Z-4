import { expect, it } from "vitest";
import { newIds } from "@/lib/new-order-sound";

it("rings only for orders that were not on the screen before", () => {
  expect(newIds(null, ["a", "b"])).toEqual([]);
  expect(newIds(new Set(["a", "b"]), ["a", "c"])).toEqual(["c"]);
  expect(newIds(new Set(["a"]), [])).toEqual([]);
});

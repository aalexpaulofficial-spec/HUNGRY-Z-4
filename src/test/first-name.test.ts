import { expect, it } from "vitest";
import { firstName } from "@/lib/first-name";

it("greets people by name, not by title", () => {
  expect(["Asha Student", "Dr. Meera Rao", "Prof Dr Ravi", " Mrs Rao", "Dr", ""].map(firstName)).toEqual(["Asha", "Meera", "Ravi", "Rao", "Dr", ""]);
});

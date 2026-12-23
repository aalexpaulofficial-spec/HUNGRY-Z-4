import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CHECKOUT_LOGO } from "@/lib/razorpay-checkout";

const read = (file: string) => readFileSync(path.resolve(__dirname, "../..", file), "utf8");

describe("Razorpay checkout brand", () => {
  it("shows the HUNGRY Z name and app logo", () => {
    const code = read("src/lib/razorpay-checkout.ts");
    expect(code).toContain('name: "HUNGRY Z"');
    expect(code).toContain("image: CHECKOUT_LOGO");
    expect(CHECKOUT_LOGO).toMatch(/^https:\/\/www\.hungryz\.in\/icons\//);
    expect(existsSync(path.resolve(__dirname, "../../public", new URL(CHECKOUT_LOGO).pathname.slice(1)))).toBe(true);
  });
});

describe("Canteen Dashboard maps", () => {
  it("have no colour filter or overlay", () => {
    for (const file of ["src/components/canteen/canteen.css", "src/components/maps/maps.css"]) {
      expect(read(file)).not.toMatch(/leaflet-tile[^{]*\{[^}]*filter/);
      expect(read(file)).not.toContain("mix-blend-mode: multiply");
    }
  });
});

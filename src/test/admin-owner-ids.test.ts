import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const functions = readFileSync("src/lib/hungry.functions.ts", "utf8");
const panel = readFileSync("src/components/admin/AdminPanels.tsx", "utf8");
const body = (name: string) => { const start = functions.indexOf(`export const ${name} =`); expect(start).toBeGreaterThan(-1); const end = functions.indexOf("\nexport const ", start + 10); return functions.slice(start, end < 0 ? undefined : end); };

describe("admin canteen credentials", () => {
  it("lists Owner IDs for admins only, without the password code or its hash", () => {
    const list = body("listCanteenOwnerIds");
    expect(list).toContain("requireSupabaseAuth");
    expect(list.indexOf("assertAdmin(context)")).toBeGreaterThan(-1);
    expect(list.indexOf("assertAdmin(context)")).toBeLessThan(list.indexOf("canteen_owner_credentials"));
    expect(list).toContain('.select("canteen_id,login_id")');
    expect(list).not.toMatch(/code_hash|code_salt/);
  });

  it("offers a reset instead of showing the password code", () => {
    expect(body("issueCanteenOwnerCredentials")).toContain("assertAdmin(context)");
    expect(panel).toContain("Reset Owner Password Code");
    expect(panel).toContain("Hidden for security");
    expect(panel).not.toMatch(/code_hash|code_salt/);
  });

  it("lets an owner change only their own canteen's visibility", () => {
    const save = body("saveOwnCanteenVisibility");
    expect(save).toContain('.eq("owner_user_id", context.userId)');
    expect(save).not.toMatch(/data\.canteenId/);
  });
});

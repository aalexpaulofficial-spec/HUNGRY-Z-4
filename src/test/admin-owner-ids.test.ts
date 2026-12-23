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

  it("checks the admin role first and writes the security log before a code changes", () => {
    const issue = body("issueCanteenOwnerCredentials");
    const order = ["requireSupabaseAuth", "assertAdmin(context)", "await recordAdminAction(", ".upsert(", "ownerLoginCode: loginCode, emailSent"].map((part) => issue.lastIndexOf(part));
    expect(order.every((at) => at > -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(issue).toContain("await record.failed()");
    // The code itself is never logged.
    const logged = issue.slice(issue.indexOf("await recordAdminAction("), issue.indexOf(".upsert("));
    expect(logged).not.toMatch(/loginCode|hashed\.(?!salt)/);
    expect(issue).not.toMatch(/console\./);
  });

  it("never reads the stored hash in the admin page", () => {
    expect(panel).not.toMatch(/code_hash|code_salt|Hidden for security/);
  });

  it("lets an owner change only their own canteen's visibility", () => {
    const save = body("saveOwnCanteenVisibility");
    expect(save).toContain('.eq("owner_user_id", context.userId)');
    expect(save).not.toMatch(/data\.canteenId/);
  });
});

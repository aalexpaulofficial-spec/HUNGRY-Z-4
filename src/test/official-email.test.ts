// @vitest-environment node
// Only support messages and grouped urgent alerts may reach official@flamesone.com.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), send: vi.fn(), once: vi.fn(), update: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: h.rpc, from: () => ({ update: (row: object) => ({ eq: async (...args: unknown[]) => h.update(row, ...args) }) }) } }));
vi.mock("@/lib/mailer.server", () => ({ sendEmail: h.send, sendEmailOnce: h.once }));
import { raiseAlert } from "@/lib/alerts.server";

const src = path.resolve(__dirname, "..");
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const file = path.join(dir, name); return statSync(file).isDirectory() ? (name === "test" ? [] : files(file)) : /\.tsx?$/.test(name) ? [file] : []; });
const alert = { key: "k", category: "payments" as const, title: "Problem", detail: "What happened" };

describe("official inbox", () => {
  beforeEach(() => { vi.resetAllMocks(); h.send.mockResolvedValue({ sent: true }); });

  it("is written to from two places only: support requests and grouped alerts", () => {
    const users = files(src).filter((file) => /ADMIN_ALERT_EMAIL/.test(readFileSync(file, "utf8"))).map((file) => path.basename(file)).sort();
    // The mailer uses it as the reply address and the templates mention it in the text.
    expect(users).toEqual(["alerts.server.ts", "email-templates.ts", "hungry.functions.ts", "mailer.server.ts"]);
    expect(readFileSync(path.join(src, "lib/hungry.functions.ts"), "utf8").match(/ADMIN_ALERT_EMAIL/g)).toHaveLength(1);
  });
  it("gets one email when an alert is due, and none while it is being counted", async () => {
    h.rpc.mockResolvedValueOnce({ data: "id-1", error: null }).mockResolvedValue({ data: null, error: null });
    await raiseAlert(alert); await raiseAlert(alert); await raiseAlert(alert);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send.mock.calls[0]!.slice(0, 2)).toEqual(["admin_alert", "official@flamesone.com"]);
  });
  it("tries again next time if the alert email was not delivered", async () => {
    h.rpc.mockResolvedValue({ data: "id-1", error: null });
    h.send.mockResolvedValue({ sent: false });
    await raiseAlert(alert);
    expect(h.update).toHaveBeenCalledWith({ emailed_at: null }, "id", "id-1");
  });
  it("falls back to one email a day if the activity list is unavailable, and never throws", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "missing" } });
    await raiseAlert(alert);
    expect(h.once.mock.calls[0]![3]).toMatch(/^alert:k:\d{4}-\d\d-\d\d$/);
    h.rpc.mockRejectedValue(new Error("offline"));
    await expect(raiseAlert(alert)).resolves.toBeUndefined();
  });
});

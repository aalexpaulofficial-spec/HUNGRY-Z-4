// @vitest-environment node
// Support requests that need an answer, alerts and refund requests go to the admin alert inbox; everyone else only sees official@flamesone.com.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), send: vi.fn(), once: vi.fn(), update: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: h.rpc, from: () => ({ update: (row: object) => ({ eq: async (...args: unknown[]) => h.update(row, ...args) }) }) } }));
vi.mock("@/lib/mailer.server", () => ({ sendEmail: h.send, sendEmailOnce: h.once }));
import { emailAdminOnce, raiseAlert } from "@/lib/alerts.server";
import { ADMIN_ALERT_EMAIL, SUPPORT_EMAIL } from "@/lib/email-templates";

const src = path.resolve(__dirname, "..");
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const file = path.join(dir, name); return statSync(file).isDirectory() ? (name === "test" ? [] : files(file)) : /\.tsx?$/.test(name) ? [file] : []; });
const alert = { key: "k", category: "payments" as const, title: "Problem", detail: "What happened" };

describe("admin alert inbox", () => {
  beforeEach(() => { vi.resetAllMocks(); h.send.mockResolvedValue({ sent: true }); });

  const using = (name: string) => files(src).filter((file) => readFileSync(file, "utf8").includes(name)).map((file) => path.basename(file)).sort();
  it("is separate from customer support, and only alerts and support requests that need an answer write to it", () => {
    expect([ADMIN_ALERT_EMAIL, SUPPORT_EMAIL]).toEqual(["aalexpaulofficial@gmail.com", "official@flamesone.com"]);
    expect(using("ADMIN_ALERT_EMAIL")).toEqual(["alerts.server.ts", "email-templates.ts", "hungry.functions.ts"]);
    // The reply address of every email, and the contact address shown in them.
    expect(using("SUPPORT_EMAIL").filter((name) => name.endsWith(".ts"))).toEqual(["email-templates.ts", "mailer.server.ts"]);
    // Customers never see the private alert address.
    expect(using("aalexpaulofficial@")).toEqual(["email-templates.ts"]);
  });
  it("gets one email for each refund request", async () => {
    await emailAdminOnce("refund-request:r1", "New refund request: HG-1", "₹120");
    expect(h.once.mock.calls[0]!.slice(0, 2)).toEqual(["admin_alert", ADMIN_ALERT_EMAIL]);
    expect(h.once.mock.calls[0]![3]).toBe("refund-request:r1");
    h.once.mockRejectedValue(new Error("offline"));
    await expect(emailAdminOnce("k", "t", "d")).resolves.toBeUndefined();
  });
  it("gets one email when an alert is due, and none while it is being counted", async () => {
    h.rpc.mockResolvedValueOnce({ data: "id-1", error: null }).mockResolvedValue({ data: null, error: null });
    await raiseAlert(alert); await raiseAlert(alert); await raiseAlert(alert);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send.mock.calls[0]!.slice(0, 2)).toEqual(["admin_alert", ADMIN_ALERT_EMAIL]);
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

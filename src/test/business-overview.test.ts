// @vitest-environment node
// Admin > Subscriptions must show what it can, name what failed, and never claim a save that did not happen.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { data: unknown; error: { message: string; code?: string } | null };
const tables: Record<string, (op: string) => Reply | Promise<Reply>> = {};
const calls: string[] = [];
const ok = (data: unknown): Reply => ({ data, error: null });
vi.mock("@/integrations/supabase/client.server", () => {
  const from = (table: string) => {
    let op = "select";
    const chain: Record<string, unknown> = { then: (yes: (r: Reply) => void, no: (e: unknown) => void) => { calls.push(`${table}:${op}`); return Promise.resolve().then(() => tables[table]!(op)).then(yes, no); } };
    for (const name of ["select", "order", "limit", "neq", "eq", "in", "maybeSingle", "update", "upsert"]) chain[name] = () => { if (name === "update" || name === "upsert") op = name; return chain; };
    return chain;
  };
  return { supabaseAdmin: { from, rpc: (name: string) => Promise.resolve().then(() => { calls.push(name); return tables[name]?.("rpc") ?? ok(null); }) } };
});
import { businessOverview, savePlans, setRequired } from "@/lib/business.server";

const report = { food: {}, subscriptions: { active: 1, payments: 2, collected: 18800, refunded: 0 }, fees: {}, expenses: 0, canteens: [] };
const settings = { subscription_required: true, gst_registered: false, gst_rate: "18.00", gstin: "", seller_name: "x", seller_address: "" };
beforeEach(() => {
  calls.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(tables, {
    hungry_business_report: () => ok(report), subscription_plans: () => ok([{ id: "weekly", price: 39 }]), business_settings: () => ok(settings), operating_expenses: () => ok([]), canteen_settlements: () => ok([]),
    subscriptions: () => ok([{ id: "1", user_id: "u1", status: "paid", ends_at: "2020-01-01" }, { id: "2", user_id: null, status: "paid", ends_at: "2099-01-01" }]), profiles: () => ok([{ id: "u1", full_name: "Asha" }]),
  });
});

describe("the subscriptions page", () => {
  it("loads plans, settings, revenue and both active and ended payments", async () => {
    const r = await businessOverview("a", "b");
    expect(r).toMatchObject({ problems: [], report, settings: { subscription_required: true, gst_rate: 18 } });
    expect(r.subscriptions?.map((s) => s.customer)).toEqual(["Asha", "Deleted account"]);
  });
  it("adds the settings row when it was never created", async () => {
    let made = false;
    tables["business_settings"] = (op) => { if (op === "upsert") made = true; return ok(op === "select" && made ? { ...settings, subscription_required: false } : null); };
    const r = await businessOverview("a", "b");
    expect(r.problems).toEqual([]);
    expect(r.settings?.subscription_required).toBe(false);
  });
  it("keeps the rest when one part fails, and says which and why", async () => {
    tables["hungry_business_report"] = () => ({ data: null, error: { code: "42501", message: "permission denied for function hungry_business_report" } });
    const r = await businessOverview("a", "b");
    expect(r.report).toBeNull();
    expect(r.plans).toHaveLength(1);
    expect(r.subscriptions).toHaveLength(2);
    expect(r.problems).toEqual(["Revenue report (42501: permission denied for function hungry_business_report)"]);
    expect(console.error).toHaveBeenCalled();
    expect(calls.filter((c) => c === "hungry_business_report")).toHaveLength(1);
  });
  it("tries a dropped connection once more", async () => {
    let n = 0;
    tables["subscription_plans"] = () => { if (!n++) throw new TypeError("fetch failed"); return ok([{ id: "weekly" }]); };
    expect((await businessOverview("a", "b")).problems).toEqual([]);
    expect(n).toBe(2);
  });
  it("never reports unread settings as switched off", async () => {
    tables["business_settings"] = () => ({ data: null, error: { code: "42501", message: "permission denied" } });
    const r = await businessOverview("a", "b");
    expect(r.settings).toBeNull();
    expect(calls).not.toContain("business_settings:upsert");
  });
});

describe("saving", () => {
  it("fails loudly when nothing was changed", async () => {
    tables["business_settings"] = () => ok([]);
    tables["subscription_plans"] = () => ok([]);
    await expect(setRequired(true)).rejects.toThrow("Could not save");
    await expect(savePlans([{ id: "weekly", price: 40, active: true }])).rejects.toThrow("Could not save");
    tables["business_settings"] = () => ok([{ id: true }]);
    await expect(setRequired(true)).resolves.toEqual({ ok: true });
  });
});

// Server-only accounts for Admin > Subscriptions. Every caller has already checked the admin role.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { PlanId, SubscriptionPlan } from "@/lib/subscription-plans";
import type { Subscription } from "@/lib/subscriptions.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as unknown as { from: (table: string) => any; rpc: (name: string, args?: object) => PromiseLike<{ data: any; error: { message: string; code?: string } | null }> };

/** Amounts in paise. */
export type BusinessReport = {
  food: { collected: number; payments: number; refunded: number; counter: number; settled: number };
  subscriptions: { collected: number; payments: number; refunded: number; gst: number; active: number; plans: { id: PlanId; payments: number; amount: number }[] };
  fees: { food: number; subscriptions: number; estimated: boolean };
  expenses: number;
  canteens: { id: string; name: string; collected: number; refunded: number; held: number; settled: number; due: number }[];
};
export type BusinessSettings = { subscription_required: boolean; gst_registered: boolean; gst_rate: number; gstin: string; seller_name: string; seller_address: string };
export type Expense = { id: string; category: string; amount: number; note: string; spent_on: string };
export type Settlement = { id: string; canteen_id: string; amount: number; bank_reference: string; paid_on: string };
export type AdminSubscription = Pick<Subscription, "id" | "plan_name" | "amount" | "status" | "invoice_number" | "customer_role" | "paid_at" | "starts_at" | "ends_at"> & { customer: string };

export async function businessOverview(from: string, to: string) {
  const [report, plans, settings, expenses, settlements, recent] = await Promise.all([
    db.rpc("hungry_business_report", { p_from: from, p_to: to }),
    db.from("subscription_plans").select("id,name,price,days,months,active").order("sort"),
    db.from("business_settings").select("subscription_required,gst_registered,gst_rate,gstin,seller_name,seller_address").maybeSingle(),
    db.from("operating_expenses").select("id,category,amount,note,spent_on").order("spent_on", { ascending: false }).limit(50),
    db.from("canteen_settlements").select("id,canteen_id,amount,bank_reference,paid_on").order("paid_on", { ascending: false }).limit(50),
    db.from("subscriptions").select("id,user_id,plan_name,amount,status,invoice_number,customer_role,paid_at,starts_at,ends_at").neq("status", "created").order("paid_at", { ascending: false }).limit(100),
  ]);
  if (report.error || plans.error || !settings.data) throw new Error("The accounts could not be loaded. Run 0040_subscriptions_and_languages.sql in Supabase first.");
  const people = [...new Set((recent.data ?? []).map((s: { user_id: string | null }) => s.user_id).filter(Boolean))];
  const { data: names } = people.length ? await db.from("profiles").select("id,full_name").in("id", people) : { data: [] };
  const nameOf = new Map((names ?? []).map((p: { id: string; full_name: string }) => [p.id, p.full_name]));
  return {
    report: report.data as BusinessReport,
    plans: plans.data as SubscriptionPlan[],
    settings: { ...settings.data, gst_rate: Number(settings.data.gst_rate) } as BusinessSettings,
    expenses: (expenses.data ?? []) as Expense[],
    settlements: (settlements.data ?? []) as Settlement[],
    subscriptions: (recent.data ?? []).map(({ user_id, ...s }: { user_id: string | null }) => ({ ...s, customer: nameOf.get(user_id) ?? "Deleted account" })) as AdminSubscription[],
  };
}

const saved = (error: { message: string } | null) => { if (error) throw new Error("Could not save. Please try again."); return { ok: true }; };
const now = () => new Date().toISOString();

export async function savePlans(plans: { id: PlanId; price: number; active: boolean }[]) {
  for (const { id, ...rest } of plans) saved((await db.from("subscription_plans").update({ ...rest, updated_at: now() }).eq("id", id)).error);
  await db.rpc("hz_log_activity", { p_category: "system", p_severity: "info", p_title: "Subscription plans changed", p_detail: plans.map((p) => `${p.id} ₹${p.price}${p.active ? "" : " (off)"}`).join(", ") });
  return { ok: true };
}

export async function setRequired(required: boolean) {
  saved((await db.from("business_settings").update({ subscription_required: required, updated_at: now() }).eq("id", true)).error);
  await db.rpc("hz_log_activity", { p_category: "system", p_severity: "attention", p_title: required ? "Subscriptions are now required to order" : "Subscriptions are no longer required to order", p_detail: "Changed in Admin > Subscriptions." });
  return { ok: true };
}

export async function saveInvoice(d: { gstRegistered: boolean; gstRate: number; gstin: string; sellerName: string; sellerAddress: string }) {
  return saved((await db.from("business_settings").update({ gst_registered: d.gstRegistered, gst_rate: d.gstRate, gstin: d.gstin, seller_name: d.sellerName, seller_address: d.sellerAddress, updated_at: now() }).eq("id", true)).error);
}

export type BusinessEntry =
  | { kind: "expense"; category: string; amount: number; note: string; day: string }
  | { kind: "settlement"; canteenId: string; amount: number; reference: string; day: string };

export async function addEntry(entry: BusinessEntry, adminId: string) {
  const { error } = entry.kind === "expense"
    ? await db.from("operating_expenses").insert({ category: entry.category, amount: entry.amount, note: entry.note, spent_on: entry.day, created_by: adminId })
    : await db.from("canteen_settlements").insert({ canteen_id: entry.canteenId, amount: entry.amount, bank_reference: entry.reference, paid_on: entry.day, created_by: adminId });
  if (error?.code === "23505") throw new Error("A payout with this bank reference is already recorded for this canteen.");
  return saved(error);
}

export async function deleteEntry(kind: "expense" | "settlement", id: string) {
  return saved((await db.from(kind === "expense" ? "operating_expenses" : "canteen_settlements").delete().eq("id", id)).error);
}

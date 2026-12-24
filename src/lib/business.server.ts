// Server-only accounts for Admin > Subscriptions. Every caller has already checked the admin role.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { PlanId, SubscriptionPlan } from "@/lib/subscription-plans";
import type { Subscription } from "@/lib/subscriptions.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as unknown as { from: (table: string) => any; rpc: (name: string, args?: object) => PromiseLike<{ data: any; error: { message: string; code?: string } | null }> };

/** Amounts in paise. */
export type BusinessReport = {
  food: { collected: number; payments: number; refunded: number; counter: number; counter_payments: number; counter_refunded: number; settled: number };
  subscriptions: { collected: number; payments: number; refunded: number; gst: number; active: number; plans: { id: PlanId; payments: number; amount: number }[] };
  fees: { food: number; subscriptions: number; estimated: boolean };
  expenses: number;
  canteens: { id: string; name: string; collected: number; refunded: number; held: number; settled: number; due: number }[];
};
export type BusinessSettings = { subscription_required: boolean; gst_registered: boolean; gst_rate: number; gstin: string; seller_name: string; seller_address: string };
export type Expense = { id: string; category: string; amount: number; note: string; spent_on: string };
export type Settlement = { id: string; canteen_id: string; amount: number; bank_reference: string; paid_on: string };
export type AdminSubscription = Pick<Subscription, "id" | "plan_name" | "amount" | "status" | "invoice_number" | "customer_role" | "paid_at" | "starts_at" | "ends_at"> & { customer: string };

type Reply = { data: any; error: { message: string; code?: string } | null }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Reads one part of the page. A dropped connection is tried once more; the real reason is logged and shown to the admin. */
async function part<T>(name: string, problems: string[], read: () => PromiseLike<Reply>): Promise<T | null> {
  let reason = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await read();
      if (!error) return data as T;
      reason = `${error.code ? `${error.code}: ` : ""}${error.message}`;
      if (error.code) break; // The database answered, so the same question gets the same answer.
    } catch (e) { reason = e instanceof Error ? e.message : String(e); }
  }
  console.error(`[accounts] ${name} could not be loaded:`, reason);
  problems.push(`${name} (${reason.slice(0, 160) || "no answer"})`);
  return null;
}

const SETTINGS = "subscription_required,gst_registered,gst_rate,gstin,seller_name,seller_address";
/** The settings are one row. If it was never created, it is added with everything switched off. */
async function readSettings(problems: string[]) {
  const read = () => part<BusinessSettings>("Settings", problems, () => db.from("business_settings").select(SETTINGS).maybeSingle());
  const before = problems.length, found = await read();
  if (found || problems.length > before) return found;
  await part("Settings", problems, () => db.from("business_settings").upsert({ id: true }, { onConflict: "id", ignoreDuplicates: true }));
  return problems.length > before ? null : read();
}

/** Each part loads on its own, so one failure never hides the others. `problems` says what is missing and why. */
export async function businessOverview(from: string, to: string) {
  const problems: string[] = [];
  const [report, plans, settings, expenses, settlements, recent] = await Promise.all([
    part<BusinessReport>("Revenue report", problems, () => db.rpc("hungry_business_report", { p_from: from, p_to: to })),
    part<SubscriptionPlan[]>("Plans", problems, () => db.from("subscription_plans").select("id,name,price,days,months,active").order("sort")),
    readSettings(problems),
    part<Expense[]>("Expenses", problems, () => db.from("operating_expenses").select("id,category,amount,note,spent_on").order("spent_on", { ascending: false }).limit(50)),
    part<Settlement[]>("Payouts", problems, () => db.from("canteen_settlements").select("id,canteen_id,amount,bank_reference,paid_on").order("paid_on", { ascending: false }).limit(50)),
    part<(Omit<AdminSubscription, "customer"> & { user_id: string | null })[]>("Subscription payments", problems, () => db.from("subscriptions").select("id,user_id,plan_name,amount,status,invoice_number,customer_role,paid_at,starts_at,ends_at").neq("status", "created").order("paid_at", { ascending: false }).limit(500)),
  ]);
  const people = [...new Set((recent ?? []).map((s) => s.user_id).filter((id): id is string => !!id))];
  const nameOf = new Map<string, string>();
  // In groups, because the ids travel in the address of the request.
  const groups = Array.from({ length: Math.ceil(people.length / 100) }, (_, i) => people.slice(i * 100, i * 100 + 100));
  for (const names of await Promise.all(groups.map((ids) => part<{ id: string; full_name: string }[]>("Customer names", problems, () => db.from("profiles").select("id,full_name").in("id", ids)))))
    for (const p of names ?? []) nameOf.set(p.id, p.full_name);
  const unnamed = problems.some((p) => p.startsWith("Customer names")) ? "Customer" : "Deleted account";
  return {
    problems,
    report,
    plans: plans ?? [],
    settings: settings && { ...settings, gst_rate: Number(settings.gst_rate) },
    expenses: expenses ?? [],
    settlements: settlements ?? [],
    subscriptions: recent?.map(({ user_id, ...s }): AdminSubscription => ({ ...s, customer: nameOf.get(user_id ?? "") ?? unnamed })) ?? null,
  };
}

const saved = (error: { message: string } | null) => { if (error) { console.error("[accounts] could not save:", error.message); throw new Error("Could not save. Please try again."); } return { ok: true }; };
/** A save that changed no row did not save anything. */
const changed = ({ data, error }: Reply) => saved(error ?? (data?.length ? null : { message: "no row was changed" }));
const now = () => new Date().toISOString();

export async function savePlans(plans: { id: PlanId; price: number; active: boolean }[]) {
  for (const { id, ...rest } of plans) changed(await db.from("subscription_plans").update({ ...rest, updated_at: now() }).eq("id", id).select("id"));
  await db.rpc("hz_log_activity", { p_category: "system", p_severity: "info", p_title: "Subscription plans changed", p_detail: plans.map((p) => `${p.id} ₹${p.price}${p.active ? "" : " (off)"}`).join(", ") });
  return { ok: true };
}

export async function setRequired(required: boolean) {
  changed(await db.from("business_settings").update({ subscription_required: required, updated_at: now() }).eq("id", true).select("id"));
  await db.rpc("hz_log_activity", { p_category: "system", p_severity: "attention", p_title: required ? "Subscriptions are now required to order" : "Subscriptions are no longer required to order", p_detail: "Changed in Admin > Subscriptions." });
  return { ok: true };
}

export async function saveInvoice(d: { gstRegistered: boolean; gstRate: number; gstin: string; sellerName: string; sellerAddress: string }) {
  return changed(await db.from("business_settings").update({ gst_registered: d.gstRegistered, gst_rate: d.gstRate, gstin: d.gstin, seller_name: d.sellerName, seller_address: d.sellerAddress, updated_at: now() }).eq("id", true).select("id"));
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

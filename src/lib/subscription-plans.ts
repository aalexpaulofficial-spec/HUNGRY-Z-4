// Subscription plans as the website shows them. Prices come from the database; these are used until
// they have loaded, and by pages that are read without JavaScript.
export type PlanId = "weekly" | "monthly" | "semester" | "yearly";
export type SubscriptionPlan = { id: PlanId; name: string; price: number; days: number; months: number; active: boolean };
export type SubscriptionRow = {
  id: string; plan_id: PlanId; plan_name: string; amount: number; status: "created" | "paid" | "refund_pending" | "refunded";
  invoice_number: string | null; razorpay_payment_id: string | null; payment_method: string | null; gst_rate: number; gst_paise: number;
  created_at: string; paid_at: string | null; starts_at: string | null; ends_at: string | null; refunded_at: string | null;
};
export type SubscriptionSeller = { name: string; address: string; gstin: string };

export const DEFAULT_PLANS: SubscriptionPlan[] = [
  { id: "weekly", name: "Weekly", price: 39, days: 7, months: 0, active: true },
  { id: "monthly", name: "Monthly", price: 149, days: 0, months: 1, active: true },
  { id: "semester", name: "Semester", price: 799, days: 0, months: 6, active: true },
  { id: "yearly", name: "Yearly", price: 1499, days: 0, months: 12, active: true },
];

/** What the website promises. The database holds the real number (business_settings.free_orders). */
export const FREE_ORDERS = 3;
export const SUBSCRIPTION_NEEDED = "You need an active subscription to place an order.";
export const isSubscriptionNeeded = (message: string | null | undefined) => message === SUBSCRIPTION_NEEDED;

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

export function planPeriod(plan: Pick<SubscriptionPlan, "days" | "months">) {
  const part = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "");
  return [part(plan.months, "month"), part(plan.days, "day")].filter(Boolean).join(" ");
}

/** What a plan costs for each month it covers. Shown only for plans longer than a month. */
export function pricePerMonth(plan: Pick<SubscriptionPlan, "price" | "days" | "months">) {
  return plan.months > 1 && !plan.days ? Math.round(plan.price / plan.months) : null;
}

export const subscriptionDate = (value: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value));

// Client-safe rules and names for canteen staff, shared by the owner, staff and admin screens and the server.
export type StaffStatus = "active" | "inactive" | "revoked";
export type StaffAccount = { id: string; canteen_id: string; staff_code: string; full_name: string; email: string; counter: string; status: StaffStatus; must_change_code: boolean; last_sign_in_at: string | null; created_at: string; can_take_payments?: boolean };
export type StaffActivity = { id: string; staff_id: string; action: string; detail: string; created_at: string };
export type StaffCollection = { order_id: string; staff_id: string | null; staff_code: string; staff_name: string; counter: string; order_number: string; payment_taken: boolean; collected_at: string };
export type StaffAccess = { status: "ok" | "change_code"; staffId: string; /** The login that notifications are sent to. */ userId: string; staffCode: string; name: string; counter: string; canteenId: string; canteenName: string; universityName: string; takesPayments: boolean };
export type StaffOrder = { id: string; order_number: string; customer_name: string; counter_parts?: import("@/lib/counter-parts").CounterPart[] | null; collection_mode?: string | null; lines: { id?: string; name: string; qty: number; price: number }[]; total: number; payment_due_at?: string | null; counter: string; status: string; created_at: string; order_type: string; payment_method: string; payment_status: string; ready_at?: string | null; preparing_started_at: string | null; prep_minutes: number; prep_delay_minutes: number | null; cancel_reason?: string | null; bill_print_confirmed_at: string | null; completion_workflow: string | null; food_received_confirmed_at: string | null };

/** What staff see of a published event. Never its access code, quotation, budget or people. */
export type StaffEvent = { id: string; name: string; event_date: string | null; event_time: string | null; venue: string; dishes: string[]; given: number; served: number };
export type EventCollection = { token_id: string; token_number: string; staff_name: string; counter: string; collected_at: string };

/** Marks a login made by loginCanteenStaff. It only picks the screen; the database decides what the person may see. */
export const STAFF_LOGIN = "canteen_staff";

export const STAFF_ID = /^[A-Z2-9]{7}$/;
export const STAFF_CODE = /^[A-Z0-9]{7}$/;
export const cleanStaffCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);

/** What is wrong with a new password code, or null when it is good. */
export function staffCodeProblem(code: string, staffCode = ""): string | null {
  if (!STAFF_CODE.test(code)) return "Use exactly 7 letters and numbers.";
  if (!/[A-Z]/.test(code) || !/[0-9]/.test(code)) return "Use both letters and numbers.";
  if (new Set(code).size < 5) return "Use at least 5 different characters.";
  if (code === staffCode) return "Your code can't be the same as your Staff ID.";
  return null;
}

export const STAFF_STATUS_LABELS: Record<StaffStatus, string> = { active: "Active", inactive: "Deactivated", revoked: "Access revoked" };
export const STAFF_ACTIONS: Record<string, string> = {
  created: "Account created", details_changed: "Details changed", code_reset: "Password code reset", code_changed: "Password code changed by staff",
  activated: "Account activated", deactivated: "Account deactivated", revoked: "Access revoked", signed_in: "Signed in", signed_out: "Logged out", order_collected: "Order collected", event_token_collected: "Event token collected",
  payments_on: "Allowed to confirm payments", payments_off: "No longer confirms payments", payment_confirmed: "Counter payment confirmed", order_ready: "Order marked ready", order_not_ready: "Ready was undone",
};
/** One way to compare counter names: "Counter 3", "counter3" and "3" are the same. hz_counter_key in the database does the same. */
export function counterKey(name: string | null | undefined) {
  const key = (name ?? "").toLowerCase().replace(/[\s._#-]+/g, "");
  const number = /^(?:counter)?([0-9]+)$/.exec(key)?.[1];
  return !key ? "counter1" : number ? `counter${number.replace(/^0+(?=.)/, "")}` : key;
}
export const sameCounter = (a: string | null | undefined, b: string | null | undefined) => counterKey(a) === counterKey(b);

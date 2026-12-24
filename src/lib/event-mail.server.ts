// The emails of Faculty Events. In-app notices and push are created by the database itself.
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import * as T from "@/lib/email-templates";
import { eventCategory, foodTotal, formatEventTime, type FoodAmounts } from "@/lib/faculty-event-flow";
import { formatEventDate, formatFacultyEventSerial } from "@/lib/faculty-event-serial";
import { sendEmailOnce } from "@/lib/mailer.server";

export type EventMail = "request" | "quotation" | "changes" | "confirmed" | "declined" | "cancelled" | "completed";

const countTokens = async (eventId: string, served: boolean) => {
  const query = db.from("faculty_event_tokens").select("id", { count: "exact", head: true }).eq("event_id", eventId);
  return (await (served ? query.eq("status", "collected") : query.neq("status", "cancelled"))).count ?? 0;
};

export async function sendEventMail(eventId: string, what: EventMail) {
  const { data: event } = await db.from("faculty_events").select("*").eq("id", eventId).maybeSingle();
  if (event?.organizer !== "faculty") return; // The canteen's own events have nobody else to write to.
  const done = what === "completed";
  const [{ data: faculty }, { data: canteen }, tokensIssued, tokensServed] = await Promise.all([
    db.from("profiles").select("full_name,email").eq("id", event.faculty_user_id).maybeSingle(),
    db.from("canteens").select("name,contact_email").eq("id", event.canteen_id).maybeSingle(),
    done ? countTokens(event.id, false) : 0,
    done ? countTokens(event.id, true) : 0,
  ]);
  if (!faculty || !canteen) return;

  const agreed = event.food_confirmation as { quantities?: FoodAmounts; prices?: FoodAmounts };
  const prices = agreed.prices ?? {};
  const amounts = what === "request" ? event.food_requirements as FoodAmounts : done ? event.served_food_quantities as FoodAmounts : agreed.quantities ?? {};
  const data: T.EventEmailData = {
    facultyName: faculty.full_name, canteenName: canteen.name, eventId: event.id, serial: formatFacultyEventSerial(event.serial_number),
    name: event.name, category: eventCategory(event.category).label,
    date: event.event_date ? formatEventDate(event.event_date) : "", time: formatEventTime(event.event_time), venue: event.venue, people: event.initial_capacity,
    request: [event.custom_food_request, event.food_request_message].filter(Boolean).join("\n\n"), budget: event.faculty_budget, total: foodTotal(amounts, prices), code: event.event_code,
    food: Object.entries(amounts).filter(([, qty]) => qty > 0).map(([name, qty]) => ({ name, qty, ...(what === "request" ? {} : { price: prices[name] ?? 0 }) })),
    facultyNote: event.faculty_note, canteenNote: event.canteen_note, tokensIssued, tokensServed,
  };
  const mails: [T.EmailKind, string | null, T.EmailContent][] = {
    request: () => [["event_request", canteen.contact_email, T.eventRequestEmail(data)]],
    quotation: () => [["event_quotation", faculty.email, T.eventQuotationEmail(data)]],
    changes: () => [["event_changes", canteen.contact_email, T.eventChangesEmail(data)]],
    declined: () => [["event_declined", faculty.email, T.eventDeclinedEmail(data)]],
    completed: () => [["event_completed", faculty.email, T.eventCompletedEmail(data)]],
    confirmed: () => [["event_confirmed", faculty.email, T.eventConfirmedEmail(data, "faculty")], ["event_confirmed", canteen.contact_email, T.eventConfirmedEmail(data, "canteen")]],
    cancelled: () => [["event_cancelled", faculty.email, T.eventCancelledEmail(data, "faculty")], ["event_cancelled", canteen.contact_email, T.eventCancelledEmail(data, "canteen")]],
  }[what]() as [T.EmailKind, string | null, T.EmailContent][];
  // A second quotation, or a second request for changes, is a new message.
  const ref = `event:${event.id}:${what}${["quotation", "changes"].includes(what) ? `:${event.updated_at}` : ""}`;
  await Promise.all(mails.map(([kind, to, message]) => to ? sendEmailOnce(kind, to, message, ref) : null));
}

// Serious problems that need a person now. Every problem appears in Admin > Activity straight away; the admin
// alert inbox gets at most one email per problem in 12 hours. Never put webhook contents or secrets in a detail.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ADMIN_ALERT_EMAIL, systemAlertEmail } from "@/lib/email-templates";
import { sendEmail, sendEmailOnce } from "@/lib/mailer.server";

export type SystemAlert = {
  /** The same key means the same problem. */
  key: string;
  category: "payments" | "refunds" | "system";
  title: string;
  detail: string;
  /** Email only once it has happened this many times, so one network hiccup stays in the dashboard. */
  emailAfter?: number;
};

/** Never throws: reporting a problem must not cause another one. */
export async function raiseAlert({ key, category, title, detail, emailAfter = 1 }: SystemAlert) {
  try {
    const db = supabaseAdmin as unknown as { rpc: (name: string, args: object) => PromiseLike<{ data: string | null; error: { message: string } | null }> };
    const { data: due, error } = await db.rpc("hungry_raise_alert", { p_key: key, p_category: category, p_title: title, p_detail: detail, p_email_after: emailAfter });
    if (error) {
      // The activity list is unavailable, so the inbox is the only place left. Still once a day per problem.
      console.error("[alerts] could not record alert", error.message);
      await sendEmailOnce("admin_alert", ADMIN_ALERT_EMAIL, systemAlertEmail({ title, detail }), `alert:${key}:${new Date().toISOString().slice(0, 10)}`);
    } else if (due) {
      const email = await sendEmail("admin_alert", ADMIN_ALERT_EMAIL, systemAlertEmail({ title, detail }), `alert:${due}`);
      // Not delivered: let the next occurrence try again.
      if (!email.sent) await supabaseAdmin.from("admin_activity" as never).update({ emailed_at: null } as never).eq("id", due);
    }
  } catch (e) {
    console.error("[alerts]", e instanceof Error ? e.message : e);
  }
}

/** One email for one event that an admin has to decide on, such as a refund request. Admin > Activity lists it by itself. */
export async function emailAdminOnce(key: string, title: string, detail: string) {
  try { await sendEmailOnce("admin_alert", ADMIN_ALERT_EMAIL, systemAlertEmail({ title, detail, once: true }), key); }
  catch (e) { console.error("[alerts]", e instanceof Error ? e.message : e); }
}

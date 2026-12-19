// Faculty event reminders: every day at 08:00 IST, remind the faculty organiser and the canteen
// owner about approved events happening today or tomorrow. hz_create_notification's dedupe key
// makes each reminder unique, and the order sweep pushes it to their devices.
import { logger, schedules } from "@trigger.dev/sdk";
import { withService } from "../integrations/neon/db.server";

export const facultyEventReminders = schedules.task({
  id: "faculty-event-reminders",
  cron: { pattern: "0 8 * * *", timezone: "Asia/Kolkata" },
  run: async () => {
    const created = await withService(async (db) => {
      const events = (await db.query<{ id: string; name: string; event_date: string; faculty_user_id: string; owner_user_id: string | null; when_label: string }>(
        `select e.id, e.name, e.event_date::text, e.faculty_user_id, c.owner_user_id,
                case when e.event_date = (now() at time zone 'Asia/Kolkata')::date then 'today' else 'tomorrow' end as when_label
           from public.faculty_events e join public.canteens c on c.id = e.canteen_id
          where e.archived_at is null and e.status in ('approved','published')
            and e.event_date between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date + 1`)).rows;
      let count = 0;
      for (const event of events) {
        for (const userId of [event.faculty_user_id, event.owner_user_id].filter(Boolean) as string[]) {
          await db.query("select public.hz_create_notification($1, 'faculty_event_reminder', $2, $3, $4, $5)", [
            userId, `Event ${event.when_label}: ${event.name}`, `Your faculty event is ${event.when_label} (${event.event_date}).`, "/app",
            `event-reminder:${event.id}:${event.event_date}:${userId}:${event.when_label}`,
          ]);
          count++;
        }
      }
      return count;
    });
    logger.info("faculty event reminders", { created });
    return { created };
  },
});

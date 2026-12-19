// Web Push delivery for HUNGRY Z notifications (port of supabase/functions/dispatch-push).
// Uses the existing VAPID keys and the existing hz_claim_push_delivery() claim, so each
// notification reaches each device at most once even if the task is retried or triggered twice.
import { logger, task } from "@trigger.dev/sdk";
import webpush from "web-push";
import { withService } from "../integrations/neon/db.server";

export const dispatchPush = task({
  id: "dispatch-push",
  queue: { concurrencyLimit: 20 },
  retry: { maxAttempts: 4 },
  run: async (payload: { notificationId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(payload.notificationId)) throw new Error("Invalid notification id");
    const publicKey = process.env["VAPID_PUBLIC_KEY"];
    const privateKey = process.env["VAPID_PRIVATE_KEY"];
    if (!publicKey || !privateKey) throw new Error("VAPID keys are not configured in Trigger.dev");
    webpush.setVapidDetails(process.env["VAPID_SUBJECT"] ?? "mailto:hungryofficialx@gmail.com", publicKey, privateKey);

    const { notification, subscriptions } = await withService(async (db) => {
      const n = await db.query<{ id: string; recipient_user_id: string; title: string; body: string; href: string | null }>(
        "select id, recipient_user_id, title, body, href from public.notifications where id = $1", [payload.notificationId]);
      const s = n.rows[0]
        ? await db.query<{ id: string; endpoint: string; p256dh: string; auth: string }>("select id, endpoint, p256dh, auth from public.push_subscriptions where user_id = $1", [n.rows[0].recipient_user_id])
        : { rows: [] };
      return { notification: n.rows[0], subscriptions: s.rows };
    });
    if (!notification) return { skipped: "notification not found" };

    const result = { delivered: 0, expired: 0, failed: 0, skipped: 0 };
    for (const row of subscriptions) {
      const deliveryId = await withService(async (db) => (await db.query<{ id: string | null }>("select public.hz_claim_push_delivery($1, $2) as id", [notification.id, row.id])).rows[0]?.id);
      if (!deliveryId) { result.skipped++; continue; }
      try {
        const response = await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          JSON.stringify({ title: notification.title, body: notification.body, href: notification.href, notificationId: notification.id }),
          { TTL: 60 * 60 * 24, urgency: "normal" },
        );
        await withService((db) => db.query("update public.push_notification_deliveries set status = 'sent', last_status = $2, updated_at = now() where id = $1", [deliveryId, response.statusCode]));
        result.delivered++;
      } catch (error) {
        const status = typeof error === "object" && error && "statusCode" in error ? Number((error as { statusCode: number }).statusCode) : null;
        if (status === 404 || status === 410) {
          await withService((db) => db.query("delete from public.push_subscriptions where id = $1", [row.id]));
          result.expired++;
          continue;
        }
        // Endpoint URLs and provider bodies are never logged or stored.
        await withService((db) => db.query("update public.push_notification_deliveries set status = 'failed', last_status = $2, updated_at = now() where id = $1", [deliveryId, status]));
        logger.warn("push delivery failed", { status: status ?? "network_error" });
        result.failed++;
      }
    }
    return result;
  },
});

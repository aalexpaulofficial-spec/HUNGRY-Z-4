// Order automation (replaces the two Supabase pg_cron jobs and the pg_net push trigger).
import { idempotencyKeys, logger, schedules, task, tasks } from "@trigger.dev/sdk";
import { withService } from "../integrations/neon/db.server";
import type { dispatchPush } from "./push";

/** Pushes every recent notification that has not been sent to all of its devices yet. */
async function dispatchPendingNotifications(windowMinutes = 15) {
  const pending = await withService(async (db) => (await db.query<{ id: string }>(
    `select n.id from public.notifications n
      where n.created_at > now() - make_interval(mins => $1)
        and exists (select 1 from public.push_subscriptions s
                     where s.user_id = n.recipient_user_id
                       and not exists (select 1 from public.push_notification_deliveries d where d.notification_id = n.id and d.subscription_id = s.id))
      order by n.created_at limit 200`, [windowMinutes])).rows);
  if (pending.length) {
    // One run per notification, deduplicated for 1 hour even if several sweeps see it.
    await tasks.batchTrigger<typeof dispatchPush>("dispatch-push", await Promise.all(pending.map(async ({ id }) => ({
      payload: { notificationId: id },
      options: { idempotencyKey: await idempotencyKeys.create(`push:${id}`, { scope: "global" }), idempotencyKeyTTL: "1h" },
    }))));
  }
  return pending.length;
}

/** Every minute: finish due countdowns ("Ready for pickup"), expire unpaid orders, push notifications. */
export const orderSweep = schedules.task({
  id: "order-sweep",
  cron: "* * * * *",
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const { ready, expired } = await withService(async (db) => ({
      ready: (await db.query<{ n: number }>("select public.hungry_mark_due_orders_ready() as n")).rows[0]?.n ?? 0,
      expired: (await db.query<{ n: number }>("select public.hungry_expire_stale_orders(30) as n")).rows[0]?.n ?? 0,
    }));
    const pushed = await dispatchPendingNotifications();
    if (ready || expired || pushed) logger.info("order sweep", { ready, expired, pushed });
    return { ready, expired, pushed };
  },
});

/** Fires at the exact countdown end of one order so the pickup notification is not up to a minute late. */
export const pickupNotification = task({
  id: "pickup-notification",
  run: async (payload: { orderId: string }) => {
    const ready = await withService(async (db) => (await db.query<{ n: number }>("select public.hungry_mark_due_orders_ready() as n")).rows[0]?.n ?? 0);
    const pushed = await dispatchPendingNotifications(5);
    return { orderId: payload.orderId, ready, pushed };
  },
});

/**
 * Called by the app when an order's countdown starts or is delayed. A changed countdown end
 * creates a new run; an outdated run finds nothing due and does nothing (no duplicate alerts).
 */
export async function schedulePickupNotification(orderId: string, countdownEndsAt: Date) {
  return tasks.trigger<typeof pickupNotification>("pickup-notification", { orderId }, {
    delay: countdownEndsAt,
    idempotencyKey: await idempotencyKeys.create(`pickup:${orderId}:${countdownEndsAt.toISOString()}`, { scope: "global" }),
    idempotencyKeyTTL: "1d",
    tags: [`order_${orderId}`],
  });
}

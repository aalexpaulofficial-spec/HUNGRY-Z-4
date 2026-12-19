// Payment reconciliation: finds HUNGRY Z orders still waiting for payment whose Razorpay order
// actually has a captured payment (e.g. the browser closed before the callback and the webhook
// was missed) and marks them paid through the same atomic SQL function the app uses.
import { logger, schedules } from "@trigger.dev/sdk";
import { withService } from "../integrations/neon/db.server";

type RzpPayment = { id: string; status: string; amount: number; currency: string; order_id: string };

export const paymentReconciliation = schedules.task({
  id: "payment-reconciliation",
  cron: "*/10 * * * *",
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const keyId = process.env["RAZORPAY_KEY_ID"], keySecret = process.env["RAZORPAY_KEY_SECRET"];
    if (!keyId || !keySecret) throw new Error("Razorpay keys are not configured in Trigger.dev");
    const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
    const orders = await withService(async (db) => (await db.query<{ id: string; razorpay_order_id: string; total: number }>(
      `select id, razorpay_order_id, total from public.orders
        where status = 'pending_payment' and payment_status in ('pending','unpaid')
          and razorpay_order_id is not null and created_at between now() - interval '48 hours' and now() - interval '3 minutes'
        order by created_at limit 100`)).rows);
    const summary = { checked: orders.length, markedPaid: 0, mismatched: 0, unpaid: 0 };
    for (const order of orders) {
      const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(order.razorpay_order_id)}/payments`, { headers: { Authorization: auth } });
      if (!res.ok) throw new Error(`Razorpay lookup failed (${res.status})`); // retried by Trigger.dev
      const items = ((await res.json()) as { items?: RzpPayment[] }).items ?? [];
      const captured = items.find((p) => p.status === "captured");
      if (!captured) { summary.unpaid++; continue; }
      const expected = Math.round(Number(order.total) * 100);
      if (captured.amount !== expected || captured.currency !== "INR") {
        summary.mismatched++;
        logger.error("payment amount mismatch", { orderId: order.id, expected, got: captured.amount });
        continue;
      }
      const result = await withService(async (db) => (await db.query<{ r: string }>("select public.hungry_mark_order_paid($1) as r", [order.id])).rows[0]?.r);
      if (result === "paid") summary.markedPaid++;
      logger.info("reconciled payment", { orderId: order.id, result });
    }
    return summary;
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Razorpay → Dashboard → Settings → Webhooks → URL: https://www.hungryz.in/api/public/razorpay-webhook
// Events: payment.authorized, payment.captured, payment.failed, order.paid, refund.created, refund.processed, refund.failed
// Every request must carry a valid X-Razorpay-Signature (HMAC of the raw body with RAZORPAY_WEBHOOK_SECRET).

const eventSchema = z.object({
  event: z.string().max(80),
  payload: z.object({
    payment: z.object({ entity: z.object({ id: z.string().max(60), order_id: z.string().max(60).nullable().optional() }).passthrough() }).optional(),
    refund: z.object({ entity: z.object({ id: z.string().max(60), payment_id: z.string().max(60).optional(), status: z.string().optional(), acquirer_data: z.object({ rrn: z.string().nullable().optional(), arn: z.string().nullable().optional(), utr: z.string().nullable().optional() }).passthrough().nullable().optional(), amount: z.number().int().optional(), notes: z.union([z.record(z.string(), z.string()), z.array(z.unknown())]).nullable().optional().catch(null) }).passthrough() }).optional(),
  }).passthrough(),
});
/** What this app acts on. Everything else Razorpay is set to send is saved and accepted, whatever it contains. */
const HANDLED = new Set(["payment.authorized", "payment.captured", "payment.failed", "order.paid", "refund.created", "refund.processed", "refund.failed"]);
const anyEventSchema = z.object({ event: z.string().max(80) }).transform(({ event }): z.infer<typeof eventSchema> => ({ event, payload: {} }));

export const Route = createFileRoute("/api/public/razorpay-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = (process.env["RAZORPAY_WEBHOOK_SECRET"] ?? "").trim();
        if (!secret) {
          const { raiseAlert } = await import("@/lib/alerts.server");
          await raiseAlert({ key: "webhook-not-configured", category: "payments", title: "Razorpay webhooks are being refused", detail: "RAZORPAY_WEBHOOK_SECRET is not set in Vercel." });
          return new Response("Webhook not configured", { status: 503 });
        }
        const raw = await request.text();
        if (raw.length > 512_000) return new Response("Payload too large", { status: 413 });

        const { verifyWebhookSignature } = await import("@/lib/razorpay-signature");
        const signature = request.headers.get("x-razorpay-signature");
        if (!(await verifyWebhookSignature(raw, signature, secret))) {
          if (signature) {
            // Signed with another secret: Razorpay and Vercel do not match, or someone is forging payments.
            const { raiseAlert } = await import("@/lib/alerts.server");
            await raiseAlert({ key: "webhook-signature", category: "system", title: "Razorpay webhooks with a wrong signature refused", detail: "Check that the webhook secret in Razorpay and RAZORPAY_WEBHOOK_SECRET in Vercel are the same. If they are, someone is sending forged requests; they were refused.", emailAfter: 3 });
            return new Response("Invalid signature", { status: 401 });
          }
          // Any scanner can post without a signature, so this is only counted in the dashboard.
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const db = supabaseAdmin as unknown as { rpc: (name: string, args: object) => PromiseLike<unknown> };
          await db.rpc("hz_log_activity", { p_category: "system", p_severity: "attention", p_title: "Webhook without a signature refused", p_detail: "Not from Razorpay. Nothing was changed.", p_key: `webhook-signature:${new Date().toISOString().slice(0, 10)}` });
          return new Response("Invalid signature", { status: 401 });
        }

        let parsed: z.infer<typeof eventSchema>;
        try {
          const body: unknown = JSON.parse(raw);
          parsed = anyEventSchema.parse(body);
          if (HANDLED.has(parsed.event)) parsed = eventSchema.parse(body);
        } catch {
          return new Response("Bad payload", { status: 400 });
        }

        const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
        const pay = parsed.payload.payment?.entity;
        const refund = parsed.payload.refund?.entity;
        const eventId = request.headers.get("x-razorpay-event-id") ?? `${parsed.event}:${pay?.id ?? refund?.id ?? "unknown"}`;

        // Deduplicate repeated deliveries.
        const { error: insErr } = await db.from("payment_events").insert({
          event_id: eventId.slice(0, 120),
          event_type: parsed.event,
          razorpay_order_id: pay?.order_id ?? null,
          razorpay_payment_id: pay?.id ?? refund?.payment_id ?? null,
          payload: JSON.parse(raw),
        });
        if (insErr) {
          const { data: prev } = await db.from("payment_events").select("processed_at").eq("event_id", eventId.slice(0, 120)).maybeSingle();
          if (prev?.processed_at) return Response.json({ ok: true, duplicate: true });
        }

        try {
          const orders = await import("@/lib/orders.server");
          const subscriptions = await import("@/lib/subscriptions.server");
          const refunds = await import("@/lib/refunds.server");
          switch (parsed.event) {
            case "payment.authorized":
            case "payment.captured":
            case "order.paid":
              if (pay?.order_id && !(await subscriptions.confirmSubscriptionPayment(pay.order_id, pay.id))) await orders.confirmOnlinePayment({ razorpayOrderId: pay.order_id, razorpayPaymentId: pay.id, signatureVerified: false });
              break;
            case "payment.failed":
              if (pay?.order_id && !(await subscriptions.confirmSubscriptionPayment(pay.order_id, pay.id))) await orders.recordFailedPayment({ razorpayOrderId: pay.order_id, razorpayPaymentId: pay.id });
              break;
            case "refund.created":
              if (refund) await refunds.markProcessing(refund);
              break;
            case "refund.processed":
            case "refund.failed":
              if (refund) await refunds.finishRefund(refund, parsed.event === "refund.processed" ? "processed" : "failed");
              break;
            default:
              break;
          }
          await db.from("payment_events").update({ processed_at: new Date().toISOString(), error: null }).eq("event_id", eventId.slice(0, 120));
          return Response.json({ ok: true });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error(`[razorpay-webhook] ${parsed.event} failed: ${msg}`);
          await db.from("payment_events").update({ error: msg.slice(0, 500) }).eq("event_id", eventId.slice(0, 120));
          // The error is already in Admin > Activity. Razorpay retries by itself, so email only if it fails again.
          const { raiseAlert } = await import("@/lib/alerts.server");
          const { UNKNOWN_PAYMENT } = await import("@/lib/orders.server");
          if (msg === UNKNOWN_PAYMENT) {
            // Not ours, for example a payment link made by hand. A person decides; asking Razorpay to send it again would
            // only fail again, and Razorpay switches off a webhook that keeps failing.
            await db.from("payment_events").update({ processed_at: new Date().toISOString() }).eq("event_id", eventId.slice(0, 120));
            if (parsed.event !== "payment.failed") await raiseAlert({ key: `unknown-payment:${pay?.id ?? eventId}`, category: "payments", title: "A Razorpay payment has no HUNGRY Z order", detail: `Payment ${pay?.id ?? "unknown"} (Razorpay order ${pay?.order_id ?? "unknown"}) does not belong to any order or subscription. Check it in the Razorpay Dashboard and refund it there if it is not expected.` });
            return Response.json({ ok: true, unmatched: true });
          }
          // A wrong amount has already sent its own alert.
          if (!msg.startsWith("Payment amount didn't match")) await raiseAlert({ key: `webhook-failing:${parsed.event}`, category: "payments", title: `Razorpay ${parsed.event} webhooks keep failing`, detail: msg.slice(0, 300), emailAfter: 2 });
          // Non-2xx makes Razorpay retry later; handlers are idempotent.
          return new Response("Processing failed", { status: 500 });
        }
      },
    },
  },
});

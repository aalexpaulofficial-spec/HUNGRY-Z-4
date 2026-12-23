import { createFileRoute } from "@tanstack/react-router";

// Called by the Supabase schedule in drizzle/migrations/0037 when an unpaid online order reaches its
// 60-second limit. It takes no input: the database alone decides which orders are due and hands each
// one out once, and Razorpay is asked before anything is cancelled. Calling it early or repeatedly
// therefore changes nothing.
export const Route = createFileRoute("/api/public/expire-unpaid-orders")({
  server: {
    handlers: {
      POST: async () => {
        const { expireDueOrders } = await import("@/lib/orders.server");
        try {
          return Response.json({ ok: true, checked: await expireDueOrders() });
        } catch (e) {
          console.error("[expire-unpaid-orders]", e instanceof Error ? e.message : e);
          const { raiseAlert } = await import("@/lib/alerts.server");
          await raiseAlert({ key: "unpaid-orders-check", category: "system", title: "Unpaid orders are not being checked", detail: e instanceof Error ? e.message.slice(0, 300) : "Unknown error", emailAfter: 5 });
          return new Response("Could not check unpaid orders", { status: 503 });
        }
      },
    },
  },
});

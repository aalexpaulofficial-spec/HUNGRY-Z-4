import { createFileRoute } from "@tanstack/react-router";

// Called by the Supabase schedule in drizzle/migrations/0051 when an admin email is still waiting. It takes no input:
// the database decides what is due and hands each email out once, so calling it early or repeatedly changes nothing.
export const Route = createFileRoute("/api/public/send-admin-mail")({
  server: {
    handlers: {
      POST: async () => {
        const { sendDueAdminMail } = await import("@/lib/admin-mail.server");
        try {
          return Response.json({ ok: true, ...(await sendDueAdminMail()) });
        } catch (e) {
          console.error("[send-admin-mail]", e instanceof Error ? e.message : e);
          return new Response("Could not send waiting emails", { status: 503 });
        }
      },
    },
  },
});

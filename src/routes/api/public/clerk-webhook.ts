import { createFileRoute } from "@tanstack/react-router";

// Clerk → Dashboard → Webhooks → Add endpoint: https://www.hungryz.in/api/public/clerk-webhook
// Events: user.created, user.updated, user.deleted. Signing secret → CLERK_WEBHOOK_SIGNING_SECRET.
// Every request is verified (Svix signature) before anything is written.
export const Route = createFileRoute("/api/public/clerk-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const signingSecret = (process.env["CLERK_WEBHOOK_SIGNING_SECRET"] ?? "").trim();
        if (!signingSecret || !process.env["DATABASE_URL"]) return new Response("Webhook not configured", { status: 503 });

        const { verifyWebhook } = await import("@clerk/backend/webhooks");
        let event;
        try {
          event = await verifyWebhook(request, { signingSecret });
        } catch {
          return new Response("Invalid signature", { status: 401 });
        }

        const { resolveHungryUserId } = await import("@/integrations/clerk/auth.server");
        const { withService } = await import("@/integrations/neon/db.server");
        try {
          if (event.type === "user.created" || event.type === "user.updated") {
            const data = event.data;
            const userId = await resolveHungryUserId({
              id: data.id,
              externalId: data.external_id,
              primaryEmailAddressId: data.primary_email_address_id,
              emailAddresses: data.email_addresses.map((email) => ({ id: email.id, emailAddress: email.email_address, verification: email.verification })),
              firstName: data.first_name,
              lastName: data.last_name,
              unsafeMetadata: data.unsafe_metadata as Record<string, unknown>,
            });
            if (userId && event.type === "user.updated") {
              const primary = data.email_addresses.find((email) => email.id === data.primary_email_address_id);
              if (primary?.verification?.status === "verified") {
                await withService((db) => db.query("update auth.users set email = lower($1), updated_at = now() where id = $2", [primary.email_address, userId]));
              }
            }
          } else if (event.type === "user.deleted" && event.data.id) {
            // Unlink the login. The HUNGRY Z account-deletion flow (profile erasure, orders kept as
            // "Deleted account") runs from the app before the Clerk user is deleted.
            await withService((db) => db.query("update auth.users set clerk_user_id = null, deleted_at = coalesce(deleted_at, now()), updated_at = now() where clerk_user_id = $1", [event.data.id]));
          }
        } catch (error) {
          console.error("[clerk-webhook] sync failed", event.type, error instanceof Error ? error.message : error);
          return new Response("Sync failed", { status: 500 }); // Clerk retries automatically.
        }
        return new Response("ok", { status: 200 });
      },
    },
  },
});

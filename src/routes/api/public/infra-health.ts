import { createFileRoute } from "@tanstack/react-router";

// Migration health check for Preview/Development deployments only (404 in Production).
// Reports whether each new service is configured and reachable — never values, ids or errors.
type Check = { configured: boolean; reachable: boolean | null; ms?: number };

async function timed(configured: boolean, probe: () => Promise<boolean>): Promise<Check> {
  if (!configured) return { configured, reachable: null };
  const started = Date.now();
  try {
    const reachable = await Promise.race([probe(), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000))]);
    return { configured, reachable, ms: Date.now() - started };
  } catch {
    return { configured, reachable: false, ms: Date.now() - started };
  }
}

export const Route = createFileRoute("/api/public/infra-health")({
  server: {
    handlers: {
      GET: async () => {
        if (process.env["VERCEL_ENV"] === "production") return new Response("Not found", { status: 404 });
        const env = (name: string) => Boolean(process.env[name]);

        const [neon, clerk, imagekit, trigger, sentry] = await Promise.all([
          timed(env("DATABASE_URL"), async () => {
            const { neonHealth } = await import("@/integrations/neon/db.server");
            return (await neonHealth()).ok;
          }),
          timed(env("CLERK_SECRET_KEY"), async () => {
            const res = await fetch("https://api.clerk.com/v1/users/count", { headers: { Authorization: `Bearer ${process.env["CLERK_SECRET_KEY"]}` } });
            return res.ok;
          }),
          timed(env("IMAGEKIT_PRIVATE_KEY") && (env("IMAGEKIT_URL_ENDPOINT") || env("VITE_IMAGEKIT_URL_ENDPOINT")), async () => {
            const res = await fetch("https://api.imagekit.io/v1/files?limit=1", { headers: { Authorization: `Basic ${btoa(`${process.env["IMAGEKIT_PRIVATE_KEY"]}:`)}` } });
            return res.ok;
          }),
          timed(env("TRIGGER_SECRET_KEY"), async () => {
            const res = await fetch("https://api.trigger.dev/api/v1/runs?page%5Bsize%5D=1", { headers: { Authorization: `Bearer ${process.env["TRIGGER_SECRET_KEY"]}` } });
            return res.ok;
          }),
          timed(env("VITE_SENTRY_DSN") || env("SENTRY_DSN"), async () => {
            const { captureServerError } = await import("@/integrations/sentry/server");
            return Boolean(await captureServerError(new Error("HUNGRY Z preview infra-health check (safe to ignore)"), "api", { check: "infra-health" }));
          }),
        ]);

        const razorpay = { configured: env("RAZORPAY_KEY_ID") && env("RAZORPAY_KEY_SECRET"), reachable: null };
        const body = {
          environment: process.env["VERCEL_ENV"] ?? "local",
          commit: (process.env["VERCEL_GIT_COMMIT_SHA"] ?? "").slice(0, 7) || null,
          services: { neon, clerk, imagekit, trigger, sentry, razorpay, vercel: { configured: true, reachable: true } },
          clerkWebhookSecret: env("CLERK_WEBHOOK_SIGNING_SECRET"),
        };
        return new Response(JSON.stringify(body, null, 2), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
      },
    },
  },
});

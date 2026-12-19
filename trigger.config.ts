import { defineConfig } from "@trigger.dev/sdk";

// HUNGRY Z background automation (replaces Supabase pg_cron, pg_net and the Deno push functions).
// Secrets are set in the Trigger.dev dashboard → Environment Variables, never in this file:
//   DATABASE_URL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET
export default defineConfig({
  project: "proj_kzonailtkwyifrnfotak",
  dirs: ["./src/trigger"],
  runtime: "node",
  logLevel: "info",
  maxDuration: 300,
  retries: {
    enabledInDev: true,
    default: { maxAttempts: 3, minTimeoutInMs: 2_000, maxTimeoutInMs: 30_000, factor: 2, randomize: true },
  },
});

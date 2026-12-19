// Server-side error reporting for Vercel functions and Trigger.dev tasks.
// Runtime-neutral (plain fetch to Sentry's envelope endpoint), so it works in the Vercel Node
// runtime, Lovable's preview runtime and Trigger.dev without native instrumentation hooks.
// Every event is scrubbed with the same rules as the browser before it is sent.
import { scrubEvent, scrubString } from "./scrub";

type Area = "auth" | "database" | "upload" | "trigger" | "payment" | "refund" | "api" | "ssr";

function parseDsn(dsn: string) {
  const url = new URL(dsn);
  return { key: url.username, host: url.host, projectId: url.pathname.replace(/\//g, ""), protocol: url.protocol };
}

function serverDsn(): string | undefined {
  return process.env["SENTRY_DSN"] ?? process.env["VITE_SENTRY_DSN"];
}

function environment(): string {
  return process.env["SENTRY_ENVIRONMENT"] ?? (process.env["VERCEL_ENV"] === "production" ? "production" : process.env["VERCEL_ENV"] ?? (process.env["NODE_ENV"] === "production" ? "production" : "development"));
}

function frames(stack: string | undefined) {
  return (stack ?? "").split("\n").slice(1, 40).reverse().map((line) => {
    const match = /at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line.trim());
    return match ? { function: match[1] ?? "?", filename: match[2], lineno: Number(match[3]), colno: Number(match[4]), in_app: !match[2]!.includes("node_modules") } : { function: scrubString(line.trim()) };
  });
}

/** Sends one error to Sentry. Never throws; resolves to the event id (or null if disabled). */
export async function captureServerError(error: unknown, area: Area, extra: Record<string, unknown> = {}): Promise<string | null> {
  const dsn = serverDsn();
  if (!dsn) return null;
  try {
    const { key, host, projectId, protocol } = parseDsn(dsn);
    const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Non-error thrown");
    const eventId = crypto.randomUUID().replace(/-/g, "");
    const event = scrubEvent({
      event_id: eventId,
      timestamp: Date.now() / 1000,
      platform: "node",
      level: "error",
      environment: environment(),
      release: process.env["SENTRY_RELEASE"] ?? process.env["VERCEL_GIT_COMMIT_SHA"],
      server_name: "hungry-z",
      tags: { area, runtime: process.env["TRIGGER_PROJECT_REF"] ? "trigger.dev" : "vercel" },
      extra,
      exception: { values: [{ type: err.name, value: err.message, stacktrace: { frames: frames(err.stack) } }] },
    });
    const envelope = `${JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn })}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(event)}`;
    const res = await fetch(`${protocol}//${host}/api/${projectId}/envelope/?sentry_key=${key}&sentry_version=7&sentry_client=hungry-z-server/1.0`, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope" },
      body: envelope,
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? eventId : null;
  } catch {
    return null;
  }
}

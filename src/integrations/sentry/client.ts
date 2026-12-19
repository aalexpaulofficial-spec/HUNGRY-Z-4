// Browser error + performance monitoring. Loaded lazily from the root route after hydration,
// only when VITE_SENTRY_DSN is set. The DSN is public by design; the auth token is build-only.
import * as Sentry from "@sentry/react";
import { scrubEvent } from "./scrub";

let started = false;

export function sentryEnvironment(): string {
  const explicit = import.meta.env["VITE_SENTRY_ENVIRONMENT"] as string | undefined;
  if (explicit) return explicit;
  if (import.meta.env.DEV) return "development";
  return typeof location !== "undefined" && /(^|\.)hungryz\.in$/.test(location.hostname) ? "production" : "preview";
}

export function initSentryClient(): void {
  const dsn = import.meta.env["VITE_SENTRY_DSN"] as string | undefined;
  if (started || !dsn || typeof window === "undefined") return;
  started = true;
  const environment = sentryEnvironment();
  Sentry.init({
    dsn,
    environment,
    release: import.meta.env["VITE_SENTRY_RELEASE"] as string | undefined,
    integrations: [Sentry.browserTracingIntegration()],
    // Performance sampling keeps usage within the free quota: 10% in production, all in dev/preview.
    tracesSampleRate: environment === "production" ? 0.1 : 1.0,
    tracePropagationTargets: [/^\//, /^https:\/\/(www\.)?hungryz\.in\/api/],
    ignoreErrors: ["ResizeObserver loop limit exceeded", "ResizeObserver loop completed with undelivered notifications", "AbortError", /Failed to fetch dynamically imported module/],
    beforeSend: (event) => scrubEvent(event as unknown as Record<string, unknown>) as unknown as typeof event,
    beforeSendTransaction: (event) => scrubEvent(event as unknown as Record<string, unknown>) as unknown as typeof event,
    beforeBreadcrumb: (breadcrumb) => (breadcrumb.category === "console" && breadcrumb.level !== "error" ? null : (scrubEvent(breadcrumb as unknown as Record<string, unknown>) as unknown as typeof breadcrumb)),
  });
}

/** Report a handled error with an area tag (auth, payment, upload, database, …). */
export function captureClientError(error: unknown, area: string, extra: Record<string, unknown> = {}): void {
  if (!started) return;
  Sentry.withScope((scope) => {
    scope.setTag("area", area);
    scope.setExtras(extra);
    Sentry.captureException(error);
  });
}

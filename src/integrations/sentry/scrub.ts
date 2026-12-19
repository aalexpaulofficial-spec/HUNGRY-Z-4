// Shared privacy scrubbing for every Sentry event (browser, server and Trigger.dev).
// Removes emails, phone numbers, card/UPI/bank numbers, tokens, keys, passwords, cookies,
// Razorpay signatures and HUNGRY Z canteen/owner codes before anything leaves the app.
const SECRET_KEYS = /pass(word)?|secret|token|authorization|cookie|signature|api[-_]?key|private|session|otp|code_hash|code_salt|card|cvv|upi|vpa|account_number|ifsc|bank|phone|email|razorpay_signature/i;
const PATTERNS: [RegExp, string][] = [
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[number]"],
  [/(?:\+?91[ -]?)?\b[6-9]\d{9}\b/g, "[phone]"],
  [/\b[\w.-]{2,}@[a-z]{2,}\b/gi, "[upi]"],
  [/\b(sk|pk|rzp|sntrys|tr_(?:dev|prod)_sk|private|npg)_[A-Za-z0-9_\-/+=]{6,}/g, "[key]"],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[jwt]"],
  [/postgres(ql)?:\/\/[^\s"']+/gi, "[database-url]"],
  [/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [redacted]"],
];

export function scrubString(value: string): string {
  return PATTERNS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
}

export function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[depth]";
  if (typeof value === "string") return scrubString(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, SECRET_KEYS.test(key) ? "[redacted]" : scrubValue(item, depth + 1)]));
  }
  return value;
}

/** Scrubs a Sentry event in place-safe way; also drops request bodies, cookies and user identity. */
export function scrubEvent<T extends Record<string, unknown>>(event: T): T {
  const copy = scrubValue(event) as T & { request?: Record<string, unknown>; user?: Record<string, unknown> };
  if (copy.request) { delete copy.request["data"]; delete copy.request["cookies"]; if (typeof copy.request["url"] === "string") copy.request["url"] = (copy.request["url"] as string).split("?")[0]; }
  if (copy.user) copy.user = copy.user["id"] ? { id: copy.user["id"] } : {};
  return copy;
}

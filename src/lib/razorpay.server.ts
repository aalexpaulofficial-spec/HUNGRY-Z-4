// Razorpay REST client (server-only). Keys are read from backend secrets at call time.
const API = "https://api.razorpay.com/v1";

export class RazorpayError extends Error {
  constructor(public status: number, public body: string) {
    super(`Razorpay request failed [${status}]: ${body.slice(0, 300)}`);
  }
  /** Razorpay's own code and sentence, exactly as sent. */
  get answer() {
    try {
      const { error } = JSON.parse(this.body) as { error?: { code?: string; description?: string } };
      return { code: error?.code ?? "", description: error?.description ?? "" };
    } catch { return { code: "", description: this.body.slice(0, 200) }; }
  }
}

export function razorpayKeys() {
  const keyId = (process.env["RAZORPAY_KEY_ID"] ?? "").trim();
  const keySecret = (process.env["RAZORPAY_KEY_SECRET"] ?? "").trim();
  return { keyId, keySecret, configured: Boolean(keyId && keySecret), testMode: keyId.startsWith("rzp_test_") };
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
  const { keyId, keySecret, configured } = razorpayKeys();
  if (!configured) throw new Error("Online payments aren't configured yet (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : null,
    // Never leaves a customer waiting for ever. A timeout is not an answer from Razorpay, so nothing is assumed about the money.
    signal: AbortSignal.timeout(12_000),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`[razorpay] ${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
    throw new RazorpayError(res.status, text);
  }
  return JSON.parse(text) as T;
}

export type RzpOrder = { id: string; amount: number; currency: string; receipt: string; status: string };
export type RzpPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  method?: string;
  email?: string;
  error_code?: string | null;
  error_description?: string | null;
  amount_refunded?: number;
  /** What Razorpay charged, in paise. `fee` already includes `tax` (GST). Set once the payment is captured. */
  fee?: number | null;
  tax?: number | null;
};
export type RzpRefund = {
  id: string;
  payment_id: string;
  amount: number;
  status: "pending" | "processed" | "failed";
  acquirer_data?: { rrn?: string | null; arn?: string | null; utr?: string | null } | null;
  /** Razorpay sends an empty list when there are none. */
  notes?: Record<string, string> | unknown[] | null;
  receipt?: string | null;
};

export async function createRazorpayOrder(p: { amountPaise: number; receipt: string; notes: Record<string, string> }) {
  try {
    return await call<RzpOrder>("POST", "/orders", { amount: p.amountPaise, currency: "INR", receipt: p.receipt.slice(0, 40), notes: p.notes });
  } catch (e) {
    const { raiseAlert } = await import("@/lib/alerts.server");
    // Refused keys never fix themselves. Anything else may be a short network problem.
    const refused = e instanceof RazorpayError && e.status === 401;
    await raiseAlert({ key: "razorpay-create-order", category: "payments", title: "Customers can't start online payments", detail: refused ? "Razorpay refuses the API keys. Check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel, then redeploy." : e instanceof Error ? e.message.slice(0, 300) : "Unknown error", emailAfter: refused ? 1 : 3 });
    throw e;
  }
}

export function fetchRazorpayPayment(paymentId: string) {
  return call<RzpPayment>("GET", `/payments/${encodeURIComponent(paymentId)}`);
}

/** Every payment attempt Razorpay has for one of its orders, newest first. */
export async function fetchRazorpayOrderPayments(razorpayOrderId: string) {
  const list = await call<{ items?: RzpPayment[] }>("GET", `/orders/${encodeURIComponent(razorpayOrderId)}/payments`);
  return list.items ?? [];
}

export function captureRazorpayPayment(paymentId: string, amountPaise: number) {
  return call<RzpPayment>("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency: "INR" });
}

/**
 * `receipt` makes this safe to repeat: Razorpay refuses a second refund with the same receipt on a payment.
 * A 403 "Access is forbidden" here is not about this request: Razorpay gives the same answer to a plain read of the
 * payment's refunds when the account or key has no access to refunds. A wrong key gets 401 instead.
 */
export function createRazorpayRefund(paymentId: string, amountPaise: number, notes: Record<string, string>, receipt: string) {
  return call<RzpRefund>("POST", `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, speed: "normal", notes, receipt: receipt.slice(0, 40) });
}

export function fetchRazorpayRefund(refundId: string) {
  return call<RzpRefund>("GET", `/refunds/${encodeURIComponent(refundId)}`);
}

export async function fetchRazorpayPaymentRefunds(paymentId: string) {
  return (await call<{ items?: RzpRefund[] }>("GET", `/payments/${encodeURIComponent(paymentId)}/refunds?count=100`)).items ?? [];
}

/** Not in Razorpay's public documentation, so it may be missing. Null then. */
export async function fetchRazorpayBalance() {
  const answer = await call<{ balance?: unknown }>("GET", "/balance").catch(() => null);
  return typeof answer?.balance === "number" ? answer.balance : null;
}

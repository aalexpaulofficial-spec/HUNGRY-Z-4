// Browser-side Razorpay Checkout loader. The result is only a hint — the server
// verifies every payment with Razorpay before an order is confirmed.

export type CheckoutParams = {
  orderId: string;
  orderNumber: string;
  razorpayOrderId: string;
  amount: number;
  currency: "INR";
  keyId: string;
  testMode: boolean;
  /** Seconds left to pay before the order is cancelled. */
  expiresIn: number;
  prefill: { name: string; email: string };
  /** For payments that are not food orders. */
  description?: string;
  notes?: Record<string, string>;
};

type RazorpaySuccess = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RazorpayFailure = { error?: { description?: string; metadata?: { payment_id?: string; order_id?: string } } };
type RazorpayInstance = { open: () => void; close?: () => void; on: (event: "payment.failed", cb: (r: RazorpayFailure) => void) => void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

/** The HUNGRY Z app logo, shown at the top of the payment window. */
export const CHECKOUT_LOGO = "https://www.hungryz.in/icons/razorpay-256.png";

let loading: Promise<void> | null = null;
export function loadRazorpay(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Payments run in the browser"));
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.body.appendChild(s);
  });
  return loading;
}

/**
 * Closes checkout even when its frame has crashed. Razorpay's own close() waits for the frame to
 * answer, so its overlay is removed here and the page is put back as it was before checkout opened.
 * That includes "inert": Razorpay sets it on everything else in the page, which then ignores every
 * tap, and takes it off only when its frame says it has closed.
 */
let restorePage: (() => void) | null = null;
export function closeRazorpay() {
  restorePage?.();
  restorePage = null;
}

function rememberPage(rzp: RazorpayInstance) {
  const headMetas = () => [...document.head.querySelectorAll('meta[name="viewport"], meta[name="theme-color"]')];
  const metas = headMetas().map((meta) => ({ meta, content: meta.getAttribute("content") ?? "" }));
  const styles = [document.body.style, document.documentElement.style].map((style) => ({ style, overflow: style.overflow, contain: style.contain }));
  const inert = [...document.body.children].filter((el) => el.hasAttribute("inert"));
  restorePage = () => {
    try { rzp.close?.(); } catch { /* The frame is already gone. */ }
    document.querySelectorAll(".razorpay-container").forEach((el) => el.remove());
    headMetas().forEach((meta) => { if (!metas.some((kept) => kept.meta === meta)) meta.remove(); });
    metas.forEach(({ meta, content }) => { meta.setAttribute("content", content); if (!meta.isConnected) document.head.append(meta); });
    [...document.body.children].forEach((el) => { if (!inert.includes(el)) el.removeAttribute("inert"); });
    styles.forEach(({ style, overflow, contain }) => { style.overflow = overflow; style.contain = contain; });
    // The script keeps a reference to the removed frame, so a later payment loads it fresh.
    document.querySelectorAll('script[src^="https://checkout.razorpay.com/"]').forEach((el) => el.remove());
    delete window.Razorpay;
    loading = null;
  };
}

export async function openRazorpay(
  p: CheckoutParams,
  h: { onSuccess: (r: RazorpaySuccess) => void; onFailed: (paymentId: string | undefined, reason: string) => void | Promise<void>; onDismiss: () => void },
) {
  await loadRazorpay();
  const rzp = new window.Razorpay!({
    key: p.keyId,
    amount: p.amount,
    currency: p.currency,
    order_id: p.razorpayOrderId,
    name: "HUNGRY Z",
    // Without this Razorpay shows the logo saved in the account. It must be a public https address.
    image: CHECKOUT_LOGO,
    description: p.description ?? `Order ${p.orderNumber}`,
    prefill: { name: p.prefill.name, email: p.prefill.email },
    notes: p.notes ?? { hungry_order_id: p.orderId },
    // Razorpay closes its window when the time to pay is over.
    timeout: Math.max(1, p.expiresIn),
    theme: { color: "#d92400" },
    handler: h.onSuccess,
    modal: { ondismiss: h.onDismiss, confirm_close: true },
  });
  rzp.on("payment.failed", (r) => {
    void h.onFailed(r.error?.metadata?.payment_id, r.error?.description ?? "Payment failed");
  });
  rememberPage(rzp);
  rzp.open();
}

// Watches an online payment from our side of the page.
//
// Razorpay Checkout runs in an iframe on another origin and reports the result by messaging this page.
// Phones can kill that iframe while the customer is in their UPI app. The browser then paints a dead
// grey frame and the message never comes, even though the payment went through. So while checkout is
// open we also ask our own server, and we cover the frame while a payment is being checked.

export type PaymentCheck = {
  state: "paid" | "processing" | "refunding" | "cancelled" | "unpaid";
  attempt?: { status: string; method: string | null };
};

export type PaymentWatch = {
  /** Shows the checking screen and keeps asking until there is a final answer or the time is up. */
  confirm: (ms?: number) => Promise<PaymentCheck | null>;
  stop: () => void;
};

const POLL_MS = 10_000;
const CONFIRM_POLL_MS = 2_000;
const RETURN_COVER_MS = 25_000;
const HINT_AFTER_MS = 25_000;
const GIVE_UP_MS = 35 * 60_000;

const isFinal = (check: PaymentCheck | null) => !!check && check.state !== "unpaid" && check.state !== "processing";
/** Attempts that finish outside Razorpay's window. Card attempts need that window for the OTP. */
const isPending = (check: PaymentCheck | null) =>
  check?.state === "processing" || (check?.attempt?.status === "created" && ["upi", "wallet"].includes(check.attempt.method ?? ""));

export function watchPayment(o: {
  check: () => Promise<PaymentCheck>;
  /** Razorpay has given a final answer. */
  onResolved: (check: PaymentCheck) => void;
  /** The customer closed an unpaid checkout from our screen. */
  onLeave: () => void;
  /** Seconds until an unpaid order is cancelled: ask for the final answer then. */
  expiresIn?: number;
  t?: (text: string) => string;
  /** What the unpaid screen says. Food orders by default. */
  words?: { unpaid: string; leave: string };
}): PaymentWatch {
  const t = o.t ?? ((text: string) => text);
  const root = document.createElement("div");
  root.className = "rd-paywatch";
  root.setAttribute("data-no-translate", "");
  document.body.append(root);

  let stopped = false;
  let hidden = document.visibilityState === "hidden";
  let inFlight: Promise<PaymentCheck | null> | null = null;
  let view = "";
  let confirming = false;
  let runId = 0;

  const button = (label: string, className: string, onClick: () => void) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = className;
    el.textContent = t(label);
    el.addEventListener("click", onClick);
    return el;
  };
  const show = (next: "none" | "hint" | "checking" | "unpaid") => {
    const key = next === "checking" && !navigator.onLine ? "offline" : next;
    if (stopped || view === key) return;
    view = key;
    root.replaceChildren();
    root.dataset["view"] = key;
    if (next === "none") return;
    // Razorpay uses the highest z-index too, so this must come after its window in the page.
    document.body.append(root);
    // Razorpay makes the rest of the page ignore taps while it is open. These buttons must still work.
    root.removeAttribute("inert");
    if (next === "hint") {
      root.append(button("Paid already? Check payment", "rd-paywatch-hint", () => void run(8_000, true)));
      return;
    }
    const panel = document.createElement("div");
    panel.className = "rd-paywatch-panel";
    panel.setAttribute("role", "status");
    const title = document.createElement("h2");
    const text = document.createElement("p");
    if (next === "checking") {
      const spinner = document.createElement("span");
      spinner.className = "rd-paywatch-spinner";
      spinner.setAttribute("aria-hidden", "true");
      title.textContent = t("Checking your payment");
      text.textContent = t(key === "offline" ? "You're offline. We'll check again when you're connected. Please don't pay again." : "This takes a few seconds. Please don't pay again.");
      panel.append(spinner, title, text);
    } else {
      title.textContent = t("No payment received yet");
      text.textContent = t(o.words?.unpaid ?? "If money was deducted, don't pay again. We'll confirm your order automatically.");
      const actions = document.createElement("div");
      actions.append(
        button("Back to payment", "rd-btn", () => show("hint")),
        button(o.words?.leave ?? "View my order", "rd-btn-outline", () => { if (!stopped) { stop(); o.onLeave(); } }),
      );
      panel.append(title, text, actions);
    }
    root.append(panel);
  };

  /** One request at a time. Null means the answer could not be fetched. */
  const poll = () => {
    inFlight ??= o.check().catch(() => null).then((result) => {
      inFlight = null;
      if (!stopped && result && isFinal(result)) {
        stop();
        o.onResolved(result);
      }
      return result;
    });
    return inFlight;
  };

  /** Covers checkout and keeps asking. Without `keep`, it uncovers as soon as no payment is in progress. */
  const run = async (ms: number, keep: boolean) => {
    const id = ++runId;
    confirming = true;
    const until = Date.now() + ms;
    show("checking");
    let last: PaymentCheck | null = null;
    while (!stopped && id === runId) {
      last = await poll();
      if (stopped || id !== runId || isFinal(last)) return last;
      if (last && !keep && !isPending(last)) break;
      if (Date.now() + CONFIRM_POLL_MS >= until) break;
      show("checking");
      await new Promise((done) => setTimeout(done, CONFIRM_POLL_MS));
    }
    if (!stopped && id === runId) {
      confirming = false;
      show(keep || isPending(last) || !last ? "unpaid" : "hint");
    }
    return last;
  };

  const onReturn = () => {
    if (document.visibilityState === "hidden") { hidden = true; return; }
    if (!hidden || stopped) return;
    hidden = false;
    if (!confirming) void run(RETURN_COVER_MS, false);
  };
  const onOnline = () => { if (!stopped) void poll(); };
  document.addEventListener("visibilitychange", onReturn);
  window.addEventListener("online", onOnline);
  const timer = setInterval(() => { if (document.visibilityState !== "hidden" && !confirming) void poll(); }, POLL_MS);
  // The frame can also die while it is on screen, which this page cannot detect.
  const hint = setTimeout(() => { if (!view) show("hint"); }, HINT_AFTER_MS);
  const deadline = o.expiresIn === undefined ? undefined : setTimeout(() => void run(15_000, true), o.expiresIn * 1000 + 300);
  const limit = setTimeout(() => clearInterval(timer), GIVE_UP_MS);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    clearTimeout(hint);
    clearTimeout(deadline);
    clearTimeout(limit);
    document.removeEventListener("visibilitychange", onReturn);
    window.removeEventListener("online", onOnline);
    root.remove();
  }

  return { confirm: (ms = 20_000) => run(ms, true), stop };
}

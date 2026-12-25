import { useEffect, useState } from "react";
import { LATE_SECONDS, counterSecondsLeft, orderCountdownEnd } from "@/lib/order-rules";

type DueOrder = Parameters<typeof orderCountdownEnd>[0] & { created_at: string; payment_due_at?: string | null };

/** The next moment something happens to an order by itself: its food time ends, its 10 extra minutes end, or its counter payment is due. */
export function nextDue(orders: DueOrder[], now: number): number | null {
  let soonest: number | null = null;
  for (const order of orders) {
    const end = order.status === "placed" || order.status === "preparing" ? orderCountdownEnd(order) : null;
    const moments = order.status === "pending_payment" ? [now + counterSecondsLeft(order, now) * 1000] : end === null ? [] : [end, end + LATE_SECONDS * 1000];
    for (const at of moments) if (at > now && (soonest === null || at < soonest)) soonest = at;
  }
  return soonest;
}

/** Asks the server at exactly those moments, so the screens change at once. The database does the same by itself when no app is open. */
export function useDueSync(orders: DueOrder[], sync: () => Promise<unknown>) {
  const [round, setRound] = useState(0);
  const due = nextDue(orders, Date.now());
  const second = due === null ? null : Math.round(due / 1000);
  useEffect(() => {
    if (second === null) return;
    const timer = window.setTimeout(() => { void sync().catch(() => null); setRound((n) => n + 1); }, Math.max(1500, second * 1000 - Date.now() + 1500));
    return () => window.clearTimeout(timer);
  }, [second, round, sync]);
}

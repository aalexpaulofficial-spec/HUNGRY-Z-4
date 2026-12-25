// Orders with dishes from more than one counter. Client-safe. The database makes counter_parts when the order is placed (0064).
import { counterKey, sameCounter } from "@/lib/canteen-staff";

export type CollectionMode = "common" | "individual";
/** What one counter makes for an order, and how far it is. */
export type CounterPart = { counter: string; items: string[]; ready_at: string | null; ready_by?: string | null; collected_at: string | null };
type WithParts = { counter?: string | null; counter_parts?: unknown; collection_mode?: string | null };

export const partsOf = (o: WithParts): CounterPart[] => Array.isArray(o.counter_parts) ? o.counter_parts as CounterPart[] : [];
export const eachCounter = (o: WithParts) => o.collection_mode === "individual" && partsOf(o).length > 1;
export const partAt = (o: WithParts, counter: string) => partsOf(o).find((part) => sameCounter(part.counter, counter));
/** Has work for this counter. An ordinary order belongs to one counter. */
export const hasCounter = (o: WithParts, counter: string) => sameCounter(o.counter, counter) || !!partAt(o, counter);
/** The counter that takes the payment and, with a common counter, hands everything over. */
export const isMainCounter = (o: WithParts, counter: string) => sameCounter(o.counter, counter);
export const linesOfPart = <T extends { id?: string | undefined }>(lines: T[], part: CounterPart | undefined) => part ? lines.filter((line) => !line.id || part.items.includes(line.id)) : lines;
/** Counters that did not say Ready, or did not give their food yet. */
export const openCounters = (o: WithParts, field: "ready_at" | "collected_at") => partsOf(o).filter((part) => !part[field]).map((part) => part.counter);
/** Where the customer has to go now: "Counter 1", or "Counter 1 + Drinks" when each counter gives its own dishes. */
export function collectAt(o: WithParts): string {
  const open = eachCounter(o) ? openCounters(o, "collected_at") : [];
  return open.length ? open.join(" + ") : eachCounter(o) ? partsOf(o).map((part) => part.counter).join(" + ") : o.counter ?? "";
}
/** Every counter an order has work for, once each. */
export const countersOf = (o: WithParts) => partsOf(o).length ? [...new Map(partsOf(o).map((part) => [counterKey(part.counter), part.counter])).values()] : [o.counter || "Counter 1"];

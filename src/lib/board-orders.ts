import { supabase } from "@/integrations/supabase/client";
import { orderLane } from "@/lib/order-rules";

type BoardOrder = { id: string; created_at: string; status: string; payment_method?: string | null; payment_status?: string | null; completion_workflow?: string | null; food_received_confirmed_at?: string | null };

/** Online orders cancelled because they were never paid. The kitchen never received them, so they are not listed or counted. */
export const NOT_ABANDONED_CHECKOUT = "status.neq.cancelled,payment_status.not.in.(pending,failed)";
const FINISHED_KEPT = 100;
const PAGE = 1000;

/** Someone still has to do something: take the money, cook, hand over, or give counter money back. */
export const isOpenOrder = (order: BoardOrder) =>
  ["payment", "new", "awaiting"].includes(orderLane(order)) || (order.payment_method === "counter" && order.payment_status === "refund_pending");

/** Newest first. Every open order stays, however busy the day is; only finished ones are limited. */
export function boardOrders<T extends BoardOrder>(orders: T[]): T[] {
  let finished = 0;
  return [...orders].sort((a, b) => b.created_at.localeCompare(a.created_at)).filter((order) => isOpenOrder(order) || ++finished <= FINISHED_KEPT);
}

/** All open orders of the canteen and its newest finished ones, or null when they could not be loaded. */
export async function loadBoardOrders<T extends BoardOrder>(canteenId: string): Promise<T[] | null> {
  const all = () => supabase.from("orders").select("*").eq("canteen_id", canteenId);
  const open = async () => {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await all()
        .or("status.in.(pending_payment,placed,preparing,ready),and(payment_method.eq.counter,payment_status.eq.refund_pending)")
        // Orders completed the old way kept their status. They are finished.
        .or("completion_workflow.is.null,completion_workflow.neq.printed,food_received_confirmed_at.is.null,payment_status.eq.refund_pending")
        .order("created_at", { ascending: false }).order("id").range(from, from + PAGE - 1);
      if (error) return null;
      rows.push(...((data ?? []) as unknown as T[]));
      if ((data ?? []).length < PAGE) return rows;
    }
  };
  const [waiting, newest] = await Promise.all([open(), all().or(NOT_ABANDONED_CHECKOUT).order("created_at", { ascending: false }).limit(FINISHED_KEPT)]);
  if (!waiting || newest.error) return null;
  return boardOrders([...new Map([...((newest.data ?? []) as unknown as T[]), ...waiting].map((order) => [order.id, order])).values()]);
}

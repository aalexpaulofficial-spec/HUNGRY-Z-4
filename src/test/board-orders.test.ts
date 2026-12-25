import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; created_at: string; status: string; payment_method: string; payment_status: string };
const m = vi.hoisted(() => ({ open: [] as unknown[], newest: [] as unknown[], failed: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q: Record<string, unknown> = {};
  for (const step of ["select", "eq", "or", "order"]) q[step] = () => q;
  q.range = async (from: number, to: number) => ({ data: m.open.slice(from, to + 1), error: m.failed ? { message: "down" } : null });
  q.limit = async (n: number) => ({ data: m.newest.slice(0, n), error: null });
  return q;
} } }));
import { boardOrders, loadBoardOrders } from "@/lib/board-orders";

const row = (n: number, status: string, more: Partial<Row> = {}): Row => ({ id: `o${n}`, created_at: new Date(1_800_000_000_000 + n * 1000).toISOString(), status, payment_method: "razorpay", payment_status: "paid", ...more });
const finished = Array.from({ length: 250 }, (_, i) => row(5000 + i, "collected"));

describe("the owner's order board on a busy day", () => {
  beforeEach(() => { m.failed = false; });
  it("keeps every open order, however many newer ones there are, and only the newest 100 finished ones", () => {
    const open = [row(1, "preparing"), row(2, "ready"), row(3, "placed"), row(4, "pending_payment", { payment_method: "counter", payment_status: "unpaid" }),
      row(5, "cancelled", { payment_method: "counter", payment_status: "refund_pending" })];
    const shown = boardOrders([...open, ...finished]);
    expect(shown).toHaveLength(105);
    expect(shown.slice(-5).map((o) => o.id)).toEqual(["o5", "o4", "o3", "o2", "o1"]);
    expect(shown[0]!.id).toBe("o5249");
  });
  it("loads all open orders, also more than one page, once each", async () => {
    m.open = Array.from({ length: 1200 }, (_, i) => row(i, "placed"));
    m.newest = [...finished].reverse().concat(row(1, "placed"));
    const shown = (await loadBoardOrders<Row>("c1"))!;
    expect(shown.filter((o) => o.status === "placed")).toHaveLength(1200);
    expect(shown.filter((o) => o.status === "collected")).toHaveLength(100);
    expect(new Set(shown.map((o) => o.id)).size).toBe(1300);
  });
  it("says when loading failed, so the orders on screen stay", async () => {
    m.failed = true;
    expect(await loadBoardOrders("c1")).toBeNull();
  });
});

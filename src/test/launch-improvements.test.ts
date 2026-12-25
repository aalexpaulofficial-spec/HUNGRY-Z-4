import { describe, expect, it, vi } from "vitest";
import { collectAt, countersOf, eachCounter, hasCounter, isMainCounter, linesOfPart, openCounters, partAt } from "@/lib/counter-parts";
import { canRecoverPayment, recoverPayment } from "@/lib/order-rules";
import { mergeBills } from "@/lib/analytics-report-data";
import { smallerPhoto } from "@/lib/smaller-photo";

const part = (counter: string, items: string[], done: { ready?: boolean; given?: boolean } = {}) => ({ counter, items, ready_at: done.ready ? "x" : null, collected_at: done.given ? "x" : null });

describe("an order from several counters", () => {
  const order = { counter: "Counter 1", collection_mode: "individual", counter_parts: [part("Counter 1", ["d"], { ready: true, given: true }), part("Drinks", ["t"], { ready: true })] };
  it("sends the customer only to counters that still have food", () => {
    expect(collectAt(order)).toBe("Drinks");
    expect(collectAt({ ...order, collection_mode: "common" })).toBe("Counter 1");
    expect(collectAt({ ...order, counter_parts: order.counter_parts.map((p) => ({ ...p, collected_at: "x" })) })).toBe("Counter 1 + Drinks");
    expect(openCounters(order, "collected_at")).toEqual(["Drinks"]);
  });
  it("gives each counter its own dishes, however its name is typed", () => {
    expect(hasCounter(order, " drinks ")).toBe(true);
    expect(isMainCounter(order, "Drinks")).toBe(false);
    expect(linesOfPart([{ id: "d" }, { id: "t" }], partAt(order, "Drinks"))).toEqual([{ id: "t" }]);
    expect(countersOf(order)).toEqual(["Counter 1", "Drinks"]);
  });
  it("leaves an ordinary order as it was", () => {
    const plain = { counter: "Counter 2", counter_parts: null, collection_mode: null };
    expect([eachCounter(plain), collectAt(plain), hasCounter(plain, "Counter 2"), hasCounter(plain, "Counter 1"), countersOf(plain)]).toEqual([false, "Counter 2", true, false, ["Counter 2"]]);
  });
});

describe("a counter payment confirmed too late", () => {
  const order = { order_number: "HG-1", total: 60 };
  it("asks nothing of the server when the canteen says no", async () => {
    const send = vi.fn();
    expect(await recoverPayment(order, () => false, send)).toBe("");
    expect(send).not.toHaveBeenCalled();
  });
  it("records a refund only after a second yes", async () => {
    const send = vi.fn(async (refund: boolean) => ({ result: refund ? "refund" as const : "closed" as const }));
    expect(await recoverPayment(order, (question) => question.startsWith("Did you receive"), send)).toBe("");
    expect(send.mock.calls).toEqual([[false]]);
    expect(await recoverPayment(order, () => true, send)).toContain("Give the money back after HUNGRY Z approves the refund");
    expect(send.mock.calls.slice(1)).toEqual([[false], [true]]);
  });
  it("says when it was already confirmed", async () => {
    expect(await recoverPayment(order, () => true, async () => ({ result: "already_paid" }))).toBe("HG-1: this payment was already confirmed.");
  });
  it("is never offered for online orders or other cancellations", () => {
    const late = { status: "cancelled", payment_method: "counter", payment_status: "unpaid", cancel_reason: "payment_timeout", payment_due_at: new Date().toISOString(), updated_at: new Date().toISOString() } as unknown as Parameters<typeof canRecoverPayment>[0];
    expect(canRecoverPayment(late)).toBe(true);
    for (const change of [{ payment_method: "razorpay" }, { cancel_reason: "canteen" }, { payment_status: "paid" }, { status: "placed" }]) expect(canRecoverPayment({ ...late, ...change } as typeof late)).toBe(false);
  });
});

describe("offline bills from every device", () => {
  const bill = (id: string, at: string, total = 10) => ({ id, number: id, createdAt: at, subtotal: total, total, paymentMethod: "cash", paymentStatus: "paid", lines: [] });
  it("count once when a bill is on this device and already sent", () => {
    const merged = mergeBills([bill("a", "2026-12-25T05:00:00Z"), bill("b", "2026-12-25T07:00:00Z")], [bill("a", "2026-12-25T05:00:00Z"), bill("c", "2026-12-25T06:00:00Z"), bill("old", "2026-12-20T06:00:00Z")], new Date("2026-12-25T00:00:00Z"), new Date("2026-12-26T00:00:00Z"));
    expect(merged.map((b) => b.id)).toEqual(["b", "c", "a"]);
    expect(merged.reduce((sum, b) => sum + b.total, 0)).toBe(30);
  });
});

describe("new food photos", () => {
  const file = (size: number, type = "image/jpeg") => new File([new Uint8Array(size)], "dosa.jpg", { type });
  const browser = (sizes: Record<string, number | null>) => {
    const drawn = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 4000, height: 3000, close: () => undefined }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: drawn } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done, type) {
      const size = sizes[type!];
      done(size == null ? new Blob([new Uint8Array(9_000_000)], { type: "image/png" }) : new Blob([new Uint8Array(size)], { type: type! }));
    });
    return drawn;
  };
  it("are made lighter without cropping", async () => {
    const drawn = browser({ "image/webp": 90_000 });
    const small = await smallerPhoto(file(5_000_000));
    expect([small.size, small.type]).toEqual([90_000, "image/webp"]);
    expect(drawn.mock.calls[0]!.slice(1)).toEqual([0, 0, 1280, 960]);
  });
  it("stay JPEG on phones that can't write WebP", async () => {
    browser({ "image/webp": null, "image/jpeg": 200_000 });
    expect((await smallerPhoto(file(5_000_000))).type).toBe("image/jpeg");
  });
  it("are sent as they are when they are small, can't be read, or would grow", async () => {
    browser({ "image/webp": 9_000_000 });
    for (const original of [file(50_000), file(5_000_000)]) expect(await smallerPhoto(original)).toBe(original);
    vi.stubGlobal("createImageBitmap", async () => { throw new Error("unreadable"); });
    const original = file(5_000_000);
    expect(await smallerPhoto(original)).toBe(original);
  });
});

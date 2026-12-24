import { afterEach, describe, expect, it, vi } from "vitest";
import { offlineReport, onlineReport, orderMoney, trendPoints, type ReportBill, type ReportOrder, type ReportRefund } from "@/lib/analytics-report";
import { layoutReport, renderReportPdf, reportFilename } from "@/lib/analytics-report-pdf";

const period = { start: new Date(2026, 11, 1), end: new Date(2027, 0, 1) };
const now = new Date(2026, 11, 23, 12);
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();
let n = 0;
const order = (o: Partial<ReportOrder>): ReportOrder => ({ id: `o${++n}`, order_number: `HG-${n}`, created_at: at(5), total: 100, subtotal: 100, discount: 0, status: "collected", payment_status: "paid", payment_method: "razorpay", lines: [{ id: "m1", name: "Dosa", price: 60, qty: 1 }, { id: "m2", name: "Coffee", price: 20, qty: 2 }], ...o });
const refund = (o: ReportOrder, amount: number, status = "processed"): ReportRefund => ({ order_id: o.id, amount, status, processed_at: at(8), created_at: at(7) });
const card = (r: ReturnType<typeof onlineReport>, label: string) => r.cards.find((c) => c.label === label)?.value;
const table = (r: ReturnType<typeof onlineReport>, title: string) => r.tables.find((t) => t.title === title)!;

describe("online report", () => {
  const paid = order({ total: 90, discount: 10 }), counter = order({ payment_method: "counter", total: 100 });
  const refunded = order({ status: "cancelled", payment_status: "refunded" }), waiting = order({ status: "cancelled", payment_status: "refund_pending" });
  const part = order({ total: 100 }), abandoned = order({ status: "cancelled", payment_status: "failed" }), outside = order({ created_at: new Date(2027, 0, 1).toISOString() });
  const report = onlineReport([paid, counter, refunded, waiting, part, abandoned, outside], [refund(refunded, 100), refund(part, 40), refund(waiting, 100, "requested")], [{ id: "m1", category: "Meals" }, { id: "m2", category: "Drinks" }], period, now);

  it("takes refunds off the revenue and keeps to the chosen dates", () => {
    expect(card(report, "Payments received")).toBe("₹490");
    expect(card(report, "Refunded")).toBe("₹140");
    expect(card(report, "Refund in progress")).toBe("₹100");
    expect(card(report, "Net revenue")).toBe("₹250");
    expect(card(report, "Total orders")).toBe("6");
    expect(card(report, "Completed orders")).toBe("3");
    expect(card(report, "Cancelled orders")).toBe("3");
    expect(JSON.stringify(report)).not.toContain(outside.order_number);
  });

  it("gives every table the same net revenue", () => {
    expect(table(report, "Payment details").total!.at(-1)).toBe("₹250");
    expect(table(report, "Daily summary").total!.at(-1)).toBe("₹250");
    expect(table(report, "Sales breakdown").total![3]).toBe("₹250");
    expect(table(report, "Transaction history").total!.at(-1)).toBe("₹250");
    expect(report.trend.points.reduce((t, p) => t + p.amount, 0)).toBe(250);
    expect(report.statement.rows.map((r) => r[1])).toEqual(["₹500", "-₹10", "₹490", "-₹140", "-₹100", "₹250"]);
    expect(table(report, "Transaction history").rows).toHaveLength(6);
  });

  it("treats a cancelled paid order as owed until the refund is refused", () => {
    const o = order({ status: "cancelled" });
    expect(orderMoney(o, [])).toMatchObject({ owed: 100, net: 0 });
    expect(orderMoney(o, [refund(o, 100, "rejected")])).toMatchObject({ owed: 0, net: 100 });
  });
});

describe("offline report", () => {
  const bill = (id: string, total: number, paymentStatus: string, paymentMethod: string): ReportBill => ({ id, number: `POS-${id}`, createdAt: at(6), lines: [{ name: "Tea", qty: 2, price: total / 2 }], subtotal: total, total, paymentStatus, paymentMethod });
  it("counts only paid bills as collected", () => {
    const report = offlineReport([bill("A", 40, "paid", "cash"), bill("B", 60, "paid", "upi"), bill("C", 30, "unpaid", "cash")], period, "device", now);
    expect(card(report, "Collected revenue")).toBe("₹100");
    expect(card(report, "Outstanding")).toBe("₹30");
    expect(table(report, "Payment details").rows.map((r) => r[2])).toEqual(["₹40", "₹60", "₹0"]);
    expect(report.notes[0]).toContain("only the bills on this device");
  });
});

describe("chart steps", () => {
  it("uses hours, days, weeks or months, without days that have not come yet", () => {
    const day = (days: number) => trendPoints([], { start: new Date(2026, 0, 1), end: new Date(2026, 0, 1 + days) }, now);
    expect([day(1), day(31), day(90), day(365)].map((t) => [t.step, t.points.length])).toEqual([["hour", 24], ["day", 31], ["week", 14], ["month", 12]]);
    expect(trendPoints([], period, now).points).toHaveLength(23);
  });
});

describe("report PDF", () => {
  afterEach(() => vi.restoreAllMocks());
  const words: { page: number; value: string; y: number }[] = [];
  let page = 0;
  const context = new Proxy({ measureText: (t: string) => ({ width: t.length * 8 }), setTransform: () => { page += 1; }, fillText: (value: string, _x: number, y: number) => words.push({ page, value, y }) } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => undefined), set: () => true });
  const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: () => "data:image/jpeg;base64,/9j/2Q==" } as unknown as HTMLCanvasElement;

  it("numbers every page, repeats table headings and prints every order inside the page", async () => {
    const orders = Array.from({ length: 130 }, (_, i) => order({ created_at: at(1 + (i % 22)) }));
    const report = onlineReport(orders, [], [], period, now);
    const pages = layoutReport(context as unknown as CanvasRenderingContext2D, report).length;
    const pdf = await renderReportPdf(report, { canteenName: "South Canteen", generatedAt: now }, canvas);
    expect(pdf.type).toBe("application/pdf");
    expect(words.filter((w) => /^Page \d+ of/.test(w.value)).map((w) => w.value)).toEqual(Array.from({ length: pages }, (_, i) => `Page ${i + 1} of ${pages}`));
    for (let p = 1; p <= pages; p++) expect(words.some((w) => w.page === p && w.value === "HUNGRY Z  ·  A FLAMESONE Product")).toBe(true);
    for (const o of orders) expect(words.filter((w) => w.value === o.order_number)).toHaveLength(1);
    expect(words.some((w) => w.value === "Transaction history, continued")).toBe(true);
    expect(words.filter((w) => !/^Page|FLAMESONE|hungryz/.test(w.value)).every((w) => w.y < 1754 - 78)).toBe(true);
    expect(words.some((w) => w.value === "South Canteen")).toBe(true);
    expect(words.some((w) => w.value === "01 Dec 2026 to 31 Dec 2026")).toBe(true);
  });

  it("still makes a report when nothing was sold", async () => {
    words.length = 0;
    await renderReportPdf(offlineReport([], period, "all", now), { canteenName: "South Canteen", generatedAt: now }, canvas);
    expect(words.some((w) => w.value === "No bills in this period.")).toBe(true);
  });

  it("names the file after the canteen, channel and dates", () => {
    expect(reportFilename("ONLINE", "South Canteen", period.start, period.end)).toBe("HUNGRYZ-South-Canteen-ONLINE-2026-12-01_to_2026-12-31.pdf");
    expect(reportFilename("OFFLINE", "ತಿಂಡಿ", new Date(2026, 11, 5), new Date(2026, 11, 6))).toBe("HUNGRYZ-Canteen-OFFLINE-2026-12-05.pdf");
  });
});

describe("app orders by payment method", () => {
  it("counts a counter order only after its payment, and shows parcel packaging on its own line", () => {
    const waiting = order({ status: "pending_payment", payment_status: "unpaid", payment_method: "counter" });
    const expired = order({ status: "cancelled", payment_status: "unpaid", payment_method: "counter" });
    const parcel = order({ payment_method: "counter", subtotal: 100, parcel_charge: 10, total: 110 });
    const upi = order({ payment_method: "razorpay", total: 50, subtotal: 50 });
    const kept = order({ status: "uncollected", payment_method: "counter", total: 40, subtotal: 40 });
    const report = onlineReport([waiting, expired, parcel, upi, kept], [], [], period, now);
    expect(card(report, "Net revenue")).toBe("₹200");
    expect(table(report, "Payment details").rows.map((r) => [r[0], r[1], r[4]])).toEqual([["Online (Razorpay)", "1", "₹50"], ["Pay at Counter", "2", "₹150"]]);
    expect(table(report, "Sales breakdown").rows.find((r) => r[0] === "Parcel packaging")).toEqual(["Parcel packaging", "Packaging", "1", "₹10", "5.0%"]);
    expect(table(report, "Sales breakdown").total![3]).toBe("₹200");
    expect(report.statement.rows.map((r) => r.slice(0, 2))).toContainEqual(["Parcel packaging charges", "₹10"]);
    expect(table(report, "Daily summary").total![1]).toBe("3");
    expect(report.donuts[0]!.parts).toEqual([["Completed", 2], ["In progress", 1], ["Uncollected", 1], ["Cancelled", 1]]);
  });
});

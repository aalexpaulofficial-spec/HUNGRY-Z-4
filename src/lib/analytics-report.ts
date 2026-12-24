// The numbers in the downloadable Online and Offline reports. Only counts and sums: analytics-report-pdf.ts draws them.
import { formatAnalyticsDateRange } from "@/lib/analytics-date-range";

export type ReportOrder = {
  id: string; order_number: string; created_at: string; total: number; subtotal: number; discount: number; parcel_charge?: number; status: string; payment_status: string; payment_method: string;
  lines: { id?: string; name: string; price?: number; qty: number }[]; completion_workflow?: string | null; food_received_confirmed_at?: string | null;
};
export type ReportRefund = { order_id: string | null; amount: number; status: string; source?: string | null; razorpay_refund_id?: string | null; processed_at?: string | null; created_at: string };
export type ReportBill = { id: string; number: string; createdAt: string; lines: { name: string; qty: number; price: number }[]; subtotal: number; total: number; paymentMethod: string; paymentStatus: string };
type Period = { start: Date; end: Date };

export type ReportTable = { title: string; note?: string; columns: { label: string; width: number; right?: boolean }[]; rows: string[][]; total?: string[]; empty: string };
export type Report = {
  channel: "ONLINE" | "OFFLINE"; period: string;
  cards: { label: string; value: string; hint?: string; main?: boolean }[];
  statement: { title: string; rows: [label: string, value: string, strong?: boolean][] };
  trend: { title: string; countLabel: string; points: { label: string; amount: number; count: number }[] };
  donuts: { title: string; parts: [name: string, count: number][] }[];
  bars: { title: string; empty: string; rows: { name: string; amount: number; detail: string }[] }[];
  hours: { title: string; counts: number[] };
  tables: ReportTable[];
  notes: string[];
};

const paise = (value: number) => Math.round(value * 100) / 100;
export const rupees = (value: number) => { const v = paise(value); return `${v < 0 ? "-" : ""}₹${Math.abs(v).toLocaleString("en-IN", Number.isInteger(v) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
const number = (value: number) => value.toLocaleString("en-IN");
const sum = <T,>(rows: T[], of: (row: T) => number) => rows.reduce((total, row) => total + of(row), 0);
const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–");
const date = (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", options).format(value);
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayName = (d: Date) => date(d, { day: "2-digit", month: "short", year: "numeric" });
const moment = (value: string) => { const d = new Date(value); return `${date(d, { day: "2-digit", month: "short", year: "2-digit" })}, ${date(d, { hour: "numeric", minute: "2-digit" })}`; };
const words = (value: string) => value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const inPeriod = (value: string, { start, end }: Period) => { const t = Date.parse(value); return t >= start.getTime() && t < end.getTime(); };

/** The steps of the chart: hours for one day, then days, weeks or months, with quiet ones shown as zero. */
export function trendPoints(entries: { at: string; amount: number; counts: boolean }[], period: Period, now = new Date()) {
  const days = Math.round((period.end.getTime() - period.start.getTime()) / 864e5);
  const step = days <= 1 ? "hour" : days <= 31 ? "day" : days <= 125 ? "week" : "month";
  const floor = (d: Date) => step === "hour" ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours())
    : step === "month" ? new Date(d.getFullYear(), d.getMonth(), 1)
    : new Date(d.getFullYear(), d.getMonth(), d.getDate() - (step === "week" ? (d.getDay() + 6) % 7 : 0));
  const next = (d: Date) => step === "hour" ? new Date(d.getTime() + 36e5) : step === "month" ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : new Date(d.getFullYear(), d.getMonth(), d.getDate() + (step === "week" ? 7 : 1));
  const name = (d: Date) => step === "hour" ? date(d, { hour: "numeric" }) : step === "month" ? date(d, { month: "short", year: "2-digit" }) : date(d, { day: "numeric", month: "short" });
  const points = new Map<number, { label: string; amount: number; count: number }>();
  // Days that have not come yet are not shown as days without sales.
  const last = Math.min(period.end.getTime(), Math.max(now.getTime() + 1, period.start.getTime() + 1, ...entries.map((e) => Date.parse(e.at) + 1)));
  for (let d = floor(period.start); d.getTime() < last; d = next(d)) points.set(d.getTime(), { label: name(d), amount: 0, count: 0 });
  for (const e of entries) {
    const point = points.get(floor(new Date(e.at)).getTime());
    if (point) { point.amount += e.amount; point.count += e.counts ? 1 : 0; }
  }
  return { step, points: [...points.values()] };
}

function daily(rows: { at: string; counts: boolean; values: number[] }[]) {
  const days = new Map<string, { day: Date; count: number; values: number[] }>();
  for (const row of rows) {
    const d = new Date(row.at), key = dayKey(d);
    const day = days.get(key) ?? { day: d, count: 0, values: row.values.map(() => 0) };
    day.count += row.counts ? 1 : 0;
    row.values.forEach((v, i) => { day.values[i] = day.values[i]! + v; });
    days.set(key, day);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, day]) => day);
}

/** Shares a sale's real income between its dishes, so the dishes always add up to the revenue. */
function sell(sales: { net: number; lines: { id?: string; name: string; price?: number; qty: number }[] }[], categoryOf: (id?: string) => string) {
  const items = new Map<string, { name: string; category: string; quantity: number; amount: number }>();
  for (const sale of sales) {
    const lines = (Array.isArray(sale.lines) ? sale.lines : []).filter((l) => l && Number(l.qty) > 0);
    const gross = sum(lines, (l) => Math.max(0, Number(l.price) || 0) * Number(l.qty));
    for (const l of lines) {
      const key = l.id || l.name;
      const item = items.get(key) ?? { name: l.name || "Unnamed item", category: categoryOf(l.id), quantity: 0, amount: 0 };
      item.quantity += Number(l.qty);
      item.amount += gross > 0 ? (sale.net * Math.max(0, Number(l.price) || 0) * Number(l.qty)) / gross : 0;
      items.set(key, item);
    }
  }
  return [...items.values()].sort((a, b) => b.amount - a.amount || b.quantity - a.quantity || a.name.localeCompare(b.name));
}
const itemText = (lines: { name: string; qty: number }[]) => (Array.isArray(lines) ? lines : []).map((l) => `${l.qty}× ${l.name}`).join(", ") || "–";
const hoursOf = (times: string[]) => { const counts = Array.from({ length: 24 }, () => 0); for (const t of times) { const h = new Date(t).getHours(); counts[h] = counts[h]! + 1; } return counts; };

/** What happened to one online order's money. */
export function orderMoney(order: ReportOrder, refunds: ReportRefund[]) {
  const total = Number(order.total) || 0;
  const received = ["paid", "refund_pending", "refunded"].includes(order.payment_status) ? total : 0;
  const confirmed = sum(refunds.filter((r) => r.status === "processed"), (r) => Number(r.amount) || 0);
  const refunded = Math.min(received, order.payment_status === "refunded" ? Math.max(confirmed, total) : confirmed);
  // Still to be returned: an approved refund, or money for a cancelled order that nobody has decided about yet.
  const refused = refunds.some((r) => r.status === "rejected") && !refunds.some((r) => ["requested", "processing", "failed"].includes(r.status));
  const owed = order.payment_status === "refund_pending" || (order.status === "cancelled" && refunded === 0 && !refused) ? received - refunded : 0;
  return { received, refunded, owed, net: received - refunded - owed };
}

const isComplete = (o: ReportOrder) => o.status === "collected" || (o.status !== "cancelled" && o.completion_workflow === "printed" && Boolean(o.food_received_confirmed_at));
const PAYMENT_NAMES: Record<string, string> = { paid: "Paid", refunded: "Refunded", refund_pending: "Refund in progress", failed: "Failed", pending: "Not paid", unpaid: "Not paid" };
const methodName = (o: ReportOrder) => (o.payment_method === "counter" ? "Pay at Counter" : "Online (Razorpay)");

export function onlineReport(all: ReportOrder[], refunds: ReportRefund[], menu: { id: string; category: string }[], period: Period, now = new Date()): Report {
  const orders = all.filter((o) => inPeriod(o.created_at, period)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const refundsOf = new Map<string, ReportRefund[]>();
  for (const r of refunds) if (r.order_id) refundsOf.set(r.order_id, [...(refundsOf.get(r.order_id) ?? []), r]);
  const rows = orders.map((o) => ({ o, ...orderMoney(o, refundsOf.get(o.id) ?? []) }));
  const received = sum(rows, (r) => r.received), refunded = sum(rows, (r) => r.refunded), owed = sum(rows, (r) => r.owed), net = sum(rows, (r) => r.net);
  const earning = rows.filter((r) => r.net > 0), paid = rows.filter((r) => r.received > 0);
  const completed = orders.filter(isComplete).length, cancelled = orders.filter((o) => o.status === "cancelled").length, uncollected = orders.filter((o) => o.status === "uncollected").length;
  const unpaidCancelled = orders.filter((o) => o.status === "cancelled" && ["pending", "failed", "unpaid"].includes(o.payment_status)).length;
  const active = orders.length - completed - cancelled - uncollected;
  const counts = (o: ReportOrder) => o.status !== "cancelled" && o.status !== "pending_payment" && o.payment_status !== "failed";
  const categories = new Map(menu.map((m) => [m.id, m.category]));
  // Packaging is income of its own, so dishes never look dearer than they are.
  const packaging = (r: (typeof rows)[number]) => (Number(r.o.total) > 0 ? (r.net * (Number(r.o.parcel_charge) || 0)) / Number(r.o.total) : 0);
  const packed = earning.filter((r) => packaging(r) > 0);
  const items = sell(earning.map((r) => ({ net: r.net - packaging(r), lines: r.o.lines })), (id) => (id && categories.get(id)) || "Uncategorised");
  if (packed.length) items.push({ name: "Parcel packaging", category: "Packaging", quantity: packed.length, amount: sum(packed, packaging) });
  const byCategory = [...items.reduce((map, i) => { const c = map.get(i.category) ?? { quantity: 0, amount: 0 }; map.set(i.category, { quantity: c.quantity + i.quantity, amount: c.amount + i.amount }); return map; }, new Map<string, { quantity: number; amount: number }>())].sort(([, a], [, b]) => b.amount - a.amount);
  const statuses = new Map<string, number>();
  for (const o of orders) { const name = PAYMENT_NAMES[o.payment_status] ?? words(o.payment_status); statuses.set(name, (statuses.get(name) ?? 0) + 1); }
  const trend = trendPoints(rows.map((r) => ({ at: r.o.created_at, amount: r.net, counts: counts(r.o) })), period, now);
  const refundRows = rows.filter((r) => r.refunded > 0 || r.owed > 0);
  return {
    channel: "ONLINE", period: formatAnalyticsDateRange(period.start, period.end),
    cards: [
      { label: "Net revenue", value: rupees(net), hint: "After refunds", main: true }, { label: "Payments received", value: rupees(received), hint: `${number(paid.length)} paid orders` },
      { label: "Refunded", value: rupees(refunded), hint: "Confirmed refunds" }, { label: "Refund in progress", value: rupees(owed), hint: "Not counted as revenue" },
      { label: "Total orders", value: number(orders.length) }, { label: "Completed orders", value: number(completed), hint: share(completed, orders.length) },
      { label: "Cancelled orders", value: number(cancelled), ...(unpaidCancelled ? { hint: `${number(unpaidCancelled)} never paid` } : {}) }, { label: "Average order value", value: rupees(earning.length ? Math.round(net / earning.length) : 0) },
    ],
    statement: { title: "How the revenue is calculated", rows: [
      ["Food ordered, before discounts", rupees(sum(paid, (r) => r.received + (Number(r.o.discount) || 0) - (Number(r.o.parcel_charge) || 0)))],
      ...(paid.some((r) => Number(r.o.parcel_charge) > 0) ? [["Parcel packaging charges", rupees(sum(paid, (r) => Number(r.o.parcel_charge) || 0))] as [string, string]] : []), ["Discounts", rupees(-sum(paid, (r) => Number(r.o.discount) || 0))],
      ["Payments received", rupees(received), true], ["Refunds confirmed", rupees(-refunded)], ["Refunds in progress", rupees(-owed)], ["Net revenue", rupees(net), true],
    ] },
    trend: { title: `Revenue and orders by ${trend.step}`, countLabel: "Orders", points: trend.points },
    donuts: [
      { title: "Order status", parts: [["Completed", completed], ["In progress", active], ["Uncollected", uncollected], ["Cancelled", cancelled]] },
      { title: "Payment status", parts: [...statuses].sort((a, b) => b[1] - a[1]) },
    ],
    bars: [
      { title: "Revenue by category", empty: "No paid food sales in this period.", rows: byCategory.slice(0, 7).map(([name, c]) => ({ name, amount: c.amount, detail: `${number(c.quantity)} sold` })) },
      { title: "Top food items", empty: "No paid food sales in this period.", rows: items.slice(0, 7).map((i) => ({ name: i.name, amount: i.amount, detail: `${number(i.quantity)} sold` })) },
    ],
    hours: { title: "Orders by hour of the day", counts: hoursOf(orders.filter((o) => counts(o)).map((o) => o.created_at)) },
    tables: [
      { title: "Payment details", columns: [{ label: "Payment method", width: 30 }, { label: "Paid orders", width: 14, right: true }, { label: "Received", width: 18, right: true }, { label: "Refunded", width: 18, right: true }, { label: "Net revenue", width: 20, right: true }], empty: "No payments in this period.",
        rows: ["Online (Razorpay)", "Pay at Counter"].map((name) => { const of = paid.filter((r) => methodName(r.o) === name); return [name, number(of.length), rupees(sum(of, (r) => r.received)), rupees(sum(of, (r) => r.refunded + r.owed)), rupees(sum(of, (r) => r.net))]; }).filter((r) => r[1] !== "0"),
        total: ["Total", number(paid.length), rupees(received), rupees(refunded + owed), rupees(net)], note: "Refunded includes refunds in progress." },
      { title: "Sales breakdown", columns: [{ label: "Food item", width: 38 }, { label: "Category", width: 24 }, { label: "Quantity", width: 11, right: true }, { label: "Revenue", width: 16, right: true }, { label: "Share", width: 11, right: true }], empty: "No paid food sales in this period.",
        rows: items.map((i) => [i.name, i.category, number(i.quantity), rupees(i.amount), share(i.amount, net)]), total: ["Total", "", number(sum(items, (i) => i.quantity)), rupees(sum(items, (i) => i.amount)), ""] },
      { title: "Daily summary", columns: [{ label: "Date", width: 28 }, { label: "Orders", width: 14, right: true }, { label: "Received", width: 19, right: true }, { label: "Refunded", width: 19, right: true }, { label: "Net revenue", width: 20, right: true }], empty: "No orders in this period.",
        rows: daily(rows.map((r) => ({ at: r.o.created_at, counts: counts(r.o), values: [r.received, r.refunded + r.owed, r.net] }))).map((d) => [dayName(d.day), number(d.count), ...d.values.map(rupees)]),
        total: ["Total", number(orders.filter(counts).length), rupees(received), rupees(refunded + owed), rupees(net)], note: "Cancelled orders and failed payments are not counted as orders here." },
      ...(refundRows.length ? [{ title: "Refunds", columns: [{ label: "Order ID", width: 20 }, { label: "Ordered on", width: 24 }, { label: "Refund status", width: 20 }, { label: "Confirmed on", width: 20 }, { label: "Amount", width: 16, right: true }], empty: "",
        rows: refundRows.map((r) => { const done = (refundsOf.get(r.o.id) ?? []).filter((x) => x.status === "processed" && x.processed_at).at(-1); return [r.o.order_number, moment(r.o.created_at), r.owed > 0 ? "In progress" : r.refunded < r.received ? "Partly refunded" : "Completed", done?.processed_at && r.owed === 0 ? dayName(new Date(done.processed_at)) : "–", rupees(r.refunded + r.owed)]; }),
        total: ["Total", "", "", "", rupees(refunded + owed)] }] : []),
      { title: "Transaction history", columns: [{ label: "Order ID", width: 14 }, { label: "Date and time", width: 18 }, { label: "Items", width: 27 }, { label: "Order", width: 11 }, { label: "Payment", width: 14 }, { label: "Total", width: 8, right: true }, { label: "Net", width: 8, right: true }], empty: "No orders in this period.",
        rows: rows.map((r) => [r.o.order_number, moment(r.o.created_at), itemText(r.o.lines), isComplete(r.o) ? "Completed" : words(r.o.status), `${PAYMENT_NAMES[r.o.payment_status] ?? words(r.o.payment_status)}${r.received ? `, ${r.o.payment_method === "counter" ? "counter" : "online"}` : ""}`, rupees(Number(r.o.total) || 0), rupees(r.net)]),
        total: ["Total", "", `${number(orders.length)} orders`, "", "", rupees(sum(orders, (o) => Number(o.total) || 0)), rupees(net)] },
    ],
    notes: ["Orders and their refunds are listed by the date of the order.", "Net revenue is every payment received, less confirmed refunds and refunds in progress. Razorpay's own fees apply to online payments only and are not deducted here.", "Pay at Counter money was paid directly to the canteen and confirmed by the canteen.", "Offline POS bills have their own report."],
  };
}

const METHODS: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card" };
export function offlineReport(all: ReportBill[], period: Period, source: "all" | "device", now = new Date()): Report {
  const bills = all.filter((b) => inPeriod(b.createdAt, period)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const paid = bills.filter((b) => b.paymentStatus === "paid"), unpaid = bills.filter((b) => b.paymentStatus !== "paid");
  const billed = sum(bills, (b) => b.total), revenue = sum(paid, (b) => b.total), due = sum(unpaid, (b) => b.total);
  const items = sell(bills.map((b) => ({ net: b.total, lines: b.lines })), () => "");
  const got = (b: ReportBill) => (b.paymentStatus === "paid" ? b.total : 0);
  const trend = trendPoints(bills.map((b) => ({ at: b.createdAt, amount: got(b), counts: true })), period, now);
  const quantity = sum(items, (i) => i.quantity);
  return {
    channel: "OFFLINE", period: formatAnalyticsDateRange(period.start, period.end),
    cards: [
      { label: "Collected revenue", value: rupees(revenue), hint: "Paid bills only", main: true }, { label: "Billed sales", value: rupees(billed), hint: "Paid and unpaid bills" },
      { label: "Outstanding", value: rupees(due), hint: `${number(unpaid.length)} unpaid bills` }, { label: "Average bill", value: rupees(bills.length ? Math.round(billed / bills.length) : 0) },
      { label: "Total bills", value: number(bills.length) }, { label: "Completed and paid", value: number(paid.length), hint: share(paid.length, bills.length) },
      { label: "Cancelled bills", value: "None recorded", hint: "Unprinted bills are not saved" }, { label: "Items sold", value: number(quantity) },
    ],
    statement: { title: "How the revenue is calculated", rows: [["Billed sales", rupees(billed)], ["Unpaid bills", rupees(-due)], ["Collected revenue", rupees(revenue), true]] },
    trend: { title: `Revenue and bills by ${trend.step}`, countLabel: "Bills", points: trend.points },
    donuts: [
      { title: "Payment status", parts: [["Paid", paid.length], ["Not paid", unpaid.length]] },
      { title: "Payment method, paid bills", parts: Object.entries(METHODS).map(([id, name]) => [name, paid.filter((b) => b.paymentMethod === id).length]) },
    ],
    bars: [
      { title: "Collected by payment method", empty: "No paid bills in this period.", rows: Object.entries(METHODS).map(([id, name]) => ({ name, of: paid.filter((b) => b.paymentMethod === id) })).filter((m) => m.of.length).map((m) => ({ name: m.name, amount: sum(m.of, (b) => b.total), detail: `${number(m.of.length)} bills` })) },
      { title: "Top food items, billed", empty: "No bills in this period.", rows: items.slice(0, 7).map((i) => ({ name: i.name, amount: i.amount, detail: `${number(i.quantity)} sold` })) },
    ],
    hours: { title: "Bills by hour of the day", counts: hoursOf(bills.map((b) => b.createdAt)) },
    tables: [
      { title: "Payment details", columns: [{ label: "Payment method", width: 34 }, { label: "Paid bills", width: 16, right: true }, { label: "Collected", width: 25, right: true }, { label: "Share", width: 25, right: true }], empty: "No payments in this period.",
        rows: Object.entries(METHODS).map(([id, name]) => { const of = paid.filter((b) => b.paymentMethod === id); return [name, number(of.length), rupees(sum(of, (b) => b.total)), share(sum(of, (b) => b.total), revenue)]; }), total: ["Total", number(paid.length), rupees(revenue), ""] },
      { title: "Sales breakdown", columns: [{ label: "Food item", width: 48 }, { label: "Quantity", width: 16, right: true }, { label: "Billed", width: 20, right: true }, { label: "Share", width: 16, right: true }], empty: "No bills in this period.",
        rows: items.map((i) => [i.name, number(i.quantity), rupees(i.amount), share(i.amount, billed)]), total: ["Total", number(quantity), rupees(sum(items, (i) => i.amount)), ""] },
      { title: "Daily summary", columns: [{ label: "Date", width: 28 }, { label: "Bills", width: 14, right: true }, { label: "Billed", width: 19, right: true }, { label: "Outstanding", width: 19, right: true }, { label: "Collected", width: 20, right: true }], empty: "No bills in this period.",
        rows: daily(bills.map((b) => ({ at: b.createdAt, counts: true, values: [b.total, b.total - got(b), got(b)] }))).map((d) => [dayName(d.day), number(d.count), ...d.values.map(rupees)]), total: ["Total", number(bills.length), rupees(billed), rupees(due), rupees(revenue)] },
      { title: "Transaction history", columns: [{ label: "Bill number", width: 17 }, { label: "Date and time", width: 20 }, { label: "Items", width: 33 }, { label: "Payment", width: 16 }, { label: "Total", width: 14, right: true }], empty: "No bills in this period.",
        rows: bills.map((b) => [b.number, moment(b.createdAt), itemText(b.lines), b.paymentStatus === "paid" ? `Paid, ${METHODS[b.paymentMethod] ?? b.paymentMethod}` : "Not paid", rupees(b.total)]), total: ["Total", "", `${number(bills.length)} bills`, "", rupees(billed)] },
    ],
    notes: [
      source === "all" ? "Includes the bills saved from every device of this canteen." : "HUNGRY Z could not be reached, so this report has only the bills on this device.",
      "Collected revenue counts paid bills only. An unpaid bill stays outstanding.", "Money returned at the counter is not recorded in HUNGRY Z. Online orders have their own report.",
    ],
  };
}

import { LEGAL_DOCUMENTS, type LegalPath } from "@/content/legal";
import { dashboardDate } from "@/lib/dashboard-language";
import type { MenuItem } from "@/lib/access";
import type { Order } from "@/components/canteen/OrderBoard";
import { ORDER_LABELS } from "@/lib/access";

/** What the dashboard's search can open. */
export type CanteenPlace = "overview" | "menu" | "orders" | "pos" | "events" | "staff" | "analytics" | "notifications" | "settings" | "help";
export type SearchTarget =
  | { type: "place"; tab: CanteenPlace; anchor?: string }
  | { type: "food"; id: string }
  | { type: "order"; order: Order }
  | { type: "bill"; bill: SearchBill }
  | { type: "held"; id: string }
  | { type: "event"; id: string }
  | { type: "action"; action: "feedback" | LegalPath };
export type SearchHit = { key: string; title: string; detail: string; target: SearchTarget; /** The owner's own data: never translated. */ raw?: boolean; rawDetail?: boolean };
export type SearchGroup = { label: "Pages" | "Settings" | "Food items" | "Online orders" | "Offline POS bills" | "Faculty events"; hits: SearchHit[] };

export type SearchBill = { id: string; createdAt: string; lines: { id: string; name: string; qty: number; price: number }[]; subtotal: number; total: number; paymentMethod: "cash" | "upi" | "card"; paymentStatus: "paid" | "unpaid" };
export type SearchEvent = { id: string; name: string; event_code: string | null; venue: string | null; event_date: string | null; status: string };

type Place = { title: string; detail: string; words: string; target: SearchTarget };
export const PAGES: Place[] = [
  { title: "Dashboard", detail: "Today's sales and recent orders", words: "home overview sales", target: { type: "place", tab: "overview" } },
  { title: "Menu", detail: "Add, edit and price your dishes", words: "food dish item stock price", target: { type: "place", tab: "menu" } },
  { title: "Online Orders", detail: "Live orders, bills and collection", words: "live order pickup", target: { type: "place", tab: "orders" } },
  { title: "Offline POS", detail: "Counter bills and held orders", words: "counter bill billing print sale", target: { type: "place", tab: "pos" } },
  { title: "Faculty Events", detail: "Event requests and quotations", words: "event token quotation", target: { type: "place", tab: "events" } },
  { title: "Staff Management", detail: "Staff logins, counters and collected orders", words: "staff worker employee team counter login password code collected", target: { type: "place", tab: "staff" } },
  { title: "Analytics", detail: "Revenue and reports", words: "report revenue insight chart", target: { type: "place", tab: "analytics" } },
  { title: "Notifications", detail: "Everything HUNGRY Z sent you", words: "alert message", target: { type: "place", tab: "notifications" } },
  { title: "Settings", detail: "Hours, visibility, printer and profile", words: "setup preferences", target: { type: "place", tab: "settings" } },
  { title: "Help & Support", detail: "Contact, policies and reports", words: "contact email flamesone", target: { type: "place", tab: "help" } },
];
export const SETTINGS: Place[] = [
  { title: "Canteen Availability", detail: "Open, close or schedule your canteen", words: "open closed schedule weekly operating hours time", target: { type: "place", tab: "settings", anchor: "canteen-availability-title" } },
  { title: "Canteen Visibility", detail: "Public, private or maintenance", words: "public private maintenance hide listing", target: { type: "place", tab: "settings", anchor: "canteen-visibility-title" } },
  { title: "Printer Settings", detail: "Receipt paper and test print", words: "receipt paper 58mm 80mm a4 thermal bill", target: { type: "place", tab: "settings", anchor: "printer-settings-title" } },
  { title: "Canteen profile", detail: "Canteen code and account status", words: "canteen code copy account log out logout", target: { type: "place", tab: "settings", anchor: "canteen-profile" } },
  { title: "Canteen location", detail: "Address and map pin", words: "address map pin", target: { type: "place", tab: "settings", anchor: "canteen-location-title" } },
  { title: "Feedback & Report", detail: "Send a problem or suggestion", words: "support problem complaint", target: { type: "action", action: "feedback" } },
  ...LEGAL_DOCUMENTS.map((document): Place => ({ title: document.title, detail: document.description, words: "legal policy rules", target: { type: "action", action: document.path } })),
];

const LIMIT = 5;
const clean = (value: string) => value.normalize("NFC").toLocaleLowerCase();
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
const day = (value: string) => dashboardDate(value, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Every word typed must appear somewhere; the best matches start with what was typed. */
function pick<T>(rows: T[], query: string, texts: (row: T) => (string | null | undefined)[]): T[] {
  const words = clean(query).split(/\s+/).filter(Boolean);
  const scored: { row: T; score: number }[] = [];
  for (const row of rows) {
    const fields = texts(row).map((text) => clean(text ?? ""));
    const all = fields.join(" ");
    if (!words.every((word) => all.includes(word))) continue;
    const first = words[0]!;
    scored.push({ row, score: fields[0]!.startsWith(first) ? 0 : fields.some((field) => field === clean(query).trim()) ? 1 : fields[0]!.includes(first) ? 2 : 3 });
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, LIMIT).map(({ row }) => row);
}

export const billNumber = (id: string) => `POS-${id.slice(0, 8).toUpperCase()}`;

export type SearchData = {
  menu: MenuItem[];
  orders: Order[];
  bills: SearchBill[];
  held: { id: string; createdAt: string; lines: { name: string; qty: number; price: number }[] }[];
  events: SearchEvent[];
};

/** Searches the data this dashboard already holds for its own canteen. `t` gives the words in the owner's language. */
export function searchCanteen(query: string, data: SearchData, t: (text: string) => string): SearchGroup[] {
  if (!query.trim()) return [];
  const places = (rows: Place[]) => pick(rows, query, (row) => [t(row.title), row.title, t(row.detail), row.detail, row.words]).map((row): SearchHit => ({ key: row.title, title: row.title, detail: row.detail, target: row.target }));
  const items = (lines: { name: string; qty: number }[]) => lines.map((line) => `${line.qty}× ${line.name}`).join(", ");
  const groups: SearchGroup[] = [
    { label: "Pages", hits: places(PAGES) },
    { label: "Food items", hits: pick(data.menu, query, (item) => [item.name, item.category, item.description, item.tag]).map((item) => ({ key: item.id, title: item.name, detail: `${item.category} · ${rupees(item.price)}`, raw: true, rawDetail: true, target: { type: "food", id: item.id } })) },
    { label: "Online orders", hits: pick(data.orders, query, (order) => [order.order_number, order.pickup_code, order.customer_name, t(ORDER_LABELS[order.status] ?? ""), ...order.lines.map((line) => line.name)]).map((order) => ({ key: order.id, title: `${order.order_number} · ${order.customer_name}`, detail: `${items(order.lines)} · ${rupees(order.total)} · ${day(order.created_at)}`, raw: true, rawDetail: true, target: { type: "order", order } })) },
    { label: "Offline POS bills", hits: [
      ...pick(data.held, query, (order) => [order.id, ...order.lines.map((line) => line.name)]).map((order): SearchHit => ({ key: order.id, title: order.id, detail: "Held orders", raw: true, target: { type: "held", id: order.id } })),
      ...pick(data.bills, query, (bill) => [billNumber(bill.id), bill.paymentMethod, t(bill.paymentStatus === "paid" ? "Paid" : "Unpaid"), ...bill.lines.map((line) => line.name)]).map((bill): SearchHit => ({ key: bill.id, title: billNumber(bill.id), detail: `${items(bill.lines)} · ${rupees(bill.total)} · ${day(bill.createdAt)}`, raw: true, rawDetail: true, target: { type: "bill", bill } })),
    ].slice(0, LIMIT) },
    { label: "Faculty events", hits: pick(data.events, query, (event) => [event.name, event.event_code, event.venue]).map((event) => ({ key: event.id, title: event.name, detail: [event.event_code, event.event_date, event.venue].filter(Boolean).join(" · "), raw: true, rawDetail: true, target: { type: "event", id: event.id } })) },
    { label: "Settings", hits: places(SETTINGS) },
  ];
  return groups.filter((group) => group.hits.length);
}

/** Older orders are looked up in the database. These characters have a meaning in the filter, so they never reach it. */
export const databaseSearchTerm = (query: string) => query.replace(/[%_*,()."'\\:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

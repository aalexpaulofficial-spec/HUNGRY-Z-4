import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { ORDER_TYPE_LABELS, orderPaymentMethodLabel, orderPaymentStatusLabel, type OrderType } from "@/lib/order-rules";
import { dashboardLocale, type DashboardLanguage } from "@/lib/dashboard-language";
import { RECEIPT_LOGO } from "@/lib/receipt-logo";
import type { Order } from "@/components/canteen/OrderBoard";

export type ReceiptPaperWidth = "auto" | "58" | "80";
export type OfflinePaymentMethod = "cash" | "upi" | "card";
export type ReceiptLine = { name: string; qty: number; price: number };
export type OfflineBill = { createdAt: string; orderNumber: string; counterName: string; lines: ReceiptLine[]; subtotal: number; total: number; paymentMethod: OfflinePaymentMethod; paymentStatus: "paid" | "unpaid" };
export type ReceiptBill = { kind: "order"; order: Order } | { kind: "test"; createdAt: string } | ({ kind: "offline" } & OfflineBill);

export const RECEIPT_ID = "hungry-thermal-print";
const OFFLINE_METHODS: Record<OfflinePaymentMethod, string> = { cash: "Cash", upi: "UPI", card: "Card" };
const money = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
export const offlineBillNumber = (transactionId: string) => `POS-${transactionId.slice(0, 8).toUpperCase()}`;

function billFacts(bill: ReceiptBill) {
  if (bill.kind === "offline") return {
    id: bill.orderNumber, createdAt: bill.createdAt, counter: bill.counterName, type: "Offline counter bill",
    method: OFFLINE_METHODS[bill.paymentMethod], status: bill.paymentStatus === "paid" ? "Paid" : "Unpaid",
    lines: bill.lines, subtotal: bill.subtotal, discount: 0, parcel: 0, total: bill.total, code: "",
  };
  if (bill.kind === "order") return {
    id: bill.order.order_number, createdAt: bill.order.created_at, counter: bill.order.counter || "Counter 1", type: ORDER_TYPE_LABELS[bill.order.order_type as OrderType] ?? "Dine In",
    method: orderPaymentMethodLabel(bill.order.payment_method), status: orderPaymentStatusLabel(bill.order.payment_status),
    lines: bill.order.lines as ReceiptLine[], subtotal: bill.order.subtotal, discount: bill.order.discount, parcel: bill.order.parcel_charge ?? 0, total: bill.order.total,
    // Not the pickup code: staff handle this paper, and the customer proves the order with that code.
    code: "",
  };
  return { id: "TEST-0001", createdAt: bill.createdAt, counter: "Counter 1", type: "Dine In", method: "Pay at Counter", status: "Pending", lines: [{ name: "Printer test item", qty: 1, price: 0 }], subtotal: 0, discount: 0, parcel: 0, total: 0, code: "1234" };
}

/**
 * The printed bill. It sits directly under <body>, so the dashboard behind it adds no blank pages,
 * and adapts to the paper it is given: 58 mm and 80 mm rolls, or a full A4 page.
 */
export function BillReceipt({ bill, canteenName, paperWidth, language }: { bill: ReceiptBill; canteenName: string; paperWidth: ReceiptPaperWidth; language: DashboardLanguage }) {
  useLayoutEffect(() => {
    document.body.classList.add("hz-printing");
    return () => document.body.classList.remove("hz-printing");
  }, []);
  const { id, createdAt, counter, type, method, status, lines, subtotal, discount, parcel, total, code } = billFacts(bill);
  const when = new Date(createdAt);
  const locale = dashboardLocale(language);

  return createPortal(
    <section id={RECEIPT_ID} className={`hz-bill is-${paperWidth}`} aria-label="HUNGRY Z receipt">
      <div className="hz-bill-in">
        <header>
          <img src={RECEIPT_LOGO} alt="HUNGRY Z" width="240" height="240" decoding="sync" />
          <div><p className="hz-bill-brand" data-no-translate>HUNGRY Z</p><h1 data-no-translate>{canteenName}</h1></div>
        </header>
        {bill.kind === "test" && <p className="hz-bill-test">TEST RECEIPT — NOT A REAL ORDER</p>}
        <dl>
          <div><dt>Order ID</dt><dd data-no-translate>{id}</dd></div>
          <div><dt>Date</dt><dd data-no-translate>{when.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" })}</dd></div>
          <div><dt>Time</dt><dd data-no-translate>{when.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: true })}</dd></div>
          <div><dt>Counter Name</dt><dd data-no-translate>{counter}</dd></div>
          <div><dt>Order Type</dt><dd>{type}</dd></div>
          <div><dt>Payment Method</dt><dd>{method}</dd></div>
          <div><dt>Payment Status</dt><dd><b>{status}</b></dd></div>
        </dl>
        <table>
          <thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Price</th><th scope="col">Amount</th></tr></thead>
          <tbody data-no-translate>
            {lines.map((line, index) => <tr key={`${line.name}-${index}`}><td>{line.name}</td><td>{line.qty}</td><td>{money(line.price)}</td><td>{money(line.price * line.qty)}</td></tr>)}
          </tbody>
        </table>
        <div className="hz-bill-totals">
          <p><span>Subtotal</span><span data-no-translate>{money(subtotal)}</span></p>
          {discount > 0 && <p><span>Discount</span><span data-no-translate>- {money(discount)}</span></p>}
          {parcel > 0 && <p><span>Parcel charge</span><span data-no-translate>{money(parcel)}</span></p>}
          <p className="hz-bill-total"><strong>Total</strong><strong data-no-translate>{money(total)}</strong></p>
        </div>
        {code && <div className="hz-bill-code"><p>{bill.kind === "test" ? "SAMPLE COLLECTION CODE" : "CUSTOMER COLLECTION CODE"}</p><strong data-no-translate>{code}</strong></div>}
        <footer data-no-translate><p><b>THANK YOU FOR USING HUNGRY Z</b></p><p>A FLAMESONE Product</p></footer>
      </div>
    </section>,
    document.body,
  );
}

/**
 * Cuts a 58 mm or 80 mm roll exactly where the bill ends. "Device default" keeps the page the owner
 * picks in the print dialog, for example A4. Returns a function that removes the page rule again.
 */
export function fitPageToBill(paperWidth: ReceiptPaperWidth): () => void {
  const style = document.createElement("style");
  if (paperWidth === "auto") style.textContent = "@page { margin: 3mm; }";
  else {
    const width = Number(paperWidth);
    const height = Math.ceil(((document.getElementById(RECEIPT_ID)?.getBoundingClientRect().height ?? 0) / 96) * 25.4) + 3;
    // A page wider than it is tall would be turned sideways by the browser.
    style.textContent = `@page { size: ${width}mm ${Math.max(height, width + 1)}mm; margin: 0; }`;
  }
  document.head.append(style);
  return () => style.remove();
}

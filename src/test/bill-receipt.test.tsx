import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BillReceipt, fitPageToBill, RECEIPT_ID, type ReceiptBill } from "@/components/canteen/BillReceipt";

afterEach(cleanup);

const bill: ReceiptBill = {
  kind: "offline", createdAt: "2026-12-20T07:30:00.000Z", orderNumber: "POS-1A2B3C4D", counterName: "Main Counter",
  lines: [{ name: "Masala Dosa", qty: 2, price: 60 }, { name: "Filter Coffee", qty: 1, price: 1200 }],
  subtotal: 1320, total: 1320, paymentMethod: "upi", paymentStatus: "paid",
};
const show = (paperWidth: "auto" | "58" | "80" = "80") => { render(<BillReceipt bill={bill} canteenName="North Canteen" paperWidth={paperWidth} language="en" />); return document.getElementById(RECEIPT_ID)!; };

describe("printed bill", () => {
  it("shows every required detail, then the closing lines last", () => {
    const receipt = show();
    const fact = (name: string) => within(receipt).getByText(name).nextElementSibling?.textContent;
    expect(within(receipt).getByRole("heading", { name: "North Canteen" })).toBeInTheDocument();
    expect(fact("Order ID")).toBe("POS-1A2B3C4D");
    expect(fact("Date")).toMatch(/20 Dec 2026/);
    expect(fact("Time")).toMatch(/\d{1,2}:\d{2}/);
    expect(fact("Counter Name")).toBe("Main Counter");
    expect(fact("Payment Method")).toBe("UPI");
    expect(fact("Payment Status")).toBe("Paid");
    const rows = [...receipt.querySelectorAll("tbody tr")].map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([["Masala Dosa", "2", "₹60", "₹120"], ["Filter Coffee", "1", "₹1,200", "₹1,200"]]);
    expect(receipt.querySelector(".hz-bill-total strong:last-child")?.textContent).toBe("₹1,320");
    expect(receipt.querySelector("footer")?.textContent).toBe("THANK YOU FOR USING HUNGRY ZA FLAMESONE Product");
    expect(receipt.textContent?.endsWith("A FLAMESONE Product")).toBe(true);
  });

  it("carries its logo inside the app, so it prints without internet", () => {
    show();
    expect(screen.getByRole("img", { name: "HUNGRY Z" })).toHaveAttribute("src", expect.stringMatching(/^data:image\/png;base64,/));
  });

  it("sits directly under the page body while printing and cleans up after", () => {
    expect(show().parentElement).toBe(document.body);
    expect(document.body).toHaveClass("hz-printing");
    cleanup();
    expect(document.body).not.toHaveClass("hz-printing");
  });

  it("cuts a roll at the end of the bill, never sideways, and leaves A4 to the printer", () => {
    const receipt = show("58");
    const rule = (paper: "auto" | "58" | "80", px: number) => {
      receipt.getBoundingClientRect = () => ({ height: px }) as DOMRect;
      const remove = fitPageToBill(paper);
      const text = document.head.lastElementChild!.textContent;
      remove();
      return text;
    };
    expect(rule("58", 480)).toContain("size: 58mm 130mm");
    expect(rule("80", 96)).toContain("size: 80mm 81mm");
    expect(rule("auto", 480)).not.toContain("size");
    expect(document.head.textContent).not.toContain("@page");
  });
});

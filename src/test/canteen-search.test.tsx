import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ calls: [] as [string, string, unknown[]][], rows: {} as Record<string, unknown[]>, release: null as null | (() => void), hold: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => {
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "is", "or", "order", "limit"]) builder[step] = (...args: unknown[]) => { db.calls.push([table, step, args]); return builder; };
    builder.then = (resolve: (value: unknown) => void) => {
      const answer = () => resolve({ data: db.rows[table] ?? [], error: null });
      if (db.hold && table === "faculty_events") db.release = answer; else answer();
    };
    return builder;
  } },
}));

import { CanteenSearch } from "@/components/canteen/CanteenSearch";
import type { Order } from "@/components/canteen/OrderBoard";
import type { MenuItem } from "@/lib/access";
import { LEGAL_DOCUMENTS } from "@/content/legal";
import { databaseSearchTerm, searchCanteen, type SearchData } from "@/lib/canteen-search";
import { loadDashboardLanguage, translateDashboardText } from "@/lib/dashboard-language";

const dish = (id: string, name: string) => ({ id, canteen_id: "c1", name, description: "", image: null, price: 60, category: "South Indian", veg: true, prep_minutes: 5, counter: "Counter 1", tag: null, available: true, stock: null }) as unknown as MenuItem;
const order = (id: string, number: string, code: string) => ({ id, order_number: number, pickup_code: code, customer_name: "Asha", status: "placed", total: 120, created_at: "2026-12-20T07:30:00.000Z", lines: [{ name: "Masala Dosa", qty: 2, price: 60 }] }) as unknown as Order;
const bill = { id: "1a2b3c4d-0000", createdAt: "2026-12-20T07:30:00.000Z", lines: [{ id: "d1", name: "Lime Soda", qty: 1, price: 30 }], subtotal: 30, total: 30, paymentMethod: "cash" as const, paymentStatus: "paid" as const };
const data: SearchData = {
  menu: [dish("d1", "Masala Dosa"), dish("d2", "Veg Burger")], orders: [order("o1", "HG-AB12", "5821")], bills: [bill],
  held: [{ id: "H-9988", createdAt: bill.createdAt, lines: bill.lines }],
  events: [{ id: "e1", name: "Tech Fest", event_code: "7654321", venue: "Hall B", event_date: "2026-12-30", status: "requested" }],
};
const find = (query: string, t: (text: string) => string = (text) => text) => searchCanteen(query, data, t).flatMap((group) => group.hits.map((hit) => [group.label, hit.target] as const));

Element.prototype.scrollIntoView ??= () => undefined; // jsdom has no scrolling
beforeEach(() => { db.calls = []; db.rows = {}; db.hold = false; db.release = null; });
afterEach(cleanup);

beforeAll(() => loadDashboardLanguage("hi"));

describe("searchCanteen", () => {
  it("finds each kind of record and points straight at it", () => {
    expect(find("veg burg")).toEqual([["Food items", { type: "food", id: "d2" }]]);
    expect(find("hg-ab12")).toEqual([["Online orders", { type: "order", order: data.orders[0] }]]);
    expect(find("5821")).toEqual([["Online orders", { type: "order", order: data.orders[0] }]]);
    expect(find("POS-1A2B3C4D")).toEqual([["Offline POS bills", { type: "bill", bill }]]);
    expect(find("h-9988")).toEqual([["Offline POS bills", { type: "held", id: "H-9988" }]]);
    expect(find("7654321")).toEqual([["Faculty events", { type: "event", id: "e1" }]]);
    expect(find("printer")).toContainEqual(["Settings", { type: "place", tab: "settings", anchor: "printer-settings-title" }]);
    expect(find("analytics")).toContainEqual(["Pages", { type: "place", tab: "analytics" }]);
    expect(find("maintenance")).toContainEqual(["Settings", { type: "place", tab: "settings", anchor: "canteen-visibility-title" }]);
  });

  it("finds pages, settings and every policy in Hindi and Kannada", () => {
    for (const language of ["hi", "kn"] as const) {
      const t = (text: string) => translateDashboardText(text, language);
      expect(find(t("Analytics"), t)).toContainEqual(["Pages", { type: "place", tab: "analytics" }]);
      for (const document of LEGAL_DOCUMENTS) expect(find(t(document.title), t)).toContainEqual(["Settings", { type: "action", action: document.path }]);
    }
  });

  it("gives nothing for blank or unknown text, and keeps filter characters away from the database", () => {
    expect(find("   ")).toEqual([]);
    expect(find("zzzz")).toEqual([]);
    expect(databaseSearchTerm("a,b.or(id.eq.1)*%_\"'\\:")).toBe("a b or id eq 1");
  });
});

function Box({ onOpen }: { onOpen: (target: unknown) => void }) {
  const [query, setQuery] = useState("");
  return <CanteenSearch canteenId="c1" language="en" query={query} onQuery={setQuery} menu={data.menu} orders={data.orders} bills={[]} held={[]} orderFilter="payment_status.eq.paid" onOpen={onOpen} />;
}

describe("the search box", () => {
  const type = (value: string) => { const input = screen.getByPlaceholderText("Search anything..."); fireEvent.focus(input); fireEvent.change(input, { target: { value } }); return input; };

  it("groups suggestions while typing and opens the one that is clicked", async () => {
    const onOpen = vi.fn();
    render(<Box onOpen={onOpen} />);
    type("masala");
    const results = within(await screen.findByRole("listbox"));
    expect(within(results.getByRole("group", { name: "Online orders" })).getByText("HG-AB12 · Asha")).toBeInTheDocument();
    fireEvent.click(within(results.getByRole("group", { name: "Food items" })).getByRole("option"));
    expect(onOpen).toHaveBeenCalledWith({ type: "food", id: "d1" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("opens the highlighted suggestion with the arrow and Enter keys", async () => {
    const onOpen = vi.fn();
    render(<Box onOpen={onOpen} />);
    const input = type("masala");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.submit(input.closest("form")!);
    expect(onOpen).toHaveBeenCalledWith({ type: "order", order: data.orders[0] });
  });

  it("shows loading first, then No results found", async () => {
    db.hold = true;
    render(<Box onOpen={vi.fn()} />);
    type("zzzz");
    expect(screen.getByText("Searching…")).toBeInTheDocument();
    expect(screen.queryByText("No results found")).toBeNull();
    await waitFor(() => expect(db.release).not.toBeNull());
    db.release!();
    expect(await screen.findByText("No results found")).toBeInTheDocument();
  });

  it("finds older orders in the database, and asks only for this canteen's records", async () => {
    db.rows["orders"] = [order("o9", "HG-OLD9", "1111")];
    render(<Box onOpen={vi.fn()} />);
    type("old9");
    expect(await screen.findByText("HG-OLD9 · Asha")).toBeInTheDocument();
    for (const table of ["orders", "faculty_events", "offline_pos_transactions"]) expect(db.calls).toContainEqual([table, "eq", ["canteen_id", "c1"]]);
  });
});

import { useEffect, useMemo, useRef, useState } from "react";
import { BadgeIndianRupee, CalendarDays, LayoutDashboard, Loader2, Search, Settings, ShoppingBag, UtensilsCrossed, X, Keyboard as KeyboardIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { MenuItem } from "@/lib/access";
import { databaseSearchTerm, searchCanteen, type SearchBill, type SearchData, type SearchEvent, type SearchGroup, type SearchTarget } from "@/lib/canteen-search";
import { translateDashboardText, type DashboardLanguage } from "@/lib/dashboard-language";
import type { Order } from "@/components/canteen/OrderBoard";
import { cn } from "@/lib/utils";

const ICONS: Record<SearchGroup["label"], typeof Search> = { Pages: LayoutDashboard, "Food items": UtensilsCrossed, "Online orders": ShoppingBag, "Offline POS bills": BadgeIndianRupee, "Faculty events": CalendarDays, Settings };
const FRESH_MS = 60_000;

type Props = {
  canteenId: string;
  language: DashboardLanguage;
  query: string;
  onQuery: (value: string) => void;
  menu: MenuItem[];
  orders: Order[];
  bills: SearchBill[];
  held: SearchData["held"];
  /** Unpaid, abandoned checkouts are not orders for the kitchen, so they are not found either. */
  orderFilter: string;
  onOpen: (target: SearchTarget) => void;
  /** The orders page can show its own on-screen keyboard. */
  keyboard?: { open: boolean; toggle: () => void };
};

/** One search for the whole dashboard. Everything it reads belongs to this canteen; the database's own rules enforce that too. */
export function CanteenSearch({ canteenId, language, query, onQuery, menu, orders, bills, held, orderFilter, onOpen, keyboard }: Props) {
  const box = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [events, setEvents] = useState<SearchEvent[]>([]);
  const [olderOrders, setOlderOrders] = useState<Order[]>([]);
  const [olderBills, setOlderBills] = useState<SearchBill[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [looking, setLooking] = useState(false);
  const loadedAt = useRef(0);
  const term = databaseSearchTerm(query);

  // Events, and bills printed on the owner's other devices, are fetched when the search is first used.
  useEffect(() => {
    if (!open || Date.now() - loadedAt.current < FRESH_MS) return;
    let live = true;
    loadedAt.current = Date.now();
    setLoadingRecords(true);
    void (async () => {
      try {
        const [eventRows, billRows] = await Promise.all([
          supabase.from("faculty_events").select("id,name,event_code,venue,event_date,status").eq("canteen_id", canteenId).is("archived_at", null).order("created_at", { ascending: false }).limit(200),
          supabase.from("offline_pos_transactions").select("transaction_id,client_created_at,lines,subtotal,total,payment_method,payment_status").eq("canteen_id", canteenId).order("client_created_at", { ascending: false }).limit(300),
        ]);
        if (eventRows.error || billRows.error) loadedAt.current = 0;
        if (!live) return;
        if (eventRows.data) setEvents(eventRows.data as SearchEvent[]);
        if (billRows.data) setOlderBills(billRows.data.map((row): SearchBill => ({
          id: row.transaction_id, createdAt: row.client_created_at, subtotal: row.subtotal, total: row.total,
          lines: (Array.isArray(row.lines) ? row.lines as { menu_item_id: string; name: string; qty: number; unit_price: number }[] : []).map((line) => ({ id: line.menu_item_id, name: line.name, qty: line.qty, price: line.unit_price })),
          paymentMethod: row.payment_method as SearchBill["paymentMethod"], paymentStatus: row.payment_status as SearchBill["paymentStatus"],
        })));
      } catch {
        // Offline: the menu, orders and bills already on this device can still be searched.
        loadedAt.current = 0;
      } finally {
        if (live) setLoadingRecords(false);
      }
    })();
    return () => { live = false; loadedAt.current = 0; };
  }, [open, canteenId]);

  // Orders older than the ones on screen are looked up in the database.
  useEffect(() => {
    if (!open || term.length < 2 || !navigator.onLine) { setLooking(false); setOlderOrders([]); return; }
    let live = true;
    setLooking(true);
    const timer = window.setTimeout(() => void (async () => {
      try {
        const { data } = await supabase.from("orders").select("*").eq("canteen_id", canteenId).or(orderFilter)
          .or(`order_number.ilike.*${term}*,pickup_code.ilike.*${term}*,customer_name.ilike.*${term}*`)
          .order("created_at", { ascending: false }).limit(10);
        if (live) setOlderOrders((data as unknown as Order[]) ?? []);
      } catch { if (live) setOlderOrders([]); }
      finally { if (live) setLooking(false); }
    })(), 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [open, term, canteenId, orderFilter]);

  const groups = useMemo(() => {
    if (!open) return [];
    const known = new Set(orders.map((order) => order.id));
    const here = new Set(bills.map((bill) => bill.id));
    return searchCanteen(query, {
      menu, held, events,
      orders: [...orders, ...olderOrders.filter((order) => !known.has(order.id))],
      bills: [...bills, ...olderBills.filter((bill) => !here.has(bill.id))],
    }, (text) => translateDashboardText(text, language));
  }, [open, query, menu, held, events, orders, olderOrders, bills, olderBills, language]);
  const hits = groups.flatMap((group) => group.hits);
  const current = Math.min(active, Math.max(0, hits.length - 1));
  const loading = loadingRecords || looking;
  const showing = open && !!query.trim();

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent | FocusEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("focusin", close); };
  }, [open]);

  function choose(target: SearchTarget | undefined) {
    if (!target) return;
    setOpen(false);
    onQuery("");
    input.current?.blur();
    onOpen(target);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") { setOpen(false); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!open) return setOpen(true);
    if (!hits.length) return;
    const next = (current + (event.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
    setActive(next);
    document.getElementById(`co-hit-${next}`)?.scrollIntoView({ block: "nearest" });
  }

  let index = -1;
  return (
    <form ref={box} className="co-search" role="search" onSubmit={(event) => { event.preventDefault(); if (showing) choose(hits[current]?.target); }}>
      <Search aria-hidden="true" />
      <input ref={input} type="search" inputMode="search" enterKeyHint="search" autoComplete="off" role="combobox" aria-label="Search the canteen dashboard" aria-expanded={showing} aria-controls="co-results" aria-autocomplete="list" aria-activedescendant={showing && hits.length ? `co-hit-${current}` : undefined}
        placeholder="Search anything..." maxLength={80} value={query} data-no-draft
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={onKeyDown}
        onChange={(event) => { onQuery(event.currentTarget.value); setActive(0); setOpen(true); }} />
      {keyboard && <button type="button" className={cn(keyboard.open && "is-open")} aria-label={keyboard.open ? "Hide on-screen search keyboard" : "Show on-screen search keyboard"} aria-expanded={keyboard.open} aria-controls="online-orders-keyboard" onClick={() => { setOpen(false); keyboard.toggle(); }}><KeyboardIcon aria-hidden="true" /></button>}
      {query && <button type="button" aria-label="Clear search" onClick={() => { onQuery(""); input.current?.focus(); }}><X aria-hidden="true" /></button>}
      {showing && <div id="co-results" className="co-results" role="listbox" aria-label="Search results">
        {groups.map((group) => {
          const Icon = ICONS[group.label];
          return <div key={group.label} role="group" aria-label={group.label}>
            <h2>{group.label}</h2>
            <ul role="presentation">{group.hits.map((hit) => {
              index += 1;
              const position = index;
              return <li key={hit.key} id={`co-hit-${position}`} role="option" aria-selected={position === current} onPointerMove={() => setActive(position)} onClick={() => choose(hit.target)}>
                <Icon aria-hidden="true" /><span><strong data-no-translate={hit.raw || undefined}>{hit.title}</strong><small data-no-translate={hit.rawDetail || undefined}>{hit.detail}</small></span>
              </li>;
            })}</ul>
          </div>;
        })}
        {loading ? <p className="co-results-state" role="status"><Loader2 aria-hidden="true" className="animate-spin" /> <span>Searching…</span></p>
          : !hits.length && <p className="co-results-state" role="status">No results found</p>}
      </div>}
    </form>
  );
}

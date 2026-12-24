import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { BellRing, CalendarDays, Check, ChefHat, CircleCheckBig, Clock3, KeyRound, LogOut, MessageSquareText, PackageCheck, Search, ShoppingBag, Store, Ticket, UtensilsCrossed, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FeedbackDialog } from "@/components/foodexa/FeedbackDialog";
import { FlamesoneLine } from "@/components/foodexa/FlamesoneLine";
import { StaffCodeForm } from "@/components/canteen/StaffAuth";
import { StaffEvents, useStaffEvents } from "@/components/canteen/StaffEvents";
import { orderTime } from "@/components/canteen/OrderBoard";
import { sameCounter, type StaffAccess, type StaffCollection, type StaffOrder } from "@/lib/canteen-staff";
import { LanguageMenu, type DashboardLanguage } from "@/lib/dashboard-language";
import { syncDueOrders } from "@/lib/hungry.functions";
import { ORDER_LABELS } from "@/lib/access";
import { clockText, collectSecondsLeft, orderCountdownEnd, orderLane } from "@/lib/order-rules";
import { useBackStep } from "@/lib/back-nav";
import { useSessionState } from "@/lib/session-state";
import { getStaffOrders, staffCollectOrder } from "@/lib/staff.functions";
import { cn } from "@/lib/utils";
import "@/components/canteen/canteen.css";

type Lane = "live" | "awaiting" | "done";
type View = Lane | "events";
const LANES: { id: Lane; label: string; icon: typeof Store; empty: string; hint: string }[] = [
  { id: "live", label: "Live Online Orders", icon: ChefHat, empty: "No orders are being prepared.", hint: "New orders for your counter appear here by themselves." },
  { id: "awaiting", label: "Awaiting Collection", icon: BellRing, empty: "No orders are waiting.", hint: "Orders move here when their preparation time is over." },
  { id: "done", label: "Completed Orders", icon: CircleCheckBig, empty: "No completed orders yet.", hint: "Orders from the last 7 days are kept here." },
];

/** The database sends staff only paid orders. This also drops one from the screen the moment its payment changes. */
const isPaid = (order: StaffOrder) => ["paid", "refund_pending", "refunded"].includes(order.payment_status);
const paymentText = (order: StaffOrder) => order.payment_status === "paid" ? (order.payment_method === "razorpay" ? "Paid online" : "Paid at counter")
  : order.payment_status === "refunded" ? "Refunded" : "Refund started";
/** Null for cancelled and uncollected orders: there is nothing left for staff to hand over. */
function laneOf(order: StaffOrder, now: number): Lane | null {
  const lane = orderLane(order);
  if (lane === "cancelled" || lane === "uncollected") return null;
  if (lane === "completed") return "done";
  const end = orderCountdownEnd(order);
  return order.status === "ready" || (end !== null && end <= now) ? "awaiting" : "live";
}
function clockOf(order: StaffOrder, now: number) {
  const end = orderCountdownEnd(order);
  if (end === null) return "—";
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Empty once the customer is late. */
const collectClock = (order: StaffOrder, now: number) => { const left = collectSecondsLeft(order, now); return left ? clockText(left) : ""; };

/** What canteen staff see: the online orders of their own counter, and the event tokens of their canteen. */
export function StaffDashboard({ staff, language, onLanguageChange, onSignOut, onAccessChange }: { staff: StaffAccess; language: DashboardLanguage; onLanguageChange: (language: DashboardLanguage) => void; onSignOut: () => void; onAccessChange: () => void }) {
  const syncDue = useServerFn(syncDueOrders);
  const fetchOrders = useServerFn(getStaffOrders);
  const [orders, setOrders] = useState<StaffOrder[] | null>(null);
  const [elsewhere, setElsewhere] = useState<{ counter: string; count: number }[]>([]);
  const [mine, setMine] = useState<Record<string, StaffCollection>>({});
  const [failed, setFailed] = useState(false);
  const [lane, setLane] = useSessionState<View>("hungry-staff-lane", "live", (value): value is View => value === "events" || LANES.some((item) => item.id === value));
  const eventDesk = useStaffEvents(staff);
  const [query, setQuery] = useState("");
  const [collecting, setCollecting] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [changingCode, setChangingCode] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const menuRef = useRef<HTMLDivElement>(null);
  const accessChange = useRef(onAccessChange);
  accessChange.current = onAccessChange;
  useBackStep(!!collecting, () => setCollecting(null));

  useEffect(() => {
    document.body.classList.add("hz-owner");
    return () => document.body.classList.remove("hz-owner");
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [menuOpen]);

  /** Counts live changes, so an answer that was already on its way can't put an older state back. */
  const changes = useRef(0);
  const load = useCallback(async (): Promise<void> => {
    const before = changes.current;
    // The server finds the worker's counter again on every request: this canteen and this counter only.
    const [result, collected] = await Promise.all([
      fetchOrders().catch(() => "failed" as const),
      supabase.from("canteen_order_collections" as never).select("*").order("collected_at", { ascending: false }).limit(200),
    ]);
    if (changes.current !== before) return load();
    setFailed(result === "failed");
    // The access has ended: the page asks the server and goes back to the login.
    if (result === null) accessChange.current();
    else if (result !== "failed") { setOrders(result.orders.filter(isPaid)); setElsewhere(result.elsewhere); }
    if (!collected.error) setMine(Object.fromEntries((collected.data as unknown as StaffCollection[]).map((row) => [row.order_id, row])));
  }, [fetchOrders]);

  useEffect(() => {
    void load();
    let live = false;
    const channel = supabase.channel(`staff-${staff.staffId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `canteen_id=eq.${staff.canteenId}` }, (payload) => {
        const row = payload.new as StaffOrder;
        if (!row?.id) return;
        changes.current += 1;
        const counter = sameCounter(row.counter, staff.counter);
        setOrders((current) => [...(isPaid(row) && counter ? [row] : []), ...(current ?? []).filter((order) => order.id !== row.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 200));
      })
      // Deactivated, revoked, code reset or moved to another counter: ask the server again at once.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "canteen_staff", filter: `id=eq.${staff.staffId}` }, (payload) => {
        const row = payload.new as { status?: string; counter?: string; full_name?: string; must_change_code?: boolean };
        if (row.status !== "active" || row.must_change_code || row.counter !== staff.counter || row.full_name !== staff.name) accessChange.current();
      })
      .subscribe((status) => { live = status === "SUBSCRIBED"; if (live) void load(); });
    const seen = () => document.visibilityState === "visible";
    const refresh = () => { if (seen()) { accessChange.current(); void load(); } };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    // Catches anything a dropped connection missed, and ends the page when the login is over or the owner ended it.
    const timer = window.setInterval(refresh, 45_000);
    // Orders are also fetched regularly, and often while the live connection is down.
    let tick = 0;
    const backup = window.setInterval(() => { tick += 1; if (seen() && (!live || tick % 2 === 0)) void load(); }, 8_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(backup);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      void supabase.removeChannel(channel);
    };
  }, [load, staff.canteenId, staff.staffId, staff.counter, staff.name]);

  // When a countdown ends, the order becomes "ready" straight away instead of at the next one-minute job.
  const nextDue = useMemo(() => (orders ?? []).reduce<number | null>((soonest, order) => {
    const end = order.status === "placed" || order.status === "preparing" ? orderCountdownEnd(order) : null;
    return end !== null && (soonest === null || end < soonest) ? end : soonest;
  }, null), [orders]);
  useEffect(() => {
    if (nextDue === null) return;
    const timer = window.setTimeout(() => { void syncDue().catch(() => null); }, Math.max(1500, nextDue - Date.now() + 1500));
    return () => window.clearTimeout(timer);
  }, [nextDue, syncDue]);

  const q = query.trim().toLocaleLowerCase();
  const all = (orders ?? []).flatMap((order) => { const at = laneOf(order, now); return at ? [{ order, lane: at }] : []; });
  const counts = { live: 0, awaiting: 0, done: 0 };
  for (const item of all) counts[item.lane] += 1;
  const shown = q ? all.filter(({ order }) => `${order.order_number} ${order.pickup_code} ${order.customer_name}`.toLocaleLowerCase().includes(q)) : all.filter((item) => item.lane === lane);
  // The one that must be handed over first is on top. Completed orders keep the newest on top.
  if (!q && lane !== "done") shown.sort((a, b) => (orderCountdownEnd(a.order) ?? Date.parse(a.order.created_at)) - (orderCountdownEnd(b.order) ?? Date.parse(b.order.created_at)));
  const current = LANES.find((item) => item.id === lane) ?? LANES[0]!;
  const target = orders?.find((order) => order.id === collecting) ?? null;
  const openCollect = useCallback((id: string) => { setNotice(""); setCollecting(id); }, []);
  const closeCollect = useCallback(() => setCollecting(null), []);

  return (
    <div className="hz-owner co-app co-staff-app">
      <header className="co-staff-bar">
        <span className="co-staff-brand"><img src="/HUNGRY%20Z%20CANTEEN%20DAHSBOARD%20LOGO.png" alt="" /><span><strong>HUNGRY Z</strong><small>Staff Dashboard</small></span></span>
        <div className="co-header-actions">
          <LanguageMenu language={language} onChange={onLanguageChange} />
          <ThemeToggle scope="canteen" className="co-round" />
          <div className="co-profile" ref={menuRef}>
            <button type="button" className="co-profile-button" aria-label="Staff account" aria-haspopup="true" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><span className="co-avatar is-live" aria-hidden="true">{(staff.name[0] ?? "S").toUpperCase()}</span><span className="co-profile-name"><strong data-no-translate>{staff.name}</strong><small>Canteen staff</small></span></button>
            {menuOpen && <div className="co-profile-card">
              <div><strong data-no-translate>{staff.name}</strong><small data-no-translate>{staff.canteenName}</small><small>Staff ID: <b data-no-translate>{staff.staffCode}</b></small></div>
              <button type="button" className="co-secondary" onClick={() => { setMenuOpen(false); setChangingCode(true); }}><KeyRound aria-hidden="true" /> Change password code</button>
              <button type="button" className="co-secondary" onClick={() => { setMenuOpen(false); setReporting(true); }}><MessageSquareText aria-hidden="true" /> Feedback & Report</button>
              <button type="button" className="co-secondary" onClick={onSignOut}><LogOut aria-hidden="true" /> Log out</button>
            </div>}
          </div>
        </div>
      </header>

      <main className="co-staff-main">
        <section className="co-card co-staff-hero">
          <div><h1 data-no-translate>{staff.canteenName}</h1><p data-no-translate>{staff.universityName}</p></div>
          <span className="co-staff-counter"><Store aria-hidden="true" /><span><small>Assigned counter</small><b data-no-translate>{staff.counter}</b></span></span>
        </section>
        <div className="co-staff-lanes" role="group" aria-label="Order and event lists">
          {LANES.map(({ id, label, icon: Icon }) => <button key={id} type="button" className="co-card" aria-pressed={!q && lane === id} onClick={() => { setLane(id); setQuery(""); }}><span className="co-metric-icon"><Icon aria-hidden="true" /></span><strong data-no-translate>{orders ? counts[id] : "—"}</strong><small>{label}</small></button>)}
          <button type="button" className="co-card" aria-pressed={lane === "events"} onClick={() => { setLane("events"); setQuery(""); }}><span className="co-metric-icon"><CalendarDays aria-hidden="true" /></span><strong data-no-translate>{eventDesk.events?.length ?? "—"}</strong><small>Events</small></button>
        </div>
        {lane !== "events" && <label className="co-search co-staff-search"><Search aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by Order ID or pickup code" aria-label="Search by Order ID or pickup code" autoComplete="off" data-no-draft />{query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X aria-hidden="true" /></button>}</label>}
        {notice && <p className="co-notice" role="status">{notice}</p>}
        {failed && <p className="co-notice" role="alert">Orders could not be loaded. <button type="button" className="co-link" onClick={() => void load()}>Try again</button></p>}
        {elsewhere.length > 0 && <p className="co-notice" role="status"><b data-no-translate>{elsewhere.map((row) => `${row.counter} (${row.count})`).join(", ")}</b>{": "}<span>Paid orders are waiting at another counter. To hand them over, ask your canteen owner to change your assigned counter.</span></p>}
        <h2 className="co-staff-heading">{lane === "events" ? "Events" : q ? "Search results" : current.label}</h2>
        {lane === "events" ? <StaffEvents {...eventDesk} /> : !orders ? !failed && <p className="co-loading" role="status">Orders are loading.</p>
          : !shown.length ? <div className="co-card co-empty"><ShoppingBag aria-hidden="true" /><p>{q ? "No orders match your search." : current.empty}</p>{!q && <span>{current.hint}</span>}</div>
          : <div className="co-staff-orders" key={q ? "search" : current.id}>{shown.map(({ order, lane: place }) => <StaffOrderCard key={order.id} order={order} lane={place} clock={place === "live" ? clockOf(order, now) : place === "awaiting" ? collectClock(order, now) : ""} collection={mine[order.id]} onCollect={openCollect} />)}</div>}
        <p className="co-staff-foot"><FlamesoneLine /></p>
      </main>

      {target && <CollectDialog key={target.id} order={target} onClose={closeCollect} onCollected={(order) => {
        // Shown at once here; the owner, customer and admin screens get the same change from the database.
        setOrders((rows) => rows?.map((row) => row.id === order.id ? { ...row, status: "collected", completion_workflow: "manual", payment_status: "paid" } : row) ?? null);
        setNotice(`${order.order_number} was handed over.`);
        void load();
      }} onChanged={() => void load()} />}
      {reporting && <FeedbackDialog mode="canteen-report" onClose={() => setReporting(false)} />}
      {changingCode && <div className="co-modal" onMouseDown={(event) => { if (event.target === event.currentTarget) setChangingCode(false); }}>
        <section className="co-card co-staff-issued is-left" role="dialog" aria-modal="true" aria-label="Change password code"><h2>Change password code</h2><p>Other devices are logged out when you save.</p>
          <StaffCodeForm staffCode={staff.staffCode} first={false} onCancel={() => setChangingCode(false)} onDone={() => { setChangingCode(false); setNotice("Your new password code is saved."); }} /></section>
      </div>}
    </div>
  );
}

const StaffOrderCard = memo(function StaffOrderCard({ order, lane, clock, collection, onCollect }: { order: StaffOrder; lane: Lane; clock: string; collection: StaffCollection | undefined; onCollect: (id: string) => void }) {
  return (
    <article className="co-card co-staff-order" data-lane={lane} aria-label={order.order_number}>
      <header>
        <div><strong data-no-translate>{order.order_number}</strong><small data-no-translate>{orderTime(order.created_at)}</small></div>
        <span className="co-badge" title="Pickup code"><Ticket aria-hidden="true" /><span className="sr-only">Pickup code</span><b data-no-translate>{order.pickup_code}</b></span>
      </header>
      <p className="co-staff-customer"><b data-no-translate>{order.customer_name}</b><span className={cn("co-staff-type", order.order_type === "parcel" && "is-parcel")}>{order.order_type === "parcel" ? <ShoppingBag aria-hidden="true" /> : <UtensilsCrossed aria-hidden="true" />}<span>{order.order_type === "parcel" ? "Parcel" : "Dine In"}</span></span></p>
      <ul data-no-translate>{order.lines.map((line, index) => <li key={`${line.name}-${index}`}><b>{line.qty}×</b><span>{line.name}</span></li>)}</ul>
      <dl>
        <div><dt>Payment</dt><dd className={cn(order.payment_status === "paid" ? "is-ok" : "is-due")}>{paymentText(order)}</dd></div>
        <div><dt>Counter</dt><dd data-no-translate>{order.counter}</dd></div>
        {lane === "live" ? <div className="is-clock"><dt>Ready in</dt><dd role="timer" aria-live="off"><Clock3 aria-hidden="true" /><span data-no-translate>{clock}</span></dd></div>
          : lane === "awaiting" ? <div className="is-clock"><dt>{clock ? "Collect within" : "Status"}</dt>{clock ? <dd role="timer" aria-live="off"><Clock3 aria-hidden="true" /><span data-no-translate>{clock}</span></dd> : <dd className="is-due">Late</dd>}</div>
          : <div><dt>Status</dt><dd className="is-ok">{ORDER_LABELS[order.status] ?? "Collected"}</dd></div>}
      </dl>
      {lane === "done"
        ? collection && <p className="co-staff-by"><PackageCheck aria-hidden="true" /><span>Collected by you</span> <time dateTime={collection.collected_at} data-no-translate>{orderTime(collection.collected_at)}</time></p>
        : <button type="button" className={lane === "awaiting" ? "co-primary" : "co-secondary"} onClick={() => onCollect(order.id)}><Check aria-hidden="true" /> Mark Collected</button>}
    </article>
  );
});

/** The worker types the code the customer shows. The server compares it, so a wrong code can never collect an order. */
function CollectDialog({ order, onClose, onCollected, onChanged }: { order: StaffOrder; onClose: () => void; onCollected: (order: StaffOrder) => void; onChanged: () => void }) {
  const collect = useServerFn(staffCollectOrder);
  const title = useId();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  useEffect(() => {
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape" && !sending.current) onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(onClose, 1500);
    return () => window.clearTimeout(timer);
  }, [done, onClose]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    // A double tap must not send the same hand-over twice.
    if (sending.current || done) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await collect({ data: { orderId: order.id, pickupCode: code } });
      setDone(true);
      onCollected(order);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not mark this order as collected. Please try again.");
      onChanged();
    } finally { sending.current = false; setBusy(false); }
  }
  return (
    <div className="co-modal" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <form className="co-card co-staff-issued is-left" role="dialog" aria-modal="true" aria-labelledby={title} onSubmit={(event) => void submit(event)}>
        {done ? <div className="co-staff-done" role="status"><span><Check aria-hidden="true" /></span><h2 id={title}>Order collected</h2><p data-no-translate>{order.order_number}</p></div> : <>
          <header><h2 id={title}>Check the pickup code</h2><button type="button" className="co-round" aria-label="Close" disabled={busy} onClick={onClose}><X aria-hidden="true" /></button></header>
          <p><b data-no-translate>{order.customer_name}</b> · <span data-no-translate>{order.order_number}</span></p>
          <ul data-no-translate>{order.lines.map((line, index) => <li key={`${line.name}-${index}`}><b>{line.qty}×</b><span>{line.name}</span></li>)}</ul>
          <div className="co-code-field"><label htmlFor={`${title}-code`}>Pickup code the customer shows you</label><span><input id={`${title}-code`} className="is-pickup" required inputMode="numeric" autoComplete="off" maxLength={12} autoFocus value={code} onChange={(event) => setCode(event.target.value.replace(/\s/g, ""))} data-no-draft /></span></div>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="co-primary" disabled={busy || !code}><Check aria-hidden="true" /> {busy ? "Checking…" : "Mark Collected"}</button>
        </>}
      </form>
    </div>
  );
}

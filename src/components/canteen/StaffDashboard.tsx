import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Banknote, BellRing, CalendarDays, Check, ChefHat, CircleCheckBig, CircleX, Clock3, KeyRound, LogOut, MessageSquareText, PackageCheck, ScanLine, Search, ShoppingBag, Store, UtensilsCrossed, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NotificationBell } from "@/components/foodexa/NotificationBell";
import { FeedbackDialog } from "@/components/foodexa/FeedbackDialog";
import { FlamesoneLine } from "@/components/foodexa/FlamesoneLine";
import { StaffCodeForm } from "@/components/canteen/StaffAuth";
import { StaffEvents, useStaffEvents } from "@/components/canteen/StaffEvents";
import { UndoReady, orderTime, type ReadyTap } from "@/components/canteen/OrderBoard";
import { PickupScanner } from "@/components/canteen/PickupScanner";
import { sameCounter, type StaffAccess, type StaffCollection, type StaffOrder } from "@/lib/canteen-staff";
import { LanguageMenu, confirmInLanguage, type DashboardLanguage } from "@/lib/dashboard-language";
import { syncDueOrders } from "@/lib/hungry.functions";
import { ORDER_LABELS } from "@/lib/access";
import { useDueSync } from "@/lib/due-sync";
import { LATE_FOR_CANTEEN, canRecoverPayment, cancelReason, clockText, counterSecondsLeft, lateFood, lateNote, orderCountdownEnd, orderLane, recoverPayment } from "@/lib/order-rules";
import { eachCounter, isMainCounter, openCounters, partAt, partsOf } from "@/lib/counter-parts";
import { qrDetector } from "@/lib/pickup-qr";
import { useBackStep } from "@/lib/back-nav";
import { useNewOrderSound } from "@/lib/new-order-sound";
import { useSessionState } from "@/lib/session-state";
import { getStaffOrders, staffCollectOrder, staffConfirmPayment, staffMarkReady, staffRecoverPayment, staffUndoReady } from "@/lib/staff.functions";
import { cn } from "@/lib/utils";
import "@/components/canteen/canteen.css";

type Lane = "payment" | "live" | "awaiting" | "done" | "cancelled";
type View = Lane | "events";
const LANES: { id: Lane; label: string; icon: typeof Store; empty: string; hint: string }[] = [
  { id: "payment", label: "Waiting for Payment", icon: Banknote, empty: "No one is waiting to pay.", hint: "Pay at Counter orders for your counter appear here." },
  { id: "live", label: "Live Online Orders", icon: ChefHat, empty: "No orders are being prepared.", hint: "New orders for your counter appear here by themselves." },
  { id: "awaiting", label: "Awaiting Collection", icon: BellRing, empty: "No orders are waiting.", hint: "Orders move here when someone taps Ready." },
  { id: "done", label: "Completed Orders", icon: CircleCheckBig, empty: "No completed orders yet.", hint: "Orders from the last 24 hours are kept here." },
  { id: "cancelled", label: "Cancelled Orders", icon: CircleX, empty: "No cancelled orders.", hint: "Orders from the last 24 hours are kept here." },
];

const paymentText = (order: StaffOrder) => order.payment_status === "paid" ? (order.payment_method === "razorpay" ? "Paid online" : "Paid at counter")
  : order.payment_status === "refunded" ? "Refunded" : order.payment_status === "refund_pending" ? "Refund started" : "Not paid";
/** Null for uncollected orders: there is nothing left for staff to hand over. */
function laneOf(order: StaffOrder, counter: string): Lane | null {
  const lane = orderLane(order);
  if (lane === "uncollected") return null;
  if (lane === "cancelled") return "cancelled";
  if (lane === "completed") return "done";
  if (lane === "payment") return "payment";
  const mine = partAt(order, counter);
  // Several counters: this counter gave its food, or passed it to the common counter, so its work is over.
  if (mine && (eachCounter(order) ? mine.collected_at : !isMainCounter(order, counter) && (mine.ready_at || order.status === "ready"))) return "done";
  // Its own dishes wait here until the other counters are ready too.
  if (mine?.ready_at && eachCounter(order)) return "awaiting";
  return order.status === "ready" ? "awaiting" : "live";
}
function clockOf(order: StaffOrder, now: number) {
  const end = orderCountdownEnd(order);
  if (end === null) return "—";
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  // The estimate is over, and only the kitchen knows if the food is ready.
  if (!seconds) return "";
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What a paid order's countdown means now. After the food time it is the same 10 minutes the customer sees. */
function liveClock(order: StaffOrder, now: number): { label: string; clock: string; left: number | undefined } {
  const clock = clockOf(order, now), late = lateFood(order, now);
  return late ? { label: LATE_FOR_CANTEEN.label, clock: clockText(late.left), left: late.left } : { label: clock ? "Ready in" : "Is it ready?", clock, left: undefined };
}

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
  const markReady = useServerFn(staffMarkReady);
  const undoReady = useServerFn(staffUndoReady);
  const [readyTap, setReadyTap] = useState<ReadyTap | null>(null);
  const takePayment = useServerFn(staffConfirmPayment);
  const recover = useServerFn(staffRecoverPayment);
  const [collecting, setCollecting] = useState<string | null>(null);
  const [scanned, setScanned] = useState("");
  const [scanning, setScanning] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [changingCode, setChangingCode] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const menuRef = useRef<HTMLDivElement>(null);
  const accessChange = useRef(onAccessChange);
  accessChange.current = onAccessChange;
  useBackStep(!!collecting, () => setCollecting(null));
  useBackStep(scanning, () => setScanning(false));
  useEffect(() => { void qrDetector().then((detector) => setCanScan(!!detector)); }, []);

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

  /** Counts changes, so an answer that was already on its way can't put an older state back. */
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
    else if (result !== "failed") { setOrders(result.orders); setElsewhere(result.elsewhere); }
    if (!collected.error) setMine(Object.fromEntries((collected.data as unknown as StaffCollection[]).map((row) => [row.order_id, row])));
  }, [fetchOrders]);

  useEffect(() => {
    void load();
    let live = false;
    let soon: number | undefined;
    const channel = supabase.channel(`staff-${staff.staffId}`)
      // Only says that an order of this canteen changed. The orders come from the server, which leaves the pickup code out.
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "canteen_order_signals", filter: `canteen_id=eq.${staff.canteenId}` }, () => {
        window.clearTimeout(soon);
        soon = window.setTimeout(() => { changes.current += 1; void load(); }, 150);
      })
      // Deactivated, revoked, code reset or moved to another counter: ask the server again at once.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "canteen_staff", filter: `id=eq.${staff.staffId}` }, (payload) => {
        const row = payload.new as { status?: string; counter?: string; full_name?: string; must_change_code?: boolean; can_take_payments?: boolean };
        if (row.status !== "active" || row.must_change_code || row.counter !== staff.counter || row.full_name !== staff.name || !!row.can_take_payments !== staff.takesPayments) { accessChange.current(); void load(); }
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
      window.clearTimeout(soon);
      window.clearInterval(timer);
      window.clearInterval(backup);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      void supabase.removeChannel(channel);
    };
  }, [load, staff.canteenId, staff.staffId, staff.counter, staff.name, staff.takesPayments]);

  // When a food time or the 10 minutes after it end, the server acts straight away instead of at the next database job.
  useDueSync(orders ?? [], syncDue);

  const q = query.trim().toLocaleLowerCase();
  const all = (orders ?? []).flatMap((order) => { const at = laneOf(order, staff.counter); return at ? [{ order, lane: at }] : []; });
  const counts = { payment: 0, live: 0, awaiting: 0, done: 0, cancelled: 0 };
  for (const item of all) counts[item.lane] += 1;
  const shown = q ? all.filter(({ order }) => `${order.order_number} ${order.customer_name}`.toLocaleLowerCase().includes(q)) : all.filter((item) => item.lane === lane);
  // The one that must be handed over first is on top. Completed orders keep the newest on top.
  if (!q && lane !== "done" && lane !== "cancelled") shown.sort((a, b) => (orderCountdownEnd(a.order) ?? Date.parse(a.order.created_at)) - (orderCountdownEnd(b.order) ?? Date.parse(b.order.created_at)));
  useNewOrderSound(orders && all.filter((item) => item.lane === "live" || (item.lane === "payment" && staff.takesPayments)).map((item) => item.order.id));
  const lanes = LANES.filter((item) => item.id !== "payment" || staff.takesPayments);
  const current = lanes.find((item) => item.id === lane) ?? LANES[1]!;
  const target = orders?.find((order) => order.id === collecting) ?? null;
  /** Paid food whose time is over and that nobody marked Ready. The customer is waiting. */
  const late = all.filter((item) => item.lane === "live" && !clockOf(item.order, now)).length;
  const hadLate = useRef(0);
  useEffect(() => {
    // Phones that allow it also shake, once for every new late order.
    if (late > hadLate.current) try { navigator.vibrate?.([200, 100, 200]); } catch { /* not allowed here */ }
    hadLate.current = late;
  }, [late]);
  const openCollect = useCallback((id: string) => { setNotice(""); setScanned(""); setCollecting(id); }, []);
  const closeScan = useCallback(() => setScanning(false), []);
  /** Changes one order on this screen at once, and then asks the server. */
  const act = useCallback(async (order: StaffOrder, action: () => Promise<string>, change: Partial<StaffOrder>) => {
    setBusy(order.id);
    setNotice("");
    try {
      setNotice(await action());
      changes.current += 1;
      setOrders((rows) => rows?.map((row) => row.id === order.id ? { ...row, ...change } : row) ?? null);
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Something went wrong. Please try again."); }
    finally { setBusy(null); void load(); }
  }, [load]);
  const ready = useCallback((order: StaffOrder) => {
    const at = new Date().toISOString(), parts = partsOf(order).map((part) => sameCounter(part.counter, staff.counter) ? { ...part, ready_at: at } : part);
    // Several counters: the common counter speaks for the whole order. Otherwise the last counter makes it ready.
    const all = !parts.length || (eachCounter(order) ? parts.every((part) => part.ready_at) : isMainCounter(order, staff.counter));
    const waiting = all ? openCounters(order, "ready_at").filter((name) => !sameCounter(name, staff.counter)) : [];
    if (waiting.length && !confirmInLanguage(`Is everything ready for ${order.order_number}? Not finished yet: ${waiting.join(", ")}`)) return;
    void act(order, async () => {
      const { told } = await markReady({ data: { orderId: order.id } });
      setReadyTap({ id: order.id, number: order.order_number, at: Date.now(), part: !told });
      return "";
    }, { ...(parts.length ? { counter_parts: parts } : {}), ...(all ? { status: "ready", ready_at: at } : {}) });
  }, [act, markReady, staff.counter]);
  async function takeReadyBack(tap: ReadyTap) {
    const order = orders?.find((row) => row.id === tap.id);
    if (order) await act(order, async () => { await undoReady({ data: { orderId: tap.id } }); return tap.part ? `${tap.number}: your dishes are not done yet.` : `${tap.number} is not ready any more. The customer has been told.`; }, tap.part ? {} : { status: "preparing", ready_at: null });
    setReadyTap(null);
  }
  const pay = useCallback((order: StaffOrder) => {
    if (!confirmInLanguage(`Did you receive ₹${order.total} for ${order.order_number}? Preparation starts now and this cannot be undone.`)) return;
    void act(order, async () => (await takePayment({ data: { orderId: order.id } })).alreadyPaid ? `${order.order_number}: this payment was already confirmed.` : `${order.order_number}: payment confirmed. Preparation has started.`, {});
  }, [act, takePayment]);
  const save = useCallback((order: StaffOrder) => void act(order, () => recoverPayment(order, confirmInLanguage, (refund) => recover({ data: { orderId: order.id, refund } })), {}), [act, recover]);
  function openScanned(found: { orderId: string; pickupCode: string }) {
    setScanning(false);
    const order = orders?.find((row) => row.id === found.orderId);
    const at = order && laneOf(order, staff.counter);
    if (!order) return setNotice("This order is not at your counter.");
    if (at !== "live" && at !== "awaiting") return setNotice(at === "payment" ? `${order.order_number} is not paid yet.` : `${order.order_number} was already handed over or closed.`);
    if (at === "live") return setNotice("Tap Ready first.");
    if (order.status !== "ready") return setNotice(`${order.order_number}: wait until these counters are ready: ${openCounters(order, "ready_at").join(", ")}`);
    setNotice("");
    setScanned(found.pickupCode);
    setCollecting(order.id);
  }
  const closeCollect = useCallback(() => setCollecting(null), []);

  return (
    <div className="hz-owner co-app co-staff-app">
      <header className="co-staff-bar">
        <span className="co-staff-brand"><img src="/hungryz-canteen-logo.webp" alt="" /><span><strong>HUNGRY Z</strong><small>Staff Dashboard</small></span></span>
        <div className="co-header-actions">
          <LanguageMenu language={language} onChange={onLanguageChange} />
          <div className="co-bell"><NotificationBell userId={staff.userId} language={language} /></div>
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
          {lanes.map(({ id, label, icon: Icon }) => <button key={id} type="button" className="co-card" aria-pressed={!q && lane === id} onClick={() => { setLane(id); setQuery(""); }}><span className="co-metric-icon"><Icon aria-hidden="true" /></span><strong data-no-translate>{orders ? counts[id] : "—"}</strong><small>{label}</small></button>)}
          <button type="button" className="co-card" aria-pressed={lane === "events"} onClick={() => { setLane("events"); setQuery(""); }}><span className="co-metric-icon"><CalendarDays aria-hidden="true" /></span><strong data-no-translate>{eventDesk.events?.length ?? "—"}</strong><small>Events</small></button>
        </div>
        {lane !== "events" && <label className="co-search co-staff-search"><Search aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by Order ID or name" aria-label="Search by Order ID or name" autoComplete="off" data-no-draft />{query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X aria-hidden="true" /></button>}</label>}
        {canScan && lane !== "events" && <button type="button" className="co-primary co-scan-open" onClick={() => { setNotice(""); setScanning(true); }}><ScanLine aria-hidden="true" /> Scan pickup QR</button>}
        {readyTap && !["collected", "cancelled", "uncollected"].includes(orders?.find((row) => row.id === readyTap.id)?.status ?? "") && <UndoReady key={readyTap.id + readyTap.at} tap={readyTap} busy={busy === readyTap.id} onUndo={() => void takeReadyBack(readyTap)} onOver={() => setReadyTap(null)} />}
        {notice && <p className="co-notice" role="status">{notice}</p>}
        {failed && <p className="co-notice" role="alert">Orders could not be loaded. <button type="button" className="co-link" onClick={() => void load()}>Try again</button></p>}
        {late > 0 && <p className="co-notice" role="alert"><b>A customer is waiting</b>{" "}<span>The food time is over. Tap Ready before the 10 minutes end, or the order is cancelled automatically.</span>{lane !== "live" && <>{" "}<button type="button" className="co-link" onClick={() => { setLane("live"); setQuery(""); }}>Show orders</button></>}</p>}
        {elsewhere.length > 0 && <p className="co-notice" role="status"><b data-no-translate>{elsewhere.map((row) => `${row.counter} (${row.count})`).join(", ")}</b>{": "}<span>Paid orders are waiting at another counter. To hand them over, ask your canteen owner to change your assigned counter.</span></p>}
        <h2 className="co-staff-heading">{lane === "events" ? "Events" : q ? "Search results" : current.label}</h2>
        {lane === "events" ? <StaffEvents {...eventDesk} /> : !orders ? !failed && <p className="co-loading" role="status">Orders are loading.</p>
          : !shown.length ? <div className="co-card co-empty"><ShoppingBag aria-hidden="true" /><p>{q ? "No orders match your search." : current.empty}</p>{!q && <span>{current.hint}</span>}</div>
          : <div className="co-staff-orders" key={q ? "search" : current.id}>{shown.map(({ order, lane: place }) => <StaffOrderCard key={order.id} order={order} counter={staff.counter} recoverable={staff.takesPayments && canRecoverPayment(order, now)} onRecover={save} lane={place} label={place === "live" ? liveClock(order, now).label : place === "payment" ? (counterSecondsLeft(order, now) ? "Time left to pay" : "Time is up") : ""} left={place === "live" ? liveClock(order, now).left : undefined} clock={place === "live" ? liveClock(order, now).clock : place === "payment" ? clockText(counterSecondsLeft(order, now)) : ""} collection={mine[order.id]} onCollect={openCollect} busy={busy === order.id} onReady={ready} onPay={pay} />)}</div>}
        <p className="co-staff-foot"><FlamesoneLine /></p>
      </main>

      {scanning && <PickupScanner onFound={openScanned} onClose={closeScan} />}
      {target && <CollectDialog key={target.id} order={target} scanned={scanned} onClose={closeCollect} onCollected={(order) => {
        // Shown at once here; the owner, customer and admin screens get the same change from the database.
        setOrders((rows) => rows?.map((row) => row.id === order.id ? { ...row, ...handedOver(row, staff.counter) } : row) ?? null);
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

/** This counter gave its food. The order is complete when no other counter still has some. */
function handedOver(order: StaffOrder, counter: string): Partial<StaffOrder> {
  const parts = partsOf(order).map((part) => sameCounter(part.counter, counter) ? { ...part, collected_at: new Date().toISOString() } : part);
  return eachCounter(order) && parts.some((part) => !part.collected_at) ? { counter_parts: parts } : { ...(parts.length ? { counter_parts: parts } : {}), status: "collected", completion_workflow: "manual" };
}

/** The other counters of the same order, for the counter that has to wait for them. */
function OtherCounters({ order, counter }: { order: StaffOrder; counter: string }) {
  const others = partsOf(order).filter((part) => !sameCounter(part.counter, counter));
  if (!others.length) return null;
  if (!eachCounter(order) && !isMainCounter(order, counter)) return <p className="co-staff-parts"><span>Tap Done when your dishes are made. Bring them to</span> <b data-no-translate>{order.counter}</b></p>;
  return <p className="co-staff-parts"><span>Other counters of this order</span>{others.map((part) => <span key={part.counter}><b data-no-translate>{part.counter}</b> <em>{part.collected_at ? "Collected" : part.ready_at || order.status === "ready" ? "Ready" : "Preparing"}</em></span>)}</p>;
}

const StaffOrderCard = memo(function StaffOrderCard({ order, counter, recoverable, onRecover, lane, label, left, clock, collection, busy, onCollect, onReady, onPay }: { order: StaffOrder; counter: string; /** Paid, but cancelled before anyone confirmed it. */ recoverable: boolean; onRecover: (order: StaffOrder) => void; lane: Lane; label: string; /** Seconds of the extra 10 minutes. */ left: number | undefined; clock: string; collection: StaffCollection | undefined; busy: boolean; onCollect: (id: string) => void; onReady: (order: StaffOrder) => void; onPay: (order: StaffOrder) => void }) {
  const helper = partsOf(order).length > 1 && !eachCounter(order) && !isMainCounter(order, counter);
  return (
    <article className="co-card co-staff-order" data-lane={lane} aria-label={order.order_number}>
      <header>
        <div><strong data-no-translate>{order.order_number}</strong><small data-no-translate>{orderTime(order.created_at)}</small></div>
        {lane === "payment" && <span className="co-badge"><b data-no-translate>₹{Number(order.total).toLocaleString("en-IN")}</b></span>}
      </header>
      <p className="co-staff-customer"><b data-no-translate>{order.customer_name}</b><span className={cn("co-staff-type", order.order_type === "parcel" && "is-parcel")}>{order.order_type === "parcel" ? <ShoppingBag aria-hidden="true" /> : <UtensilsCrossed aria-hidden="true" />}<span>{order.order_type === "parcel" ? "Parcel" : "Dine In"}</span></span></p>
      <ul data-no-translate>{order.lines.map((line, index) => <li key={`${line.name}-${index}`}><b>{line.qty}×</b><span>{line.name}</span></li>)}</ul>
      <dl>
        <div><dt>Payment</dt><dd className={cn(order.payment_status === "paid" ? "is-ok" : "is-due")}>{paymentText(order)}</dd></div>
        <div><dt>Counter</dt><dd data-no-translate>{partAt(order, counter)?.counter ?? order.counter}</dd></div>
        {lane === "payment" ? <div className="is-clock"><dt>{label}</dt><dd role="timer" aria-live="off"><Clock3 aria-hidden="true" /><span data-no-translate>{clock}</span></dd></div>
          : lane === "live" ? <div className="is-clock"><dt>{label}</dt>{clock ? <dd role="timer" aria-live="off"><Clock3 aria-hidden="true" /><span data-no-translate>{clock}</span></dd> : <dd className="is-due">Time is up</dd>}</div>
          : lane === "awaiting" ? <div><dt>Status</dt><dd className={order.status === "ready" ? "is-ok" : "is-due"}>{order.status === "ready" ? "Ready" : "Waiting for other counters"}</dd></div>
          : lane === "cancelled" ? <div><dt>Status</dt><dd className="is-due">Cancelled</dd></div>
          : <div><dt>Status</dt><dd className="is-ok">{helper && order.status !== "collected" ? "Done" : partAt(order, counter)?.collected_at ? "Collected" : ORDER_LABELS[order.status] ?? "Collected"}</dd></div>}
      </dl>
      {left !== undefined && <p className="co-late-note"><b>{lateNote(left).title}</b>{" "}<span>{lateNote(left).text}</span></p>}
      {cancelReason(order) && <p className="co-late-note"><span>{cancelReason(order)}</span></p>}
      {lane !== "cancelled" && lane !== "payment" && !(lane === "done" && helper) && <OtherCounters order={order} counter={counter} />}
      {recoverable && <button type="button" className="co-primary" disabled={busy} onClick={() => onRecover(order)}><Banknote aria-hidden="true" /> <span>Payment received</span> <span data-no-translate>₹{Number(order.total).toLocaleString("en-IN")}</span></button>}
      {lane === "done"
        ? collection && <p className="co-staff-by"><PackageCheck aria-hidden="true" /><span>Collected by you</span> <time dateTime={collection.collected_at} data-no-translate>{orderTime(collection.collected_at)}</time></p>
        : lane === "payment" ? <button type="button" className="co-primary" disabled={busy} onClick={() => onPay(order)}><Check aria-hidden="true" /> Confirm Payment</button>
        : lane !== "cancelled" && <>
          {lane === "live" && <button type="button" className="co-primary" disabled={busy} onClick={() => onReady(order)}>{helper ? <Check aria-hidden="true" /> : <BellRing aria-hidden="true" />} <span>{helper ? "Done" : "Ready"}</span></button>}
          {lane === "awaiting" && order.status === "ready" && <button type="button" className="co-primary" disabled={busy} onClick={() => onCollect(order.id)}><Check aria-hidden="true" /> Mark Collected</button>}
        </>}
    </article>
  );
});

/** The worker types the code the customer shows. The server compares it, so a wrong code can never collect an order. */
function CollectDialog({ order, scanned, onClose, onCollected, onChanged }: { order: StaffOrder; /** The code read from the customer's QR. */ scanned: string; onClose: () => void; onCollected: (order: StaffOrder) => void; onChanged: () => void }) {
  const collect = useServerFn(staffCollectOrder);
  const title = useId();
  const [code, setCode] = useState(scanned);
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
          <div className="co-code-field"><label htmlFor={`${title}-code`}>Pickup code the customer shows you</label><span><input id={`${title}-code`} className="is-pickup" required inputMode="numeric" autoComplete="off" maxLength={12} autoFocus={!scanned} value={code} onChange={(event) => setCode(event.target.value.replace(/\s/g, ""))} data-no-draft /></span></div>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="co-primary" disabled={busy || !code}><Check aria-hidden="true" /> {busy ? "Checking…" : "Mark Collected"}</button>
        </>}
      </form>
    </div>
  );
}

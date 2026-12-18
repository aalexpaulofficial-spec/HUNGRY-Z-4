import { createFileRoute, Link } from "@tanstack/react-router";
import { BackButton, useBackNavigationEnabled, useBackStep } from "@/lib/back-nav";
import { GlobalLoadingScreen } from "@/components/foodexa/GlobalLoadingScreen";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { flushSync } from "react-dom";
import { z } from "zod";
import { LogOut, Plus, Trash2, Pencil, Printer, Settings, Search, Minus, Pause, Play, ShoppingBag, X, Receipt, UtensilsCrossed, LayoutDashboard, CalendarDays, Image as ImageIcon, ChartNoAxesCombined, CircleHelp, Store, ArrowUpRight, Clock3, ChevronLeft, ChevronRight, LockKeyhole, Copy, UserRound, CreditCard, Maximize2, Minimize2, Check, Timer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CanteenTemplatePreview } from "@/components/foodexa/CanteenTemplatePreview";
import { CanteenTemplateBanner } from "@/components/foodexa/CanteenTemplateBanner";
import { OrderStatusBadge, orderStatusBorderClass } from "@/components/foodexa/OrderStatusBadge";
import { DEFAULT_BANNER_CROP, normalizeBannerCrop } from "@/lib/banner-crop";
import { createCanteenBannerUpload, createCanteenMenuImageUpload, getCanteenOwnerAccess, ownerDelayOrder, ownerRecordConfirmedBillPrint, ownerUpdateOrderStatus, saveCanteenAvailability, syncDueOrders } from "@/lib/hungry.functions";
import { ORDER_DELAY_STEPS, ORDER_TYPE_LABELS, orderCountdownEnd, orderPaymentMethodLabel, orderPaymentStatusLabel, type OrderType } from "@/lib/order-rules";
import { ORDER_LABELS, type MenuItem } from "@/lib/access";
import { foodImage } from "@/lib/foodexa-images";
import { cn } from "@/lib/utils";
import { backendConfigured } from "@/lib/backend-config";
import { SetupNotice } from "@/components/SetupNotice";
import { CanteenOwnerLoginForm } from "@/components/foodexa/CanteenOwnerLoginForm";
import { LanguageSelect, localizeDashboard, useDashboardLanguage } from "@/lib/dashboard-language";
import { isStandaloneApp } from "@/lib/pwa-install";
import { HeroInstallButton } from "@/components/foodexa/HeroInstallButton";
import { CanteenAnalytics, type AnalyticsOrder } from "@/components/foodexa/CanteenAnalytics";
import { OfflinePOSAnalytics } from "@/components/foodexa/OfflinePOSAnalytics";
import { EventCapacityPanel } from "@/components/foodexa/EventCapacityPanel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NotificationBell } from "@/components/foodexa/NotificationBell";
import { FeedbackDialog } from "@/components/foodexa/FeedbackDialog";
import { LegalDialog } from "@/components/foodexa/LegalDialog";
import { clearSessionState, useSessionState } from "@/lib/session-state";
import { privacyPolicy, termsConditions } from "@/content/legal";
import { CanteenAvailabilityPanel, type AvailabilitySettings } from "@/components/foodexa/CanteenAvailabilityPanel";

export const Route = createFileRoute("/canteen")({
  ssr: false,
  validateSearch: z.object({ code: z.string().optional(), orderId: z.string().uuid().optional(), eventId: z.string().uuid().optional() }),
  head: () => ({
    meta: [
      { title: "HUNGRY Z Canteen Dashboard" },
      { name: "theme-color", content: "#ffffff" },
      { name: "description", content: "Manage your HUNGRY Z canteen menu and live orders." },
      { property: "og:title", content: "HUNGRY Z Canteen Dashboard" },
      { property: "og:description", content: "Manage your canteen menu and orders on HUNGRY Z." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      { rel: "manifest", href: "/manifest-canteen.webmanifest" },
      { rel: "icon", href: "/icons/canteen-192.png", type: "image/png", sizes: "192x192" },
    ],
  }),
  component: CanteenPage,
});

const field =
  "w-full rounded-2xl border border-input bg-ink-soft px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none transition focus:border-primary";

type Canteen = { id: string; code: string; name: string; university_name: string; visibility: string; is_active: boolean; availability_mode: "schedule" | "open" | "closed"; operating_hours: AvailabilitySettings["operating_hours"]; timezone: string };

function CanteenPage() {
  const { orderId: notificationOrderId, eventId: notificationEventId } = Route.useSearch();
  const ownerAccess = useServerFn(getCanteenOwnerAccess);
  const siteNavigationEnabled = useBackNavigationEnabled();
  const [state, setState] = useState<"loading" | "auth" | "ok" | "pending" | "rejected" | "missing" | "error">("loading");
  const [canteen, setCanteen] = useState<Canteen | null>(null);
  const [ownerUserId, setOwnerUserId] = useState<string | null>(null);
  const { language, saveLanguage } = useDashboardLanguage(ownerUserId);
  const [err, setErr] = useState("");

  const resolve = useCallback(async () => {
    setErr("");
    setState("loading");
    try {
      const { data, error: authError } = await supabase.auth.getSession();
      if (authError) throw new Error("Could not read your owner session. Please sign in again.");
      const sessionUser = data.session?.user;
      if (!sessionUser) {
        setOwnerUserId(null);
        setCanteen(null);
        setState("auth");
        return;
      }
      setOwnerUserId(sessionUser.id);
      const cachedOwner = (() => {
        try { return JSON.parse(localStorage.getItem(`hungry:offline-canteen:${sessionUser.id}`) ?? "null") as { ownerUserId: string; canteen: Canteen } | null; }
        catch { return null; }
      })();
      if (!navigator.onLine && cachedOwner?.ownerUserId === sessionUser.id && cachedOwner.canteen?.id) {
        setCanteen(cachedOwner.canteen);
        setState("ok");
        return;
      }
      const access = await ownerAccess({ data: {} });
      if (access.status !== "approved") {
        setCanteen(null);
        if (access.status === "missing") {
          await supabase.auth.signOut();
          setOwnerUserId(null);
          setState("auth");
          return;
        }
        setState(access.status);
        return;
      }
      const q = supabase
        .from("canteens")
        .select("id, code, name, university_name, visibility, is_active, availability_mode, operating_hours, timezone")
        .eq("owner_user_id", sessionUser.id);
      const { data: rows, error } = await q.limit(1);
      if (error) throw new Error("Could not load your canteen. Please try again.");
      const c = (rows?.[0] as Canteen | undefined) ?? null;
      setCanteen(c);
      if (c) {
        try { localStorage.setItem(`hungry:offline-canteen:${sessionUser.id}`, JSON.stringify({ ownerUserId: sessionUser.id, canteen: c })); }
        catch { /* Offline snapshot is optional; a full iOS storage quota must not invalidate login. */ }
      }
      if (!c) {
        await supabase.auth.signOut();
        setOwnerUserId(null);
        setState("auth");
        return;
      }
      setState("ok");
    } catch (e) {
      try {
        const { data } = await supabase.auth.getSession();
        const user = data.session?.user;
        const cached = user ? JSON.parse(localStorage.getItem(`hungry:offline-canteen:${user.id}`) ?? "null") as { ownerUserId: string; canteen: Canteen } | null : null;
        if (user && cached?.ownerUserId === user.id && cached.canteen?.id && (!navigator.onLine || e instanceof TypeError)) {
          setOwnerUserId(user.id);
          setCanteen(cached.canteen);
          setState("ok");
          return;
        }
      } catch { /* No usable local session/snapshot; show the actual access error. */ }
      setErr(e instanceof Error ? e.message : "Could not verify your canteen access. Please try again.");
      setState("error");
    }
  }, [ownerAccess]);

  useEffect(() => localizeDashboard(document.body, language), [language]);

  useEffect(() => {
    if (backendConfigured) resolve();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function signOut() {
    if (canteen?.id) clearSessionState(`hungry-canteen-dashboard-tab-v2-${canteen.id}`);
    await supabase.auth.signOut({ scope: "local" });
    setCanteen(null);
    setOwnerUserId(null);
    setState("auth");
  }

  if (!backendConfigured) return (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="mx-auto mb-6 flex justify-center"><HeroInstallButton app="canteen" /></div>
      <SetupNotice title="Canteen dashboard isn't connected yet" />
    </div>
  );
  if (state === "loading") return (
    <GlobalLoadingScreen />
  );
  if (state === "ok" && canteen) return <Dashboard canteen={canteen} ownerUserId={ownerUserId ?? ""} notificationOrderId={notificationOrderId} notificationEventId={notificationEventId} onSignOut={signOut} language={language} onLanguageChange={saveLanguage} />;

  return (
    <div className="hz-canteen-login grain relative min-h-screen overflow-hidden bg-background px-4 py-10">
      {siteNavigationEnabled && (state === "auth" || state === "missing") && <BackButton />}
      <div className="ember anim-pulse-glow pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2" />
      <div className="relative mx-auto w-full max-w-md">
        {siteNavigationEnabled ? (
          <Link to="/" className="mb-8 flex items-center justify-center gap-2 display text-[15px] tracking-[0.3em]" aria-label="HUNGRY Z home"><img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="" className="h-10 w-10 rounded-full object-contain" />HUNGRY Z</Link>
        ) : (
          <span className="mb-8 flex items-center justify-center gap-2 display text-[15px] tracking-[0.3em]" aria-label="HUNGRY Z"><img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="" className="h-10 w-10 rounded-full object-contain" />HUNGRY Z</span>
        )}
        <div className="glass-red anim-rise rounded-[2rem] p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary-bright">Canteen Dashboard</p>
          {state === "auth" || state === "missing" ? (
            <div className="mt-4 space-y-4">
              <h1 className="display text-2xl">Canteen Owner Login</h1>
              <CanteenOwnerLoginForm initialError={err} onRegister={() => {
                window.location.href = isStandaloneApp() ? "/register-canteen?hungry_app=canteen" : "/register-canteen";
              }} />
            </div>
          ) : state === "pending" || state === "rejected" ? (
            <div className="mt-4 space-y-4">
              <h1 className="display text-2xl">
                {state === "pending" ? "Application under review" : "Application rejected"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {state === "pending"
                  ? "Your canteen application is under review. We'll email you when it has been reviewed."
                  : "Your canteen application was rejected. No rejection reason is available here; contact HUNGRY Z support for details."}
              </p>
              <button type="button" onClick={signOut} className="w-full rounded-full border border-border py-3 text-sm text-muted-foreground hover:text-foreground">Return to owner login</button>
            </div>
          ) : state === "error" ? (
            <div className="mt-4 space-y-4">
              <h1 className="display text-2xl">Could not load your dashboard</h1>
              <p role="alert" className="text-sm text-primary-bright">{err}</p>
              <div className="pt-1"><HeroInstallButton app="canteen" /></div>
              <button type="button" onClick={() => void resolve()} className="w-full rounded-full bg-primary py-3 text-sm font-semibold text-primary-foreground">Try again</button>
              <button type="button" onClick={signOut} className="w-full rounded-full border border-border py-3 text-sm text-muted-foreground hover:text-foreground">Sign out</button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

type Order = { id: string; order_number: string; customer_name: string; customer_role: "student" | "faculty" | "guest"; lines: { name: string; qty: number; price: number }[]; subtotal: number; total: number; discount: number; pickup_code: string; counter: string; status: string; created_at: string; order_type: string; payment_method: string; payment_status: string; bill_print_confirmed_at: string | null; completion_workflow: string | null; food_received_confirmed_at: string | null; prep_minutes?: number | null; preparing_started_at?: string | null; prep_delay_minutes?: number | null };

function isPrintedOrderComplete(order: Order) {
  return order.status !== "cancelled" && order.completion_workflow === "printed" && Boolean(order.food_received_confirmed_at);
}

function CanteenOrderStatusBadge({ order, className }: { order: Order; className?: string }) {
  if (order.completion_workflow !== "printed" || order.status === "cancelled") return <OrderStatusBadge status={order.status} className={className} />;
  const completed = isPrintedOrderComplete(order);
  return <OrderStatusBadge status={completed ? "collected" : order.status} label={completed ? "COMPLETED · BILL PRINTED" : "BILL PRINTED · AWAITING RECEIPT"} className={className} />;
}

/** Live preparation countdown for an approved order, with quick delay buttons. */
function KitchenCountdown({ order, busy, onDelay }: { order: Order; busy: boolean; onDelay: (minutes: 5 | 10 | 15) => void }) {
  const end = orderCountdownEnd(order);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const remaining = end === null ? null : Math.max(0, end - now);
  const total = Math.max(0, Math.ceil((remaining ?? 0) / 1000));
  const label = remaining === null ? "Starting…" : remaining === 0 ? "Time's up" : `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  const delayed = Number(order.prep_delay_minutes) || 0;
  return (
    <section className="hz-kitchen-countdown" aria-label="Preparation countdown">
      <div className="hz-kitchen-countdown-head">
        <Timer aria-hidden="true" />
        <div>
          <small>{remaining === 0 ? "Marking ready for pickup…" : "Ready for pickup in"}</small>
          <strong role="timer" aria-live="off">{label}</strong>
        </div>
      </div>
      {delayed > 0 && <p className="hz-kitchen-countdown-delay">Delayed by {delayed} min · customer notified</p>}
      <div className="hz-kitchen-countdown-actions" role="group" aria-label="Running late? Add time">
        <span>Running late?</span>
        {ORDER_DELAY_STEPS.map((minutes) => <button key={minutes} type="button" disabled={busy || remaining === 0 || delayed >= 60} onClick={() => onDelay(minutes)}>+{minutes} min</button>)}
      </div>
    </section>
  );
}

function OrderTypeBadge({ orderType }: { orderType: string }) {
  const isParcel = orderType === "parcel";
  const Icon = isParcel ? ShoppingBag : UtensilsCrossed;
  return <span className={cn("hz-order-type-badge", isParcel ? "is-parcel" : "is-dine-in")}><Icon aria-hidden="true" />{isParcel ? "Parcel" : "Dine In"}</span>;
}
type ReceiptPaperWidth = "auto" | "58" | "80";
type POSLine = Pick<MenuItem, "id" | "name" | "price" | "image" | "category" | "stock"> & { qty: number };
type OfflinePaymentMethod = "cash" | "upi" | "card";
type OfflineSale = { id: string; createdAt: string; lines: POSLine[]; subtotal: number; total: number; paymentMethod: OfflinePaymentMethod; paymentStatus: "paid" | "unpaid"; syncStatus?: "pending" | "synced" };
type HeldPOSOrder = { id: string; createdAt: string; lines: POSLine[]; paymentMethod?: OfflinePaymentMethod; paymentStatus?: "paid" | "unpaid" };
type OfflinePOSState = { current: POSLine[]; held: HeldPOSOrder[]; completed: OfflineSale[]; paymentMethod: OfflinePaymentMethod; paymentStatus: "paid" | "unpaid" };
type ReceiptPrintJob = { kind: "order"; order: Order } | { kind: "test"; counterName: string; createdAt: string } | { kind: "offline"; counterName: string; createdAt: string; orderNumber: string; transactionId: string; lines: { name: string; qty: number; price: number }[]; saleLines: POSLine[]; subtotal: number; total: number; paymentMethod: OfflinePaymentMethod; paymentStatus: "paid" | "unpaid" };
type ActiveReceiptPrint = { job: ReceiptPrintJob; paperWidth: ReceiptPaperWidth };
const printerPreferenceKey = (canteenId: string) => `hungry:printer-preferences:${canteenId}`;
const offlinePOSStorageKey = (canteenId: string) => `hungry:offline-pos:${canteenId}`;
const offlineMenuStorageKey = (canteenId: string) => `hungry:offline-menu:${canteenId}`;
function readOfflineMenu(canteenId: string): MenuItem[] {
  try {
    const value = JSON.parse(localStorage.getItem(offlineMenuStorageKey(canteenId)) ?? "[]");
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === "string" && typeof item.name === "string" && Number.isInteger(item.price)) as MenuItem[] : [];
  } catch { return []; }
}
function readOfflinePOS(canteenId: string): OfflinePOSState {
  try {
    const saved = JSON.parse(localStorage.getItem(offlinePOSStorageKey(canteenId)) ?? "null") as Partial<OfflinePOSState> | null;
    const validLine = (line: unknown): line is POSLine => !!line && typeof line === "object" &&
      "id" in line && typeof line.id === "string" && "name" in line && typeof line.name === "string" &&
      "price" in line && Number.isInteger(line.price) && line.price >= 0 && "qty" in line && Number.isInteger(line.qty) && line.qty > 0;
    const paymentMethod = saved?.paymentMethod === "upi" || saved?.paymentMethod === "card" ? saved.paymentMethod : "cash";
    return {
      current: Array.isArray(saved?.current) ? saved.current.filter(validLine) : [],
      held: Array.isArray(saved?.held) ? saved.held.filter((order) => !!order && typeof order === "object" && typeof order.id === "string" && Array.isArray(order.lines) && order.lines.length > 0 && order.lines.every(validLine)) : [],
      completed: Array.isArray(saved?.completed) ? saved.completed.filter((sale) => !!sale && typeof sale === "object" && typeof sale.id === "string" && typeof sale.createdAt === "string" && Array.isArray(sale.lines) && sale.lines.every(validLine) && Number.isFinite(sale.total) && (sale.paymentMethod === "cash" || sale.paymentMethod === "upi" || sale.paymentMethod === "card") && (sale.paymentStatus === "paid" || sale.paymentStatus === "unpaid")) : [],
      paymentMethod,
      paymentStatus: saved?.paymentStatus === "paid" ? "paid" : "unpaid",
    };
  } catch {
    return { current: [], held: [], completed: [], paymentMethod: "cash", paymentStatus: "unpaid" };
  }
}
function readPrinterPaperWidth(canteenId: string): ReceiptPaperWidth {
  try {
    const saved = localStorage.getItem(printerPreferenceKey(canteenId));
    const width = saved ? (JSON.parse(saved) as { paperWidth?: string }).paperWidth : null;
    return width === "58" || width === "80" ? width : "auto";
  } catch {
    return "80";
  }
}

function ThermalReceipt({ job, paperWidth }: { job: ReceiptPrintJob; paperWidth: ReceiptPaperWidth }) {
  const isTest = job.kind === "test";
  const createdAt = job.kind === "order" ? job.order.created_at : job.createdAt;
  const counterName = job.kind === "order" ? job.order.counter : job.counterName;
  const lines = job.kind === "order" ? job.order.lines : job.kind === "offline" ? job.lines : [{ name: "Printer test item", qty: 1, price: 0 }];
  const collectionCode = job.kind === "order" ? job.order.pickup_code : "1234";

  return (
    <section id="hungry-thermal-print" className={`hungry-print-only hungry-receipt-paper-${paperWidth}`} aria-label="HUNGRY Z receipt">
      <header className="hungry-receipt-header">
        <img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="HUNGRY Z official logo" width="160" height="160" decoding="sync" loading="eager" fetchPriority="high" />
        <h1>HUNGRY Z</h1>
        <p>NO QUEUES. SAVE FOOD.</p>
        <p>SMART CAMPUS FOOD ORDERING</p>
      </header>
      {isTest && <p className="hungry-receipt-test-label">TEST RECEIPT — NOT A REAL ORDER</p>}
      <div className="hungry-receipt-meta">
        <p><span>Order ID</span><strong>{job.kind === "test" ? "TEST-0001" : job.kind === "offline" ? job.orderNumber : job.order.order_number}</strong></p>
        <p><span>Order Time</span><strong>{new Date(createdAt).toLocaleString()}</strong></p>
        <p><span>Counter Name</span><strong>{counterName || "Counter 1"}</strong></p>
        <p><span>Order Type</span><strong>{job.kind === "test" ? "Dine In" : job.kind === "offline" ? "Offline counter bill" : ORDER_TYPE_LABELS[job.order.order_type as OrderType] ?? "Dine In"}</strong></p>
        <p><span>Payment Method</span><strong>{job.kind === "test" ? "Pay at Counter" : job.kind === "offline" ? job.paymentMethod.toUpperCase() : orderPaymentMethodLabel(job.order.payment_method)}</strong></p>
        <p><span>Payment Status</span><strong>{job.kind === "test" ? "Pending" : job.kind === "offline" ? job.paymentStatus.toUpperCase() : orderPaymentStatusLabel(job.order.payment_status)}</strong></p>
      </div>
      <div className="hungry-receipt-items">
        <h2>FOOD ITEMS</h2>
        {lines.map((line, index) => (
          <div className="hungry-receipt-item" key={`${line.name}-${index}`}>
            <strong className="hungry-receipt-item-name">{line.name}</strong>
            <strong className="hungry-receipt-quantity">x {line.qty}<span>Rs {line.price * line.qty}</span></strong>
          </div>
        ))}
        {job.kind !== "test" && <div className="hungry-receipt-totals"><p><span>Subtotal</span><strong>Rs {job.kind === "offline" ? job.subtotal : job.order.subtotal}</strong></p>{job.kind === "order" && job.order.discount > 0 && <p><span>Discount</span><strong>- Rs {job.order.discount}</strong></p>}<p className="hungry-receipt-total"><span>Total</span><strong>Rs {job.kind === "offline" ? job.total : job.order.total}</strong></p></div>}
      </div>
      <footer className="hungry-receipt-code-wrap">
        {job.kind === "offline" ? <><p>THANK YOU · HUNGRY Z</p><p className="mt-1">Offline counter bill</p></> : <><p>{isTest ? "SAMPLE COLLECTION CODE" : "CUSTOMER COLLECTION CODE"}</p><strong className="hungry-receipt-code">{collectionCode}</strong></>}
      </footer>
    </section>
  );
}

function OfflinePOSTab({
  canteenName, menu, current, held, pendingSyncCount, search, category, message, printing, paymentMethod, paymentStatus,
  isFullScreen, onToggleFullScreen,
  onSearch, onCategory, onAdd, onQuantity, onHold, onResume, onClear, onPrint, onPaymentMethod, onPaymentStatus,
}: {
  canteenName: string; menu: MenuItem[]; current: POSLine[]; held: HeldPOSOrder[]; pendingSyncCount: number; search: string; category: string; message: string; printing: boolean; paymentMethod: OfflinePaymentMethod; paymentStatus: "paid" | "unpaid";
  isFullScreen: boolean; onToggleFullScreen: () => void;
  onSearch: (value: string) => void; onCategory: (value: string) => void; onAdd: (item: MenuItem) => void; onQuantity: (id: string, delta: number) => void;
  onHold: () => void; onResume: (order: HeldPOSOrder) => void; onClear: () => void; onPrint: () => void; onPaymentMethod: (value: OfflinePaymentMethod) => void; onPaymentStatus: (value: "paid" | "unpaid") => void;
}) {
  // Online stock/availability controls online ordering only. Counter staff can bill any saved menu item.
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(true);
  const [isShifted, setIsShifted] = useState(false);
  const [isSymbols, setIsSymbols] = useState(false);
  const searchAreaRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const items = menu;
  const categories = ["All", ...Array.from(new Set(items.map((item) => item.category)))];
  const filtered = items.filter((item) =>
    (category === "All" || item.category === category) &&
    `${item.name} ${item.category} ${item.description}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const itemCount = current.reduce((sum, line) => sum + line.qty, 0);
  const subtotal = current.reduce((sum, line) => sum + line.price * line.qty, 0);

  useEffect(() => {
    if (!isKeyboardOpen) return;
    const closeIfOutside = (event: PointerEvent | FocusEvent) => {
      if (!searchAreaRef.current?.contains(event.target as Node)) setIsKeyboardOpen(false);
    };
    const closeIfSearchScrolledAway = () => {
      const bounds = searchInputRef.current?.getBoundingClientRect();
      if (!bounds || bounds.bottom <= 0 || bounds.top >= window.innerHeight) setIsKeyboardOpen(false);
    };
    document.addEventListener("pointerdown", closeIfOutside);
    document.addEventListener("focusin", closeIfOutside);
    window.addEventListener("scroll", closeIfSearchScrolledAway, true);
    return () => {
      document.removeEventListener("pointerdown", closeIfOutside);
      document.removeEventListener("focusin", closeIfOutside);
      window.removeEventListener("scroll", closeIfSearchScrolledAway, true);
    };
  }, [isKeyboardOpen]);

  return (
    <section className="hz-pos mt-5" aria-labelledby="offline-pos-title">
      <header className="hz-pos-header mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary">Counter billing · {canteenName}</p><h2 id="offline-pos-title" className="display mt-2 text-2xl sm:text-3xl">Offline POS</h2><p className="mt-2 text-xs text-muted-foreground">Quick sale using your published canteen menu and current prices.</p></div>
        <div className="hz-pos-header-actions">
          <button type="button" onClick={onToggleFullScreen} aria-pressed={isFullScreen} className="hz-pos-header-action">{isFullScreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}{isFullScreen ? " Exit full screen" : " Full screen"}</button>
          <div className="rounded-2xl border border-border bg-card px-4 py-2 text-right"><p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Items in bill</p><p className="text-xl font-black tabular-nums">{itemCount}</p></div>
        </div>
      </header>

      <div className="hz-pos-layout grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(19rem,.9fr)]">
        <div className="hz-pos-menu-panel min-w-0 rounded-3xl border border-border bg-card p-4 shadow-[var(--shadow-device)] sm:p-5">
          <div ref={searchAreaRef}>
            <label className="hz-pos-search-wrap relative block">
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input ref={searchInputRef} aria-label="Search POS menu" type="search" inputMode="search" onFocus={() => setIsKeyboardOpen(true)} value={search} onChange={(event) => onSearch(event.currentTarget.value)} placeholder="Search dishes by name or category" className="hz-pos-search w-full rounded-2xl border border-input bg-ink-soft py-3 pl-11 pr-12 text-sm text-foreground outline-none focus:border-primary" />
              <button type="button" aria-label="Clear search" onClick={() => { onSearch(""); searchInputRef.current?.focus(); }} className="hz-pos-clear grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-primary hover:bg-primary/10"><X className="h-4 w-4" /></button>
            </label>
            {isKeyboardOpen && <div role="group" className="hz-pos-keyboard mt-3 rounded-3xl border border-border bg-ink-soft p-2.5 sm:p-3" aria-label="On-screen search keyboard">
              <div className="hz-pos-keyboard-rows">
                <div className="hz-pos-key-row">{(isSymbols ? "!@#$%^&*()" : "1234567890").split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + key)} className="hz-pos-key">{key}</button>)}</div>
                <div className="hz-pos-key-row">{"QWERTYUIOP".split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + (isShifted ? key.toLowerCase() : key))} className="hz-pos-key">{isShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="hz-pos-key-row hz-pos-key-row-home">{"ASDFGHJKL".split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + (isShifted ? key.toLowerCase() : key))} className="hz-pos-key">{isShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="hz-pos-key-row">
                  <button type="button" aria-label="Shift case" aria-pressed={isShifted} onClick={() => setIsShifted((shifted) => !shifted)} className="hz-pos-key hz-pos-key-action">&#8679;</button>
                  {"ZXCVBNM".split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + (isShifted ? key.toLowerCase() : key))} className="hz-pos-key">{isShifted ? key.toLowerCase() : key}</button>)}
                  <button type="button" aria-label="Backspace" onClick={() => onSearch(Array.from(search).slice(0, -1).join(""))} className="hz-pos-key hz-pos-key-action">&#9003;</button>
                </div>
                <div className="hz-pos-key-row hz-pos-key-row-bottom">
                  <button type="button" onClick={() => setIsSymbols((symbols) => !symbols)} className="hz-pos-key hz-pos-key-action">{isSymbols ? "ABC" : "123"}</button>
                  <button type="button" onClick={() => onSearch(search + " ")} className="hz-pos-key hz-pos-key-space">Space</button>
                  <button type="button" aria-label="Hide keypad" onClick={() => setIsKeyboardOpen(false)} className="hz-pos-key hz-pos-key-cancel"><X aria-hidden="true" /> Hide Keypad</button>
                </div>
              </div>
            </div>}
          </div>
          <div className="hz-pos-categories mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Food categories">
            {categories.map((name) => <button key={name} type="button" onClick={() => { setIsKeyboardOpen(false); onCategory(name); }} aria-pressed={category === name} className={cn("min-h-10 shrink-0 rounded-full border px-4 text-xs font-bold transition", category === name ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground")}>{name}</button>)}
          </div>
          {filtered.length ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {filtered.map((item) => <button key={item.id} type="button" onClick={() => { setIsKeyboardOpen(false); onAdd(item); }} aria-label={`Add ${item.name}, ₹${item.price}`} className="hz-pos-item flex min-h-32 touch-manipulation flex-col justify-between rounded-2xl border border-border bg-background p-4 text-left transition hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-lg active:scale-[.98] sm:p-5">
              <span data-no-translate className="line-clamp-2 block text-sm font-bold leading-snug">{item.name}</span>
              <span className="mt-3 block text-base font-black text-primary">₹{item.price}</span>
            </button>)}
          </div> : <div className="mt-5 rounded-2xl border border-dashed border-border px-5 py-12 text-center"><UtensilsCrossed className="mx-auto h-7 w-7 text-muted-foreground" /><p className="mt-3 text-sm font-bold">{items.length ? "No matching dishes" : "No available menu items"}</p><p className="mt-1 text-xs text-muted-foreground">{items.length ? "Try another search or category." : "Add and publish items from the Menu section to use Offline POS."}</p></div>}
        </div>

        <aside className="hz-pos-bill rounded-3xl border border-border bg-card p-4 shadow-[var(--shadow-device)] sm:p-5" aria-label="Current counter bill">
          <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Current bill</p><h3 className="display mt-1 text-xl">Selected items</h3></div><Receipt className="mt-1 h-5 w-5 text-primary" /></div>
          <div className="mt-4 space-y-2 pr-1">
            {current.map((line) => <div key={line.id} className="flex items-center gap-3 rounded-2xl border border-border bg-background p-3">
              <div className="min-w-0 flex-1"><p data-no-translate className="truncate text-xs font-bold">{line.name}</p><p className="mt-1 text-[11px] text-muted-foreground">₹{line.price} × {line.qty} <span className="font-bold text-foreground">= ₹{line.price * line.qty}</span></p></div>
              <div className="flex shrink-0 items-center gap-1"><button type="button" aria-label={`Decrease ${line.name}`} onClick={() => onQuantity(line.id, -1)} className="grid h-9 w-9 place-items-center rounded-xl border border-border hover:border-primary/50"><Minus className="h-3.5 w-3.5" /></button><span className="w-6 text-center text-xs font-black tabular-nums">{line.qty}</span><button type="button" aria-label={`Increase ${line.name}`} onClick={() => onQuantity(line.id, 1)} className="grid h-9 w-9 place-items-center rounded-xl border border-border hover:border-primary/50"><Plus className="h-3.5 w-3.5" /></button></div>
            </div>)}
            {!current.length && <div className="grid min-h-36 place-items-center rounded-2xl border border-dashed border-border px-4 text-center"><div><ShoppingBag className="mx-auto h-6 w-6 text-muted-foreground" /><p className="mt-2 text-xs font-semibold text-muted-foreground">Tap menu items to add them to this bill.</p></div></div>}
          </div>
          <div className="mt-4 space-y-2 border-t border-border pt-4"><div className="flex justify-between text-sm text-muted-foreground"><span>Subtotal</span><span className="tabular-nums">₹{subtotal}</span></div><div className="flex items-baseline justify-between"><span className="text-xs font-bold uppercase tracking-wider">Total</span><strong className="text-2xl font-black tabular-nums">₹{subtotal}</strong></div></div>
          <div className="mt-4 grid gap-3 rounded-2xl bg-ink-soft p-3 sm:grid-cols-2">
            <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">OFFLINE payment method<select value={paymentMethod} onChange={(event) => onPaymentMethod(event.currentTarget.value as OfflinePaymentMethod)} className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold normal-case tracking-normal text-foreground"><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select></label>
            <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">OFFLINE payment status<select value={paymentStatus} onChange={(event) => onPaymentStatus(event.currentTarget.value as "paid" | "unpaid")} className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold normal-case tracking-normal text-foreground"><option value="unpaid">Unpaid</option><option value="paid">Paid</option></select></label>
          </div>
          {message && <p role="status" className="mt-3 rounded-xl border border-primary/25 bg-primary/10 p-3 text-xs text-foreground">{message}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={onHold} disabled={!current.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-3 text-xs font-bold disabled:opacity-40"><Pause className="h-4 w-4" /> Hold order</button><button type="button" onClick={onClear} disabled={!current.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-3 text-xs font-bold text-muted-foreground hover:border-primary/40 hover:text-primary disabled:opacity-40"><Trash2 className="h-4 w-4" /> Clear order</button></div>
          <button type="button" onClick={onPrint} disabled={!current.length || printing} className="mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground shadow-[var(--shadow-cinema)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"><Printer className="h-4 w-4" /> {printing ? "Preparing bill…" : "Print Bill"}</button>
          <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">OFFLINE POS bills are saved on this device after print confirmation. Payment status is a manual counter record; it does not alter online orders or payment records.</p>
          {pendingSyncCount > 0 && <p role="status" className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-foreground">{pendingSyncCount} OFFLINE POS transaction{pendingSyncCount === 1 ? "" : "s"} waiting to sync to Supabase.</p>}
          <section className="mt-6 border-t border-border pt-5" aria-labelledby="held-orders-title">
            <div className="mb-4 flex items-center justify-between gap-3"><div><h4 id="held-orders-title" className="text-sm font-bold">Held orders</h4><p className="mt-1 text-xs text-muted-foreground">Saved bills stay on this device until resumed.</p></div><span className="grid h-9 min-w-9 place-items-center rounded-full bg-muted px-2 text-xs font-bold tabular-nums">{held.length}</span></div>
            {held.length ? <div className="space-y-3">{held.map((order) => {
              const heldTotal = order.lines.reduce((sum, line) => sum + line.qty * line.price, 0);
              return <article key={order.id} className="rounded-2xl border border-border bg-background p-4 sm:p-5">
                <header className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Order ID</p><p className="mt-1 break-all font-mono text-sm font-bold">{order.id}</p><time dateTime={order.createdAt} className="mt-1 block text-xs text-muted-foreground">{new Date(order.createdAt).toLocaleString()}</time></div>
                  <button type="button" onClick={() => onResume(order)} disabled={!!current.length} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-black tracking-wide text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40"><Play className="h-4 w-4" /> RESUME</button>
                </header>
                <ul className="my-4 divide-y divide-border border-y border-border">
                  {order.lines.map((line) => <li key={line.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm"><span className="min-w-0 break-words"><strong className="mr-2 tabular-nums">{line.qty} ×</strong>{line.name}</span><span className="shrink-0 tabular-nums text-muted-foreground">₹{line.qty * line.price}</span></li>)}
                </ul>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div><dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Total</dt><dd className="mt-1 text-base font-black tabular-nums text-foreground">₹{heldTotal}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Payment method</dt><dd className="mt-1 text-xs font-bold">{(order.paymentMethod ?? "cash").toUpperCase()}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Payment status</dt><dd className="mt-1 text-xs font-bold">{(order.paymentStatus ?? "unpaid").toUpperCase()}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Items</dt><dd className="mt-1 text-xs font-bold tabular-nums">{order.lines.reduce((sum, line) => sum + line.qty, 0)}</dd></div>
                </dl>
              </article>;
            })}</div> : <p className="text-[11px] text-muted-foreground">No held bills on this device.</p>}
          </section>
        </aside>
      </div>
    </section>
  );
}

type CanteenTemplate = { canteen_id: string; banner_image_url: string | null; heading: string; description: string; banner_crop_x: number; banner_crop_y: number; banner_crop_zoom: number; updated_at?: string };
function normalizeCanteenTemplate(value: Partial<CanteenTemplate> | null | undefined, canteenId: string): CanteenTemplate {
  const crop = normalizeBannerCrop({ x: value?.banner_crop_x, y: value?.banner_crop_y, zoom: value?.banner_crop_zoom });
  return {
    canteen_id: value?.canteen_id ?? canteenId,
    banner_image_url: value?.banner_image_url ?? null,
    heading: value?.heading ?? "",
    description: value?.description ?? "",
    banner_crop_x: crop.x,
    banner_crop_y: crop.y,
    banner_crop_zoom: crop.zoom,
    ...(value?.updated_at ? { updated_at: value.updated_at } : {}),
  };
}
const uid = () => Math.random().toString(36).slice(2);
const NEXT: Record<string, string | undefined> = { placed: "preparing", ready: "collected" };
const BANNER_IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };
export function Dashboard({ canteen, ownerUserId, notificationOrderId, notificationEventId, onSignOut, language, onLanguageChange }: { canteen: Canteen; ownerUserId: string; notificationOrderId?: string; notificationEventId?: string; onSignOut: () => void; language: "en" | "hi" | "kn"; onLanguageChange: (language: "en" | "hi" | "kn") => void }) {
  const [tab, setTab] = useSessionState<"overview" | "menu" | "orders" | "pos" | "template" | "analytics" | "events" | "settings">(`hungry-canteen-dashboard-tab-v2-${canteen.id}`, "overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [pendingEventRequests, setPendingEventRequests] = useState(0);
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [eventUpdateNotice, setEventUpdateNotice] = useState(false);
  const [menu, setMenu] = useState<MenuItem[]>(() => readOfflineMenu(canteen.id));
  const [menuActionError, setMenuActionError] = useState("");
  const [menuSaving, setMenuSaving] = useState(false);
  const [pendingMenuMutations, setPendingMenuMutations] = useState<Set<string>>(() => new Set());
  const [orders, setOrders] = useState<Order[]>([]);
  const [todayOnlineSales, setTodayOnlineSales] = useState<{ id: string; created_at: string; total: number; status: string; payment_status: string }[] | null>(null);
  const [todayOnlineSalesError, setTodayOnlineSalesError] = useState(false);
  const [posState, setPOSState] = useState(() => readOfflinePOS(canteen.id));
  const offlineSyncLock = useRef(false);
  const [analyticsMode, setAnalyticsMode] = useSessionState<"online" | "offline">(`hungry-canteen-analytics-mode-${canteen.id}`, "online");
  const [posMessage, setPOSMessage] = useState("");
  const [posSearch, setPOSSearch] = useState("");
  const [posCategory, setPOSCategory] = useState("All");
  const [editing, setEditing] = useState<Partial<MenuItem> | null>(null);
  const [foodImageFile, setFoodImageFile] = useState<File | null>(null);
  const [foodImagePreview, setFoodImagePreview] = useState<string | null>(null);
  const [template, setTemplate] = useState<CanteenTemplate>({ canteen_id: canteen.id, banner_image_url: null, heading: "", description: "", banner_crop_x: 50, banner_crop_y: 50, banner_crop_zoom: 1 });
  const [templateHeading, setTemplateHeading] = useState("");
  const [templateDescription, setTemplateDescription] = useState("");
  const [templateImage, setTemplateImage] = useState<File | null>(null);
  const [templatePreview, setTemplatePreview] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [bannerCrop, setBannerCrop] = useState(DEFAULT_BANNER_CROP);
  useBackStep(tab !== "overview", () => setTab("overview"));
  useBackStep(!!editing, () => setEditing(null));
  useEffect(() => {
    if (notificationOrderId) {
      setTab("orders");
      setOrderStatusFilter("all");
      setSelectedOrderId(notificationOrderId);
    } else if (notificationEventId) {
      setTab("events");
    }
  }, [notificationEventId, notificationOrderId, setTab]);
  const [err, setErr] = useState("");
  const [orderMsg, setOrderMsg] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState<"all" | "placed" | "preparing" | "ready" | "completed" | "cancelled">("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const orderSearchInputRef = useRef<HTMLInputElement>(null);
  const [orderKeyboardOpen, setOrderKeyboardOpen] = useState(false);
  const [orderKeyboardSymbols, setOrderKeyboardSymbols] = useState(false);
  const [orderKeyboardShifted, setOrderKeyboardShifted] = useState(false);
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [printerSettingsOpen, setPrinterSettingsOpen] = useState(false);
  const [posFullScreen, setPOSFullScreen] = useState(false);
  const canteenAppRef = useRef<HTMLDivElement>(null);
  const [printerPaperWidth, setPrinterPaperWidth] = useState<ReceiptPaperWidth>(() => readPrinterPaperWidth(canteen.id));
  const [printDialogAvailable, setPrintDialogAvailable] = useState(false);
  const [printerSettingsMsg, setPrinterSettingsMsg] = useState("");
  const [canteenCodeCopied, setCanteenCodeCopied] = useState(false);
  const [printJob, setPrintJob] = useState<ActiveReceiptPrint | null>(null);

  const orderStatusCounts = useMemo(() => ({
    all: orders.length,
    placed: orders.filter((order) => order.status === "placed" && order.completion_workflow !== "printed").length,
    preparing: orders.filter((order) => order.status === "preparing" && order.completion_workflow !== "printed").length,
    ready: orders.filter((order) => order.status === "ready" && order.completion_workflow !== "printed").length,
    completed: orders.filter((order) => order.status === "collected" || isPrintedOrderComplete(order)).length,
    cancelled: orders.filter((order) => order.status === "cancelled").length,
  }), [orders]);
  const filteredOrders = useMemo(() => {
    const query = orderSearch.trim().toLocaleLowerCase();
    return orders.filter((order) => {
      const statusMatches = orderStatusFilter === "all"
        || (orderStatusFilter === "completed" ? order.status === "collected" || isPrintedOrderComplete(order) : order.completion_workflow !== "printed" && order.status === orderStatusFilter);
      const searchMatches = !query || [order.order_number, order.customer_name, order.pickup_code, order.payment_method, order.payment_status, ...order.lines.map((line) => line.name)]
        .some((value) => value.toLocaleLowerCase().includes(query));
      return statusMatches && searchMatches;
    });
  }, [orders, orderStatusFilter, orderSearch]);
  const selectedOrder = selectedOrderId === "" ? null : filteredOrders.find((order) => order.id === selectedOrderId) ?? (selectedOrderId === null ? filteredOrders[0] ?? null : null);
  const [printing, setPrinting] = useState(false);
  const printLock = useRef(false);
  const [ownerFeedbackOpen, setOwnerFeedbackOpen] = useState(false);
  const [ownerLegalPage, setOwnerLegalPage] = useState<"privacy" | "terms" | null>(null);
  const [availability, setAvailability] = useState(canteen);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const prepareMenuImageUpload = useServerFn(createCanteenMenuImageUpload);
  const prepareBannerImageUpload = useServerFn(createCanteenBannerUpload);
  const move = useServerFn(ownerUpdateOrderStatus);
  const delay = useServerFn(ownerDelayOrder);
  const syncDue = useServerFn(syncDueOrders);
  // When an approved order's countdown ends, switch it to "ready" straight away (the database
  // job also does this every minute, so the customer is notified even if this tab is closed).
  const nextDueAt = orders.reduce<number | null>((soonest, order) => {
    if (order.status !== "preparing" || order.completion_workflow === "printed") return soonest;
    const end = orderCountdownEnd(order);
    return end !== null && (soonest === null || end < soonest) ? end : soonest;
  }, null);
  useEffect(() => {
    if (nextDueAt === null) return;
    const timer = window.setTimeout(() => { void syncDue().catch(() => null); }, Math.max(1500, nextDueAt - Date.now() + 1500));
    return () => window.clearTimeout(timer);
  }, [nextDueAt, syncDue]);
  const recordConfirmedPrint = useServerFn(ownerRecordConfirmedBillPrint);
  const saveAvailability = useServerFn(saveCanteenAvailability);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setDate(tomorrowStart.getDate() + 1);
  const todayOfflineBills = posState.completed.filter((sale) => new Date(sale.createdAt) >= todayStart && new Date(sale.createdAt) < tomorrowStart);
  const todayOfflineRevenue = todayOfflineBills.filter((sale) => sale.paymentStatus === "paid").reduce((sum, sale) => sum + sale.total, 0);
  const todayOnlineCollected = todayOnlineSales?.filter((order) => order.payment_status === "paid" && order.status !== "cancelled").reduce((sum, order) => sum + Number(order.total || 0), 0) ?? null;
  const todayOnlineOrderCount = todayOnlineSales?.length ?? null;
  const onlineSalesBuckets = Array.from({ length: 8 }, (_, index) => {
    const hour = index * 3;
    const start = new Date(todayStart);
    start.setHours(hour);
    const end = new Date(start);
    end.setHours(hour + 3);
    const revenue = todayOnlineSales?.filter((order) => order.payment_status === "paid" && order.status !== "cancelled" && new Date(order.created_at) >= start && new Date(order.created_at) < end).reduce((sum, order) => sum + Number(order.total || 0), 0) ?? null;
    return { hour, start, revenue };
  });
  const maxOnlineSales = Math.max(1, ...onlineSalesBuckets.map(({ revenue }) => revenue ?? 0));
  const sidebarSections = [
    { key: "overview", label: "Dashboard", icon: LayoutDashboard },
    { key: "menu", label: `MENU (${menu.length})`, icon: UtensilsCrossed },
    { key: "orders", label: "ONLINE ORDERS", icon: ShoppingBag, count: activeOrderCount },
    { key: "pos", label: "OFFLINE POS", icon: Receipt },
    { key: "events", label: "FACULTY EVENTS", icon: CalendarDays, count: pendingEventRequests },
    { key: "template", label: "CHANGE TEMPLATE", icon: ImageIcon },
    { key: "analytics", label: "ANALYTICS", icon: ChartNoAxesCombined },
  ] as const;

  function selectSection(key: typeof sidebarSections[number]["key"] | "settings") {
    setTab(key);
    if (key !== "orders") setOrderKeyboardOpen(false);
    if (key === "orders") void refreshActiveOrderCount();
    if (key === "events") { setEventUpdateNotice(false); void refreshPendingEventRequests(); }
    if (key === "settings") { setPrinterSettingsOpen(true); setPrinterSettingsMsg(""); }
  }

  useEffect(() => {
    try { localStorage.setItem(offlinePOSStorageKey(canteen.id), JSON.stringify(posState)); }
    catch { setPOSMessage("This browser could not save the current or held counter orders locally."); }
  }, [canteen.id, posState]);

  useEffect(() => {
    if (menuSaving || pendingMenuMutations.size > 0) return;
    try { localStorage.setItem(offlineMenuStorageKey(canteen.id), JSON.stringify(menu)); }
    catch { setPOSMessage("The menu could not be saved for offline POS on this device."); }
  }, [canteen.id, menu, menuSaving, pendingMenuMutations]);

  useEffect(() => {
    const syncPending = async () => {
      if (!navigator.onLine || offlineSyncLock.current) return;
      const pending = posState.completed.filter((sale) => sale.syncStatus !== "synced");
      if (!pending.length) return;
      offlineSyncLock.current = true;
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const ownerUserId = sessionData.session?.user.id;
        if (!ownerUserId) return;
        for (const sale of pending) {
          const { error } = await supabase.from("offline_pos_transactions").upsert({
            transaction_id: sale.id,
            canteen_id: canteen.id,
            owner_user_id: ownerUserId,
            client_created_at: sale.createdAt,
            lines: sale.lines.map(({ id, name, qty, price }) => ({ menu_item_id: id, name, qty, unit_price: price })),
            subtotal: sale.subtotal,
            total: sale.total,
            payment_method: sale.paymentMethod,
            payment_status: sale.paymentStatus,
          }, { onConflict: "transaction_id", ignoreDuplicates: true });
          if (error) break;
          setPOSState((current) => ({ ...current, completed: current.completed.map((row) => row.id === sale.id ? { ...row, syncStatus: "synced" } : row) }));
        }
      } catch { /* Leave every unconfirmed transaction queued for the next retry. */ }
      finally { offlineSyncLock.current = false; }
    };
    void syncPending();
    window.addEventListener("online", syncPending);
    return () => window.removeEventListener("online", syncPending);
  }, [canteen.id, posState.completed]);

  useEffect(() => {
    if (!menu.length) return;
    setPOSState((current) => ({
      ...current,
      current: current.current.map((line) => {
        const item = menu.find((candidate) => candidate.id === line.id);
        return item ? { ...line, name: item.name, price: item.price, image: item.image, category: item.category, stock: item.stock } : line;
      }),
    }));
  }, [menu]);

  const refreshPendingEventRequests = useCallback(async () => {
    const { data: eventRows, error: eventError } = await supabase
      .from("faculty_events")
      .select("id")
      .eq("canteen_id", canteen.id)
      .is("archived_at", null);
    if (eventError) return;
    const eventIds = (eventRows ?? []).map((event) => event.id);
    if (eventIds.length === 0) {
      setPendingEventRequests(0);
      return;
    }
    const [capacityRequests, facultyEvents] = await Promise.all([
      supabase.from("faculty_event_capacity_requests").select("id", { count: "exact", head: true }).in("event_id", eventIds).eq("status", "pending"),
      supabase.from("faculty_events").select("id", { count: "exact", head: true }).eq("canteen_id", canteen.id).eq("status", "requested"),
    ]);
    if (!capacityRequests.error && !facultyEvents.error) {
      setPendingEventRequests((capacityRequests.count ?? 0) + (facultyEvents.count ?? 0));
    }
  }, [canteen.id]);

  const refreshActiveOrderCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("canteen_id", canteen.id)
        .neq("status", "collected")
        .neq("status", "cancelled")
        .or("completion_workflow.is.null,completion_workflow.neq.printed,food_received_confirmed_at.is.null");
      if (!error) setActiveOrderCount(count ?? 0);
    } catch {
      // Keep the last confirmed count; the Realtime subscription and retry interval refresh it.
    }
  }, [canteen.id]);

  useEffect(() => {
    void refreshPendingEventRequests();
    const channel = supabase.channel(`canteen-event-notifications-${canteen.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_capacity_requests" }, () => { void refreshPendingEventRequests(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_events", filter: `canteen_id=eq.${canteen.id}` }, () => { setEventUpdateNotice(true); void refreshPendingEventRequests(); })
      .subscribe();
    const retry = window.setInterval(() => void refreshPendingEventRequests(), 60000);
    return () => { window.clearInterval(retry); void supabase.removeChannel(channel); };
  }, [canteen.id, refreshPendingEventRequests]);

  useEffect(() => {
    setPrinterPaperWidth(readPrinterPaperWidth(canteen.id));
  }, [canteen.id]);

  useEffect(() => {
    setPrintDialogAvailable(typeof window.print === "function");
  }, []);

  useEffect(() => {
    const syncPrinterPreference = (event: StorageEvent) => {
      if (event.key !== null && event.key !== printerPreferenceKey(canteen.id)) return;
      setPrinterPaperWidth(readPrinterPaperWidth(canteen.id));
    };
    window.addEventListener("storage", syncPrinterPreference);
    return () => window.removeEventListener("storage", syncPrinterPreference);
  }, [canteen.id]);

  useEffect(() => {
    const syncPOSFullScreen = () => setPOSFullScreen(document.fullscreenElement === canteenAppRef.current);
    document.addEventListener("fullscreenchange", syncPOSFullScreen);
    return () => document.removeEventListener("fullscreenchange", syncPOSFullScreen);
  }, []);

  async function togglePOSFullScreen() {
    const app = canteenAppRef.current;
    if (!app) return;
    try {
      if (document.fullscreenElement === app) await document.exitFullscreen();
      else if (app.requestFullscreen) await app.requestFullscreen();
      else setPOSMessage("Full screen mode is not supported in this browser.");
    } catch {
      setPOSMessage("Could not enter full screen. Use your browser's full screen shortcut and try again.");
    }
  }

  function savePrinterPreferences() {
    try {
      localStorage.setItem(printerPreferenceKey(canteen.id), JSON.stringify({ paperWidth: printerPaperWidth }));
      setPrinterSettingsMsg(printerPaperWidth === "auto"
        ? "Receipt preferences saved. Your browser/device manages the selected printer and its paper settings."
        : `${printerPaperWidth}mm receipt width saved. Match this width to the paper setting in your printer dialog.`);
    } catch {
      setPrinterSettingsMsg("Could not save receipt preferences in this browser.");
    }
  }

  function addPOSItem(item: MenuItem) {
    setPOSMessage("");
    const existing = posState.current.find((line) => line.id === item.id);
    const nextQty = (existing?.qty ?? 0) + 1;
    if (nextQty < 1) {
      setPOSMessage("Quantity must be at least one.");
      return;
    }
    setPOSState((current) => {
      const line: POSLine = { id: item.id, name: item.name, price: item.price, image: item.image, category: item.category, stock: item.stock, qty: nextQty };
      return { ...current, current: existing ? current.current.map((row) => row.id === item.id ? line : row) : [...current.current, line] };
    });
  }

  function setPOSQuantity(itemId: string, delta: number) {
    setPOSMessage("");
    const item = menu.find((candidate) => candidate.id === itemId);
    setPOSState((current) => ({
      ...current,
      current: current.current.flatMap((line) => {
        if (line.id !== itemId) return [line];
        const nextQty = line.qty + delta;
        if (nextQty <= 0) return [];
        return [{ ...line, ...(item ? { name: item.name, price: item.price, image: item.image, category: item.category, stock: item.stock } : {}), qty: nextQty }];
      }),
    }));
  }

  function holdPOSOrder() {
    if (!posState.current.length) return;
    const heldOrder: HeldPOSOrder = { id: `H-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, createdAt: new Date().toISOString(), lines: posState.current, paymentMethod: posState.paymentMethod, paymentStatus: posState.paymentStatus };
    setPOSState((current) => ({ ...current, current: [], held: [heldOrder, ...current.held] }));
    setPOSMessage(`Order ${heldOrder.id} held on this device.`);
  }

  function resumePOSOrder(heldOrder: HeldPOSOrder) {
    if (posState.current.length) {
      setPOSMessage("Hold or clear the current bill before resuming another order.");
      return;
    }
    const restored = heldOrder.lines;
    setPOSState((current) => ({ ...current, current: restored, held: current.held.filter((order) => order.id !== heldOrder.id), paymentMethod: heldOrder.paymentMethod ?? current.paymentMethod, paymentStatus: heldOrder.paymentStatus ?? current.paymentStatus }));
    setPOSMessage(`Order ${heldOrder.id} resumed with its saved items, quantities and prices.`);
  }

  function clearPOSOrder() {
    if (!posState.current.length) return;
    setPOSState((current) => ({ ...current, current: [] }));
    setPOSMessage("Current bill cleared.");
  }

  function printPOSBill() {
    if (!posState.current.length) return;
    const subtotal = posState.current.reduce((sum, line) => sum + line.price * line.qty, 0);
    const createdAt = new Date().toISOString();
    const transactionId = crypto.randomUUID();
    const orderNumber = `POS-${transactionId.slice(0, 8).toUpperCase()}`;
    void startReceiptPrint({ kind: "offline", counterName: canteen.name, createdAt, orderNumber, transactionId, lines: posState.current.map(({ name, qty, price }) => ({ name, qty, price })), saleLines: posState.current, subtotal, total: subtotal, paymentMethod: posState.paymentMethod, paymentStatus: posState.paymentStatus });
  }

  async function startReceiptPrint(job: ReceiptPrintJob) {
    if (printLock.current) return;
    const receiptPaperWidth = printerPaperWidth;
    printLock.current = true;
    setPrinting(true);
    let finished = false;
    const clearPrintState = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener("afterprint", finishAfterPrint);
      if (cleanupTimer !== undefined) window.clearTimeout(cleanupTimer);
      printLock.current = false;
      flushSync(() => {
        setPrintJob(null);
        setPrinting(false);
      });
    };
    const finishAfterPrint = () => {
      clearPrintState();
      if (job.kind === "offline") {
        if (window.confirm(`Did ${job.orderNumber} print or save as PDF successfully? Confirming clears this bill from the current counter order.`)) {
          const sale: OfflineSale = { id: job.transactionId, createdAt: job.createdAt, lines: job.saleLines, subtotal: job.subtotal, total: job.total, paymentMethod: job.paymentMethod, paymentStatus: job.paymentStatus, syncStatus: "pending" };
          setPOSState((current) => ({ ...current, current: [], completed: [sale, ...current.completed] }));
          setPOSMessage(`${job.orderNumber} printed and added to this device's OFFLINE POS history.`);
        } else {
          setPOSMessage("Print was not confirmed. The current bill is still available.");
        }
        return;
      }
      if (job.kind === "test") {
        setOrderMsg("Test print dialog closed. No order or payment data was changed.");
        return;
      }
      if (!window.confirm(`Did ${job.order.order_number} print or save as PDF successfully? Choose Yes only if the bill was produced. This records a print audit only; it does not change payment or order status.`)) {
        setOrderMsg("Print was not confirmed. No print record or order/payment change was saved.");
        return;
      }
      setBusyOrder(job.order.id);
      void recordConfirmedPrint({ data: { orderId: job.order.id, paperWidth: receiptPaperWidth } })
        .then(({ alreadyConfirmed, confirmedAt }) => {
          setOrders((current) => current.map((order) => order.id === job.order.id ? { ...order, bill_print_confirmed_at: confirmedAt, completion_workflow: "printed" } : order));
          setOrderMsg(alreadyConfirmed
          ? `${job.order.order_number} already has a confirmed print. No duplicate record or customer notification was created.`
          : `${job.order.order_number} print confirmed. The customer can see the receipt status and confirm food receipt. Payment status was not changed.`);
        })
        .catch((cause) => {
          const message = cause instanceof Error ? cause.message : "Could not save the bill print record.";
          setOrderMsg(message);
          if (message === "You cannot confirm a print for this order.") window.location.reload();
        })
        .finally(() => setBusyOrder(null));
    };
    const finishWithoutPrintConfirmation = () => {
      clearPrintState();
      if (job.kind === "offline") setPOSMessage("Print dialog was not confirmed. The current bill is still available.");
      else setOrderMsg("Print dialog was not confirmed. The order and payment statuses were not changed.");
    };

    if (typeof window.print !== "function") {
      printLock.current = false;
      setPrinting(false);
      if (job.kind === "offline") setPOSMessage("Printing is not supported in this browser. The current bill was left unchanged.");
      else setOrderMsg("Printing is not supported in this browser. The order was left unchanged.");
      return;
    }
    window.addEventListener("afterprint", finishAfterPrint, { once: true });
    const cleanupTimer = window.setTimeout(finishWithoutPrintConfirmation, 60_000);
    try {
      flushSync(() => setPrintJob({ job, paperWidth: receiptPaperWidth }));
      const logo = document.querySelector<HTMLImageElement>("#hungry-thermal-print .hungry-receipt-header img");
      if (!logo) throw new Error("The HUNGRY Z receipt logo is missing.");
      if (!logo.complete) await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("The receipt logo did not finish loading.")), 10000);
        const cleanup = () => { window.clearTimeout(timeout); logo.removeEventListener("load", onLoad); logo.removeEventListener("error", onError); };
        const onLoad = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error("The receipt logo could not be loaded.")); };
        logo.addEventListener("load", onLoad, { once: true });
        logo.addEventListener("error", onError, { once: true });
        if (logo.complete) onLoad();
      });
      if (!logo.naturalWidth || !logo.naturalHeight) throw new Error("The receipt logo could not be loaded.");
      if (typeof logo.decode === "function") await logo.decode();
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      window.print();
    } catch (cause) {
      clearPrintState();
      const message = cause instanceof Error ? `${cause.message} The bill was not printed.` : "Could not open the browser print dialog.";
      if (job.kind === "offline") setPOSMessage(message);
      else setOrderMsg(message);
    }
  }

  useEffect(() => () => {
    if (foodImagePreview) URL.revokeObjectURL(foodImagePreview);
  }, [foodImagePreview]);

  useEffect(() => {
    if (!templateImage) {
      setTemplatePreview(null);
      return;
    }
    const previewUrl = URL.createObjectURL(templateImage);
    setTemplatePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [templateImage]);

  async function delayOrder(o: Order, minutes: 5 | 10 | 15) {
    setBusyOrder(o.id);
    setOrderMsg("");
    try {
      const r = await delay({ data: { orderId: o.id, minutes } });
      setOrders((current) => current.map((order) => order.id === o.id ? { ...order, prep_delay_minutes: r.delayMinutes } : order));
      setOrderMsg(`${o.order_number}: added ${minutes} minutes. The customer has been told.`);
    } catch (e) {
      setOrderMsg(e instanceof Error ? e.message : "Could not add the delay.");
    } finally {
      setBusyOrder(null);
    }
  }

  async function setStatus(o: Order, status: "preparing" | "collected" | "cancelled") {
    if (status === "cancelled" && !window.confirm(o.payment_method === "razorpay" && o.payment_status === "paid" ? `Cancel ${o.order_number}? The customer will be refunded ₹${o.total} automatically.` : `Cancel ${o.order_number}?`)) return;
    setBusyOrder(o.id);
    setOrderMsg("");
    const previousStatus = o.status;
    setOrders((current) => current.map((order) => order.id === o.id ? { ...order, status } : order));
    try {
      const r = await move({ data: {
        orderId: o.id,
        status,
        // The ready counter-order action is labelled "Mark paid & collected";
        // this flag records the staff member's explicit payment confirmation.
        counterPaymentConfirmed: status === "collected" && o.payment_method === "counter",
      } });
      setOrders((current) => current.map((order) => order.id === o.id ? { ...order, status, ...(status === "cancelled" && r.refund ? { payment_status: "refund_pending" } : {}) } : order));
      void refreshActiveOrderCount();
      if (r.refund) setOrderMsg(`${o.order_number} cancelled — refund started.`);
      else if (r.refundNeedsAttention) setOrderMsg(`${o.order_number} cancelled, but the refund needs attention. Please check the refund status and contact support.`);
      if (r.notificationsSent === false) setOrderMsg(`${o.order_number} status updated, but an email notification could not be delivered. Check email configuration and the email log.`);
    } catch (e) {
      setOrders((current) => current.map((order) => order.id === o.id ? { ...order, status: previousStatus } : order));
      const message = e instanceof Error ? e.message : "Could not update order";
      setOrderMsg(message);
      // Vercel can switch deployments while a dashboard tab is open. A stale
      // server-function session reports "Forbidden"; reload onto the current
      // build before asking the owner to retry the status change.
      if (message === "Forbidden") window.location.reload();
    } finally {
      setBusyOrder(null);
    }
  }

  useEffect(() => {
    const loadMenu = async () => {
      const { data, error } = await supabase.from("menu_items").select("*").eq("canteen_id", canteen.id).order("category").order("name");
      if (data && !error) {
        const loadedMenu = data as MenuItem[];
        setMenu(loadedMenu);
        try { localStorage.setItem(`hungry:offline-menu:${canteen.id}`, JSON.stringify(loadedMenu)); } catch { /* Keep online menu usable when local storage is full. */ }
      }
    };
    const loadOrders = async () => {
      const { data } = await supabase.from("orders").select("*").eq("canteen_id", canteen.id).order("created_at", { ascending: false }).limit(100);
      setOrders((data as unknown as Order[]) ?? []);
      void refreshActiveOrderCount();
    };
    const loadTemplate = async () => {
      const { data, error } = await supabase.from("canteen_templates").select("canteen_id,banner_image_url,heading,description,banner_crop_x,banner_crop_y,banner_crop_zoom,updated_at").eq("canteen_id", canteen.id).maybeSingle();
      if (error) {
        setTemplateError("Could not load the canteen template. Apply database/007_canteen_template_crop.sql after the earlier migrations and try again.");
        return;
      }
      const loadedTemplate = normalizeCanteenTemplate(data, canteen.id);
      setTemplate(loadedTemplate);
      setTemplateHeading(loadedTemplate.heading);
      setTemplateDescription(loadedTemplate.description);
      setBannerCrop(normalizeBannerCrop({ x: loadedTemplate.banner_crop_x, y: loadedTemplate.banner_crop_y, zoom: loadedTemplate.banner_crop_zoom }));
      setTemplateError("");
    };
    loadMenu();
    loadOrders();
    loadTemplate();
    const ch = supabase
      .channel(`canteen-${canteen.id}-${uid()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items", filter: `canteen_id=eq.${canteen.id}` }, (payload) => {
        const id = String((payload.eventType === "DELETE" ? payload.old : payload.new)?.id ?? "");
        if (!id) return;
        if (payload.eventType === "DELETE") setMenu((current) => current.filter((item) => item.id !== id));
        else {
          const changed = payload.new as MenuItem;
          setMenu((current) => [...current.filter((item) => item.id !== changed.id), changed].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `canteen_id=eq.${canteen.id}` }, (payload) => {
        const id = String((payload.eventType === "DELETE" ? payload.old : payload.new)?.id ?? "");
        if (!id) return;
        if (payload.eventType === "DELETE") setOrders((current) => current.filter((order) => order.id !== id));
        else {
          const changed = payload.new as Order;
          setOrders((current) => [changed, ...current.filter((order) => order.id !== changed.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100));
        }
        void refreshActiveOrderCount();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "canteen_templates", filter: `canteen_id=eq.${canteen.id}` }, loadTemplate)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "canteens", filter: `id=eq.${canteen.id}` }, (payload) => setAvailability(payload.new as Canteen))
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        void loadMenu();
        void loadOrders();
        void loadTemplate();
      });
    const refreshOnResume = () => {
      if (document.visibilityState !== "visible") return;
      void loadMenu();
      void loadOrders();
      void loadTemplate();
      void refreshActiveOrderCount();
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    const orderCountRetry = window.setInterval(() => void refreshActiveOrderCount(), 60000);
    return () => {
      window.clearInterval(orderCountRetry);
      document.removeEventListener("visibilitychange", refreshOnResume);
      void supabase.removeChannel(ch);
    };
  }, [canteen.id, refreshActiveOrderCount]);

  useEffect(() => {
    if (tab !== "overview") return;
    let active = true;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    setTodayOnlineSales(null);
    setTodayOnlineSalesError(false);
    const loadTodaySales = async () => {
      const rows: { id: string; created_at: string; total: number; status: string; payment_status: string }[] = [];
      try {
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await supabase.from("orders")
            .select("id,created_at,total,status,payment_status")
            .eq("canteen_id", canteen.id)
            .gte("created_at", start.toISOString())
            .lt("created_at", end.toISOString())
            .order("created_at", { ascending: true })
            .range(offset, offset + 999);
          if (error) throw error;
          const page = data ?? [];
          rows.push(...page as typeof rows);
          if (page.length < 1000) break;
        }
        if (active) setTodayOnlineSales(rows);
      } catch {
        if (active) { setTodayOnlineSales(null); setTodayOnlineSalesError(true); }
      }
    };
    void loadTodaySales();
    const channel = supabase.channel(`canteen-overview-sales-${canteen.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `canteen_id=eq.${canteen.id}` }, (payload) => {
        const row = payload.new as { id: string; created_at: string; total: number; status: string; payment_status: string };
        const rowId = String((payload.eventType === "DELETE" ? payload.old : payload.new)?.id ?? "");
        if (!rowId) return;
        setTodayOnlineSales((current) => {
          if (!current) return current;
          const inToday = payload.eventType !== "DELETE" && new Date(row.created_at) >= start && new Date(row.created_at) < end;
          const remaining = current.filter((order) => order.id !== rowId);
          return inToday ? [...remaining, row].sort((a, b) => a.created_at.localeCompare(b.created_at)) : remaining;
        });
      })
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        void loadTodaySales();
      });
    const refreshOnResume = () => { if (document.visibilityState === "visible") void loadTodaySales(); };
    document.addEventListener("visibilitychange", refreshOnResume);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refreshOnResume);
      void supabase.removeChannel(channel);
    };
  }, [canteen.id, tab]);

  async function updateAvailability(settings: AvailabilitySettings) {
    const previous = availability;
    setAvailability((current) => ({ ...current, availability_mode: settings.availability_mode, operating_hours: settings.operating_hours }));
    setAvailabilitySaving(true);
    try {
      const saved = await saveAvailability({ data: { availabilityMode: settings.availability_mode, operatingHours: settings.operating_hours } });
      setAvailability((current) => ({ ...current, ...saved, availability_mode: saved.availability_mode as Canteen["availability_mode"], operating_hours: saved.operating_hours as unknown as Canteen["operating_hours"] }));
    } catch (error) {
      setAvailability(previous);
      throw error;
    } finally {
      setAvailabilitySaving(false);
    }
  }

  async function saveTemplate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTemplateError("");
    const heading = templateHeading.trim();
    const description = templateDescription.trim();
    if (heading.length > 120) return setTemplateError("Keep the heading under 120 characters.");
    if (description.length > 500) return setTemplateError("Keep the description under 500 characters.");

    setSavingTemplate(true);
    let uploadedPath: string | null = null;
    try {
      let bannerImageUrl = template.banner_image_url;
      if (templateImage) {
        const extension = BANNER_IMAGE_TYPES[templateImage.type];
        if (!extension) throw new Error("Choose a JPG, PNG, WebP, or AVIF banner image.");
        if (templateImage.size > 8 * 1024 * 1024) throw new Error("Banner images must be 8 MB or smaller.");
        const uploadTarget = await prepareBannerImageUpload({
          data: {
            canteenId: canteen.id,
            contentType: templateImage.type as "image/jpeg" | "image/png" | "image/webp" | "image/avif",
          },
        });
        uploadedPath = uploadTarget.path;
        const storage = supabase.storage.from("canteen-home-banners");
        const { error: uploadError } = await storage.uploadToSignedUrl(uploadedPath, uploadTarget.token, templateImage, {
          cacheControl: "3600",
          contentType: templateImage.type,
        });
        if (uploadError) throw new Error(`Could not upload the banner image: ${uploadError.message}`);
        bannerImageUrl = uploadTarget.publicUrl;
      }
      const { data, error } = await supabase
        .from("canteen_templates")
        .upsert({ canteen_id: canteen.id, banner_image_url: bannerImageUrl, heading, description, banner_crop_x: bannerCrop.x, banner_crop_y: bannerCrop.y, banner_crop_zoom: bannerCrop.zoom }, { onConflict: "canteen_id" })
        .select("canteen_id,banner_image_url,heading,description,banner_crop_x,banner_crop_y,banner_crop_zoom,updated_at")
        .single();
      if (error || !data) throw new Error(error?.message || "Could not save the canteen template.");
      const savedTemplate = normalizeCanteenTemplate(data, canteen.id);
      setTemplate(savedTemplate);
      setTemplateHeading(savedTemplate.heading);
      setTemplateDescription(savedTemplate.description);
      setBannerCrop(normalizeBannerCrop({ x: savedTemplate.banner_crop_x, y: savedTemplate.banner_crop_y, zoom: savedTemplate.banner_crop_zoom }));
      setTemplateImage(null);
      setTab("template");
    } catch (error) {
      if (uploadedPath) {
        try {
          const { error: cleanupError } = await supabase.storage.from("canteen-home-banners").remove([uploadedPath]);
          if (cleanupError) console.warn("Could not remove the unused banner upload", cleanupError);
        } catch (cleanupError) {
          console.warn("Could not remove the unused banner upload", cleanupError);
        }
      }
      setTemplateError(error instanceof Error ? error.message : "Could not save the canteen template.");
    } finally {
      setSavingTemplate(false);
    }
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (menuSaving) return;
    setErr("");
    const fd = new FormData(e.currentTarget);
    const row = {
      canteen_id: canteen.id,
      name: String(fd.get("name") ?? "").trim().slice(0, 80),
      description: String(fd.get("description") ?? "").trim().slice(0, 300),
      price: Math.round(Number(fd.get("price"))),
      category: String(fd.get("category") ?? "").trim().slice(0, 30) || "Meals",
      prep_minutes: Math.round(Number(fd.get("prep_minutes")) || 10),
      counter: String(fd.get("counter") ?? "").trim().slice(0, 30) || "Counter 1",
      tag: String(fd.get("tag") ?? "").trim().slice(0, 30) || null,
      stock: String(fd.get("stock") ?? "").trim() === "" ? null : Math.max(0, Math.round(Number(fd.get("stock")))),
      image: String(editing?.image ?? ""),
      veg: fd.get("veg") === "on",
      available: fd.get("available") === "on",
    };
    if (!row.name || !Number.isFinite(row.price) || row.price < 0) return setErr("Enter a name and a valid price.");
    if (row.stock !== null && !Number.isFinite(row.stock)) return setErr("Stock must be a number, or empty for unlimited.");
    const previous = editing?.id ? menu.find((item) => item.id === editing.id) : undefined;
    const optimisticId = editing?.id ?? `pending-${uid()}`;
    const optimisticItem = { ...row, id: optimisticId, image: foodImagePreview ?? row.image } as MenuItem;
    setMenu((current) => [...current.filter((item) => item.id !== optimisticId), optimisticItem].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
    setMenuActionError("");
    setMenuSaving(true);
    let uploadedPath: string | null = null;
    try {
      if (foodImageFile) {
        const mimeToExtension: Record<string, string> = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/avif": "avif",
        };
        const extension = mimeToExtension[foodImageFile.type];
        if (!extension) throw new Error("Choose a JPG, PNG, WEBP, or AVIF food image.");
        if (foodImageFile.size > 8 * 1024 * 1024) throw new Error("Food images must be 8 MB or smaller.");
        const uploadTarget = await prepareMenuImageUpload({
          data: {
            canteenId: canteen.id,
            contentType: foodImageFile.type as "image/jpeg" | "image/png" | "image/webp" | "image/avif",
          },
        });
        uploadedPath = uploadTarget.path;
        const storage = supabase.storage.from("canteen-menu-images");
        const { error: uploadError } = await storage.uploadToSignedUrl(uploadedPath, uploadTarget.token, foodImageFile, {
          cacheControl: "3600",
          contentType: foodImageFile.type,
        });
        if (uploadError) throw new Error(`Could not upload the food image: ${uploadError.message}`);
        row.image = uploadTarget.publicUrl;
      }
      const result = editing?.id
        ? await supabase.from("menu_items").update(row).eq("id", editing.id).select().single()
        : await supabase.from("menu_items").insert(row).select().single();
      if (result.error) throw new Error(`Could not save the menu item: ${result.error.message}`);
      const savedItem = result.data as MenuItem;
      setMenu((current) => [...current.filter((item) => item.id !== optimisticId && item.id !== savedItem.id), savedItem].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
    } catch (e) {
      if (uploadedPath) await supabase.storage.from("canteen-menu-images").remove([uploadedPath]);
      setMenu((current) => editing?.id
        ? [...current.filter((item) => item.id !== editing.id), ...(previous ? [previous] : [])].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
        : current.filter((item) => item.id !== optimisticId));
      setMenuActionError(e instanceof Error ? e.message : "Could not save the menu item. Please try again.");
      return setErr(e instanceof Error ? e.message : "Could not save the menu item. Please try again.");
    } finally {
      setMenuSaving(false);
    }
    setEditing(null);
    setFoodImageFile(null);
    setFoodImagePreview(null);
  }

  async function toggleMenuAvailability(item: MenuItem) {
    if (pendingMenuMutations.has(item.id)) return;
    const nextAvailable = !item.available;
    setPendingMenuMutations((current) => new Set(current).add(item.id));
    setMenuActionError("");
    setMenu((current) => current.map((entry) => entry.id === item.id ? { ...entry, available: nextAvailable } : entry));
    try {
      const { error } = await supabase.from("menu_items").update({ available: nextAvailable }).eq("id", item.id).select("id").single();
      if (error) throw error;
    } catch (error) {
      setMenu((current) => current.map((entry) => entry.id === item.id ? { ...entry, available: item.available } : entry));
      setMenuActionError(`Could not update ${item.name}: ${error instanceof Error ? error.message : "Please try again."}`);
    } finally {
      setPendingMenuMutations((current) => { const next = new Set(current); next.delete(item.id); return next; });
    }
  }

  async function deleteMenuItem(item: MenuItem) {
    if (!window.confirm(`Remove ${item.name}?`)) return;
    if (pendingMenuMutations.has(item.id)) return;
    setPendingMenuMutations((current) => new Set(current).add(item.id));
    setMenuActionError("");
    setMenu((current) => current.filter((entry) => entry.id !== item.id));
    try {
      const { error } = await supabase.from("menu_items").delete().eq("id", item.id).select("id").single();
      if (error) throw error;
    } catch (error) {
      setMenu((current) => [...current.filter((entry) => entry.id !== item.id), item].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
      setMenuActionError(`Could not remove ${item.name}: ${error instanceof Error ? error.message : "Please try again."}`);
    } finally {
      setPendingMenuMutations((current) => { const next = new Set(current); next.delete(item.id); return next; });
    }
  }

  return (
    <div ref={canteenAppRef} className={cn("hz-canteen-app min-h-screen bg-background", posFullScreen && "is-pos-fullscreen")}>
      <div className={cn("hz-canteen-layout mx-auto w-full max-w-[1760px]", sidebarCollapsed && "is-sidebar-collapsed")}>
        <aside id="hz-canteen-sidebar" className="hz-canteen-sidebar" aria-label="Canteen dashboard navigation">
          <div className="hz-canteen-sidebar-brand"><img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="HUNGRY Z" /><span>HUNGRY Z</span><button type="button" className="hz-canteen-sidebar-toggle" aria-controls="hz-canteen-sidebar" aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}>{sidebarCollapsed ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />}</button></div>
          <nav className="hz-canteen-sidebar-nav" aria-label="Canteen dashboard sections">
            {sidebarSections.map((item) => { const { key, label, icon: Icon } = item; const count = "count" in item ? item.count : 0; return <button key={key} type="button" title={sidebarCollapsed ? label : undefined} aria-current={tab === key ? "page" : undefined} onClick={() => selectSection(key)} className={cn("hz-canteen-side-link", tab === key && "is-active")}><Icon aria-hidden="true" /><span>{label}</span>{count > 0 && <span className="hz-canteen-side-count">{count}</span>}</button>; })}
          </nav>
          <div className="hz-canteen-sidebar-footer">
            <button type="button" aria-current={tab === "settings" ? "page" : undefined} onClick={() => selectSection("settings")} className={cn("hz-canteen-side-link", tab === "settings" && "is-active")}><Settings aria-hidden="true" /><span>Settings</span></button>
            <button type="button" onClick={() => setOwnerFeedbackOpen(true)} className="hz-canteen-side-link"><CircleHelp aria-hidden="true" /><span>Help &amp; Support</span></button>
            <div className="hz-canteen-plan-card"><Store aria-hidden="true" /><div><strong data-no-translate>{canteen.name}</strong><span>Active canteen</span></div></div>
          </div>
        </aside>
        <main className="hz-canteen-main"><div className="hz-canteen-content">
        <header className="hz-canteen-header grid grid-cols-1 gap-4 rounded-3xl border border-border bg-card p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-6">
          <div className="hz-canteen-brand flex min-w-0 items-start gap-3 sm:gap-4">
            <BackButton inline />
            <div className="hz-canteen-brand-copy min-w-0 flex-1">
              <p className="mb-0.5 text-[10px] font-semibold tracking-[0.22em] text-primary-bright">CANTEEN DASHBOARD</p>
              <h1 data-no-translate className="display truncate text-xl leading-tight sm:text-2xl">{canteen.name}</h1>
              <button type="button" onClick={() => { void navigator.clipboard.writeText(canteen.code).then(() => { setCanteenCodeCopied(true); window.setTimeout(() => setCanteenCodeCopied(false), 1800); }).catch(() => setCanteenCodeCopied(false)); }} className="hz-canteen-code-button mt-1.5 inline-flex min-h-10 max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-primary/35 bg-primary/10 px-3 py-1.5 font-sans text-sm font-medium tracking-normal text-primary" aria-label="Copy HUNGRY Z Canteen Code"><span>CANTEEN CODE</span><span aria-hidden="true">·</span><span data-no-translate>{canteen.code}</span><span>{canteenCodeCopied ? "COPIED" : "COPY"}</span></button>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs leading-snug text-muted-foreground sm:text-sm"><span data-no-translate className="break-words">{canteen.university_name}</span><span aria-hidden="true">·</span><span className="capitalize">{canteen.visibility}</span></p>
            </div>
          </div>
          <div className="hz-canteen-actions flex min-w-0 flex-wrap items-center justify-end gap-2 sm:gap-3 lg:justify-self-end">
            <NotificationBell userId={ownerUserId} language={language} />
            <ThemeToggle scope="canteen" />
            <LanguageSelect language={language} onChange={onLanguageChange} className="hz-canteen-header-control" />
            <button onClick={onSignOut} className="hz-canteen-header-control flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-border px-4 py-2 text-xs text-muted-foreground hover:text-foreground"><LogOut className="h-3.5 w-3.5" /> Log out</button>
          </div>
        </header>
        {canteen.visibility === "maintenance" && <p className="mt-4 rounded-2xl border border-primary/40 bg-primary/10 p-3 text-sm text-primary-bright">Your canteen is in maintenance mode — customers can't place orders.</p>}
        {tab === "overview" && <section className="hz-canteen-overview-banner"><CanteenTemplateBanner layout="dashboard" imageUrl={template.banner_image_url} heading={template.heading} description={template.description} canteenName={canteen.name} universityName={canteen.university_name} cropX={template.banner_crop_x} cropY={template.banner_crop_y} cropZoom={template.banner_crop_zoom} /></section>}
        {tab === "overview" && <div id="canteen-availability"><CanteenAvailabilityPanel
          isActive={availability.is_active}
          visibility={availability.visibility}
          settings={{ availability_mode: availability.availability_mode, operating_hours: availability.operating_hours }}
          saving={availabilitySaving}
          onSave={updateAvailability}
        /></div>}
        {tab === "overview" && <section className="hz-canteen-overview" aria-label="Dashboard overview">
          <div className="hz-canteen-metric-grid">
            <button type="button" onClick={() => selectSection("orders")} className="hz-canteen-metric hz-metric-online"><span className="hz-canteen-metric-icon"><ShoppingBag aria-hidden="true" /></span><span><small>ONLINE ORDERS · TODAY</small><strong>{todayOnlineOrderCount === null ? "?" : todayOnlineOrderCount.toLocaleString(language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN")}</strong></span><ArrowUpRight aria-hidden="true" className="hz-canteen-metric-arrow" /></button>
            <button type="button" onClick={() => selectSection("pos")} className="hz-canteen-metric hz-metric-offline"><span className="hz-canteen-metric-icon"><Receipt aria-hidden="true" /></span><span><small>OFFLINE POS BILLS - TODAY</small><strong>{todayOfflineBills.length.toLocaleString(language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN")}</strong></span><ArrowUpRight aria-hidden="true" className="hz-canteen-metric-arrow" /></button>
            <button type="button" onClick={() => { setAnalyticsMode("online"); selectSection("analytics"); }} className="hz-canteen-metric hz-metric-sales"><span className="hz-canteen-metric-icon"><ChartNoAxesCombined aria-hidden="true" /></span><span><small>PAID ONLINE REVENUE · TODAY</small><strong>{todayOnlineCollected === null ? "?" : `${"\u20b9"}${todayOnlineCollected.toLocaleString("en-IN")}`}</strong></span><ArrowUpRight aria-hidden="true" className="hz-canteen-metric-arrow" /></button>
            <button type="button" onClick={() => { setAnalyticsMode("offline"); selectSection("analytics"); }} className="hz-canteen-metric hz-metric-offline-sales"><span className="hz-canteen-metric-icon"><Store aria-hidden="true" /></span><span><small>OFFLINE REVENUE - TODAY</small><strong>{`\u20b9${todayOfflineRevenue.toLocaleString("en-IN")}`}</strong></span><ArrowUpRight aria-hidden="true" className="hz-canteen-metric-arrow" /></button>
          </div>
          <div className="hz-canteen-overview-panels">
            <section className="hz-canteen-overview-panel hz-canteen-sales-panel" aria-labelledby="online-sales-heading">
              <div className="hz-canteen-panel-heading"><div><p className="hz-canteen-eyebrow">ONLINE SALES</p><h2 id="online-sales-heading">Today's Sales</h2></div><div className="hz-canteen-chart-total"><strong>{todayOnlineCollected === null ? "?" : `\u20b9${todayOnlineCollected.toLocaleString("en-IN")}`}</strong><span>ONLINE - TODAY</span></div></div>
              {todayOnlineSales === null ? <p className="hz-canteen-chart-state">{todayOnlineSalesError ? "Could not load online sales." : "Online sales are loading."}</p> : <div className="hz-canteen-sales-chart" role="img" aria-label="Online collected sales by time today">
                <div className="hz-canteen-chart-axis"><span>{`\u20b9${maxOnlineSales.toLocaleString("en-IN")}`}</span><span>{`\u20b9${Math.round(maxOnlineSales * .5).toLocaleString("en-IN")}`}</span><span>{`\u20b9${Math.round(maxOnlineSales * .25).toLocaleString("en-IN")}`}</span><span>0</span></div>
                {onlineSalesBuckets.map(({ hour, start, revenue }) => <div key={hour} className="hz-canteen-sales-column"><div className="hz-canteen-sales-track"><i style={{ height: `${Math.max(revenue ? revenue / maxOnlineSales * 100 : 2, 2)}%` }} /></div><small>{start.toLocaleTimeString(language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN", { hour: "numeric", hour12: true }).replace(" ", "")}</small></div>)}
              </div>}
            </section>
            <section className="hz-canteen-overview-panel hz-canteen-orders-panel" aria-labelledby="recent-online-heading">
              <div className="hz-canteen-panel-heading"><div><p className="hz-canteen-eyebrow">ONLINE</p><h2 id="recent-online-heading">Recent Online Orders</h2></div><button type="button" onClick={() => selectSection("orders")} className="hz-canteen-text-action">View all <ArrowUpRight aria-hidden="true" /></button></div>
              {!orders.length ? <div className="hz-canteen-empty"><ShoppingBag aria-hidden="true" /><p>No online orders yet.</p><span>New customer orders will appear here.</span></div> : <div className="hz-canteen-recent-orders">{orders.slice(0, 4).map((order) => <button key={order.id} type="button" onClick={() => selectSection("orders")} className="hz-canteen-recent-order"><span className="hz-canteen-recent-id">{order.order_number}</span><span className="hz-canteen-recent-items" data-no-translate>{order.lines.slice(0, 2).map((line) => `${line.qty} \u00d7 ${line.name}`).join(", ")}{order.lines.length > 2 ? ` +${order.lines.length - 2}` : ""}</span><strong>{`\u20b9${order.total.toLocaleString("en-IN")}`}</strong><span className={cn("hz-canteen-order-status", `is-${order.status}`)}>{ORDER_LABELS[order.status] ?? order.status}</span><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleTimeString(language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN", { hour: "numeric", minute: "2-digit" })}</time></button>)}</div>}
            </section>
          </div>
        </section>}

        {orderMsg && tab === "orders" && <p className="mt-4 rounded-2xl border border-primary/40 bg-primary/10 p-3 text-sm">{orderMsg}</p>}
        {tab === "settings" && printerSettingsOpen && (
          <section id="printer-settings-panel" className="hz-printer-settings mt-3" aria-labelledby="printer-settings-title">
            <div className="hz-printer-settings-heading">
              <span className="hz-printer-settings-icon"><Printer aria-hidden="true" /></span>
              <div><p className="hz-printer-settings-eyebrow">RECEIPT SETUP</p><h2 id="printer-settings-title" className="display">Printer Settings</h2><p>Use any printer available to this device through its browser or operating-system print dialog. Web pages cannot enumerate installed printers, read printer names/capabilities, or silently save a hardware destination. Choose your printer in the print dialog; your browser or device may remember its last choice. If no printer appears, connect or install it in your device's printer settings, then reopen the dialog.</p></div>
              <button type="button" onClick={() => { setPrinterSettingsOpen(false); setPrinterSettingsMsg(""); }} aria-label="Close Printer Settings" title="Close Printer Settings" className="hz-printer-settings-close"><X aria-hidden="true" /></button>
            </div>
            <div className="hz-printer-availability" role="status">
              <span className={cn("hz-printer-availability-indicator", printDialogAvailable && "is-ready")} aria-hidden="true" />
              <div><strong>{printDialogAvailable ? "Device print dialog available" : "Print dialog unavailable"}</strong><p>{printDialogAvailable ? "Open the test receipt below to see and choose printers installed or connected on this device." : "This browser does not provide the standard print dialog. Try a current browser on this device."}</p></div>
            </div>
            <fieldset className="hz-printer-widths">
              <legend>Receipt paper width</legend>
              {(["auto", "58", "80"] as const).map((width) => (
                <label key={width} className={cn("hz-printer-width-option", printerPaperWidth === width && "is-selected")}>
                  <input type="radio" name="receipt-paper-width" value={width} checked={printerPaperWidth === width} onChange={() => { setPrinterPaperWidth(width); setPrinterSettingsMsg(""); }} />
                  <span><strong>{width === "auto" ? "Device default" : `${width} mm`}</strong><small>{width === "auto" ? "Use the paper size selected in the print dialog" : `For ${width} mm receipt rolls on any compatible printer`}</small></span>
                </label>
              ))}
            </fieldset>
            <div className="hz-printer-settings-actions">
              <button type="button" onClick={savePrinterPreferences} className="hz-printer-save">Save Receipt Preferences</button>
              <button type="button" disabled={printing || !printDialogAvailable} onClick={() => startReceiptPrint({ kind: "test", counterName: canteen.name, createdAt: new Date().toISOString() })} className="hz-printer-test"><Printer aria-hidden="true" /> Choose Printer / Test Receipt</button>
              {printerSettingsMsg && <p role="status">{printerSettingsMsg}</p>}
            </div>
          </section>
        )}
        {tab === "pos" ? <OfflinePOSTab canteenName={canteen.name} menu={menu} current={posState.current} held={posState.held} pendingSyncCount={posState.completed.filter((sale) => sale.syncStatus !== "synced").length} search={posSearch} category={posCategory} message={posMessage} printing={printing} paymentMethod={posState.paymentMethod} paymentStatus={posState.paymentStatus} isFullScreen={posFullScreen} onToggleFullScreen={() => { void togglePOSFullScreen(); }} onPaymentMethod={(paymentMethod) => setPOSState((current) => ({ ...current, paymentMethod }))} onPaymentStatus={(paymentStatus) => setPOSState((current) => ({ ...current, paymentStatus }))} onSearch={setPOSSearch} onCategory={setPOSCategory} onAdd={addPOSItem} onQuantity={setPOSQuantity} onHold={holdPOSOrder} onResume={resumePOSOrder} onClear={clearPOSOrder} onPrint={printPOSBill} /> : tab === "orders" ? (
          <div className="hz-orders-page mt-6">
            <section className="hz-orders-banner" aria-labelledby="online-orders-title">
              <div className="hz-orders-banner-icon"><LockKeyhole aria-hidden="true" /></div>
              <div className="hz-orders-banner-copy"><h2 id="online-orders-title">Online Orders</h2><p>Manage incoming orders, track preparation, and mark them ready for pickup.</p></div>
              <div className="hz-orders-live"><span /> Live Orders <strong>{activeOrderCount.toLocaleString("en-IN")}</strong></div>
            </section>
            <div className="hz-orders-summary" aria-label="Order totals by status">
              {([
                ["Total Orders", orderStatusCounts.all, ShoppingBag],
                ["Order Received", orderStatusCounts.placed, Clock3],
                ["Preparing", orderStatusCounts.preparing, UtensilsCrossed],
                ["Ready for Pickup", orderStatusCounts.ready, Receipt],
                ["Completed", orderStatusCounts.completed, CalendarDays],
                ["Cancelled", orderStatusCounts.cancelled, X],
              ] as const).map(([label, value, Icon]) => <article key={label}><span><Icon aria-hidden="true" /></span><div><strong>{value.toLocaleString("en-IN")}</strong><small>{label}</small></div></article>)}
            </div>
            <div className="hz-orders-toolbar">
              <div className="hz-orders-filters" role="group" aria-label="Filter online orders">
                {(["all", "placed", "preparing", "ready", "completed", "cancelled"] as const).map((filter) => {
                  const labels = { all: "All Orders", placed: "Order Received", preparing: "Preparing", ready: "Ready", completed: "Completed", cancelled: "Cancelled" };
                  return <button key={filter} type="button" aria-pressed={orderStatusFilter === filter} onClick={() => { setOrderStatusFilter(filter); setSelectedOrderId(null); }} className={cn("hz-orders-filter", orderStatusFilter === filter && "is-active")}>{labels[filter]} <span>{orderStatusCounts[filter]}</span></button>;
                })}
              </div>
              <div className="hz-orders-search"><button type="button" className={cn("hz-orders-search-trigger", orderKeyboardOpen && "is-open")} aria-label={orderKeyboardOpen ? "Hide on-screen search keyboard" : "Show on-screen search keyboard"} aria-expanded={orderKeyboardOpen} aria-controls="online-orders-keyboard" onClick={() => setOrderKeyboardOpen((open) => !open)}><Search aria-hidden="true" /></button><input ref={orderSearchInputRef} type="search" inputMode="search" aria-label="Search by order ID or customer" value={orderSearch} onFocus={() => setOrderKeyboardOpen(true)} onChange={(event) => { setOrderSearch(event.currentTarget.value); setSelectedOrderId(null); }} placeholder="Search Order ID, Customer..." /><button type="button" aria-label="Clear order search" onClick={() => { setOrderSearch(""); setSelectedOrderId(null); orderSearchInputRef.current?.focus(); }} disabled={!orderSearch}><X aria-hidden="true" /></button></div>
            </div>
            {orderKeyboardOpen && <div id="online-orders-keyboard" className="hz-pos-keyboard hz-orders-keyboard" role="group" aria-label="On-screen order search keyboard">
              <div className="hz-pos-keyboard-rows">
                <div className="hz-pos-key-row">{(orderKeyboardSymbols ? "!@#$%^&*()" : "1234567890").split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + key); setSelectedOrderId(null); }} className="hz-pos-key">{key}</button>)}</div>
                <div className="hz-pos-key-row">{"QWERTYUIOP".split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + (orderKeyboardShifted ? key.toLowerCase() : key)); setSelectedOrderId(null); }} className="hz-pos-key">{orderKeyboardShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="hz-pos-key-row hz-pos-key-row-home">{"ASDFGHJKL".split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + (orderKeyboardShifted ? key.toLowerCase() : key)); setSelectedOrderId(null); }} className="hz-pos-key">{orderKeyboardShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="hz-pos-key-row">
                  <button type="button" aria-label="Shift letter case" aria-pressed={orderKeyboardShifted} onClick={() => setOrderKeyboardShifted((shifted) => !shifted)} className="hz-pos-key hz-pos-key-action">⇧</button>
                  {"ZXCVBNM".split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + (orderKeyboardShifted ? key.toLowerCase() : key)); setSelectedOrderId(null); }} className="hz-pos-key">{orderKeyboardShifted ? key.toLowerCase() : key}</button>)}
                  <button type="button" aria-label="Backspace" onClick={() => { setOrderSearch((value) => Array.from(value).slice(0, -1).join("")); setSelectedOrderId(null); }} className="hz-pos-key hz-pos-key-action">⌫</button>
                </div>
                <div className="hz-pos-key-row hz-pos-key-row-bottom">
                  <button type="button" onClick={() => setOrderKeyboardSymbols((symbols) => !symbols)} className="hz-pos-key hz-pos-key-action">{orderKeyboardSymbols ? "ABC" : "123"}</button>
                  <button type="button" onClick={() => { setOrderSearch((value) => value + " "); setSelectedOrderId(null); }} className="hz-pos-key hz-pos-key-space">Space</button>
                  <button type="button" aria-label="Hide keypad" onClick={() => setOrderKeyboardOpen(false)} className="hz-pos-key hz-pos-key-cancel"><X aria-hidden="true" /> Hide Keypad</button>
                </div>
              </div>
            </div>}
            {orderMsg && <p className="hz-orders-message" role="status">{orderMsg}</p>}
            {!orders.length ? <div className="hz-canteen-empty hz-orders-empty"><ShoppingBag aria-hidden="true" /><p>No online orders yet.</p><span>New customer orders will appear here.</span></div> : !filteredOrders.length ? <div className="hz-canteen-empty hz-orders-empty"><Search aria-hidden="true" /><p>No matching orders.</p><span>Try another status or search term.</span></div> : (
              <div className={cn("hz-orders-workspace", selectedOrder && "has-selection")}>
                <section className="hz-orders-table-panel" aria-label="Online order list">
                  <div className="hz-orders-table-scroll"><table className="hz-orders-table"><thead><tr><th aria-label="Select order"></th><th>Order ID</th><th>Customer</th><th>Type</th><th>Items</th><th>Amount</th><th>Status</th><th>Time</th></tr></thead><tbody>
                    {filteredOrders.map((order) => <tr key={order.id} aria-selected={selectedOrder?.id === order.id} onClick={() => setSelectedOrderId(order.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedOrderId(order.id); } }} tabIndex={0}>
                      <td><input type="checkbox" aria-label={`Show details for order ${order.order_number}`} checked={selectedOrder?.id === order.id} onClick={(event) => event.stopPropagation()} onChange={() => setSelectedOrderId(order.id)} /></td>
                      <td><strong>{order.order_number}</strong></td>
                      <td><span className="hz-orders-table-customer"><UserRound aria-hidden="true" />{order.customer_name}</span><span className="mt-1 inline-flex rounded-full border border-border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">{order.customer_role ?? "guest"}</span></td>
                      <td><OrderTypeBadge orderType={order.order_type} /></td>
                      <td><span className="hz-orders-table-items" data-no-translate>{order.lines.slice(0, 2).map((line) => `${line.name} ×${line.qty}`).join(", ")}{order.lines.length > 2 ? ` +${order.lines.length - 2}` : ""}</span></td>
                      <td><strong>₹{order.total.toLocaleString("en-IN")}</strong></td>
                      <td><CanteenOrderStatusBadge order={order} className="hz-orders-table-status max-w-none text-left text-[9px] tracking-normal" /></td>
                      <td><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleTimeString(language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN", { hour: "numeric", minute: "2-digit" })}</time></td>
                    </tr>)}
                  </tbody></table></div>
                  <footer className="hz-orders-table-footer"><span>Showing <strong>{filteredOrders.length}</strong> {filteredOrders.length === 1 ? "order" : "orders"}</span><span>Order list updates automatically</span></footer>
                </section>
                {selectedOrder && <aside className="hz-order-details" aria-labelledby="order-details-title">
                  <header><h2 id="order-details-title">Order Details</h2><button type="button" aria-label="Close order details" onClick={() => setSelectedOrderId("")}><X aria-hidden="true" /></button></header>
                  <div className="hz-order-details-id"><strong>{selectedOrder.order_number}</strong><CanteenOrderStatusBadge order={selectedOrder} className="max-w-none text-left text-[9px] tracking-normal" /></div>
                  <div className="hz-order-details-meta"><p><UserRound aria-hidden="true" /><span>Customer<strong>{selectedOrder.customer_name}</strong></span></p><p><UserRound aria-hidden="true" /><span>Customer role<strong className="capitalize">{selectedOrder.customer_role ?? "guest"}</strong></span></p><p><ShoppingBag aria-hidden="true" /><span>Order type<OrderTypeBadge orderType={selectedOrder.order_type} /></span></p><p><CalendarDays aria-hidden="true" /><span>Order time<strong>{new Date(selectedOrder.created_at).toLocaleString()}</strong></span></p><p><Receipt aria-hidden="true" /><span>Pickup code<strong>{selectedOrder.pickup_code || "—"}</strong></span></p><p><CreditCard aria-hidden="true" /><span>Payment<strong>{orderPaymentMethodLabel(selectedOrder.payment_method)} · {orderPaymentStatusLabel(selectedOrder.payment_status)}{selectedOrder.payment_method === "counter" && selectedOrder.payment_status !== "paid" ? ` · ₹${selectedOrder.total} due` : ""}</strong></span></p></div>
                  <section className="hz-order-details-food"><h3><UtensilsCrossed aria-hidden="true" /> Food Items ({selectedOrder.lines.length})</h3>{selectedOrder.lines.map((line, index) => <div key={`${line.name}-${index}`}><span>{line.name} ×{line.qty}</span><small>₹{line.price} each <strong>₹{(line.price * line.qty).toLocaleString("en-IN")}</strong></small></div>)}</section>
                  <div className="hz-order-details-total"><span>Total Amount</span><strong>₹{selectedOrder.total.toLocaleString("en-IN")}</strong></div>
                  {selectedOrder.completion_workflow === "printed" && <p className="hz-order-details-notice">{selectedOrder.food_received_confirmed_at ? "Customer confirmed that food was received." : "Bill printed. Waiting for customer to confirm food receipt."}</p>}
                  {selectedOrder.status === "preparing" && selectedOrder.completion_workflow !== "printed" && <KitchenCountdown order={selectedOrder} busy={busyOrder === selectedOrder.id} onDelay={(minutes) => void delayOrder(selectedOrder, minutes)} />}
                  {selectedOrder.status === "placed" && selectedOrder.completion_workflow !== "printed" && <p className="hz-order-details-notice">New order. Approve it to start the {Math.max(1, Number(selectedOrder.prep_minutes) || 1)}-minute preparation countdown. The customer is told automatically when it is ready.</p>}
                  <div className="hz-order-details-actions">
                    {selectedOrder.status !== "cancelled" && selectedOrder.completion_workflow !== "manual" && (selectedOrder.bill_print_confirmed_at ? <><button type="button" disabled className="hz-order-detail-action is-primary"><Printer aria-hidden="true" /> BILL PRINTED</button><button type="button" disabled={printing || busyOrder === selectedOrder.id} onClick={() => { if (window.confirm(`Authorized reprint for ${selectedOrder.order_number}? This will not create another print record or customer notification.`)) void startReceiptPrint({ kind: "order", order: selectedOrder }); }} className="hz-order-detail-action"><Printer aria-hidden="true" /> Reprint Bill</button></> : <button type="button" disabled={printing || busyOrder === selectedOrder.id} onClick={() => void startReceiptPrint({ kind: "order", order: selectedOrder })} className="hz-order-detail-action is-primary"><Printer aria-hidden="true" /> Print Bill</button>)}
                    {NEXT[selectedOrder.status] && selectedOrder.completion_workflow !== "printed" && <button type="button" disabled={busyOrder === selectedOrder.id} onClick={() => setStatus(selectedOrder, NEXT[selectedOrder.status] as "preparing" | "collected")} className={cn("hz-order-detail-action", selectedOrder.status === "placed" && "is-primary")}>{selectedOrder.status === "placed" ? <><Check aria-hidden="true" /> Approve Order</> : selectedOrder.status === "ready" && selectedOrder.payment_method === "counter" ? "Mark Paid & Collected" : `Mark ${ORDER_LABELS[NEXT[selectedOrder.status]!]}`}</button>}
                    {selectedOrder.status === "placed" && <button type="button" disabled={busyOrder === selectedOrder.id} onClick={() => setStatus(selectedOrder, "cancelled")} className="hz-order-detail-action is-danger"><X aria-hidden="true" /> Cancel Order</button>}
                  </div>
                </aside>}
              </div>
            )}
          </div>) : tab === "settings" ? (
          <section className="hz-owner-settings-page mt-6" aria-labelledby="owner-settings-title">
            <header className="hz-owner-settings-header"><span><Settings aria-hidden="true" /></span><div><p>ACCOUNT &amp; OPERATIONS</p><h2 id="owner-settings-title" className="display">Canteen Settings</h2><small>Manage service hours, receipt printing, and your canteen details.</small></div></header>
            <div className="hz-owner-settings-grid">
              <CanteenAvailabilityPanel isActive={availability.is_active} visibility={availability.visibility} settings={{ availability_mode: availability.availability_mode, operating_hours: availability.operating_hours }} saving={availabilitySaving} onSave={updateAvailability} />
              <section className="hz-owner-settings-profile" aria-label="Canteen profile">
                <div className="hz-owner-settings-card-icon"><Store aria-hidden="true" /></div>
                <div className="hz-owner-settings-profile-heading"><p>PROFILE</p><h3>{canteen.name}</h3><span>{canteen.university_name}</span></div>
                <dl>
                  <div><dt>Canteen code</dt><dd>{canteen.code}</dd></div>
                  <div><dt>Listing visibility</dt><dd className="capitalize">{canteen.visibility}</dd></div>
                  <div><dt>Account status</dt><dd>{canteen.is_active ? "Active" : "Inactive"}</dd></div>
                </dl>
                <button type="button" onClick={() => { void navigator.clipboard.writeText(canteen.code).then(() => { setCanteenCodeCopied(true); window.setTimeout(() => setCanteenCodeCopied(false), 1800); }).catch(() => setCanteenCodeCopied(false)); }}><Copy aria-hidden="true" /> {canteenCodeCopied ? "Copied" : "Copy canteen code"}</button>
                <button type="button" className="is-logout" onClick={onSignOut}><LogOut aria-hidden="true" /> Log out</button>
              </section>
            </div>
          </section>
        ) : tab === "template" ? (
          <form onSubmit={saveTemplate} className="hz-template-editor mt-6">
            <header className="hz-template-editor-header"><span><ImageIcon aria-hidden="true" /></span><div><p>STUDENT STORE FRONT</p><h2 className="display">Student Home Banner</h2><small>Set the image and message students see when they open this canteen.</small></div></header>
            <div className="hz-template-editor-layout">
              <div className="hz-template-edit-fields">
                <label className="hz-template-upload-field">
                  <span><strong>Banner image</strong><small>JPG, PNG, WebP, or AVIF · Max 8 MB</small></span>
                  <input type="file" name="templateImage" accept="image/jpeg,image/png,image/webp,image/avif" aria-label="Choose canteen banner image" onChange={(event) => { setTemplateImage(event.currentTarget.files?.[0] ?? null); setBannerCrop(DEFAULT_BANNER_CROP); }} className={cn(field, "file:mr-3 file:rounded-full file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary-foreground")} />
                </label>
                <label className="hz-template-copy-field"><span>Banner heading <small>Optional</small></span><input name="templateHeading" maxLength={120} value={templateHeading} onChange={(event) => setTemplateHeading(event.currentTarget.value)} placeholder="Browse campus food." className={field} /></label>
                <label className="hz-template-copy-field"><span>Description <small>Optional</small></span><textarea name="templateDescription" maxLength={500} value={templateDescription} onChange={(event) => setTemplateDescription(event.currentTarget.value)} placeholder="Add a short message for students" rows={4} className={field} /></label>
              </div>
              <section className="hz-template-preview-card" aria-label="Student banner live preview"><header><div><p>LIVE PREVIEW</p><h3>Student dashboard banner</h3></div><span>Preview each size before saving</span></header><CanteenTemplatePreview imageUrl={templatePreview ?? template.banner_image_url} heading={templateHeading} description={templateDescription} canteenName={canteen.name} universityName={canteen.university_name} crop={bannerCrop} onCropChange={setBannerCrop} /></section>
            </div>
            {templateError && <p role="alert" className="text-sm text-primary-bright">{templateError}</p>}
            <div className="hz-template-editor-actions">
              <p>Your existing banner will stay live until you save these changes.</p>
              <div><button disabled={savingTemplate} className="rounded-full bg-primary px-6 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-60">{savingTemplate ? "Saving template…" : "Save template"}</button><button type="button" disabled={savingTemplate} onClick={() => { setTemplateImage(null); setTemplateError(""); setTab("menu"); }} className="rounded-full border border-border px-6 py-2.5 text-xs text-muted-foreground disabled:opacity-60">Cancel</button></div>
            </div>
          </form>
        ) : tab === "analytics" ? (
          <section className="mt-5" aria-label="Select analytics mode">
            <div className="hz-analytics-revenue" aria-label="Today's online, offline, and total revenue">
              <article><span className="hz-analytics-revenue-icon"><ShoppingBag aria-hidden="true" /></span><div><p>ONLINE REVENUE · TODAY</p><strong>{todayOnlineCollected === null ? "Loading…" : `₹${todayOnlineCollected.toLocaleString("en-IN")}`}</strong><small>Paid online orders</small></div></article>
              <article><span className="hz-analytics-revenue-icon"><Receipt aria-hidden="true" /></span><div><p>OFFLINE REVENUE · TODAY</p><strong>₹{todayOfflineRevenue.toLocaleString("en-IN")}</strong><small>Paid POS bills on this device</small></div></article>
              <article className="is-total"><span className="hz-analytics-revenue-icon"><ChartNoAxesCombined aria-hidden="true" /></span><div><p>TOTAL REVENUE · TODAY</p><strong>{todayOnlineCollected === null ? "Loading…" : `₹${(todayOnlineCollected + todayOfflineRevenue).toLocaleString("en-IN")}`}</strong><small>Online plus offline collected sales</small></div></article>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3">
              <div><p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Separate reports</p><p className="mt-1 text-xs text-muted-foreground">Choose one sales channel to view its statistics and order history.</p></div>
              <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
                {(["online", "offline"] as const).map((mode) => <button key={mode} type="button" aria-pressed={analyticsMode === mode} onClick={() => setAnalyticsMode(mode)} className={cn("min-h-11 rounded-xl border px-5 text-xs font-black tracking-wider", analyticsMode === mode ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground")}>{mode.toUpperCase()} ANALYTICS</button>)}
              </div>
            </div>
            {analyticsMode === "online" ? <CanteenAnalytics canteenId={canteen.id} canteenName={canteen.name} liveOrders={orders as AnalyticsOrder[]} /> : <OfflinePOSAnalytics sales={posState.completed} />}
          </section>
        ) : tab === "events" ? (
          <div className="mt-6"><EventCapacityPanel mode="canteen" canteenId={canteen.id} canteenName={canteen.name} /></div>
        ) : tab === "menu" ? (
          <div className="mt-6">
            <button disabled={menuSaving} onClick={() => { setErr(""); setFoodImageFile(null); setFoodImagePreview(null); setEditing({ veg: true, available: true }); }} className="flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"><Plus className="h-4 w-4" /> Add item</button>
            {editing && (
              <form key={editing.id ?? "new"} onSubmit={save} className="glass-red mt-4 grid gap-3 rounded-3xl p-5 sm:grid-cols-2">
                <input name="name" defaultValue={editing.name} placeholder="Item name" className={field} />
                <input name="price" type="number" min={0} defaultValue={editing.price} placeholder="Price (₹)" className={field} />
                <input name="category" defaultValue={editing.category} placeholder="Category (e.g. Meals)" className={field} />
                <input name="prep_minutes" type="number" min={1} max={180} defaultValue={editing.prep_minutes ?? ""} placeholder="Preparation minutes" className={field} />
                <input name="counter" defaultValue={editing.counter} placeholder="Counter (e.g. Counter 1)" className={field} />
                <input name="tag" defaultValue={editing.tag ?? ""} placeholder="Tag (optional, e.g. Bestseller)" className={field} />
                <input name="stock" type="number" min={0} max={100000} defaultValue={editing.stock ?? ""} placeholder="Stock (empty = unlimited)" aria-label="Stock" className={field} />
                <textarea name="description" defaultValue={editing.description} placeholder="Description" rows={2} className={cn(field, "sm:col-span-2")} />
                <div className="space-y-2 sm:col-span-2">
                  <label htmlFor="food-image-upload" className="block text-xs font-semibold text-foreground">Upload Food Image</label>
                  <input
                    id="food-image-upload"
                    name="food_image"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    aria-label="Choose food image file"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0] ?? null;
                      setFoodImageFile(file);
                      setFoodImagePreview(file ? URL.createObjectURL(file) : null);
                    }}
                    className={cn(field, "file:mr-4 file:rounded-full file:border-0 file:bg-primary file:px-4 file:py-2 file:text-xs file:font-semibold file:text-primary-foreground")}
                  />
                  {(foodImagePreview || editing.image) && <img src={foodImagePreview ?? foodImage(editing.image)} alt={foodImagePreview ? "Selected food image preview" : "Current food image"} className="h-32 w-32 rounded-2xl border border-border object-cover" />}
                  <p className="text-xs text-muted-foreground">Choose a JPG, PNG, WEBP, or AVIF image (up to 8 MB).</p>
                </div>
                <div className="flex items-center gap-5 text-sm">
                  <label className="flex items-center gap-2"><input type="checkbox" name="veg" defaultChecked={editing.veg} /> Veg</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="available" defaultChecked={editing.available} /> Available</label>
                </div>
                {err && <p className="text-xs text-primary-bright sm:col-span-2">{err}</p>}
                <div className="flex gap-2 sm:col-span-2">
                  <button disabled={menuSaving} className="rounded-full bg-primary px-6 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-60">{menuSaving ? "Saving…" : "Save"}</button>
                  <button type="button" disabled={menuSaving} onClick={() => { setEditing(null); setFoodImageFile(null); setFoodImagePreview(null); }} className="rounded-full border border-border px-6 py-2.5 text-xs text-muted-foreground disabled:opacity-60">Cancel</button>
                </div>
              </form>
            )}
            {menuActionError && <p role="alert" className="mt-3 rounded-xl border border-primary/30 bg-primary/10 p-3 text-xs text-primary-bright">{menuActionError}</p>}
            <div className="mt-5 space-y-3">
              {!menu.length && <p className="rounded-3xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Your menu is empty. Add your first item — it goes live for customers instantly.</p>}
              {menu.map((m) => (
                <div key={m.id} className={cn("flex items-center gap-4 rounded-3xl border border-border bg-card p-4", !m.available && "opacity-60")}>
                  <img src={foodImage(m.image)} alt="" className="h-14 w-14 rounded-xl object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{m.name}</p>
                    <p className="text-xs text-muted-foreground"><span>{m.category}</span> · ₹{m.price} · {m.prep_minutes}m{m.stock != null && <> · {m.stock} <span>in stock</span></>}</p>
                  </div>
                  <button disabled={pendingMenuMutations.has(m.id)} onClick={() => void toggleMenuAvailability(m)} className={cn("rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest disabled:opacity-60", m.available ? "bg-chart-4/20 text-chart-4" : "bg-muted text-muted-foreground")}>{m.available ? "Available" : "Sold out"}</button>
                  <button disabled={menuSaving} aria-label={`Edit ${m.name}`} onClick={() => { setFoodImageFile(null); setFoodImagePreview(null); setEditing(m); }} className="grid h-8 w-8 place-items-center rounded-full border border-border disabled:opacity-50"><Pencil className="h-3.5 w-3.5" /></button>
                  <button disabled={pendingMenuMutations.has(m.id)} aria-label={`Delete ${m.name}`} onClick={() => void deleteMenuItem(m)} className="grid h-8 w-8 place-items-center rounded-full border border-border disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <section className="mt-4 rounded-3xl border border-border bg-card p-4 sm:p-5" aria-label="Canteen owner support and legal information">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="display text-base">Owner Help &amp; Legal</h2><p className="mt-1 text-[11px] text-muted-foreground">For order, payment and canteen operations support.</p></div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setOwnerLegalPage("privacy")} className="rounded-full border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground">Privacy Policy</button><button type="button" onClick={() => setOwnerLegalPage("terms")} className="rounded-full border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground">Terms &amp; Conditions</button><button type="button" onClick={() => setOwnerFeedbackOpen(true)} className="rounded-full border border-primary/50 px-3 py-2 text-xs font-semibold text-foreground hover:bg-primary/10">Feedback &amp; Report</button></div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">Payment support: <a href="mailto:hungryofficialx@gmail.com" className="text-primary-bright underline">hungryofficialx@gmail.com</a>. Include the Order ID and payment reference.</p>
      </section>
        </div></main>
      </div>

      {ownerFeedbackOpen && <FeedbackDialog mode="canteen-report" onClose={() => setOwnerFeedbackOpen(false)} />}
      {ownerLegalPage && <LegalDialog legalDocument={ownerLegalPage === "privacy" ? privacyPolicy : termsConditions} onClose={() => setOwnerLegalPage(null)} themeScope="canteen" />}
      {printJob && <ThermalReceipt job={printJob.job} paperWidth={printJob.paperWidth} />}
    </div>
  );
}

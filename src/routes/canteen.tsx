import { createFileRoute, Link } from "@tanstack/react-router";
import { BackButton, useBackNavigationEnabled, useBackStep } from "@/lib/back-nav";
import { GlobalLoadingScreen } from "@/components/foodexa/GlobalLoadingScreen";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { flushSync } from "react-dom";
import { z } from "zod";
import { LogOut, Plus, Trash2, Pencil, Printer, Settings, Search, Minus, Pause, Play, ShoppingBag, X, Receipt, UtensilsCrossed, LayoutDashboard, CalendarDays, Image as ImageIcon, ChartNoAxesCombined, CircleHelp, Store, ChevronLeft, ChevronRight, Copy, Maximize2, Minimize2, Check, Bell, Mail, Menu as MenuIcon, Keyboard as KeyboardIcon, MessageSquareText, ShieldCheck, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CanteenTemplatePreview } from "@/components/foodexa/CanteenTemplatePreview";
import { DEFAULT_BANNER_CROP, normalizeBannerCrop } from "@/lib/banner-crop";
import { createCanteenBannerUpload, createCanteenMenuImageUpload, getCanteenOwnerAccess, ownerDelayOrder, ownerRecordConfirmedBillPrint, ownerUpdateOrderStatus, saveCanteenAvailability, syncDueOrders } from "@/lib/hungry.functions";
import { ORDER_DELAY_STEPS, ORDER_TYPE_LABELS, orderCountdownEnd, orderLane, type OrderLane, orderPaymentMethodLabel, orderPaymentStatusLabel, type OrderType } from "@/lib/order-rules";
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
import { CanteenLocationPanel } from "@/components/foodexa/CanteenLocationPanel";
import { CanteenAvailabilityPanel, type AvailabilitySettings } from "@/components/foodexa/CanteenAvailabilityPanel";
import { FlamesoneLine, OwnerFreeLine } from "@/components/foodexa/FlamesoneLine";
import { FoodPhoto, OrderCard, TrackOrderPanel, orderTime, useDishPhotos, type CanteenSpot, type Order, type OrderActions } from "@/components/canteen/OrderBoard";
import burgerPhoto from "@/assets/oz-burger.webp";
import platePhoto from "@/assets/oz-plate.webp";
import { CanteenAuthShell } from "@/components/canteen/CanteenAuthShell";
import "@/components/canteen/canteen.css";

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

/** Online orders cancelled because they were never paid. The kitchen never received them, so they are not listed or counted. */
const NOT_ABANDONED_CHECKOUT = "status.neq.cancelled,payment_status.not.in.(pending,failed)";
const isAbandonedCheckout = (order: { status: string; payment_status: string }) =>
  order.status === "cancelled" && ["pending", "failed"].includes(order.payment_status);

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

  // Try again by itself when the dashboard could not load without internet.
  useEffect(() => {
    if (state !== "error") return;
    const retry = () => void resolve();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [state, resolve]);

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
    <GlobalLoadingScreen tone="canteen" />
  );
  if (state === "ok" && canteen) return <Dashboard canteen={canteen} ownerUserId={ownerUserId ?? ""} notificationOrderId={notificationOrderId} notificationEventId={notificationEventId} onSignOut={signOut} language={language} onLanguageChange={saveLanguage} />;

  return (
    <CanteenAuthShell back={siteNavigationEnabled && (state === "auth" || state === "missing") ? <BackButton /> : null} home={siteNavigationEnabled}>
          {state === "auth" || state === "missing" ? (
            <div className="mt-4 space-y-4">
              <div><h1 className="display text-2xl">Canteen Owner Login</h1><p className="mt-1 text-sm text-muted-foreground">Sign in with the ID and password code we emailed you.</p></div>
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
    </CanteenAuthShell>
  );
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
      "price" in line && typeof line.price === "number" && Number.isInteger(line.price) && line.price >= 0 && "qty" in line && typeof line.qty === "number" && Number.isInteger(line.qty) && line.qty > 0;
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
    <section className="co-pos" aria-labelledby="canteen-page-title">
      <header className="co-pos-header">
        <p>Quick sale using your published canteen menu and current prices.</p>
        <div className="co-pos-header-actions">
          <span className="co-chip"><Receipt aria-hidden="true" /><span>Items in bill</span> <b>{itemCount}</b></span>
          <button type="button" onClick={onToggleFullScreen} aria-pressed={isFullScreen} className="co-chip">{isFullScreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}{isFullScreen ? " Exit full screen" : " Full screen"}</button>
        </div>
      </header>

      <div className="co-pos-layout grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(19rem,.9fr)]">
        <div className="co-pos-menu-panel hz-pos-menu-panel min-w-0 rounded-3xl border border-border bg-card p-4 shadow-[var(--shadow-device)] sm:p-5">
          <div ref={searchAreaRef}>
            <label className="co-pos-search-wrap relative block">
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input ref={searchInputRef} aria-label="Search POS menu" type="search" inputMode="search" onFocus={() => setIsKeyboardOpen(true)} value={search} onChange={(event) => onSearch(event.currentTarget.value)} placeholder="Search dishes by name or category" className="co-pos-search w-full rounded-2xl border border-input bg-ink-soft py-3 pl-11 pr-12 text-sm text-foreground outline-none focus:border-primary" />
              <button type="button" aria-label="Clear search" onClick={() => { onSearch(""); searchInputRef.current?.focus(); }} className="co-pos-clear grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-primary hover:bg-primary/10"><X className="h-4 w-4" /></button>
            </label>
            {isKeyboardOpen && <div role="group" className="co-pos-keyboard mt-3 rounded-3xl border border-border bg-ink-soft p-2.5 sm:p-3" aria-label="On-screen search keyboard">
              <div className="co-pos-keyboard-rows">
                <div className="co-pos-key-row">{(isSymbols ? "!@#$%^&*()" : "1234567890").split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + key)} className="co-pos-key">{key}</button>)}</div>
                <div className="co-pos-key-row">{"QWERTYUIOP".split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + (isShifted ? key.toLowerCase() : key))} className="co-pos-key">{isShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="co-pos-key-row co-pos-key-row-home">{"ASDFGHJKL".split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + (isShifted ? key.toLowerCase() : key))} className="co-pos-key">{isShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="co-pos-key-row">
                  <button type="button" aria-label="Shift case" aria-pressed={isShifted} onClick={() => setIsShifted((shifted) => !shifted)} className="co-pos-key co-pos-key-action">&#8679;</button>
                  {"ZXCVBNM".split("").map((key) => <button key={key} type="button" onClick={() => onSearch(search + (isShifted ? key.toLowerCase() : key))} className="co-pos-key">{isShifted ? key.toLowerCase() : key}</button>)}
                  <button type="button" aria-label="Backspace" onClick={() => onSearch(Array.from(search).slice(0, -1).join(""))} className="co-pos-key co-pos-key-action">&#9003;</button>
                </div>
                <div className="co-pos-key-row co-pos-key-row-bottom">
                  <button type="button" onClick={() => setIsSymbols((symbols) => !symbols)} className="co-pos-key co-pos-key-action">{isSymbols ? "ABC" : "123"}</button>
                  <button type="button" onClick={() => onSearch(search + " ")} className="co-pos-key co-pos-key-space">Space</button>
                  <button type="button" aria-label="Hide keypad" onClick={() => setIsKeyboardOpen(false)} className="co-pos-key co-pos-key-cancel"><X aria-hidden="true" /> Hide Keypad</button>
                </div>
              </div>
            </div>}
          </div>
          <div className="co-pos-categories mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Food categories">
            {categories.map((name) => <button key={name} type="button" onClick={() => { setIsKeyboardOpen(false); onCategory(name); }} aria-pressed={category === name} className={cn("min-h-10 shrink-0 rounded-full border px-4 text-xs font-bold transition", category === name ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground")}>{name}</button>)}
          </div>
          {filtered.length ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {filtered.map((item) => <button key={item.id} type="button" onClick={() => { setIsKeyboardOpen(false); onAdd(item); }} aria-label={`Add ${item.name}, ₹${item.price}`} className="co-pos-item flex touch-manipulation flex-col text-left">
              <span className="co-pos-item-photo">{foodImage(item.image) ? <img src={foodImage(item.image)} alt="" loading="lazy" /> : <UtensilsCrossed aria-hidden="true" className="co-photo-fallback" />}{item.category && <em data-no-translate>{item.category}</em>}</span>
              <span data-no-translate className="co-pos-item-name line-clamp-2 block">{item.name}</span>
              <span className="co-pos-item-foot"><span className="co-pos-item-price">₹{item.price}</span><span className="co-pos-item-add" aria-hidden="true"><Plus /></span></span>
            </button>)}
          </div> : <div className="mt-5 rounded-2xl border border-dashed border-border px-5 py-12 text-center"><UtensilsCrossed className="mx-auto h-7 w-7 text-muted-foreground" /><p className="mt-3 text-sm font-bold">{items.length ? "No matching dishes" : "No available menu items"}</p><p className="mt-1 text-xs text-muted-foreground">{items.length ? "Try another search or category." : "Add and publish items from the Menu section to use Offline POS."}</p></div>}
        </div>

        <aside className="co-pos-bill rounded-3xl border border-border bg-card p-4 shadow-[var(--shadow-device)] sm:p-5" aria-label="Current counter bill">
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
  const [tab, setTab] = useSessionState<"overview" | "menu" | "orders" | "pos" | "template" | "analytics" | "events" | "notifications" | "settings" | "help">(`hungry-canteen-dashboard-tab-v2-${canteen.id}`, "overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const [trackOpen, setTrackOpen] = useState(false);
  const closeTrack = useCallback(() => setTrackOpen(false), []);
  const [menuSearch, setMenuSearch] = useState("");
  const [menuCategory, setMenuCategory] = useState("All");
  const [notificationHost, setNotificationHost] = useState<HTMLElement | null>(null);
  const [spot, setSpot] = useState<CanteenSpot | null | undefined>(undefined);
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
  useBackStep(trackOpen, closeTrack);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { data } = await supabase.from("canteens").select("address,latitude,longitude").eq("id", canteen.id).maybeSingle();
        if (live) setSpot(data?.address && data.latitude != null && data.longitude != null ? { address: data.address, latitude: data.latitude, longitude: data.longitude } : null);
      } catch { if (live) setSpot(null); }
    })();
    return () => { live = false; };
  }, [canteen.id]);
  useEffect(() => {
    if (!profileOpen) return;
    const close = (event: PointerEvent) => { if (!profileRef.current?.contains(event.target as Node)) setProfileOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setProfileOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [profileOpen]);
  useEffect(() => {
    if (notificationOrderId) {
      setTab("orders");
      setSelectedOrderId(notificationOrderId);
    } else if (notificationEventId) {
      setTab("events");
    }
  }, [notificationEventId, notificationOrderId, setTab]);
  const [err, setErr] = useState("");
  const [orderMsg, setOrderMsg] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderLane>("new");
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

  const orderStatusCounts = useMemo(() => {
    const counts: Record<OrderLane, number> = { new: 0, awaiting: 0, completed: 0 };
    for (const order of orders) counts[orderLane(order)] += 1;
    return counts;
  }, [orders]);
  const filteredOrders = useMemo(() => {
    const query = orderSearch.trim().toLocaleLowerCase();
    const list = orders.filter((order) => {
      const searchMatches = !query || [order.order_number, order.customer_name, order.pickup_code, order.payment_method, order.payment_status, ...order.lines.map((line) => line.name)]
        .some((value) => value.toLocaleLowerCase().includes(query));
      return orderLane(order) === orderStatusFilter && searchMatches;
    });
    // Active lanes: the order that must be collected soonest comes first.
    if (orderStatusFilter !== "completed") list.sort((a, b) => (orderCountdownEnd(a) ?? Date.parse(a.created_at)) - (orderCountdownEnd(b) ?? Date.parse(b.created_at)));
    return list;
  }, [orders, orderStatusFilter, orderSearch]);
  // Opening a notification jumps to that order's tab and highlights its card.
  useEffect(() => {
    if (!notificationOrderId) return;
    const target = orders.find((order) => order.id === notificationOrderId);
    if (!target) return;
    setOrderStatusFilter(orderLane(target));
    window.setTimeout(() => document.querySelector(`[aria-label="Order ${target.order_number}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
  }, [notificationOrderId, orders]);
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
    if (order.status !== "placed" && order.status !== "preparing") return soonest;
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
    { key: "menu", label: "Menu", icon: UtensilsCrossed, count: menu.length },
    { key: "orders", label: "Online Orders", icon: ShoppingBag, count: activeOrderCount },
    { key: "pos", label: "Offline POS", icon: Receipt },
    { key: "events", label: "Faculty Events", icon: CalendarDays, count: pendingEventRequests },
    { key: "template", label: "Change Template", icon: ImageIcon },
    { key: "analytics", label: "Analytics", icon: ChartNoAxesCombined },
    { key: "notifications", label: "Notifications", icon: Bell },
    { key: "settings", label: "Settings", icon: Settings },
    { key: "help", label: "Help & Support", icon: CircleHelp },
  ] as const;

  const photoOf = useDishPhotos(menu);
  // The panel follows the chosen order, or else the one that must be collected soonest.
  const nextOrder = useMemo(() => orders.filter((order) => orderLane(order) !== "completed").sort((a, b) => (orderCountdownEnd(a) ?? Date.parse(a.created_at)) - (orderCountdownEnd(b) ?? Date.parse(b.created_at)))[0] ?? null, [orders]);
  const chosenOrder = orders.find((order) => order.id === selectedOrderId) ?? null;
  const trackedOrder = tab === "orders" ? chosenOrder ?? filteredOrders[0] ?? null : chosenOrder ?? nextOrder;
  const menuCategories = ["All", ...Array.from(new Set(menu.map((item) => item.category)))];
  const shownMenu = menu.filter((item) => (menuCategory === "All" || !menuCategories.includes(menuCategory) || item.category === menuCategory) && `${item.name} ${item.category} ${item.description ?? ""}`.toLocaleLowerCase().includes(menuSearch.trim().toLocaleLowerCase()));
  const pageTitle = sidebarSections.find((item) => item.key === tab)?.label ?? "Dashboard";

  useEffect(() => {
    document.body.classList.add("hz-owner");
    return () => document.body.classList.remove("hz-owner");
  }, []);

  function closeDishForm() {
    setEditing(null); setFoodImageFile(null); setFoodImagePreview(null);
  }

  function openNewDish() {
    selectSection("menu");
    setErr(""); setFoodImageFile(null); setFoodImagePreview(null);
    setEditing({ veg: true, available: true });
  }

  function orderActions(order: Order): OrderActions {
    return {
      busy: busyOrder === order.id,
      printing,
      onPrint: () => void startReceiptPrint({ kind: "order", order }),
      onReprint: () => { if (window.confirm(`Reprint the bill for ${order.order_number}? This does not create another print record or notification.`)) void startReceiptPrint({ kind: "order", order }); },
      onCollected: () => void setStatus(order, "collected"),
      onCancel: () => void setStatus(order, "cancelled"),
      onDelay: (minutes) => void delayOrder(order, minutes),
    };
  }

  function selectSection(key: typeof sidebarSections[number]["key"]) {
    setTab(key);
    setDrawerOpen(false);
    setProfileOpen(false);
    setTrackOpen(false);
    if (key === "overview") setSelectedOrderId(null);
    window.scrollTo({ top: 0 });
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
          setOrders((current) => current.map((order) => order.id === job.order.id ? { ...order, bill_print_confirmed_at: confirmedAt } : order));
          setOrderMsg(alreadyConfirmed
          ? `${job.order.order_number} already has a confirmed print. No duplicate record or customer notification was created.`
          : `${job.order.order_number}: bill printed. It's now in Awaiting Collection — tap Mark Collected when the customer picks it up.`);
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

  async function setStatus(o: Order, status: "collected" | "cancelled") {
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
      const { data, error } = await supabase.from("orders").select("*").eq("canteen_id", canteen.id).or(NOT_ABANDONED_CHECKOUT).order("created_at", { ascending: false }).limit(100);
      // Keep the orders on screen when the connection drops; they reload once it is back.
      if (!error) setOrders((data as unknown as Order[]) ?? []);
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
        if (payload.eventType === "DELETE" || isAbandonedCheckout(payload.new as Order)) setOrders((current) => current.filter((order) => order.id !== id));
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
    window.addEventListener("online", refreshOnResume);
    const orderCountRetry = window.setInterval(() => void refreshActiveOrderCount(), 60000);
    return () => {
      window.clearInterval(orderCountRetry);
      document.removeEventListener("visibilitychange", refreshOnResume);
      window.removeEventListener("online", refreshOnResume);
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
            .or(NOT_ABANDONED_CHECKOUT)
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
          const inToday = payload.eventType !== "DELETE" && !isAbandonedCheckout(row) && new Date(row.created_at) >= start && new Date(row.created_at) < end;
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
    <div ref={canteenAppRef} className={cn("hz-owner co-app", sidebarCollapsed && "is-collapsed", posFullScreen && "is-pos-fullscreen")}>
      <div className="co-scrim" data-open={drawerOpen || undefined} onClick={() => setDrawerOpen(false)} />
      <aside id="co-sidebar" className="co-sidebar" data-open={drawerOpen || undefined} aria-label="Canteen dashboard navigation">
        <div className="co-brand"><img src="/HUNGRY%20Z%20CANTEEN%20DAHSBOARD%20LOGO.png" alt="" /><span><strong>HUNGRY Z</strong><small>Canteen Dashboard</small></span><button type="button" className="co-collapse" aria-controls="co-sidebar" aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}>{sidebarCollapsed ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />}</button><button type="button" className="co-drawer-close" aria-label="Close navigation" onClick={() => setDrawerOpen(false)}><X aria-hidden="true" /></button></div>
        <nav className="co-nav" aria-label="Canteen dashboard sections">
          {sidebarSections.map((item) => { const { key, label, icon: Icon } = item; const count = "count" in item ? item.count : 0; return <button key={key} type="button" title={sidebarCollapsed ? label : undefined} aria-current={tab === key ? "page" : undefined} onClick={() => selectSection(key)} className={cn("co-nav-link", tab === key && "is-active")}><Icon aria-hidden="true" /><span>{label}</span>{count > 0 && <span className="co-nav-count">{count}</span>}</button>; })}
        </nav>
        <div className="co-promo">
          <div className="co-promo-photo" aria-hidden="true"><img src={platePhoto} alt="" /><img src={burgerPhoto} alt="" /></div>
          <p>Add a new dish to your menu</p>
          <button type="button" className="co-primary" onClick={openNewDish}>Add Now</button>
        </div>
        <OwnerFreeLine className="co-owner-note" />
        <FlamesoneLine className="co-flamesone" product={false} />
      </aside>
      <main className="co-main">
        <header className="co-header">
          <button type="button" className="co-round co-burger" aria-label="Open navigation" aria-controls="co-sidebar" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}><MenuIcon aria-hidden="true" /></button>
          <span className="co-back"><BackButton inline /></span>
          <div className="co-title"><h1 id="canteen-page-title">{pageTitle}</h1><span aria-hidden="true">😋</span></div>
          <form className="co-search" role="search" onSubmit={(event) => { event.preventDefault(); if (tab !== "menu" && tab !== "orders") selectSection("orders"); }}>
            <Search aria-hidden="true" />
            {tab === "menu"
              ? <input type="search" aria-label="Search your menu" placeholder="Search your menu" value={menuSearch} onChange={(event) => setMenuSearch(event.currentTarget.value)} />
              : <input ref={orderSearchInputRef} type="search" inputMode="search" aria-label="Search by order ID or customer" placeholder="Search orders" value={orderSearch} onChange={(event) => { setOrderSearch(event.currentTarget.value); setSelectedOrderId(null); }} />}
            {tab === "orders" && <button type="button" className={cn(orderKeyboardOpen && "is-open")} aria-label={orderKeyboardOpen ? "Hide on-screen search keyboard" : "Show on-screen search keyboard"} aria-expanded={orderKeyboardOpen} aria-controls="online-orders-keyboard" onClick={() => setOrderKeyboardOpen((open) => !open)}><KeyboardIcon aria-hidden="true" /></button>}
            {(tab === "menu" ? menuSearch : orderSearch) && <button type="button" aria-label={tab === "menu" ? "Clear search" : "Clear order search"} onClick={() => { if (tab === "menu") setMenuSearch(""); else { setOrderSearch(""); setSelectedOrderId(null); orderSearchInputRef.current?.focus(); } }}><X aria-hidden="true" /></button>}
          </form>
          <div className="co-header-actions">
            <button type="button" className="co-round co-mail" aria-label="Feedback & Report" title="Feedback & Report" onClick={() => setOwnerFeedbackOpen(true)}><Mail aria-hidden="true" /></button>
            <div className="co-bell"><NotificationBell userId={ownerUserId} language={language} pageHost={tab === "notifications" ? notificationHost : null} /></div>
            <div className="co-profile" ref={profileRef}>
              <button type="button" className="co-profile-button" aria-label="Canteen account" aria-haspopup="true" aria-expanded={profileOpen} onClick={() => setProfileOpen((open) => !open)}><span className={cn("co-avatar", availability.is_active && availability.visibility !== "maintenance" && "is-live")} aria-hidden="true">{(canteen.name.trim()[0] ?? "H").toUpperCase()}</span><span className="co-profile-name"><strong data-no-translate>{canteen.name}</strong><small>Canteen owner</small></span></button>
              {profileOpen && <div className="co-profile-card">
                <div><strong data-no-translate>{canteen.name}</strong><small data-no-translate>{canteen.university_name}</small><small className="capitalize">{canteen.visibility}</small></div>
                <button type="button" className="co-code" onClick={() => { void navigator.clipboard.writeText(canteen.code).then(() => { setCanteenCodeCopied(true); window.setTimeout(() => setCanteenCodeCopied(false), 1800); }).catch(() => setCanteenCodeCopied(false)); }} aria-label="Copy HUNGRY Z Canteen Code"><span><small>CANTEEN CODE</small><b data-no-translate>{canteen.code}</b></span><em>{canteenCodeCopied ? "COPIED" : "COPY"}</em></button>
                <div className="co-profile-row"><LanguageSelect language={language} onChange={onLanguageChange} className="co-language" /><ThemeToggle scope="canteen" /></div>
                <button type="button" className="co-secondary" onClick={onSignOut}><LogOut aria-hidden="true" /> Log out</button>
              </div>}
            </div>
          </div>
        </header>
        <div className="co-content" data-tab={tab}>
        {canteen.visibility === "maintenance" && <p className="co-notice">Your canteen is in maintenance mode — customers can't place orders.</p>}
        {orderMsg && tab === "overview" && <p className="co-notice" role="status">{orderMsg}</p>}
        {tab === "overview" && <div className="co-split">
          <section className="co-overview" aria-label="Dashboard overview">
            <div className="co-metrics">
              {([
                ["Online Orders", todayOnlineOrderCount === null ? "—" : todayOnlineOrderCount.toLocaleString("en-IN"), ShoppingBag, () => selectSection("orders")],
                ["Offline POS bills", todayOfflineBills.length.toLocaleString("en-IN"), Receipt, () => selectSection("pos")],
                ["Paid online revenue", todayOnlineCollected === null ? "—" : `₹${todayOnlineCollected.toLocaleString("en-IN")}`, ChartNoAxesCombined, () => { setAnalyticsMode("online"); selectSection("analytics"); }],
                ["Offline revenue", `₹${todayOfflineRevenue.toLocaleString("en-IN")}`, Store, () => { setAnalyticsMode("offline"); selectSection("analytics"); }],
              ] as const).map(([label, value, Icon, open]) => <button key={label} type="button" onClick={open} className="co-card co-metric"><span className="co-metric-top"><span className="co-metric-icon"><Icon aria-hidden="true" /></span><em>Today</em></span><strong data-no-translate>{value}</strong><small>{label}</small></button>)}
            </div>
            <section className="co-card co-sales" aria-labelledby="online-sales-heading">
              <header><div><h2 id="online-sales-heading">Today's Sales</h2><p>Online collected sales by time today</p></div><span className="co-badge"><b data-no-translate>{todayOnlineCollected === null ? "—" : `₹${todayOnlineCollected.toLocaleString("en-IN")}`}</b></span></header>
              {todayOnlineSales === null ? <p className={cn("co-chart-state", !todayOnlineSalesError && "co-loading")}>{todayOnlineSalesError ? "Could not load online sales." : "Online sales are loading."}</p> : <div className="co-chart" role="img" aria-label="Online collected sales by time today">
                <div className="co-chart-axis" data-no-translate><span>{`₹${maxOnlineSales.toLocaleString("en-IN")}`}</span><span>{`₹${Math.round(maxOnlineSales * .5).toLocaleString("en-IN")}`}</span><span>0</span></div>
                {onlineSalesBuckets.map(({ hour, start, revenue }) => <div key={hour} className="co-chart-bar" title={`₹${(revenue ?? 0).toLocaleString("en-IN")}`}><div><i data-filled={revenue ? true : undefined} style={{ height: `${Math.max(revenue ? revenue / maxOnlineSales * 100 : 3, 3)}%` }} /></div><small>{start.toLocaleTimeString(language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN", { hour: "numeric", hour12: true }).replace(" ", "")}</small></div>)}
              </div>}
            </section>
            <div id="canteen-availability"><CanteenAvailabilityPanel isActive={availability.is_active} visibility={availability.visibility} settings={{ availability_mode: availability.availability_mode, operating_hours: availability.operating_hours }} saving={availabilitySaving} onSave={updateAvailability} /></div>
            <section className="co-card co-recent" aria-labelledby="recent-online-heading">
              <header><h2 id="recent-online-heading">Recent Online Orders</h2><button type="button" className="co-link" onClick={() => selectSection("orders")}>View all</button></header>
              {!orders.length ? <div className="co-empty"><ShoppingBag aria-hidden="true" /><p>No online orders yet.</p><span>New customer orders will appear here.</span></div> : <ul>{orders.slice(0, 5).map((order) => <li key={order.id}><button type="button" aria-pressed={trackedOrder?.id === order.id} onClick={() => { setSelectedOrderId(order.id); setTrackOpen(true); }}><FoodPhoto image={order.lines[0] ? photoOf(order.lines[0]) : null} /><span className="co-line-name" data-no-translate><strong>{order.order_number}</strong><small>{order.lines.map((line) => `${line.qty} × ${line.name}`).join(", ")}</small></span><time dateTime={order.created_at} data-no-translate>{orderTime(order.created_at)}</time><b data-no-translate>{`₹${order.total.toLocaleString("en-IN")}`}</b><span className={cn("co-status", `is-${order.status}`)}>{ORDER_LABELS[order.status] ?? order.status}</span></button></li>)}</ul>}
            </section>
            <section className="co-card co-storefront" aria-label="Student Home Banner"><header><h2>Student Home Banner</h2><button type="button" className="co-link" onClick={() => selectSection("template")}>Edit banner</button></header><div className="co-banner-row">{template.banner_image_url ? <span className="co-banner-photo"><img src={template.banner_image_url} alt="" loading="lazy" style={{ objectPosition: `${template.banner_crop_x}% ${template.banner_crop_y}%` }} /></span> : <span className="co-banner-photo"><ImageIcon aria-hidden="true" /></span>}<div><strong data-no-translate={template.heading ? true : undefined}>{template.heading || "Browse campus food."}</strong><p data-no-translate={template.description ? true : undefined}>{template.description || "Set the image and message students see when they open this canteen."}</p></div></div></section>
          </section>
          <TrackOrderPanel order={trackedOrder} photoOf={photoOf} spot={spot} actions={trackedOrder && orderActions(trackedOrder)} open={trackOpen} onClose={closeTrack} onAddLocation={() => selectSection("settings")} empty={<p>No orders are waiting right now.</p>} />
        </div>}

        {tab === "pos" ? <OfflinePOSTab canteenName={canteen.name} menu={menu} current={posState.current} held={posState.held} pendingSyncCount={posState.completed.filter((sale) => sale.syncStatus !== "synced").length} search={posSearch} category={posCategory} message={posMessage} printing={printing} paymentMethod={posState.paymentMethod} paymentStatus={posState.paymentStatus} isFullScreen={posFullScreen} onToggleFullScreen={() => { void togglePOSFullScreen(); }} onPaymentMethod={(paymentMethod) => setPOSState((current) => ({ ...current, paymentMethod }))} onPaymentStatus={(paymentStatus) => setPOSState((current) => ({ ...current, paymentStatus }))} onSearch={setPOSSearch} onCategory={setPOSCategory} onAdd={addPOSItem} onQuantity={setPOSQuantity} onHold={holdPOSOrder} onResume={resumePOSOrder} onClear={clearPOSOrder} onPrint={printPOSBill} /> : tab === "orders" ? (
          <div className="co-split co-orders-page">
            <div className="co-orders-main">
            <div className="co-tabs" role="group" aria-label="Filter online orders">
              {(["new", "awaiting", "completed"] as const).map((filter) => {
                const labels = { new: "New Orders", awaiting: "Awaiting Collection", completed: "Completed" };
                return <button key={filter} type="button" aria-pressed={orderStatusFilter === filter} onClick={() => { setOrderStatusFilter(filter); setSelectedOrderId(null); }}>{labels[filter]} <span>{orderStatusCounts[filter]}</span></button>;
              })}
              <span className="co-live"><i aria-hidden="true" /> Live Orders <strong>{activeOrderCount.toLocaleString("en-IN")}</strong></span>
            </div>
            {orderKeyboardOpen && <div id="online-orders-keyboard" className="co-pos-keyboard co-orders-keyboard" role="group" aria-label="On-screen order search keyboard">
              <div className="co-pos-keyboard-rows">
                <div className="co-pos-key-row">{(orderKeyboardSymbols ? "!@#$%^&*()" : "1234567890").split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + key); setSelectedOrderId(null); }} className="co-pos-key">{key}</button>)}</div>
                <div className="co-pos-key-row">{"QWERTYUIOP".split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + (orderKeyboardShifted ? key.toLowerCase() : key)); setSelectedOrderId(null); }} className="co-pos-key">{orderKeyboardShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="co-pos-key-row co-pos-key-row-home">{"ASDFGHJKL".split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + (orderKeyboardShifted ? key.toLowerCase() : key)); setSelectedOrderId(null); }} className="co-pos-key">{orderKeyboardShifted ? key.toLowerCase() : key}</button>)}</div>
                <div className="co-pos-key-row">
                  <button type="button" aria-label="Shift letter case" aria-pressed={orderKeyboardShifted} onClick={() => setOrderKeyboardShifted((shifted) => !shifted)} className="co-pos-key co-pos-key-action">⇧</button>
                  {"ZXCVBNM".split("").map((key) => <button key={key} type="button" onClick={() => { setOrderSearch((value) => value + (orderKeyboardShifted ? key.toLowerCase() : key)); setSelectedOrderId(null); }} className="co-pos-key">{orderKeyboardShifted ? key.toLowerCase() : key}</button>)}
                  <button type="button" aria-label="Backspace" onClick={() => { setOrderSearch((value) => Array.from(value).slice(0, -1).join("")); setSelectedOrderId(null); }} className="co-pos-key co-pos-key-action">⌫</button>
                </div>
                <div className="co-pos-key-row co-pos-key-row-bottom">
                  <button type="button" onClick={() => setOrderKeyboardSymbols((symbols) => !symbols)} className="co-pos-key co-pos-key-action">{orderKeyboardSymbols ? "ABC" : "123"}</button>
                  <button type="button" onClick={() => { setOrderSearch((value) => value + " "); setSelectedOrderId(null); }} className="co-pos-key co-pos-key-space">Space</button>
                  <button type="button" aria-label="Hide keypad" onClick={() => setOrderKeyboardOpen(false)} className="co-pos-key co-pos-key-cancel"><X aria-hidden="true" /> Hide Keypad</button>
                </div>
              </div>
            </div>}
            {orderMsg && <p className="co-notice" role="status">{orderMsg}</p>}
            {!orders.length ? <div className="co-card co-empty"><ShoppingBag aria-hidden="true" /><p>No online orders yet.</p><span>New customer orders will appear here the moment they are paid.</span></div> : !filteredOrders.length ? <div className="co-card co-empty"><Search aria-hidden="true" /><p>{orderSearch ? "No matching orders." : orderStatusFilter === "new" ? "No new orders right now." : orderStatusFilter === "awaiting" ? "Nothing waiting for collection." : "No completed orders yet."}</p><span>{orderSearch ? "Try another search term." : "Orders move here automatically."}</span></div> : (
              <div className="co-grid" aria-label="Online orders">
                {filteredOrders.map((order) => <OrderCard key={order.id} order={order} photoOf={photoOf} selected={trackedOrder?.id === order.id} highlighted={notificationOrderId === order.id} onSelect={() => { setSelectedOrderId(order.id); setTrackOpen(true); }} actions={orderActions(order)} />)}
              </div>
            )}
            </div>
            <TrackOrderPanel order={trackedOrder} photoOf={photoOf} spot={spot} actions={trackedOrder && orderActions(trackedOrder)} open={trackOpen} onClose={closeTrack} onAddLocation={() => selectSection("settings")} />
          </div>) : tab === "settings" ? (
          <section className="co-owner-settings-page" aria-labelledby="owner-settings-title">
            <h2 id="owner-settings-title" className="sr-only">Canteen Settings</h2>
            <div className="co-owner-settings-grid">
              <div className="co-stack">
              <CanteenAvailabilityPanel isActive={availability.is_active} visibility={availability.visibility} settings={{ availability_mode: availability.availability_mode, operating_hours: availability.operating_hours }} saving={availabilitySaving} onSave={updateAvailability} />
        {printerSettingsOpen ? (
          <section id="printer-settings-panel" className="co-printer-settings" aria-labelledby="printer-settings-title">
            <div className="co-printer-settings-heading">
              <span className="co-printer-settings-icon"><Printer aria-hidden="true" /></span>
              <div><p className="co-printer-settings-eyebrow">RECEIPT SETUP</p><h2 id="printer-settings-title" className="display">Printer Settings</h2><p>Use any printer available to this device through its browser or operating-system print dialog. Web pages cannot enumerate installed printers, read printer names/capabilities, or silently save a hardware destination. Choose your printer in the print dialog; your browser or device may remember its last choice. If no printer appears, connect or install it in your device's printer settings, then reopen the dialog.</p></div>
              <button type="button" onClick={() => { setPrinterSettingsOpen(false); setPrinterSettingsMsg(""); }} aria-label="Close Printer Settings" title="Close Printer Settings" className="co-printer-settings-close"><X aria-hidden="true" /></button>
            </div>
            <div className="co-printer-availability" role="status">
              <span className={cn("co-printer-availability-indicator", printDialogAvailable && "is-ready")} aria-hidden="true" />
              <div><strong>{printDialogAvailable ? "Device print dialog available" : "Print dialog unavailable"}</strong><p>{printDialogAvailable ? "Open the test receipt below to see and choose printers installed or connected on this device." : "This browser does not provide the standard print dialog. Try a current browser on this device."}</p></div>
            </div>
            <fieldset className="co-printer-widths">
              <legend>Receipt paper width</legend>
              {(["auto", "58", "80"] as const).map((width) => (
                <label key={width} className={cn("co-printer-width-option", printerPaperWidth === width && "is-selected")}>
                  <input type="radio" name="receipt-paper-width" value={width} checked={printerPaperWidth === width} onChange={() => { setPrinterPaperWidth(width); setPrinterSettingsMsg(""); }} />
                  <span><strong>{width === "auto" ? "Device default" : `${width} mm`}</strong><small>{width === "auto" ? "Use the paper size selected in the print dialog" : `For ${width} mm receipt rolls on any compatible printer`}</small></span>
                </label>
              ))}
            </fieldset>
            <div className="co-printer-settings-actions">
              <button type="button" onClick={savePrinterPreferences} className="co-printer-save">Save Receipt Preferences</button>
              <button type="button" disabled={printing || !printDialogAvailable} onClick={() => startReceiptPrint({ kind: "test", counterName: canteen.name, createdAt: new Date().toISOString() })} className="co-printer-test"><Printer aria-hidden="true" /> Choose Printer / Test Receipt</button>
              {printerSettingsMsg && <p role="status">{printerSettingsMsg}</p>}
            </div>
          </section>
        ) : <button type="button" className="co-secondary" onClick={() => setPrinterSettingsOpen(true)}><Printer aria-hidden="true" /> Printer Settings</button>}
              </div>
              <section className="co-owner-settings-profile" aria-label="Canteen profile">
                <div className="co-owner-settings-card-icon"><Store aria-hidden="true" /></div>
                <div className="co-owner-settings-profile-heading"><p>PROFILE</p><h3>{canteen.name}</h3><span>{canteen.university_name}</span></div>
                <dl>
                  <div><dt>Canteen code</dt><dd>{canteen.code}</dd></div>
                  <div><dt>Listing visibility</dt><dd className="capitalize">{canteen.visibility}</dd></div>
                  <div><dt>Account status</dt><dd>{canteen.is_active ? "Active" : "Inactive"}</dd></div>
                </dl>
                <button type="button" onClick={() => { void navigator.clipboard.writeText(canteen.code).then(() => { setCanteenCodeCopied(true); window.setTimeout(() => setCanteenCodeCopied(false), 1800); }).catch(() => setCanteenCodeCopied(false)); }}><Copy aria-hidden="true" /> {canteenCodeCopied ? "Copied" : "Copy canteen code"}</button>
                <button type="button" className="is-logout" onClick={onSignOut}><LogOut aria-hidden="true" /> Log out</button>
              </section>
            </div>
            <CanteenLocationPanel canteenId={canteen.id} />
          </section>
        ) : tab === "template" ? (
          <form onSubmit={saveTemplate} className="co-template-editor">
            <header className="co-template-editor-header"><span><ImageIcon aria-hidden="true" /></span><div><p>STUDENT STORE FRONT</p><h2 className="display">Student Home Banner</h2><small>Set the image and message students see when they open this canteen.</small></div></header>
            <div className="co-template-editor-layout">
              <div className="co-template-edit-fields">
                <label className="co-template-upload-field">
                  <span><strong>Banner image</strong><small>JPG, PNG, WebP, or AVIF · Max 8 MB</small></span>
                  <input type="file" name="templateImage" accept="image/jpeg,image/png,image/webp,image/avif" aria-label="Choose canteen banner image" onChange={(event) => { setTemplateImage(event.currentTarget.files?.[0] ?? null); setBannerCrop(DEFAULT_BANNER_CROP); }} className={cn(field, "file:mr-3 file:rounded-full file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary-foreground")} />
                </label>
                <label className="co-template-copy-field"><span>Banner heading <small>Optional</small></span><input name="templateHeading" maxLength={120} value={templateHeading} onChange={(event) => setTemplateHeading(event.currentTarget.value)} placeholder="Browse campus food." className={field} /></label>
                <label className="co-template-copy-field"><span>Description <small>Optional</small></span><textarea name="templateDescription" maxLength={500} value={templateDescription} onChange={(event) => setTemplateDescription(event.currentTarget.value)} placeholder="Add a short message for students" rows={4} className={field} /></label>
              </div>
              <section className="co-template-preview-card" aria-label="Student banner live preview"><header><div><p>LIVE PREVIEW</p><h3>Student dashboard banner</h3></div><span>Preview each size before saving</span></header><CanteenTemplatePreview imageUrl={templatePreview ?? template.banner_image_url} heading={templateHeading} description={templateDescription} canteenName={canteen.name} universityName={canteen.university_name} crop={bannerCrop} onCropChange={setBannerCrop} /></section>
            </div>
            {templateError && <p role="alert" className="text-sm text-primary-bright">{templateError}</p>}
            <div className="co-template-editor-actions">
              <p>Your existing banner will stay live until you save these changes.</p>
              <div><button disabled={savingTemplate} className="rounded-full bg-primary px-6 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-60">{savingTemplate ? "Saving template…" : "Save template"}</button><button type="button" disabled={savingTemplate} onClick={() => { setTemplateImage(null); setTemplateError(""); setTab("menu"); }} className="rounded-full border border-border px-6 py-2.5 text-xs text-muted-foreground disabled:opacity-60">Cancel</button></div>
            </div>
          </form>
        ) : tab === "analytics" ? (
          <section className="co-analytics" aria-label="Select analytics mode">
            <div className="co-analytics-revenue" aria-label="Today's online, offline, and total revenue">
              <article><span className="co-analytics-revenue-icon"><ShoppingBag aria-hidden="true" /></span><div><p>ONLINE REVENUE · TODAY</p><strong>{todayOnlineCollected === null ? "Loading…" : `₹${todayOnlineCollected.toLocaleString("en-IN")}`}</strong><small>Paid online orders</small></div></article>
              <article><span className="co-analytics-revenue-icon"><Receipt aria-hidden="true" /></span><div><p>OFFLINE REVENUE · TODAY</p><strong>₹{todayOfflineRevenue.toLocaleString("en-IN")}</strong><small>Paid POS bills on this device</small></div></article>
              <article className="is-total"><span className="co-analytics-revenue-icon"><ChartNoAxesCombined aria-hidden="true" /></span><div><p>TOTAL REVENUE · TODAY</p><strong>{todayOnlineCollected === null ? "Loading…" : `₹${(todayOnlineCollected + todayOfflineRevenue).toLocaleString("en-IN")}`}</strong><small>Online plus offline collected sales</small></div></article>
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
          <div className="co-events-page"><EventCapacityPanel mode="canteen" canteenId={canteen.id} canteenName={canteen.name} /></div>
        ) : tab === "menu" ? (
          <div className="co-menu-page">
            <div className="co-menu-bar">
              <div className="co-tabs" role="group" aria-label="Food categories">{menuCategories.map((name) => <button key={name} type="button" aria-pressed={menuCategory === name} onClick={() => setMenuCategory(name)}>{name}</button>)}</div>
              <p className="co-menu-count">{menu.length} items · {menu.filter((item) => item.available).length} available</p>
              <button type="button" disabled={menuSaving} onClick={openNewDish} className="co-primary"><Plus aria-hidden="true" /> Add item</button>
            </div>
            {menuActionError && <p role="alert" className="co-notice">{menuActionError}</p>}
            {!menu.length ? <div className="co-card co-empty"><UtensilsCrossed aria-hidden="true" /><p>Your menu is empty. Add your first item — it goes live for customers instantly.</p></div> : !shownMenu.length ? <div className="co-card co-empty"><Search aria-hidden="true" /><p>No matching dishes</p><span>Try another search or category.</span></div> : null}
            <div className="co-grid is-menu">
              {shownMenu.map((m) => (
                <article key={m.id} className="co-card co-dish" data-sold-out={!m.available || undefined}>
                  <header className="co-order-head"><h3 className="co-order-id">{m.name}</h3><span className="co-badge"><b data-no-translate>₹{m.price}</b></span><p className="co-order-date"><span className={cn("co-veg", m.veg ? "is-veg" : "is-nonveg")} role="img" aria-label={m.veg ? "Veg" : "Non-veg"} /><span>{m.category}</span>{m.tag && <em data-no-translate>{m.tag}</em>}</p></header>
                  <FoodPhoto image={m.image} className="is-large" />
                  <dl className="co-band"><div><dt>Preparation time</dt><dd data-no-translate>{m.prep_minutes} Min</dd></div><div><dt>In stock</dt><dd>{m.stock == null ? "Unlimited" : m.stock}</dd></div></dl>
                  <footer className="co-order-foot">
                    <div className="co-dish-tools"><button type="button" disabled={menuSaving} aria-label={`Edit ${m.name}`} onClick={() => { setErr(""); setFoodImageFile(null); setFoodImagePreview(null); setEditing(m); }}><Pencil aria-hidden="true" /></button><button type="button" disabled={pendingMenuMutations.has(m.id)} aria-label={`Delete ${m.name}`} onClick={() => void deleteMenuItem(m)}><Trash2 aria-hidden="true" /></button></div>
                    <button type="button" disabled={pendingMenuMutations.has(m.id)} onClick={() => void toggleMenuAvailability(m)} className={cn("co-outline", m.available ? "is-green" : "is-red")}>{m.available ? <Check aria-hidden="true" /> : <X aria-hidden="true" />} {m.available ? "Available" : "Sold out"}</button>
                  </footer>
                </article>
              ))}
            </div>
            {editing && <div className="co-modal" onMouseDown={(event) => { if (event.target === event.currentTarget && !menuSaving) closeDishForm(); }}>
              <form key={editing.id ?? "new"} onSubmit={save} className="co-card co-dish-form" role="dialog" aria-modal="true" aria-labelledby="dish-form-title">
                <header><h2 id="dish-form-title">{editing.id ? "Edit item" : "Add item"}</h2><button type="button" className="co-round" aria-label="Close" disabled={menuSaving} onClick={closeDishForm}><X aria-hidden="true" /></button></header>
                <div className="co-form-grid">
                  <label className="co-upload is-wide"><FoodPhoto image={foodImagePreview ?? editing.image} className="is-large" /><span><strong>Upload Food Image</strong><small>Choose a JPG, PNG, WEBP, or AVIF image (up to 8 MB).</small>
                    <input id="food-image-upload" name="food_image" type="file" accept="image/jpeg,image/png,image/webp,image/avif" aria-label="Choose food image file" onChange={(event) => { const file = event.currentTarget.files?.[0] ?? null; setFoodImageFile(file); setFoodImagePreview(file ? URL.createObjectURL(file) : null); }} /></span></label>
                  <label>Item name<input name="name" required defaultValue={editing.name} /></label>
                  <label>Price (₹)<input name="price" type="number" required min={0} defaultValue={editing.price} /></label>
                  <label>Category<input name="category" list="dish-categories" defaultValue={editing.category} placeholder="Meals" /></label>
                  <datalist id="dish-categories">{menuCategories.slice(1).map((name) => <option key={name} value={name} />)}</datalist>
                  <label>Preparation minutes<input name="prep_minutes" type="number" min={1} max={180} defaultValue={editing.prep_minutes ?? ""} placeholder="10" /></label>
                  <label>Counter<input name="counter" defaultValue={editing.counter} placeholder="Counter 1" /></label>
                  <label>Stock (empty = unlimited)<input name="stock" type="number" min={0} max={100000} defaultValue={editing.stock ?? ""} /></label>
                  <label className="is-wide">Tag (optional, e.g. Bestseller)<input name="tag" defaultValue={editing.tag ?? ""} /></label>
                  <label className="is-wide">Description<textarea name="description" defaultValue={editing.description} rows={3} /></label>
                  <div className="co-checks is-wide"><label><input type="checkbox" name="veg" defaultChecked={editing.veg} /> Veg</label><label><input type="checkbox" name="available" defaultChecked={editing.available} /> Available</label></div>
                  {err && <p role="alert" className="is-wide">{err}</p>}
                </div>
                <footer><button type="button" className="co-secondary" disabled={menuSaving} onClick={closeDishForm}>Cancel</button><button className="co-primary" disabled={menuSaving}>{menuSaving ? "Saving…" : "Save"}</button></footer>
              </form>
            </div>}
          </div>
        ) : tab === "notifications" ? (
          <div className="co-notifications" ref={setNotificationHost} />
        ) : tab === "help" ? (
          <section className="co-help" aria-label="Canteen owner support and legal information">
            {([
              ["Feedback & Report", "For order, payment and canteen operations support.", MessageSquareText, () => setOwnerFeedbackOpen(true)],
              ["Privacy Policy", "How HUNGRY Z handles your data.", ShieldCheck, () => setOwnerLegalPage("privacy")],
              ["Terms & Conditions", "The rules for using HUNGRY Z.", FileText, () => setOwnerLegalPage("terms")],
            ] as const).map(([label, detail, Icon, open]) => <article key={label} className="co-card co-help-card"><span className="co-metric-icon"><Icon aria-hidden="true" /></span><h2>{label}</h2><p>{detail}</p><button type="button" className="co-outline is-accent" onClick={open} aria-label={label}>Open</button></article>)}
            <article className="co-card co-help-contact"><div><h2>Payment support</h2><p>Include the Order ID and payment reference.</p></div><a className="co-primary" href="mailto:official@flamesone.com"><Mail aria-hidden="true" /> official@flamesone.com</a></article>
            <article className="co-card co-help-contact"><div><h2>HUNGRY Z</h2><p><FlamesoneLine /></p></div><a className="co-secondary" href="https://www.flamesone.com/" target="_blank" rel="noopener">www.flamesone.com</a></article>
          </section>
        ) : null}
        </div>
      </main>

      {ownerFeedbackOpen && <FeedbackDialog mode="canteen-report" onClose={() => setOwnerFeedbackOpen(false)} />}
      {ownerLegalPage && <LegalDialog legalDocument={ownerLegalPage === "privacy" ? privacyPolicy : termsConditions} onClose={() => setOwnerLegalPage(null)} themeScope="canteen" />}
      {printJob && <ThermalReceipt job={printJob.job} paperWidth={printJob.paperWidth} />}
    </div>
  );
}

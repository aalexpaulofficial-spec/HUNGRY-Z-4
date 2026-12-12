import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { QRCodeCanvas } from "qrcode.react";
import { useServerFn } from "@tanstack/react-start";
import { Home, UtensilsCrossed, Receipt, User, ScanLine, Plus, Minus, ShoppingBag, Clock, X, Check, LogOut, Repeat, MapPin, Store, Download, Ticket, ChevronDown, ChevronRight, Search, SlidersHorizontal, Wrench, Truck, Droplets } from "lucide-react";
import { CanteenTemplateBanner } from "@/components/foodexa/CanteenTemplateBanner";
import { GlobalLoadingScreen } from "@/components/foodexa/GlobalLoadingScreen";
import { FeedbackDialog } from "@/components/foodexa/FeedbackDialog";
import { LegalDialog } from "@/components/foodexa/LegalDialog";
import { BackButton, useBackStep } from "@/lib/back-nav";
import { supabase } from "@/integrations/supabase/client";
import { foodImage } from "@/lib/foodexa-images";
import { ORDER_LABELS, ORDER_STATUSES, canAcceptOrders, type MenuItem } from "@/lib/access";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NotificationBell } from "@/components/foodexa/NotificationBell";
import { ScannerTab } from "@/components/foodexa/ScannerTab";
import { canUseHungryAi } from "@/lib/scanner";
import { SocialThankYouDialog } from "@/components/foodexa/SocialThankYouDialog";
import { OrderStatusBadge, orderStatusBorderClass } from "@/components/foodexa/OrderStatusBadge";
import { VerifiedCanteenLabel } from "@/components/foodexa/VerifiedCanteenLabel";
import {
  cancelPendingOrder,
  acknowledgeCollectedOrderThankYou,
  confirmOwnPrintedOrderFoodReceived,
  countPublishedFacultyEvents,
  ensureWelcomeEmail,
  getOwnOrderDetails,
  getPaymentConfig,
  joinCanteenByCode,
  joinPublicCanteen,
  listPublicCanteens,
  placeOrder,
  quoteOrder,
  reportPaymentFailure,
  requestRefund,
  resumePayment,
  verifyRazorpayPayment,
} from "@/lib/hungry.functions";
import {
  ORDER_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  REFUND_STATUS_LABELS,
  allowedPaymentMethods,
  canRequestRefund,
  isPaymentAllowed,
  orderPaymentMethodLabel,
  orderPaymentStatusLabel,
  type OrderType,
  type PaymentMethod,
} from "@/lib/order-rules";
import { openRazorpay, type CheckoutParams } from "@/lib/razorpay-checkout";
import { cn } from "@/lib/utils";
import { clearSessionState, useSessionState } from "@/lib/session-state";
import { isInstalledMobileStudentApp } from "@/lib/pwa-install";
import { resetStudentIntro } from "@/components/foodexa/MobileAppIntro";
import { privacyPolicy, termsConditions } from "@/content/legal";
import { downloadOrderBillPdf } from "@/lib/order-bill-pdf";
import { describeTodayHours, formatCanteenTime, nextScheduledOpening, type WeeklyHours } from "@/lib/canteen-availability";
import { FacultyEventSections } from "@/components/foodexa/FacultyEventSections";
import { StudentEventsTab } from "@/components/foodexa/StudentEventsTab";
import { createOrderQrUrl } from "@/lib/order-qr";
import { z } from "zod";

export const Route = createFileRoute("/_authenticated/app")({
  validateSearch: z.object({ orderId: z.string().uuid().optional(), eventId: z.string().uuid().optional() }),
  head: () => ({
    links: [
      { rel: "manifest", href: "/manifest-student.webmanifest" },
      { rel: "icon", href: "/HUNGRY%20Z%20Q%20LOGO.png", type: "image/png", sizes: "1254x1254" },
    ],
    meta: [
      { title: "HUNGRY Z — Order Food on Campus" },
      { name: "description", content: "Browse your canteen menu, order, track and pick up with a QR code." },
      { property: "og:title", content: "HUNGRY Z — Order Food on Campus" },
      { property: "og:description", content: "Browse, order, track and pick up campus food." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OrderingApp,
});

type Profile = { id: string; full_name: string; role: string; registration_number: string | null; email: string; current_canteen_id: string | null; welcome_email_sent_at: string | null };
type Canteen = { id: string; name: string; university_name: string; campus_location: string; visibility: string; is_active: boolean; availability_mode: "schedule" | "open" | "closed"; operating_hours: WeeklyHours; timezone: string };
type CanteenTemplate = { canteen_id: string; banner_image_url: string | null; heading: string; description: string; banner_crop_x: number; banner_crop_y: number; banner_crop_zoom: number; updated_at?: string };
type CartLine = { item: MenuItem; qty: number };
function isSavedCart(value: unknown): value is CartLine[] {
  return Array.isArray(value) && value.every((line) => {
    if (!line || typeof line !== "object") return false;
    const record = line as Record<string, unknown>;
    const item = record.item;
    if (!item || typeof item !== "object") return false;
    const savedItem = item as Record<string, unknown>;
    return typeof savedItem.id === "string" && typeof savedItem.canteen_id === "string" &&
      typeof savedItem.name === "string" && typeof savedItem.description === "string" && typeof savedItem.image === "string" &&
      typeof savedItem.price === "number" && Number.isFinite(savedItem.price) && savedItem.price >= 0 && typeof savedItem.category === "string" && typeof savedItem.veg === "boolean" &&
      typeof savedItem.prep_minutes === "number" && Number.isFinite(savedItem.prep_minutes) && typeof savedItem.counter === "string" && (typeof savedItem.tag === "string" || savedItem.tag === null) &&
      typeof savedItem.available === "boolean" && (savedItem.stock === null || (typeof savedItem.stock === "number" && Number.isFinite(savedItem.stock))) &&
      typeof record.qty === "number" && Number.isInteger(record.qty) && record.qty > 0;
  });
}
type Order = {
  id: string; user_id: string; order_number: string; pickup_code: string; customer_name: string; canteen_name?: string; lines: { name: string; qty: number; price: number }[];
  subtotal: number; discount: number; total: number; coupon_code: string | null; payment: string; payment_method: string; payment_status: string;
  order_type: string; created_at: string; prep_minutes: number; counter: string; status: string; canteen_id: string;
  bill_print_confirmed_at: string | null; bill_print_thank_you_seen_at: string | null; completion_workflow: string | null;
  food_received_confirmed_at: string | null; collection_thank_you_seen_at: string | null;
};
type Refund = { id: string; order_id: string; amount: number; status: string; requested_by: string; razorpay_refund_id: string | null; admin_note: string | null; refund_reference: string | null; created_at: string };
type Tab = "home" | "menu" | "events" | "orders" | "you" | "scan";
const uid = () => Math.random().toString(36).slice(2);
const pendingPaymentOrderKey = (userId: string) => `hungry:pending-payment-order:${userId}`;
const PENDING_PAYMENT_ORDER_TTL = 24 * 60 * 60 * 1000;

function savePendingPaymentOrder(userId: string, orderId: string) {
  try { localStorage.setItem(pendingPaymentOrderKey(userId), JSON.stringify({ orderId, createdAt: Date.now() })); }
  catch { /* The live checkout still works if browser storage is unavailable. */ }
}

function readPendingPaymentOrder(userId: string) {
  try {
    const key = pendingPaymentOrderKey(userId);
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as { orderId?: unknown; createdAt?: unknown } | null;
    if (typeof value?.orderId === "string" && typeof value.createdAt === "number" && Date.now() - value.createdAt >= 0 && Date.now() - value.createdAt < PENDING_PAYMENT_ORDER_TTL) return value.orderId;
    if (value) localStorage.removeItem(key);
  } catch { /* Storage is optional; normal order history remains available. */ }
  return null;
}

function clearPendingPaymentOrder(userId: string) {
  try { localStorage.removeItem(pendingPaymentOrderKey(userId)); }
  catch { /* Storage is optional. */ }
}

function OrderingApp() {
  const navigate = useNavigate();
  const { orderId: qrOrderId, eventId: notificationEventId } = Route.useSearch();
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [profileLoadError, setProfileLoadError] = useState("");
  const [canteen, setCanteen] = useState<Canteen | null>(null);
  const [menuLoadedFor, setMenuLoadedFor] = useState<string | null>(null);
  const [canteenTemplate, setCanteenTemplate] = useState<CanteenTemplate | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useSessionState<Tab>("hungry-student-dashboard-tab", "home");
  const [menuCategory, setMenuCategory] = useState("All");
  const [cart, setCart] = useSessionState<CartLine[]>("hungry-student-dashboard-cart", [], isSavedCart);
  const [detail, setDetail] = useState<MenuItem | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [openOrderId, setOpenOrderId] = useSessionState<string | null>("hungry-student-dashboard-order", null);
  const [switching, setSwitching] = useState(false);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [refundsLoadedFor, setRefundsLoadedFor] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [thankYouQueue, setThankYouQueue] = useState<Order[]>([]);
  const dismissedThankYouOrderIds = useRef(new Set<string>());
  const [foodReceiptQueue, setFoodReceiptQueue] = useState<Order[]>([]);
  const [foodReceiptBusy, setFoodReceiptBusy] = useState(false);
  const [foodReceiptError, setFoodReceiptError] = useState("");
  const [qrOrderMessage, setQrOrderMessage] = useState("");
  const [qrOrder, setQrOrder] = useState<Order | null>(null);
  const [publishedEventCount, setPublishedEventCount] = useState(0);
  const [availabilityNow, setAvailabilityNow] = useState(() => new Date());
  useBackStep(tab !== "home", () => setTab("home"));
  useBackStep(!!detail, () => setDetail(null));
  useBackStep(checkout, () => setCheckout(false));
  function closeOrderDetails() {
    setOpenOrderId(null);
    setNotice("");
    setQrOrder(null);
    setQrOrderMessage("");
    if (qrOrderId) navigate({ to: "/app", search: {}, replace: true });
  }
  useBackStep(!!openOrderId, closeOrderDetails);
  useBackStep(switching, () => setSwitching(false));
  const welcome = useServerFn(ensureWelcomeEmail);
  const getOwnOrder = useServerFn(getOwnOrderDetails);
  const getPublishedEventCount = useServerFn(countPublishedFacultyEvents);
  const acknowledgeOrderThankYou = useServerFn(acknowledgeCollectedOrderThankYou);
  const confirmFoodReceived = useServerFn(confirmOwnPrintedOrderFoodReceived);

  useEffect(() => {
    const timer = window.setInterval(() => setAvailabilityNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadProfile = useCallback(async () => {
    setProfileLoadError("");
    try {
      const { data: s, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const uidv = s.session?.user.id;
      if (!uidv) return navigate({ to: "/auth", replace: true });
      // Profile and joined canteen in a single request. Never interpret a query
      // error as a missing profile: that would incorrectly ask the user to join
      // with a canteen code again after a mobile refresh.
      const { data: p, error: profileError } = await supabase
        .from("profiles")
        .select("*, canteen:canteens!profiles_current_canteen_id_fkey(id, name, university_name, campus_location, visibility, is_active, availability_mode, operating_hours, timezone)")
        .eq("id", uidv)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!p) {
        // Not a customer account: send admins and canteen owners to their own dashboards.
        const [{ data: isAdmin, error: adminError }, { data: owned, error: ownerError }] = await Promise.all([
          supabase.rpc("has_role", { _user_id: uidv, _role: "admin" }),
          supabase.from("canteens").select("id").eq("owner_user_id", uidv).limit(1),
        ]);
        if (adminError || ownerError) throw adminError ?? ownerError;
        if (isAdmin) return navigate({ to: "/admin", replace: true });
        if (owned?.length) return navigate({ to: "/canteen", replace: true });
        setProfile(null);
        return;
      }
      const { canteen: c, ...rest } = p as typeof p & { canteen: Canteen | null };
      setCanteen(c ?? null);
      setProfile(rest as unknown as Profile);
      // One-time welcome email (the server makes sure it is only ever sent once).
      if (!rest.welcome_email_sent_at) welcome().catch(() => {});
    } catch {
      setProfileLoadError("We couldn't reconnect to your account. Check your connection and retry; your login and campus access are still saved.");
    }
  }, [welcome, navigate]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const refreshOnResume = () => {
      if (document.visibilityState === "visible") void loadProfile();
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    return () => document.removeEventListener("visibilitychange", refreshOnResume);
  }, [loadProfile]);

  useEffect(() => {
    if (profile && !canUseHungryAi(profile.role) && tab === "scan") setTab("home");
  }, [profile, setTab, tab]);

  const canteenId = canteen?.id;
  useEffect(() => {
    if (!canteenId) return;
    let alive = true;
    const loadMenu = async () => {
      const { data } = await supabase.from("menu_items").select("*").eq("canteen_id", canteenId).order("category").order("name");
      if (alive) {
        setMenu((data as MenuItem[]) ?? []);
        setMenuLoadedFor(canteenId);
      }
    };
    const loadTemplate = async () => {
      const { data } = await supabase.from("canteen_templates").select("canteen_id,banner_image_url,heading,description,banner_crop_x,banner_crop_y,banner_crop_zoom,updated_at").eq("canteen_id", canteenId).maybeSingle();
      if (alive) setCanteenTemplate(data);
    };
    loadMenu();
    loadTemplate();
    const ch = supabase
      .channel(`menu-${canteenId}-${uid()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items", filter: `canteen_id=eq.${canteenId}` }, (payload) => {
        const id = String((payload.eventType === "DELETE" ? payload.old : payload.new)?.id ?? "");
        if (!id) return;
        if (payload.eventType === "DELETE") setMenu((current) => current.filter((item) => item.id !== id));
        else {
          const changed = payload.new as MenuItem;
          setMenu((current) => [...current.filter((item) => item.id !== changed.id), changed].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "canteen_templates", filter: `canteen_id=eq.${canteenId}` }, loadTemplate)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "canteens", filter: `id=eq.${canteenId}` }, (p) => setCanteen((c) => (c ? { ...c, ...(p.new as Canteen) } : c)))
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // Reconcile after the first connection and every reconnect so no change
        // is lost between the initial query, app suspension, or socket recovery.
        void loadMenu();
        void loadTemplate();
      });
    const refreshOnResume = () => {
      if (document.visibilityState === "visible") {
        void loadMenu();
        void loadTemplate();
      }
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", refreshOnResume);
      void supabase.removeChannel(ch);
    };
  }, [canteenId]);

  useEffect(() => {
    if (!canteenId) { setPublishedEventCount(0); return; }
    let alive = true;
    const loadPublishedEvents = async () => {
      try {
        const count = await getPublishedEventCount({ data: { canteenId } });
        if (alive) setPublishedEventCount(count);
      } catch {
        if (alive) setPublishedEventCount(0);
      }
    };
    void loadPublishedEvents();
    const channel = supabase.channel(`published-event-count-${canteenId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_events", filter: `canteen_id=eq.${canteenId}` }, loadPublishedEvents)
      .subscribe();
    const retry = window.setInterval(() => void loadPublishedEvents(), 60000);
    return () => { alive = false; window.clearInterval(retry); void supabase.removeChannel(channel); };
  }, [canteenId, getPublishedEventCount]);

  const userId = profile?.id;
  const refreshOwnOrder = useCallback(async (orderId: string) => {
    if (!userId) throw new Error("Please sign in again to view this order.");
    const { order } = await getOwnOrder({ data: { orderId } });
    if (order.user_id !== userId) throw new Error("Order not found or unavailable for this account.");
    const freshOrder = order as Order;
    setQrOrder(freshOrder);
    setOrders((current) => [freshOrder, ...current.filter((existing) => existing.id !== freshOrder.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50));
    if (freshOrder.status !== "pending_payment") clearPendingPaymentOrder(userId);
    return freshOrder;
  }, [getOwnOrder, userId]);

  useEffect(() => {
    if (!userId || qrOrderId) return;
    const orderId = readPendingPaymentOrder(userId);
    if (!orderId) return;
    let active = true;
    let loading = false;
    const recoverOrder = async () => {
      if (!active || loading || document.visibilityState === "hidden") return;
      loading = true;
      setTab("orders");
      setOpenOrderId(orderId);
      setQrOrderMessage("Checking your payment and loading live order tracking…");
      try {
        await refreshOwnOrder(orderId);
        if (active) setQrOrderMessage("");
      } catch {
        if (active) setQrOrderMessage("We couldn't load the latest order status. Check your connection and try again from Orders.");
      } finally {
        loading = false;
      }
    };
    const onResume = () => { if (document.visibilityState !== "hidden") void recoverOrder(); };
    void recoverOrder();
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      active = false;
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [qrOrderId, refreshOwnOrder, setOpenOrderId, setTab, userId]);

  useEffect(() => {
    setRefundsLoadedFor(null);
    setRefunds([]);
    setThankYouQueue([]);
    dismissedThankYouOrderIds.current.clear();
    setFoodReceiptQueue([]);
    setFoodReceiptError("");
    if (!userId) return;
    let active = true;
    const canReceiveThankYou = ["student", "faculty", "guest"].includes(profile?.role ?? "");
    const queueThankYou = (candidates: Order[]) => {
      if (!canReceiveThankYou) return;
      const physicallyCollected = (order: Order) => order.completion_workflow === "printed"
        ? Boolean(order.food_received_confirmed_at)
        : order.status === "collected";
      const pending = candidates.filter((order) => physicallyCollected(order) && !order.collection_thank_you_seen_at && !dismissedThankYouOrderIds.current.has(order.id));
      if (!pending.length) return;
      setThankYouQueue((current) => {
        const queued = new Set(current.map((order) => order.id));
        return [...current, ...pending.filter((order) => !queued.has(order.id))];
      });
    };
    const queueFoodReceipt = (candidates: Order[]) => {
      if (!canReceiveThankYou) return;
      const pending = candidates.filter((order) => order.completion_workflow === "printed" && order.bill_print_confirmed_at && !order.food_received_confirmed_at && order.status !== "cancelled");
      if (!pending.length) return;
      setFoodReceiptQueue((current) => {
        const queued = new Set(current.map((order) => order.id));
        return [...current, ...pending.filter((order) => !queued.has(order.id))];
      });
    };
    const load = async () => {
      const { data } = await supabase.from("orders").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
      if (!active) return;
      const nextOrders = (data as unknown as Order[]) ?? [];
      queueThankYou(nextOrders);
      queueFoodReceipt(nextOrders);
      setOrders(nextOrders);
    };
    const loadRefunds = async () => {
      const { data } = await supabase.from("refunds").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
      if (active) {
        setRefunds((data as Refund[]) ?? []);
        setRefundsLoadedFor(userId);
      }
    };
    load();
    loadRefunds();
    const ch = supabase
      .channel(`my-orders-${uid()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `user_id=eq.${userId}` }, (payload) => {
        const changed = payload.new as Order;
        const changedId = String((payload.eventType === "DELETE" ? payload.old : payload.new)?.id ?? "");
        if (!changedId) return;
        if (payload.eventType === "UPDATE" && changed.user_id === userId) {
          queueThankYou([changed]);
          queueFoodReceipt([changed]);
        }
        if (payload.eventType === "DELETE") {
          setOrders((current) => current.filter((order) => order.id !== changedId));
          return;
        }
        setOrders((current) => [changed, ...current.filter((order) => order.id !== changed.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50));
        if (payload.eventType === "UPDATE") setQrOrder((current) => current?.id === changed.id ? { ...current, ...changed } : current);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "refunds", filter: `user_id=eq.${userId}` }, (payload) => {
        const changedId = String((payload.eventType === "DELETE" ? payload.old : payload.new)?.id ?? "");
        if (!changedId) return;
        if (payload.eventType === "DELETE") setRefunds((current) => current.filter((refund) => refund.id !== changedId));
        else {
          const changed = payload.new as Refund;
          setRefunds((current) => [changed, ...current.filter((refund) => refund.id !== changed.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50));
        }
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${userId}` }, () => { void loadProfile(); })
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        void load();
        void loadRefunds();
      });
    const refreshOnResume = () => {
      if (document.visibilityState === "visible") {
        void load();
        void loadRefunds();
      }
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refreshOnResume);
      supabase.removeChannel(ch);
    };
  }, [loadProfile, profile?.role, userId]);

  async function confirmCurrentPrintedOrderReceived() {
    const order = foodReceiptQueue[0];
    if (!order || foodReceiptBusy) return;
    setFoodReceiptBusy(true);
    setFoodReceiptError("");
    try {
      const { confirmedAt } = await confirmFoodReceived({ data: { orderId: order.id } });
      const updatedOrder = { ...order, food_received_confirmed_at: confirmedAt };
      setOrders((current) => current.map((item) => item.id === order.id ? updatedOrder : item));
      setQrOrder((current) => current?.id === order.id ? updatedOrder : current);
      setFoodReceiptQueue((current) => current.filter((item) => item.id !== order.id));
      setThankYouQueue((current) => current.some((item) => item.id === order.id) ? current : [...current, updatedOrder]);
    } catch (cause) {
      setFoodReceiptError(cause instanceof Error ? cause.message : "Could not save your confirmation. Please try again.");
    } finally {
      setFoodReceiptBusy(false);
    }
  }

  async function acknowledgeCurrentThankYou() {
    const order = thankYouQueue[0];
    if (!order) return;
    thankYouQueue.forEach((queuedOrder) => dismissedThankYouOrderIds.current.add(queuedOrder.id));
    setThankYouQueue([]);
    setTab("home");
    try {
      await acknowledgeOrderThankYou({ data: { orderId: order.id } });
    } catch {
      dismissedThankYouOrderIds.current.delete(order.id);
      setThankYouQueue((current) => current.some((queuedOrder) => queuedOrder.id === order.id) ? current : [order, ...current]);
      setNotice("The thank-you message could not be dismissed yet. Please try again.");
    }
  }

  useEffect(() => {
    if (notificationEventId) setTab("events");
  }, [notificationEventId, setTab]);

  useEffect(() => {
    if (!qrOrderId || !userId) return;
    let active = true;
    setTab("orders");
    setOpenOrderId(qrOrderId);
    setQrOrderMessage("");
    setQrOrder(null);
    getOwnOrder({ data: { orderId: qrOrderId } })
      .then(({ order }) => {
        if (active && order.user_id === userId) setQrOrder(order as Order);
      })
      .catch(() => {
        if (active) setQrOrderMessage("Order not found or unavailable for this account.");
      });
    return () => { active = false; };
  }, [getOwnOrder, qrOrderId, setOpenOrderId, setTab, userId]);

  // Drop items that became unavailable or were removed.
  useEffect(() => {
    if (!canteenId || menuLoadedFor !== canteenId) return;
    setCart((c) => c.flatMap((l) => {
      const fresh = menu.find((m) => m.id === l.item.id && m.available);
      return fresh ? [{ item: fresh, qty: l.qty }] : [];
    }));
  }, [canteenId, menu, menuLoadedFor, setCart]);

  const liveMenu = useMemo(() => menu.filter((m) => m.available), [menu]);
  const count = cart.reduce((s, l) => s + l.qty, 0);
  const subtotal = cart.reduce((s, l) => s + l.qty * l.item.price, 0);
  const openOrder = (qrOrder?.id === openOrderId ? qrOrder : null) ?? orders.find((o) => o.id === openOrderId) ?? null;

  function add(item: MenuItem, d = 1) {
    setCart((c) => {
      const ex = c.find((l) => l.item.id === item.id);
      const next = (ex?.qty ?? 0) + d;
      if (d > 0 && (next > 20 || (item.stock != null && next > item.stock))) return c;
      if (!ex) return d > 0 ? [...c, { item, qty: d }] : c;
      return c.map((l) => (l.item.id === item.id ? { ...l, qty: l.qty + d } : l)).filter((l) => l.qty > 0);
    });
  }

  async function signOut() {
    clearSessionState("hungry-student-dashboard-tab", "hungry-student-dashboard-cart", "hungry-student-dashboard-order");
    if (isInstalledMobileStudentApp()) resetStudentIntro();
    await supabase.auth.signOut({ scope: "local" });
    navigate({ to: "/auth", replace: true });
  }

  if (profile === undefined && profileLoadError) return (
    <div className="grid min-h-screen place-items-center bg-background px-5">
      <div className="max-w-sm text-center">
        <p role="alert" className="text-sm text-muted-foreground">{profileLoadError}</p>
        <button type="button" onClick={() => void loadProfile()} className="mt-5 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">Try again</button>
      </div>
    </div>
  );
  if (profile === undefined) return <GlobalLoadingScreen tone="student" />;
  if (profile === null)
    return (
      <div className="grid min-h-screen place-items-center bg-background px-5">
        <div className="max-w-sm text-center">
          <p className="display text-2xl">This account isn't a customer account</p>
          <p className="mt-2 text-sm text-muted-foreground">Canteen owners use the Canteen Dashboard. Students, faculty and guests create an account from the sign-up page.</p>
          <button onClick={signOut} className="mt-6 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">Log out</button>
        </div>
      </div>
    );
  if (!canteen) {
    if (qrOrderId) return <QrOrderPage orderId={qrOrderId} order={qrOrder} message={qrOrderMessage} />;
    if (profileLoadError) return (
      <div className="grid min-h-screen place-items-center bg-background px-5">
        <div className="max-w-sm text-center">
          <p role="alert" className="text-sm text-muted-foreground">{profileLoadError}</p>
          <button type="button" onClick={() => void loadProfile()} className="mt-5 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">Try again</button>
        </div>
      </div>
    );
    return <CodeGate name={profile.full_name} onJoined={loadProfile} onSignOut={signOut} />;
  }

  const ordering = canAcceptOrders(canteen, availabilityNow);
  const nextOpen = canteen.availability_mode === "open" ? null : nextScheduledOpening(canteen, availabilityNow);
  const navTabs = [["home", "Home", Home], ["menu", "Menu", UtensilsCrossed], ["scan", "HUNGRY AI", ScanLine], ["events", "Events", Ticket], ["orders", "Orders", Receipt], ["you", "You", User]] as const;

  return (
    <div className="hz-customer-app min-h-screen bg-background">
      <div className="hz-customer-shell relative mx-auto min-h-screen w-full max-w-5xl pb-32">
        <header className="hz-customer-header sticky top-0 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 bg-background/85 px-4 py-3 backdrop-blur-xl sm:flex-nowrap sm:justify-between sm:gap-3 sm:px-7 sm:py-4">
          <div className="flex min-w-0 basis-full items-center gap-2 sm:basis-auto sm:gap-3">
            <BackButton inline />
            <img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="HUNGRY Z" className="h-8 w-8 shrink-0 rounded-full object-contain" />
            <div className="min-w-0 flex-1">
              <p className="truncate whitespace-nowrap text-xs font-medium text-muted-foreground">{`Welcome, ${profile.full_name.trim().split(/\s+/)[0]}`}</p>
              <p className="display truncate whitespace-nowrap text-lg tracking-[0.18em]">HUNGRY?</p>
            </div>
          </div>
          <div className="hz-customer-header-actions flex min-w-0 flex-1 items-center justify-start gap-2 sm:flex-initial">
            <NotificationBell userId={profile.id} />
            <ThemeToggle />
            <button onClick={() => setSwitching(true)} className="hz-campus-switch glass flex min-w-0 flex-1 items-center gap-2 rounded-2xl px-3 py-2 sm:max-w-[55%] sm:flex-initial">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-primary-bright" />
              <span className="min-w-0 truncate text-left"><span data-no-translate className="block truncate">{canteen.name}</span><span className={cn("mt-0.5 block text-[9px] font-bold", ordering ? "text-emerald-500" : "text-red-500")}>{ordering ? "OPEN — Accepting Orders" : "CLOSED — Not Accepting Orders"}</span></span>
              <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </div>
        </header>

        <div className={cn("hz-hours-banner mx-4 mb-5 rounded-2xl border px-4 py-3 text-xs sm:mx-7", ordering ? "border-border bg-card text-muted-foreground" : "border-red-500/30 bg-red-500/10 text-red-500")}>
          <p className="text-left leading-relaxed">{ordering ? `Today's operating hours: ${describeTodayHours(canteen, availabilityNow)}` : canteen.availability_mode === "closed" ? "The owner has temporarily closed the canteen." : canteen.visibility === "maintenance" ? "The canteen is under maintenance." : nextOpen ? `Next opening: ${formatCanteenTime(nextOpen)}` : "The canteen is outside its operating hours."}</p>
        </div>

          <main key={tab} className="hz-customer-content min-w-0 px-4 sm:px-7">
            {tab === "home" && <HomeTab menu={liveMenu} canteen={canteen} template={canteenTemplate} userName={profile.full_name} ordering={ordering} onOpen={setDetail} onAdd={add} goMenu={(category) => { if (category) setMenuCategory(category); setTab("menu"); }} />}
            {tab === "menu" && <MenuTab menu={liveMenu} onOpen={setDetail} onAdd={add} selectedCategory={menuCategory} onCategoryChange={setMenuCategory} />}
            {tab === "events" && (profile.role === "faculty"
              ? <FacultyEventSections canteenId={canteen.id} canteenName={canteen.name} userId={profile.id} />
              : <div className="space-y-8"><StudentEventsTab canteenId={canteen.id} canteenName={canteen.name} userId={profile.id} /></div>)}
            {tab === "orders" && <OrdersTab orders={orders} onOpen={(o) => setOpenOrderId(o.id)} />}
            {tab === "scan" && canUseHungryAi(profile.role) && <ScannerTab userId={profile.id} />}
            {tab === "you" && <YouTab profile={profile} canteen={canteen} onSwitch={() => setSwitching(true)} onSignOut={signOut} />}
          </main>

        {count > 0 && !checkout && (
          <motion.button initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} onClick={() => setCheckout(true)} className="hz-cart-float fixed inset-x-4 bottom-24 z-40 mx-auto flex max-w-[calc(48rem-2rem)] min-w-0 items-center justify-between gap-3 rounded-full bg-primary px-4 py-4 text-primary-foreground shadow-[var(--shadow-cinema)] sm:px-6">
            <span className="flex shrink-0 items-center gap-2 text-xs font-semibold sm:text-sm"><ShoppingBag className="h-4 w-4" /> {`${count} ${count === 1 ? "item" : "items"}`}</span>
            <span className="min-w-0 break-words text-right text-xs font-bold sm:text-sm">View cart · ₹{subtotal}</span>
          </motion.button>
        )}

        <nav aria-label="Main navigation" className="hz-bottom-nav glass fixed inset-x-0 bottom-0 z-40 mx-auto flex max-w-5xl justify-around rounded-t-3xl px-1.5 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 sm:px-4">
          {navTabs.map(([k, label, Icon]) => (
            <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => setTab(k)} className={cn("flex min-w-0 flex-1 flex-col items-center gap-1 whitespace-nowrap py-1 text-[8px] font-bold tracking-normal transition sm:text-[10px] sm:tracking-widest", tab === k ? "text-primary-bright" : "text-muted-foreground")}>
              <span className="relative"><Icon className={cn("h-5 w-5 transition", tab === k && "scale-110")} />{k === "events" && publishedEventCount > 0 && <span className="absolute -right-5 -top-2 whitespace-nowrap rounded-full bg-primary px-1.5 py-0.5 text-[7px] leading-none tracking-normal text-primary-foreground">NEW · {publishedEventCount}</span>}</span>
              {label}
            </button>
          ))}
        </nav>
      </div>

      <Sheet open={!!detail} onClose={() => setDetail(null)}>
        {detail && <ItemDetail item={detail} qty={cart.find((l) => l.item.id === detail.id)?.qty ?? 0} onAdd={(d) => add(detail, d)} />}
      </Sheet>
      <Sheet open={checkout} onClose={() => setCheckout(false)}>
        <Checkout
          cart={cart}
          subtotal={subtotal}
          ordering={ordering}
          closedMessage={canteen.availability_mode === "closed" ? "The owner has temporarily closed this canteen." : canteen.visibility === "maintenance" ? "The canteen is under maintenance." : `The canteen is outside its operating hours (${describeTodayHours(canteen, availabilityNow)} IST).`}
          onAdd={add}
          onPaymentStarting={(id) => { if (userId) savePendingPaymentOrder(userId, id); }}
          onPlaced={(id, msg) => {
            setCart([]);
            setCheckout(false);
            setNotice(msg ?? "");
            setTab("orders");
            setQrOrder(null);
            setQrOrderMessage("Loading live order tracking…");
            setOpenOrderId(id);
            void refreshOwnOrder(id).then(() => setQrOrderMessage("")).catch(() => setQrOrderMessage("The order was placed, but its latest status could not be loaded. Check your connection and open it again from Orders."));
          }}
        />
      </Sheet>
      <Sheet open={!!openOrderId} onClose={closeOrderDetails}>
        {openOrder ? <OrderDetail order={openOrder} canteenName={openOrder.canteen_name ?? (openOrder.canteen_id === canteen.id ? canteen.name : "Canteen")} refund={refunds.find((r) => r.order_id === openOrder.id) ?? null} refundStatusReady={refundsLoadedFor === userId} notice={notice} onNotice={setNotice} onOrderUpdated={(updated) => {
          setOrders((current) => [updated, ...current.filter((existing) => existing.id !== updated.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50));
          setQrOrder(updated);
          if (userId && updated.status !== "pending_payment") clearPendingPaymentOrder(userId);
        }} /> : (
          <div className="p-8 text-center text-sm text-muted-foreground" role="status">{qrOrderMessage || "Loading order details…"}</div>
        )}
      </Sheet>
      <Sheet open={switching} onClose={() => setSwitching(false)}>
        <SwitchCampus
          current={canteen}
          onJoined={async () => {
            setSwitching(false);
            setTab("home");
            setCart([]);
            setOpenOrderId(null);
            await loadProfile();
          }}
        />
      </Sheet>
      <FoodReceivedConfirmationDialog order={foodReceiptQueue[0] ?? null} busy={foodReceiptBusy} error={foodReceiptError} onConfirm={() => void confirmCurrentPrintedOrderReceived()} />
      <SocialThankYouDialog open={foodReceiptQueue.length === 0 && thankYouQueue.length > 0} onClose={() => void acknowledgeCurrentThankYou()} />
    </div>
  );
}

function CodeEntry({ onJoined, cta = "Continue" }: { onJoined: () => void | Promise<void>; cta?: string }) {
  const join = useServerFn(joinCanteenByCode);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!/^[A-Z0-9]{7}$/.test(code)) return setErr("Enter the 7-character code.");
    setBusy(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error("Your session has expired. Please sign in again.");
      await join({ data: { code, accessToken: session.access_token } });
      await onJoined();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That code isn't valid.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <input
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7))}
        placeholder="ABC1234"
        aria-label="University / Canteen code"
        className="w-full rounded-2xl border border-input bg-ink-soft px-4 py-4 text-center font-mono text-2xl uppercase tracking-[0.5em] text-foreground outline-none transition placeholder:text-muted-foreground/40 focus:border-primary"
      />
      {err && <p className="text-center text-xs text-primary-bright">{err}</p>}
      <button disabled={busy} className="w-full rounded-full bg-primary py-4 text-sm font-semibold text-primary-foreground transition hover:shadow-[0_0_40px_-6px_var(--primary-bright)] disabled:opacity-60">
        {busy ? "Verifying…" : cta}
      </button>
    </form>
  );
}

function CodeGate({ name, onJoined, onSignOut }: { name: string; onJoined: () => void; onSignOut: () => void }) {
  return (
    <div className="grain relative min-h-screen overflow-hidden bg-background px-4 py-10">
      <div className="ember anim-pulse-glow pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2" />
      <div className="relative mx-auto w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-2">
          <img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="" className="h-8 w-8 rounded-full object-contain" />
          <p className="display text-[15px] tracking-[0.3em]">HUNGRY Z</p>
        </div>
        <div className="glass-red anim-rise rounded-[2rem] p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary-bright">Welcome, {name.split(" ")[0]}</p>
          <h1 className="display mt-2 text-3xl">Enter your campus code</h1>
          <p className="mb-6 mt-2 text-sm text-muted-foreground">Your university or canteen shares a verified 7-character HUNGRY Z code. It opens that canteen's live menu.</p>
          <CodeEntry onJoined={onJoined} />
        </div>
        <button onClick={onSignOut} className="mx-auto mt-6 flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"><LogOut className="h-3.5 w-3.5" /> Log out</button>
      </div>
    </div>
  );
}

function SwitchCampus({ current, onJoined }: { current: Canteen; onJoined: () => void }) {
  const list = useServerFn(listPublicCanteens);
  const joinPublic = useServerFn(joinPublicCanteen);
  const [pub, setPub] = useState<{ id: string; name: string; university_name: string; campus_location: string }[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    list().then(setPub).catch(() => {});
  }, [list]);
  return (
    <div className="p-6">
      <p className="text-xs font-semibold uppercase tracking-widest text-primary-bright">Switch Campus / Canteen</p>
      <h3 className="display mt-2 text-2xl">Where are you eating?</h3>
      <div className="mt-4 flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-4">
        <Store className="h-5 w-5 text-primary-bright" />
        <div className="min-w-0">
          <p data-no-translate className="truncate text-sm font-semibold">{current.name}</p>
          <p className="truncate text-xs text-muted-foreground">{current.university_name} · current</p>
        </div>
      </div>
      <p className="mb-3 mt-6 text-xs uppercase tracking-widest text-muted-foreground">Enter another approved code</p>
      <CodeEntry onJoined={onJoined} cta="Switch canteen" />
      {pub.filter((p) => p.id !== current.id).length > 0 && (
        <>
          <p className="mb-3 mt-7 text-xs uppercase tracking-widest text-muted-foreground">Public canteens</p>
          <div className="space-y-2">
            {pub.filter((p) => p.id !== current.id).map((p) => (
              <button
                key={p.id}
                onClick={async () => {
                  setErr("");
                  try {
                    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
                    if (sessionError || !session?.access_token) throw new Error("Your session has expired. Please sign in again.");
                    await joinPublic({ data: { id: p.id, accessToken: session.access_token } });
                    onJoined();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : "Could not switch");
                  }
                }}
                className="flex w-full items-center gap-3 rounded-2xl border border-border p-4 text-left transition hover:border-primary/50"
              >
                <Repeat className="h-4 w-4 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p data-no-translate className="truncate text-sm font-semibold">{p.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{p.university_name} · {p.campus_location}</p>
                </div>
              </button>
            ))}
          </div>
          {err && <p className="mt-2 text-xs text-primary-bright">{err}</p>}
        </>
      )}
    </div>
  );
}

function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92vh] max-h-[92dvh] max-w-xl overscroll-contain overflow-y-auto rounded-t-[2rem] border border-border bg-card pb-[calc(env(safe-area-inset-bottom)+1.5rem)]" initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", damping: 30, stiffness: 300 }}>
            <button onClick={onClose} aria-label="Close" className="glass absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full"><X className="h-4 w-4" /></button>
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-10 rounded-3xl border border-border bg-card p-8 text-center">
      <p className="display text-xl">{title}</p>
      <p className="mt-2 text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

export function FoodCard({ item, onOpen, onAdd, wide }: { item: MenuItem; onOpen: (i: MenuItem) => void; onAdd: (i: MenuItem) => void; wide?: boolean }) {
  return (
    <motion.div whileTap={{ scale: 0.985 }} className={cn("hz-food-card group min-w-0 overflow-hidden rounded-3xl border border-border bg-card", wide && "hz-food-card-feature w-60 shrink-0")}>
      <button onClick={() => onOpen(item)} className={cn("relative block w-full overflow-hidden", wide ? "aspect-[1.48/1]" : "aspect-[4/3]")}>
        <img data-no-translate src={foodImage(item.image)} alt={item.name} loading="lazy" className="h-full w-full object-cover transition duration-700 group-hover:scale-110" />
        {item.tag && <span data-no-translate className="hz-food-tag absolute left-3 top-3 rounded-full bg-primary px-2.5 py-1 text-[10px] font-bold text-primary-foreground">{item.tag}</span>}
        {wide && <span className="hz-food-feature-copy"><span data-no-translate>{item.name}</span><span><Clock className="h-3 w-3" /> {item.prep_minutes} min <span aria-hidden="true">·</span> {item.veg ? "Veg" : "Non-veg"}</span></span>}
      </button>
      <div className="flex min-w-0 items-end justify-between gap-2 p-3 sm:p-4">
        <button onClick={() => onOpen(item)} className="min-w-0 flex-1 text-left">
          <p data-no-translate className={cn("line-clamp-2 break-words text-sm font-semibold leading-tight", wide && "sr-only")}>{item.name}</p>
          {item.description && <p data-no-translate className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{item.description}</p>}
          <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:flex-nowrap sm:gap-2">
            <span className="flex shrink-0 items-center gap-0.5"><Clock className="h-3 w-3" />{item.prep_minutes}m</span>
            <span className="shrink-0">{item.veg ? "Veg" : "Non-veg"}</span>
            {item.stock != null && item.stock > 0 && item.stock <= 5 && <span className="max-w-full break-words text-primary-bright">{`Only ${item.stock} left`}</span>}
          </p>
          <p className="mt-1.5 whitespace-nowrap text-base font-bold">₹{item.price}</p>
        </button>
        {item.stock === 0 ? (
          <span className="max-w-[40%] shrink-0 break-words rounded-full border border-border px-2 py-1 text-center text-[9px] font-bold uppercase leading-tight tracking-normal text-muted-foreground sm:max-w-none sm:px-2.5 sm:text-[10px] sm:tracking-widest">Sold out</span>
        ) : (
          <button onClick={() => onAdd(item)} aria-label={`Add ${item.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition hover:scale-110"><Plus className="h-4 w-4" /></button>
        )}
      </div>
    </motion.div>
  );
}

export function HomeTab({ menu, canteen, template, userName, ordering, onOpen, onAdd, goMenu }: { menu: MenuItem[]; canteen: Canteen; template: CanteenTemplate | null; userName?: string; ordering: boolean; onOpen: (i: MenuItem) => void; onAdd: (i: MenuItem) => void; goMenu: (category?: string) => void }) {
  const [query, setQuery] = useState("");
  const [comingSoon, setComingSoon] = useState("");
  const [activeCategory, setActiveCategory] = useState("Restaurants");
  const [dateLabel, setDateLabel] = useState("");
  useEffect(() => {
    setDateLabel(new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(new Date()));
  }, []);
  const templateBanner = template ? <div className="hz-customer-template-banner"><CanteenTemplateBanner layout="dashboard" imageUrl={template.banner_image_url} heading={template.heading} description={template.description} canteenName={canteen.name} universityName={canteen.university_name} cropX={template.banner_crop_x} cropY={template.banner_crop_y} cropZoom={template.banner_crop_zoom} onOrder={goMenu} /></div> : null;
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return menu.filter((item) => `${item.name} ${item.category} ${item.description}`.toLowerCase().includes(term));
  }, [menu, query]);
  const categories = [
    { name: "Restaurants", Icon: UtensilsCrossed, soon: false },
    { name: "Auto Repair", Icon: Wrench, soon: true },
    { name: "Movers", Icon: Truck, soon: true },
    { name: "Plumbers", Icon: Droplets, soon: true },
  ];
  const heroImage = menu.find((item) => item.image)?.image;
  const firstName = userName?.trim().split(/\s+/)[0];
  return (
    <div className="hz-home-page hz-discovery-page pt-2">
      <section className="hz-discovery-intro" aria-label="Welcome">
        <p>{dateLabel}</p>
        <h1>Hello{firstName ? `, ${firstName}` : ""} <span aria-hidden="true">👋</span></h1>
      </section>

      <div className="hz-discover-search-row">
        <div role="search" className="hz-discover-search hz-discover-search-input">
          <Search aria-hidden="true" className="h-[1.1rem] w-[1.1rem] shrink-0" />
          <input aria-label="Search food and categories" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={60} placeholder="Search food, restaurants..." />
          {query && <button type="button" className="hz-discover-search-clear" aria-label="Clear search" onClick={() => setQuery("")}>×</button>}
          <button type="button" className="hz-discover-search-filter" aria-label="Browse the full menu" onClick={() => goMenu()}><SlidersHorizontal className="h-4 w-4" /></button>
        </div>
      </div>

      {query.trim() ? <section className="hz-home-section hz-discovery-results" aria-live="polite">
        <div className="hz-home-section-heading"><h2>Matching dishes</h2><span>{filtered.length}</span></div>
        {filtered.length ? <div className="hz-menu-grid">{filtered.map((item) => <FoodCard key={item.id} item={item} onOpen={onOpen} onAdd={onAdd} />)}</div> : <Empty title="No dishes found" text="Try another search. Your canteen menu updates here automatically." />}
      </section> : <>
        <section className="hz-home-section">
          <div className="hz-home-section-heading"><h2>Explore categories</h2></div>
          <div className="hz-category-grid">
            {categories.map(({ name, Icon, soon }) => <button key={name} type="button" className={cn("hz-category-card", activeCategory === name && "is-selected")} onClick={() => { setActiveCategory(name); if (soon) setComingSoon(name); else { setComingSoon(""); goMenu(); } }} aria-label={soon ? `${name}, coming soon` : "Browse Restaurants and open the canteen menu"}>
              <span className="hz-category-icon"><Icon aria-hidden="true" /></span><span className="hz-category-name">{name}</span>{soon && <span className="hz-coming-soon">Coming Soon</span>}
            </button>)}
          </div>
          {comingSoon && <p className="hz-coming-soon-note" role="status">{comingSoon} is coming soon. Restaurants are ready to explore now.</p>}
        </section>

        <section className="hz-home-section">
          <div className="hz-home-section-heading"><div><h2>Nearby restaurants</h2><p>{canteen.university_name} · {canteen.campus_location}</p></div><button type="button" onClick={() => goMenu()} aria-label="View the canteen menu">View menu <ChevronRight className="h-3.5 w-3.5" /></button></div>
          <button type="button" className="hz-restaurant-card" onClick={() => goMenu()} aria-label={`Open ${canteen.name} menu`}>
            {heroImage ? <img src={foodImage(heroImage)} alt="" className="hz-restaurant-image" /> : <div className="hz-restaurant-image hz-restaurant-image-empty"><Store aria-hidden="true" /></div>}
            <span className={cn("hz-restaurant-open", !ordering && "is-closed")}><span aria-hidden="true" />{ordering ? "Open now" : "Currently closed"}</span>
            <span className="hz-restaurant-copy"><span className="hz-restaurant-logo"><img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="" /></span><span className="hz-restaurant-name-wrap"><strong>{canteen.name}</strong><small>{canteen.university_name} · {canteen.campus_location}</small></span><span className="hz-restaurant-arrow"><ChevronRight aria-hidden="true" /></span></span>
          </button>
          {!menu.length && <Empty title="Your canteen is getting ready" text={`${canteen.name} hasn't published its menu yet. It will appear here live as soon as it does.`} />}
          {templateBanner}
        </section>
      </>}
    </div>
  );
}

function MenuTab({ menu, onOpen, onAdd, selectedCategory, onCategoryChange }: { menu: MenuItem[]; onOpen: (i: MenuItem) => void; onAdd: (i: MenuItem) => void; selectedCategory: string; onCategoryChange: (category: string) => void }) {
  const [q, setQ] = useState("");
  const cats = useMemo(() => ["All", ...Array.from(new Set(menu.map((m) => m.category)))], [menu]);
  const cat = cats.includes(selectedCategory) ? selectedCategory : "All";
  const list = useMemo(() => menu.filter((m) => (cat === "All" || m.category === cat) && m.name.toLowerCase().includes(q.toLowerCase())), [menu, cat, q]);
  if (!menu.length) return <Empty title="No menu yet" text="Your canteen hasn't published its menu on HUNGRY Z yet." />;
  return (
    <div className="hz-menu-page pt-2">
      <div className="mb-5"><p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Campus kitchen</p><h1 className="display mt-2 text-3xl">Find your next favorite</h1><p className="mt-2 text-sm text-muted-foreground">Freshly prepared at your canteen.</p></div>
      <input aria-label="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} maxLength={50} placeholder="Search dishes…" className="hz-search-field w-full rounded-2xl border border-input bg-card px-5 py-3.5 text-sm outline-none focus:border-primary" />
      <div className="-mx-5 mt-4 flex gap-2 overflow-x-auto px-5">
        {cats.map((c) => (
          <button data-no-translate key={c} onClick={() => onCategoryChange(c)} className={cn("shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition", cat === c ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground")}>{c}</button>
        ))}
      </div>
      <p className="mt-5 text-xs font-semibold text-muted-foreground">{list.length} {list.length === 1 ? "dish" : "dishes"}</p>
      {list.length ? <div className="hz-menu-grid mt-3">
        {list.map((m) => <FoodCard key={m.id} item={m} onOpen={onOpen} onAdd={onAdd} />)}
      </div> : <Empty title="No dishes found" text="Try another search or choose a different category." />}
    </div>
  );
}

function ItemDetail({ item, qty, onAdd }: { item: MenuItem; qty: number; onAdd: (d: number) => void }) {
  return (
    <div>
      <img data-no-translate src={foodImage(item.image)} alt={item.name} className="aspect-[16/10] w-full object-cover" />
      <div className="p-6">
        <div className="flex items-center gap-2 text-xs">
          <span className={cn("rounded-full border px-2 py-0.5 font-semibold", item.veg ? "border-chart-4 text-chart-4" : "border-primary text-primary")}>{item.veg ? "VEG" : "NON-VEG"}</span>
          <span data-no-translate className="text-muted-foreground">{item.counter}</span>
        </div>
        <h3 data-no-translate className="display mt-3 text-3xl">{item.name}</h3>
        <p data-no-translate className="mt-3 text-sm text-muted-foreground">{item.description}</p>
        <div className="mt-4 flex gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1"><Clock className="h-4 w-4" />{item.prep_minutes} min</span>
        </div>
        <div className="mt-6 flex items-center justify-between">
          <p className="text-2xl font-bold">₹{item.price}</p>
          {item.stock === 0 ? (
            <span className="rounded-full border border-border px-6 py-3 text-sm font-semibold text-muted-foreground">Sold out</span>
          ) : qty === 0 ? (
            <button onClick={() => onAdd(1)} className="rounded-full bg-primary px-8 py-3.5 text-sm font-semibold text-primary-foreground">Add to cart</button>
          ) : (
            <Stepper qty={qty} onAdd={onAdd} />
          )}
        </div>
      </div>
    </div>
  );
}

function Stepper({ qty, onAdd }: { qty: number; onAdd: (d: number) => void }) {
  return (
    <div className="flex items-center gap-3 rounded-full bg-primary px-2 py-1.5 text-primary-foreground">
      <button aria-label="Remove one" onClick={() => onAdd(-1)} className="grid h-7 w-7 place-items-center"><Minus className="h-4 w-4" /></button>
      <span className="w-4 text-center text-sm font-bold">{qty}</span>
      <button aria-label="Add one" onClick={() => onAdd(1)} className="grid h-7 w-7 place-items-center"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

type PayResult = { ok: boolean; message: string };

function failedPaymentMessage(reason?: string) {
  const detail = reason?.replace(/[\r\n\t]+/g, " ").trim().slice(0, 180);
  if (detail && !/^payment (failed|was declined)\.?$/i.test(detail)) {
    return `Payment failed: ${detail}. You can retry below or pay at the counter.`;
  }
  return "Razorpay could not complete this payment. You can retry below or pay at the counter.";
}

/** Opens Razorpay, then lets the server confirm the payment with Razorpay before showing success. */
function useRazorpayPay() {
  const verify = useServerFn(verifyRazorpayPayment);
  const reportFail = useServerFn(reportPaymentFailure);
  return useCallback(
    (p: CheckoutParams) =>
      new Promise<PayResult>((resolve) => {
        let settled = false;
        let failureCheck: Promise<PayResult | null> = Promise.resolve(null);
        openRazorpay(p, {
          onSuccess: async (r) => {
            settled = true;
            try {
              const out = await verify({ data: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } });
              if (out.state === "paid") resolve({ ok: true, message: out.emailSent === false ? "Payment confirmed. Your order is with the kitchen, but an email update could not be delivered." : "Payment confirmed. Your order is with the kitchen." });
              else if (out.state === "processing") resolve({ ok: false, message: "Payment is processing. We'll confirm your order as soon as Razorpay does." });
              else if (out.state === "refunding") resolve({ ok: false, message: "This order had expired, so your payment is being refunded automatically." });
              else resolve({ ok: false, message: out.notificationsSent === false ? "Payment failed. The email update could not be delivered. Contact hungryofficialx@gmail.com if you need help." : "Payment failed. You can retry below." });
            } catch (e) {
              resolve({ ok: false, message: e instanceof Error ? e.message : "We couldn't verify the payment yet." });
            }
          },
          onFailed: async (paymentId, reason) => {
            failureCheck = (async () => {
              if (!paymentId) return { ok: false, message: failedPaymentMessage(reason) };
              try {
                const out = await reportFail({ data: { razorpayOrderId: p.razorpayOrderId, razorpayPaymentId: paymentId } });
                if (out.state === "paid") return { ok: true, message: "Payment was confirmed by Razorpay. Your order is with the kitchen." };
                if (out.state === "processing") return { ok: false, message: "Payment is processing. We will confirm it as soon as Razorpay does." };
                return { ok: false, message: failedPaymentMessage(out.failureReason ?? reason) };
              } catch {
                return { ok: false, message: `${failedPaymentMessage(reason)} Check your order status before retrying if money was deducted.` };
              }
            })();
            const result = await failureCheck;
            if (settled || !result?.ok) return false;
            settled = true;
            resolve(result);
            return true;
          },
          onDismiss: async () => {
            if (settled) return;
            const failure = await failureCheck;
            if (settled) return;
            settled = true;
            resolve(failure ?? { ok: false, message: "Payment not completed. You can pay or cancel from this order." });
          },
        }).catch((e) => resolve({ ok: false, message: e instanceof Error ? e.message : "Couldn't open the payment window." }));
      }),
    [verify, reportFail],
  );
}

function Checkout({ cart, subtotal, ordering, closedMessage, onAdd, onPlaced, onPaymentStarting }: { cart: CartLine[]; subtotal: number; ordering: boolean; closedMessage: string; onAdd: (i: MenuItem, d: number) => void; onPlaced: (id: string, message?: string) => void; onPaymentStarting: (id: string) => void }) {
  const place = useServerFn(placeOrder);
  const quote = useServerFn(quoteOrder);
  const cfgFn = useServerFn(getPaymentConfig);
  const pay = useRazorpayPay();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cfg, setCfg] = useState<{ onlineEnabled: boolean; testMode: boolean } | null>(null);
  const [orderType, setOrderType] = useState<OrderType>("dine_in");
  const [method, setMethod] = useState<PaymentMethod>("counter");
  const [couponInput, setCouponInput] = useState("");
  const [applied, setApplied] = useState<{ code: string; description: string; discount: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState("");
  const [checking, setChecking] = useState(false);
  const [idemKey, setIdemKey] = useState(newKey);

  const lines = useMemo(() => cart.map((l) => ({ id: l.item.id, qty: l.qty })), [cart]);
  const cartSig = lines.map((l) => `${l.id}:${l.qty}`).join(",");

  useEffect(() => {
    cfgFn()
      .then((c) => {
        setCfg(c);
        if (c.onlineEnabled) setMethod("razorpay");
      })
      .catch(() => setCfg({ onlineEnabled: false, testMode: false }));
  }, [cfgFn]);

  // Keep the selected payment method when switching between dine-in and parcel.
  useEffect(() => {
    if (!isPaymentAllowed(orderType, method)) setMethod("counter");
  }, [orderType, method]);

  // A changed cart, type, method or coupon is a new checkout attempt.
  useEffect(() => {
    setIdemKey(newKey());
  }, [cartSig, orderType, method, applied?.code]);

  // Re-check an applied coupon whenever the cart changes.
  useEffect(() => {
    if (!applied || !lines.length) return;
    quote({ data: { lines, couponCode: applied.code } })
      .then((q) => {
        if (q.coupon) setApplied({ ...q.coupon, discount: q.discount });
        else {
          setApplied(null);
          setCouponMsg(q.couponError ?? "Coupon removed.");
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartSig]);

  if (!cart.length) return <Empty title="Cart is empty" text="Add something tasty from the menu." />;

  const discount = applied?.discount ?? 0;
  const total = subtotal - discount;
  const methods = allowedPaymentMethods(orderType).filter((m) => m !== "razorpay" || cfg?.onlineEnabled);

  async function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    setCouponMsg("");
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return setCouponMsg("Enter a valid coupon code.");
    setChecking(true);
    try {
      const q = await quote({ data: { lines, couponCode: code } });
      if (q.coupon) {
        setApplied({ ...q.coupon, discount: q.discount });
        setCouponInput("");
      } else setCouponMsg(q.couponError ?? "This coupon can't be used.");
    } catch (e) {
      setCouponMsg(e instanceof Error ? e.message : "Couldn't check this coupon.");
    } finally {
      setChecking(false);
    }
  }

  async function submit() {
    setErr("");
    setBusy(true);
    try {
      const r = await place({ data: { lines, orderType, paymentMethod: method, couponCode: applied?.code ?? null, idempotencyKey: idemKey } });
      const emailNotice = r.emailSent === false ? " The email update could not be delivered yet; contact hungryofficialx@gmail.com if you need help." : "";
      if (!r.payment) return onPlaced(r.orderId, `Order placed. Pay at the counter when you pick it up.${emailNotice}`);
      onPaymentStarting(r.orderId);
      const res = await pay(r.payment);
      onPlaced(r.orderId, `${res.message}${emailNotice}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not place order");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="p-6">
      <h3 className="display text-2xl">Your cart</h3>
      <div className="mt-5 space-y-3">
        {cart.map((l) => (
          <div key={l.item.id} className="flex items-center gap-3 rounded-2xl bg-ink-soft p-3">
            <img src={foodImage(l.item.image)} alt="" className="h-14 w-14 rounded-xl object-cover" />
            <div className="min-w-0 flex-1"><p data-no-translate className="truncate text-sm font-semibold">{l.item.name}</p><p className="text-xs text-muted-foreground">₹{l.item.price}</p></div>
            <Stepper qty={l.qty} onAdd={(d) => onAdd(l.item, d)} />
          </div>
        ))}
      </div>

      <h4 className="mt-7 text-xs font-bold uppercase tracking-widest text-muted-foreground">Order type</h4>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(["dine_in", "parcel"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setOrderType(t)} aria-pressed={orderType === t} className={cn("rounded-2xl border p-3 text-sm font-semibold transition", orderType === t ? "border-primary bg-primary/10" : "border-border text-muted-foreground")}>
            {ORDER_TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Choose UPI / online payment now or pay at the counter.</p>

      <h4 className="mt-7 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
        Payment {cfg?.testMode && method === "razorpay" && <span className="rounded-full border border-primary/60 px-2 py-0.5 text-[9px] text-primary-bright">TEST MODE</span>}
      </h4>
      <div className="mt-3 space-y-2">
        {methods.map((m) => (
          <button key={m} type="button" onClick={() => setMethod(m)} aria-pressed={method === m} className={cn("flex w-full items-center gap-3 rounded-2xl border p-4 text-left transition", method === m ? "border-primary bg-primary/10" : "border-border")}>
            <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border", method === m ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{method === m && <Check className="h-3 w-3" />}</span>
            <span className="flex-1 text-sm font-semibold">{PAYMENT_METHOD_LABELS[m]}</span>
          </button>
        ))}
        {cfg && !cfg.onlineEnabled && <p className="text-xs text-muted-foreground">Online payment isn't available at the moment.</p>}
      </div>

      <h4 className="mt-7 text-xs font-bold uppercase tracking-widest text-muted-foreground">Coupon</h4>
      {applied ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
          <div className="min-w-0">
            <p className="font-mono text-sm font-bold tracking-widest">{applied.code}</p>
            <p className="truncate text-xs text-muted-foreground">{applied.description || "Coupon applied"} · −₹{applied.discount}</p>
          </div>
          <button type="button" onClick={() => setApplied(null)} className="text-xs font-semibold text-muted-foreground hover:text-foreground">Remove</button>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <input value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 20))} placeholder="Enter code" aria-label="Coupon code" className="min-w-0 flex-1 rounded-full border border-input bg-ink-soft px-4 py-3 font-mono text-sm uppercase tracking-widest outline-none focus:border-primary" />
          <button type="button" disabled={checking || !couponInput} onClick={applyCoupon} className="shrink-0 rounded-full border border-primary/60 px-5 text-xs font-semibold disabled:opacity-50">{checking ? "Checking…" : "Apply"}</button>
        </div>
      )}
      {couponMsg && <p className="mt-2 text-xs text-primary-bright">{couponMsg}</p>}

      <div className="mt-6 space-y-2 rounded-2xl bg-ink-soft p-4 text-sm">
        <Row k="Subtotal" v={`₹${subtotal}`} />
        {discount > 0 && <Row k="Coupon discount" v={`−₹${discount}`} />}
        <Row k="Platform fee" v="₹0" />
        <div className="hairline pt-2"><Row k="Total" v={`₹${total}`} bold /></div>
      </div>
      {err && <p className="mt-3 text-center text-xs text-primary-bright">{err}</p>}
      {!ordering && <p role="status" className="mt-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-center text-xs text-red-500">Orders are paused. {closedMessage}</p>}
      <button disabled={busy || !ordering || !cfg} onClick={submit} className="mt-5 w-full rounded-full bg-primary py-4 text-sm font-semibold text-primary-foreground hover:shadow-[0_0_40px_-6px_var(--primary-bright)] disabled:opacity-50">
        {!ordering ? "Canteen not accepting orders" : busy ? (method === "razorpay" ? "Opening payment…" : "Placing order…") : method === "razorpay" ? `Pay ₹${total}` : `Place order · ₹${total}`}
      </button>
    </div>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return <div className={cn("flex justify-between", bold ? "text-base font-bold" : "text-muted-foreground")}><span>{k}</span><span className={bold ? "" : "text-foreground"}>{v}</span></div>;
}

function displayedCustomerOrderStatus(order: Order) {
  if (order.status === "cancelled") return "cancelled";
  if (order.completion_workflow === "printed" && order.bill_print_confirmed_at) return "collected";
  return order.status;
}

function OrdersTab({ orders, onOpen }: { orders: Order[]; onOpen: (o: Order) => void }) {
  if (!orders.length) return <Empty title="No orders yet" text="Your orders, tracking and pickup QR codes will show up here." />;
  return (
    <div className="min-w-0 space-y-3 pt-2">
        {orders.map((o) => (
        <button key={o.id} onClick={() => onOpen(o)} className={cn("w-full min-w-0 rounded-3xl border bg-card p-4 text-left transition hover:border-primary/50 sm:p-5", orderStatusBorderClass(displayedCustomerOrderStatus(o)))}>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-mono text-sm font-bold">{o.order_number}</span>
            <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary-bright"><Clock className="h-3 w-3" />{o.prep_minutes} min</span>
          </div>
          <div className="mt-2 flex min-w-0 justify-start sm:justify-end">
            <OrderStatusBadge status={displayedCustomerOrderStatus(o)} />
          </div>
          <p data-no-translate className="mt-2 break-words text-sm leading-relaxed text-muted-foreground">{o.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</p>
          <p className="mt-3 flex min-w-0 flex-col items-start gap-1 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span className="font-bold">₹{o.total}</span>
            <span className="min-w-0 break-words text-xs leading-relaxed text-muted-foreground sm:text-right">{ORDER_TYPE_LABELS[o.order_type as OrderType] ?? "Dine In"} · {orderPaymentMethodLabel(o.payment_method)} · {orderPaymentStatusLabel(o.payment_status)}</span>
          </p>
        </button>
      ))}
    </div>
  );
}

function FoodReceivedConfirmationDialog({ order, busy, error, onConfirm }: { order: Order | null; busy: boolean; error: string; onConfirm: () => void }) {
  const [notReceived, setNotReceived] = useState(false);
  useEffect(() => setNotReceived(false), [order?.id]);
  if (!order) return null;

  return (
    <div className="fixed inset-0 z-[105] grid place-items-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm">
      <section role="dialog" aria-modal="true" aria-labelledby="food-received-title" className="glass-red relative my-auto w-full max-w-md rounded-[2rem] p-6 text-center shadow-[var(--shadow-cinema)] sm:p-9">
        <h2 id="food-received-title" className="display mt-3 text-2xl leading-tight">DID YOU RECEIVE YOUR FOOD?</h2>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">Please confirm whether you have collected your food. If you haven't received it, please visit the canteen counter and share your order ID and pickup code with the canteen staff.</p>
        {notReceived && <p role="status" className="mt-4 rounded-2xl border border-primary/30 bg-primary/10 p-3 text-left text-sm text-foreground">Please visit {order.counter || "the canteen counter"} and share Order ID <strong className="font-mono">{order.order_number}</strong> and pickup code <strong className="font-mono">{order.pickup_code}</strong> with the staff. You can confirm receipt here later.</p>}
        {error && <p role="alert" className="mt-4 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-300">{error}</p>}
        <div className="mt-6 grid gap-3">
          <button type="button" disabled={busy} onClick={onConfirm} className="min-h-12 rounded-full bg-primary px-5 py-3 text-sm font-bold text-primary-foreground disabled:opacity-60">{busy ? "SAVING…" : "YES, RECEIVED"}</button>
          <button type="button" onClick={() => setNotReceived(true)} className="min-h-12 rounded-full border border-border px-5 py-3 text-sm font-bold text-foreground transition hover:border-primary/50">NOT RECEIVED</button>
        </div>
      </section>
    </div>
  );
}

function QrOrderPage({ orderId, order, message }: { orderId: string; order: Order | null; message: string }) {
  const navigate = useNavigate();
  const [currentOrder, setCurrentOrder] = useState(order);
  const [refund, setRefund] = useState<Refund | null>(null);
  const [refundStatusReady, setRefundStatusReady] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => setCurrentOrder(order), [order]);
  useEffect(() => {
    setRefund(null);
    setRefundStatusReady(false);
    if (!order?.user_id) return;
    let active = true;
    const loadRefund = async () => {
      const { data } = await supabase
        .from("refunds")
        .select("*")
        .eq("user_id", order.user_id)
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (active) {
        setRefund((data as Refund | null) ?? null);
        setRefundStatusReady(true);
      }
    };
    void loadRefund();
    const channel = supabase
      .channel(`qr-order-${orderId}-${uid()}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${orderId}` }, (payload) => {
        const updated = payload.new as Order;
        if (updated.id === orderId) setCurrentOrder((previous) => previous ? { ...previous, ...updated } : updated);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "refunds", filter: `user_id=eq.${order.user_id}` }, (payload) => {
        const changed = (payload.eventType === "DELETE" ? payload.old : payload.new) as Refund;
        if (changed.order_id !== orderId) return;
        if (payload.eventType === "DELETE") setRefund(null);
        else setRefund(changed);
        setRefundStatusReady(true);
      })
      .subscribe();
    return () => { active = false; supabase.removeChannel(channel); };
  }, [order?.user_id, orderId]);

  return (
    <div className="min-h-screen bg-background px-3 pb-8 pt-3 sm:px-5 sm:pt-5">
      <div className="mx-auto w-full max-w-xl">
        <header className="mb-4 flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
          <button type="button" onClick={() => navigate({ to: "/app", replace: true })} className="rounded-full border border-border px-4 py-2 text-xs font-semibold">Back to HUNGRY Z</button>
          <h1 className="display min-w-0 truncate text-lg">Order Details</h1>
        </header>
        <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-[var(--shadow-cinema)]">
          {currentOrder ? (
            <OrderDetail order={currentOrder} canteenName={currentOrder.canteen_name ?? "Canteen"} refund={refund} refundStatusReady={refundStatusReady} notice={notice} onNotice={setNotice} onOrderUpdated={setCurrentOrder} />
          ) : (
            <p className="p-8 text-center text-sm text-muted-foreground" role="status">{message || "Loading secure order details…"}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function OrderDetail({ order, canteenName, refund, refundStatusReady, notice, onNotice, onOrderUpdated }: { order: Order; canteenName: string; refund: Refund | null; refundStatusReady: boolean; notice: string; onNotice: (m: string) => void; onOrderUpdated?: (order: Order) => void }) {
  const resume = useServerFn(resumePayment);
  const reloadOrder = useServerFn(getOwnOrderDetails);
  const cancel = useServerFn(cancelPendingOrder);
  const askRefund = useServerFn(requestRefund);
  const pay = useRazorpayPay();
  const [busy, setBusy] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [reason, setReason] = useState("");
  const trackingStatus = displayedCustomerOrderStatus(order);
  const step = ORDER_STATUSES.indexOf(trackingStatus as (typeof ORDER_STATUSES)[number]);
  const awaiting = order.status === "pending_payment";
  const placedAt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(order.created_at));

  async function downloadBill() {
    const downloaded = await downloadOrderBillPdf({
      orderNumber: order.order_number,
      customerName: order.customer_name,
      canteenName,
      createdAt: order.created_at,
      orderStatus: ORDER_LABELS[order.status] ?? order.status.replaceAll("_", " "),
      counter: order.counter,
      pickupCode: order.pickup_code,
      orderType: ORDER_TYPE_LABELS[order.order_type as OrderType] ?? "Dine In",
      paymentMethod: orderPaymentMethodLabel(order.payment_method),
      paymentStatus: orderPaymentStatusLabel(order.payment_status),
      lines: order.lines,
      subtotal: order.subtotal,
      discount: order.discount,
      couponCode: order.coupon_code,
      total: order.total,
    });
    onNotice(downloaded ? "Order bill downloaded as a PDF." : "Could not download the bill in this browser.");
  }

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    try {
      onNotice(await fn());
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function payPendingOrder() {
    const result = await pay(await resume({ data: { orderId: order.id } }));
    onNotice(result.message);
    try {
      const { order: freshOrder } = await reloadOrder({ data: { orderId: order.id } });
      onOrderUpdated?.(freshOrder as Order);
    } catch { /* Keep the visible status; realtime updates can still refresh it. */ }
    return result.message;
  }

  return (
    <div className="p-4 sm:p-6">
      <div className="flex items-end justify-between gap-3 pr-12">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Order ID</p>
          <p className="display mt-1 truncate font-mono text-2xl sm:text-3xl">{order.order_number}</p>
        </div>
        <div className="mb-1 flex shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary-bright">
          <Clock className="h-3.5 w-3.5" />
          {order.prep_minutes} min
        </div>
      </div>
      <p className="mt-1 flex flex-wrap gap-x-1 text-xs text-muted-foreground"><span>{ORDER_TYPE_LABELS[order.order_type as OrderType] ?? "Dine In"}</span><span aria-hidden="true">·</span><span>{orderPaymentMethodLabel(order.payment_method)}</span><span aria-hidden="true">·</span><span>{orderPaymentStatusLabel(order.payment_status)}</span></p>
      <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-3 rounded-2xl border border-border bg-ink-soft p-4 text-xs sm:grid-cols-2">
        <div className="min-w-0"><dt className="text-muted-foreground">Customer</dt><dd className="mt-1 break-words font-semibold text-foreground">{order.customer_name}</dd></div>
        <div className="min-w-0"><dt className="text-muted-foreground">Canteen</dt><dd className="mt-1 break-words font-semibold text-foreground">{canteenName}</dd></div>
        <div className="min-w-0"><dt className="text-muted-foreground">Order status</dt><dd className="mt-1 break-words font-semibold capitalize text-foreground"><OrderStatusBadge status={trackingStatus} className="max-w-full text-left normal-case tracking-normal" /></dd></div>
        <div className="min-w-0"><dt className="text-muted-foreground">Date and time</dt><dd className="mt-1 break-words font-semibold text-foreground">{placedAt} IST</dd></div>
      </dl>
      {notice && order.status !== "cancelled" && <p className="mt-4 rounded-2xl border border-primary/40 bg-primary/10 p-3 text-sm" role="status">{notice}</p>}

      {awaiting ? (
        <div className="mt-6 rounded-2xl border border-primary/40 bg-primary/10 p-4">
          <p className="text-sm font-semibold">{order.payment_status === "failed" ? "Your last payment attempt failed." : "This order is waiting for payment."}</p>
          <p className="mt-1 text-xs text-muted-foreground">The kitchen starts once Razorpay confirms your payment. Unpaid orders are cancelled after 30 minutes.</p>
          <p className="mt-2 text-xs text-muted-foreground">If money was deducted but this order is still not confirmed, do not pay again. Email <a href="mailto:hungryofficialx@gmail.com" className="text-primary-bright underline">hungryofficialx@gmail.com</a> with your Order ID and payment reference or UPI transaction ID.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={busy} onClick={() => run(payPendingOrder)} className="rounded-full bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">Pay ₹{order.total} now</button>
            <button disabled={busy} onClick={() => run(async () => { const result = await cancel({ data: { orderId: order.id } }); return result.notificationsSent === false ? "Order cancelled. Nothing was charged, but an email update could not be delivered." : "Order cancelled. Nothing was charged."; })} className="rounded-full border border-border px-5 py-2.5 text-xs text-muted-foreground disabled:opacity-50">Cancel order</button>
          </div>
        </div>
      ) : order.status === "cancelled" ? (
        <div className="mt-6 rounded-2xl border border-primary/40 bg-primary/10 p-4 text-sm text-primary-bright">
          <p className="font-semibold">This order was cancelled.</p>
          {refundStatusReady && order.payment_method === "razorpay" && ["paid", "refund_pending", "refunded"].includes(order.payment_status) && (
            <div className="mt-2 space-y-1 text-xs leading-relaxed text-muted-foreground">
              {refund?.status === "processing" && !refund.razorpay_refund_id && <p>We’re checking the refund status with Razorpay for order {order.order_number}. We’ll email you as soon as it is confirmed. Your refund has not yet been confirmed as initiated. Need help? Email <a className="text-primary-bright underline" href="mailto:hungryofficialx@gmail.com">hungryofficialx@gmail.com</a> and include your Order ID.</p>}
              {refund?.status === "processing" && !!refund.razorpay_refund_id && refund.requested_by === "canteen" && <p>Your order was cancelled by the canteen. Your refund has been initiated and will be credited to your original payment method.</p>}
              {refund?.status === "processing" && !!refund.razorpay_refund_id && refund.requested_by !== "canteen" && <p>Your refund for order {order.order_number} has been initiated to your original payment method. It usually reaches your account within 5-7 business days. We’ll email you with updates. Need help? Email <a className="text-primary-bright underline" href="mailto:hungryofficialx@gmail.com">hungryofficialx@gmail.com</a> and include your Order ID.</p>}
              {refund?.status === "processed" && <p>Razorpay has successfully processed your refund for order {order.order_number}. Your bank may need a little more time to show the credit. We’ll email you with the refund details.</p>}
              {refund?.status === "failed" && <p>Razorpay could not initiate the refund for order {order.order_number}. Our team has been alerted and will email you with an update. Need help? Email <a className="text-primary-bright underline" href="mailto:hungryofficialx@gmail.com">hungryofficialx@gmail.com</a> and include your Order ID.</p>}
              {refund?.status === "requested" && <p>Your refund request for order {order.order_number} is being reviewed. We’ll email you when its status changes.</p>}
              {!refund && <p>We’re checking the refund status for order {order.order_number}. We’ll email you with an update. Need help? Email <a className="text-primary-bright underline" href="mailto:hungryofficialx@gmail.com">hungryofficialx@gmail.com</a> and include your Order ID.</p>}
              {refund?.refund_reference && <p className="break-all">Refund reference (RRN/ARN/UTR): <strong className="font-mono text-foreground">{refund.refund_reference}</strong></p>}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {ORDER_STATUSES.map((s, i) => (
            <div key={s} className="flex items-center gap-3">
              <span className={cn("grid h-7 w-7 place-items-center rounded-full border text-xs font-bold", i <= step ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground", i === step && s === "collected" && "order-status-other", i === step && s === "placed" && "order-status-placed", i === step && "anim-pulse-glow")}>{i < step || (s === "collected" && i === step) ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
              <span className={cn("text-sm", i <= step ? "font-semibold" : "text-muted-foreground")}>{ORDER_LABELS[s]}</span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-5 space-y-3 rounded-2xl border border-border bg-ink-soft p-4 text-sm">
        <p className="font-semibold text-foreground">Food items</p>
        {order.lines.map((line, index) => (
          <div key={index} className="flex min-w-0 items-start justify-between gap-3">
            <span className="min-w-0 break-words" data-no-translate>
              <span className="block font-medium text-foreground">{line.name}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{line.qty} &times; &#8377;{line.price} each</span>
            </span>
            <span className="shrink-0 font-medium text-foreground">&#8377;{line.qty * line.price}</span>
          </div>
        ))}
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex justify-between gap-3 text-muted-foreground"><span>Subtotal</span><span className="shrink-0">&#8377;{order.subtotal}</span></div>
          {order.discount > 0 && <div className="flex justify-between gap-3 text-muted-foreground"><span className="min-w-0 break-words">Coupon {order.coupon_code}</span><span className="shrink-0">-&#8377;{order.discount}</span></div>}
          <div className="flex justify-between gap-3 pt-1 font-bold text-foreground"><span>Total</span><span className="shrink-0">&#8377;{order.total}</span></div>
        </div>
      </div>

      {!awaiting && order.status !== "cancelled" && (
        <div className="mt-7 flex w-full flex-col items-center rounded-3xl border border-primary/30 bg-ink p-3 sm:p-4">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Pickup code</p>
          <p className="display text-3xl tracking-[0.3em]">{order.pickup_code}</p>
          <p className="mt-2 mb-4 flex flex-wrap justify-center gap-x-1 text-center text-xs text-muted-foreground"><span>Show at</span> <span data-no-translate>{order.counter}</span><span aria-hidden="true">·</span><span>ready in ~{order.prep_minutes} min</span></p>
          <div className="w-fit max-w-full rounded-xl bg-white p-2">
            <QRCodeCanvas value={createOrderQrUrl(window.location.origin, order.id)} size={512} level="M" bgColor="#ffffff" fgColor="#050505" marginSize={4} title="Scan to view secure HUNGRY Z order details" className="block aspect-square h-auto w-32 max-w-full object-contain sm:w-36 md:w-40" />
          </div>
        </div>
      )}
      <button type="button" onClick={downloadBill} className="mt-5 w-full rounded-full border border-primary/50 px-5 py-3 text-xs font-semibold text-foreground hover:bg-primary/10"><Download className="mr-2 inline h-4 w-4" />Download Bill</button>

      {refund && order.status !== "cancelled" && (
        <div className="mt-5 rounded-2xl border border-primary/45 bg-primary/[0.08] p-4 text-sm shadow-[0_0_20px_hsl(var(--primary)/0.08)]">
          <p className="font-bold text-primary">{REFUND_STATUS_LABELS[refund.status] ?? refund.status} · ₹{refund.amount}</p>
          {refund.status === "requested" && <p className="mt-2 text-xs text-muted-foreground">Your request is received and awaiting review. A cancellation does not automatically qualify for a refund. We’ll email you when its status changes.</p>}
          {refund.status === "processing" && <p className="mt-2 text-xs text-muted-foreground">Your refund has been initiated to your original payment method. It usually reaches your account within 5-7 business days. We’ll email you with updates.</p>}
          {refund.status === "processed" && <p className="mt-2 text-xs text-muted-foreground">Razorpay has confirmed your refund to the original payment method. Your bank may take additional time to show the credit.</p>}
          {refund.status === "failed" && <p className="mt-2 text-xs text-muted-foreground">Razorpay could not initiate this refund automatically. Our team has been alerted and will email you with an update. Need help? Email <a className="text-primary-bright underline" href="mailto:hungryofficialx@gmail.com">hungryofficialx@gmail.com</a> with your Order ID.</p>}
          {refund.refund_reference && <p className="mt-2 break-all text-xs text-muted-foreground">Refund reference (RRN/ARN/UTR): <strong className="font-mono text-foreground">{refund.refund_reference}</strong></p>}
          {refund.status === "rejected" && <p className="mt-2 text-xs text-muted-foreground">This request was not approved. Cancellation does not automatically qualify for a refund.</p>}
          {refund.status === "rejected" && refund.admin_note && <p className="mt-1 text-xs text-muted-foreground">{refund.admin_note}</p>}
        </div>
      )}


      {!refund && canRequestRefund(order) && (
        refundOpen ? (
          <div className="mt-6 space-y-3">
            <textarea value={reason} onChange={(e) => setReason(e.target.value.slice(0, 500))} rows={3} placeholder="Why do you need a refund?" aria-label="Refund reason" className="w-full rounded-2xl border border-input bg-ink-soft px-4 py-3 text-sm outline-none focus:border-primary" />
            <div className="flex gap-2">
              <button disabled={busy || reason.trim().length < 3} onClick={() => run(async () => { const result = await askRefund({ data: { orderId: order.id, reason } }); setRefundOpen(false); return result.emailSent ? "Refund requested. Confirmation email sent." : "Refund request saved, but the confirmation email could not be delivered. Please check your email settings or contact support."; })} className="rounded-full bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">Send request</button>
              <button onClick={() => setRefundOpen(false)} className="rounded-full border border-border px-5 py-2.5 text-xs text-muted-foreground">Back</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setRefundOpen(true)} className="mt-6 w-full rounded-full border border-border py-3 text-xs font-semibold text-muted-foreground hover:text-foreground">Request a refund</button>
        )
      )}
    </div>
  );
}


function YouTab({ profile, canteen, onSwitch, onSignOut }: { profile: Profile; canteen: Canteen; onSwitch: () => void; onSignOut: () => void }) {
  const [feedbackMode, setFeedbackMode] = useState<"rate" | "student-report" | null>(null);
  const [legalPage, setLegalPage] = useState<"privacy" | "terms" | null>(null);
  return (
    <div className="space-y-4 pt-2">
      <div className="glass-red rounded-[2rem] p-6">
        <div className="grid h-16 w-16 place-items-center rounded-full bg-primary text-2xl font-bold text-primary-foreground">{profile.full_name[0]}</div>
        <p data-no-translate className="display mt-4 min-w-0 break-words text-2xl sm:break-normal">{profile.full_name}</p>
        <p className="text-sm capitalize text-muted-foreground">{profile.role}{profile.registration_number && <> · <span data-no-translate>{profile.registration_number}</span></>}</p>
        <p className="text-sm text-muted-foreground">{profile.email}</p>
      </div>
      <div className="rounded-3xl border border-border bg-card p-5 text-sm">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Current canteen</p>
        <p data-no-translate className="mt-1 font-semibold">{canteen.name}</p>
        <p className="text-xs text-muted-foreground">{canteen.university_name} · {canteen.campus_location}</p>
        <VerifiedCanteenLabel />
      </div>
      <button onClick={onSwitch} className="group flex w-full items-center gap-4 rounded-3xl border border-primary/40 bg-gradient-to-r from-primary/20 to-transparent p-5 text-left transition hover:border-primary">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground transition group-hover:rotate-180"><Repeat className="h-5 w-5" /></span>
        <span className="flex-1">
          <span className="block text-sm font-bold">Switch Campus / Canteen</span>
          <span className="block text-xs text-muted-foreground">Enter another approved code to open its live menu</span>
        </span>
        <span className="text-primary-bright">↗</span>
      </button>
      <section className="rounded-3xl border border-border bg-card p-5" aria-label="Student support and legal information">
        <h2 className="display text-lg">Help &amp; Legal</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => setLegalPage("privacy")} className="rounded-2xl border border-border px-4 py-3 text-left text-sm font-semibold hover:border-primary/50">Privacy Policy</button>
          <button type="button" onClick={() => setLegalPage("terms")} className="rounded-2xl border border-border px-4 py-3 text-left text-sm font-semibold hover:border-primary/50">Terms &amp; Conditions</button>
          <button type="button" onClick={() => setFeedbackMode("rate")} className="rounded-2xl border border-border px-4 py-3 text-left text-sm font-semibold hover:border-primary/50">Rate Us <span className="block text-xs font-normal text-muted-foreground">Share a rating and comments</span></button>
          <button type="button" onClick={() => setFeedbackMode("student-report")} className="rounded-2xl border border-border px-4 py-3 text-left text-sm font-semibold hover:border-primary/50">Feedback &amp; Report <span className="block text-xs font-normal text-muted-foreground">Order, payment or account help</span></button>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">Payment support: <a href="mailto:hungryofficialx@gmail.com" className="text-primary-bright underline">hungryofficialx@gmail.com</a>. Include your Order ID and payment reference if money was deducted but the order is not confirmed.</p>
      </section>
      <button onClick={onSignOut} className="flex w-full items-center justify-center gap-2 rounded-full border border-border py-3.5 text-sm font-semibold text-muted-foreground hover:text-foreground"><LogOut className="h-4 w-4" /> Log out</button>
      {feedbackMode && <FeedbackDialog mode={feedbackMode} onClose={() => setFeedbackMode(null)} />}
      {legalPage && <LegalDialog legalDocument={legalPage === "privacy" ? privacyPolicy : termsConditions} onClose={() => setLegalPage(null)} />}
    </div>
  );
}

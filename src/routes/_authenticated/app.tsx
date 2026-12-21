import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useServerFn } from "@tanstack/react-start";
import { Search, Sparkles, Receipt, User, Plus, Minus, ShoppingBag, Clock, Check, LogOut, Repeat, MapPin, Store, Download, Ticket, ChevronDown, ChevronLeft, ChevronRight, Flame, Leaf, SlidersHorizontal, UtensilsCrossed, ShieldCheck, FileText, Star, MessageSquareWarning, Home, Heart, PackageCheck, Bell, Mail, Share2, MessageSquare, Info, RotateCcw, Trash2, Loader2, Moon } from "lucide-react";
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
import { VerifiedCanteenLabel } from "@/components/foodexa/VerifiedCanteenLabel";
import {
  cancelPendingOrder,
  acknowledgeCollectedOrderThankYou,
  confirmOwnPrintedOrderFoodReceived,
  countPublishedFacultyEvents,
  ensureWelcomeEmail,
  getOwnOrderDetails,
  getPaymentConfig,
  completeGoogleProfile,
  joinCanteenByCode,
  joinPublicCanteen,
  listPublicCanteens,
  placeOrder,
  quoteOrder,
  reportPaymentFailure,
  requestRefund,
  resumePayment,
  sendRegistrationConfirmation,
  deleteOwnAccount,
  syncDueOrders,
  submitSupportRequest,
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
  orderCountdownEnd,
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
import { z } from "zod";

export const Route = createFileRoute("/_authenticated/app")({
  validateSearch: z.object({ orderId: z.string().uuid().optional(), eventId: z.string().uuid().optional() }),
  head: () => ({
    links: [
      { rel: "manifest", href: "/manifest-student.webmanifest" },
      { rel: "icon", href: "/hungryz-logo-h.webp", type: "image/png", sizes: "1254x1254" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap" },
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

type Profile = { id: string; full_name: string; role: string; registration_number: string | null; email: string; current_canteen_id: string | null; welcome_email_sent_at: string | null; created_at?: string | null };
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
  paid_at?: string | null;
  preparing_started_at?: string | null; prep_delay_minutes?: number | null;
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
  // A new Google sign-in has no profile yet (Google sends no role or registration number).
  const [googleSetup, setGoogleSetup] = useState<null | { fullName: string }>(null);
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
        const sessionUser = s.session?.user;
        const meta = (sessionUser?.user_metadata ?? {}) as Record<string, unknown>;
        const viaGoogle = (sessionUser?.identities ?? []).some((identity) => identity.provider === "google") || sessionUser?.app_metadata?.provider === "google";
        setGoogleSetup(viaGoogle && !String(meta["role"] ?? "").trim() ? { fullName: String(meta["full_name"] ?? meta["name"] ?? "").trim().slice(0, 100) } : null);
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
  useRedesignBodyScope();
  const { favourites, toggleFavourite } = useFavourites(userId);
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
    const load = async () => {
      const { data } = await supabase.from("orders").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
      if (!active) return;
      const nextOrders = (data as unknown as Order[]) ?? [];
      queueThankYou(nextOrders);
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
    <div className="hz-customer-app hz-rd grid min-h-screen place-items-center px-5">
      <div className="rd-empty max-w-sm">
        <span className="rd-empty-icon"><Repeat className="h-6 w-6" /></span>
        <p role="alert" className="text-sm text-muted-foreground">{profileLoadError}</p>
        <button type="button" onClick={() => void loadProfile()} className="rd-btn mt-3">Try again</button>
      </div>
    </div>
  );
  if (profile === undefined) return <GlobalLoadingScreen tone="student" />;
  if (profile === null && googleSetup)
    return <CompleteGoogleProfile initialName={googleSetup.fullName} onDone={() => { setGoogleSetup(null); setProfile(undefined); void loadProfile(); }} onSignOut={signOut} />;
  if (profile === null)
    return (
      <div className="hz-customer-app hz-rd grid min-h-screen place-items-center px-5">
        <div className="rd-empty max-w-sm">
          <img src="/hungryz-logo-h.webp" alt="HUNGRY Z" className="mb-2 h-14 w-14 rounded-full object-contain" />
          <p>This account isn't a customer account</p>
          <p>Canteen owners use the Canteen Dashboard. Students, faculty and guests create an account from the sign-up page.</p>
          <button onClick={signOut} className="rd-btn mt-3">Log out</button>
        </div>
      </div>
    );
  if (!canteen) {
    if (qrOrderId) return <QrOrderPage orderId={qrOrderId} order={qrOrder} message={qrOrderMessage} />;
    if (profileLoadError) return (
      <div className="hz-customer-app hz-rd grid min-h-screen place-items-center px-5">
        <div className="rd-empty max-w-sm">
          <span className="rd-empty-icon"><Repeat className="h-6 w-6" /></span>
          <p role="alert" className="text-sm text-muted-foreground">{profileLoadError}</p>
          <button type="button" onClick={() => void loadProfile()} className="rd-btn mt-3">Try again</button>
        </div>
      </div>
    );
    return <CodeGate name={profile.full_name} onJoined={loadProfile} onSignOut={signOut} />;
  }

  const ordering = canAcceptOrders(canteen, availabilityNow);
  const nextOpen = canteen.availability_mode === "open" ? null : nextScheduledOpening(canteen, availabilityNow);
  const closedNote = canteen.availability_mode === "closed" ? "The owner has temporarily closed the canteen." : canteen.visibility === "maintenance" ? "The canteen is under maintenance." : nextOpen ? `Next opening: ${formatCanteenTime(nextOpen)}` : "The canteen is outside its operating hours.";
  const navTabs = [["home", "Home", Home], ["scan", "HUNGRY AI", Sparkles], ["orders", "Orders", Receipt], ["you", "You", User]] as const;
  const browsing = tab === "home" || tab === "menu";
  const scheduledToday = describeTodayHours(canteen, availabilityNow);
  // A manually opened canteen may have no hours for today; don't show "Closed today" beside "Open now".
  const todayHours = ordering && scheduledToday === "Closed today" ? "Taking orders now" : scheduledToday;

  return (
    <div className="hz-customer-app hz-rd min-h-screen">
      <div className="hz-customer-shell relative mx-auto min-h-screen w-full">
        <header className="rd-header">
          <span className={cn("rd-header-start", tab === "home" && "is-home")}><BackButton inline /><span className="rd-avatar"><img src="/hungryz-logo-h.webp" alt="HUNGRY Z" /></span></span>
          <button type="button" onClick={() => setSwitching(true)} className="rd-hello rd-location" title={`Today's hours: ${todayHours}`} aria-label={`Switch canteen, current: ${canteen.name}. ${ordering ? "Open now" : "Closed now"}. Today's hours: ${todayHours}`}>
            <span className="rd-location-label">Ordering from: <span className={cn("rd-location-status", ordering ? "is-open" : "is-closed")}>{ordering ? "Open" : "Closed"}</span></span>
            <span className="rd-location-line">
              <MapPin aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span data-no-translate className="rd-location-name">{canteen.name}</span>
            </span>
          </button>
          <div className="rd-header-actions">
            <span data-hz-notification-bell className="contents"><NotificationBell userId={profile.id} appearance="customer" /></span>
          </div>
        </header>

        <main key={tab} className="hz-customer-content min-w-0">
          {browsing && <h1 className="rd-hero-title">Hungry?<br />Skip The Queue!</h1>}
          {browsing && !ordering && <p role="status" className="rd-closed-note">{closedNote} <span className="rd-closed-hours">Today: {todayHours}</span></p>}
          {browsing && <HomeTab menu={liveMenu} canteen={canteen} template={canteenTemplate} onOpen={setDetail} onAdd={add} goMenu={(category) => { if (category) setMenuCategory(category); }} selectedCategory={menuCategory} onCategoryChange={setMenuCategory} favourites={favourites} onToggleFavourite={toggleFavourite} />}
          {tab === "events" && (profile.role === "faculty"
            ? <FacultyEventSections canteenId={canteen.id} canteenName={canteen.name} userId={profile.id} />
            : <div className="space-y-8"><StudentEventsTab canteenId={canteen.id} canteenName={canteen.name} userId={profile.id} /></div>)}
          {tab === "orders" && <OrdersTab orders={orders} menu={menu} onOpen={(o) => setOpenOrderId(o.id)} />}
          {tab === "scan" && canUseHungryAi(profile.role) && <ScannerTab userId={profile.id} />}
          {tab === "you" && <YouTab profile={profile} canteen={canteen} onSwitch={() => setSwitching(true)} onSignOut={signOut} onOrders={() => setTab("orders")} onEvents={() => setTab("events")} eventCount={publishedEventCount} />}
        </main>

        <nav aria-label="Main navigation" className="rd-nav">
          {navTabs.map(([k, label, Icon], index) => {
            const active = k === "home" ? browsing : tab === k;
            const tabButton = (
              <button key={k} type="button" aria-label={label} title={label} aria-current={active ? "page" : undefined} onClick={() => setTab(k)}>
                <span className="rd-nav-icon"><Icon aria-hidden="true" />{k === "you" && publishedEventCount > 0 && <span className="rd-nav-badge" aria-hidden="true">{publishedEventCount}</span>}</span>
                <span className="rd-nav-label" aria-hidden="true">{k === "scan" ? "AI" : label}</span>
              </button>
            );
            if (index !== 2) return tabButton;
            return [
              <button key="cart" type="button" className="rd-nav-cart" aria-label={count > 0 ? `Cart, ${count} ${count === 1 ? "item" : "items"}, ₹${subtotal}` : "Cart is empty — browse the menu"} onClick={() => { if (count > 0) setCheckout(true); else setTab("home"); }}>
                <ShoppingBag aria-hidden="true" />
                {count > 0 && <span className="rd-nav-cart-count" aria-hidden="true">{count}</span>}
              </button>,
              tabButton,
            ];
          })}
        </nav>
      </div>

      <Sheet open={!!detail} onClose={() => setDetail(null)} variant="detail">
        {detail && <ItemDetail item={detail} qty={cart.find((l) => l.item.id === detail.id)?.qty ?? 0} onAdd={(d) => add(detail, d)} favourite={favourites.includes(detail.id)} onToggleFavourite={toggleFavourite} />}
      </Sheet>
      <Sheet open={checkout} onClose={() => setCheckout(false)}>
        <Checkout
          cart={cart}
          subtotal={subtotal}
          ordering={ordering}
          canteenName={canteen.name}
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
        {openOrder ? <OrderDetail order={openOrder} canteenName={openOrder.canteen_name ?? (openOrder.canteen_id === canteen.id ? canteen.name : "Canteen")} refund={refunds.find((r) => r.order_id === openOrder.id) ?? null} menu={menu} refundStatusReady={refundsLoadedFor === userId} notice={notice} onNotice={setNotice} onHome={() => { closeOrderDetails(); setTab("home"); }} onOrderUpdated={(updated) => {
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

/** While the redesigned dashboard is open, give popups rendered into <body> (legal pages,
 * notifications) the same design tokens. Removed again when the dashboard unmounts. */
function useRedesignBodyScope() {
  useEffect(() => {
    document.body.classList.add("hz-rd", "hz-rd-body");
    return () => document.body.classList.remove("hz-rd", "hz-rd-body");
  }, []);
}

const favouritesKey = (userId: string) => `hungry:favourites:${userId}`;
/** Favourite dishes, saved on this device only. */
function useFavourites(userId: string | undefined) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    if (!userId) return setIds([]);
    try {
      const saved = JSON.parse(localStorage.getItem(favouritesKey(userId)) ?? "[]") as unknown;
      setIds(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string").slice(0, 200) : []);
    } catch { setIds([]); }
  }, [userId]);
  const toggle = useCallback((item: MenuItem) => {
    setIds((current) => {
      const next = current.includes(item.id) ? current.filter((id) => id !== item.id) : [item.id, ...current].slice(0, 200);
      if (userId) { try { localStorage.setItem(favouritesKey(userId), JSON.stringify(next)); } catch { /* Optional. */ } }
      return next;
    });
  }, [userId]);
  return { favourites: ids, toggleFavourite: toggle };
}

function FavouriteButton({ item, active, onToggle, className }: { item: MenuItem; active: boolean; onToggle: (item: MenuItem) => void; className?: string }) {
  return (
    <button type="button" aria-pressed={active} aria-label={active ? `Remove ${item.name} from favourites` : `Add ${item.name} to favourites`} title={active ? "Remove from favourites" : "Add to favourites"} onClick={(event) => { event.stopPropagation(); onToggle(item); }} className={cn("rd-heart", className)}>
      <Heart aria-hidden="true" className={cn("h-4 w-4", active && "fill-current")} />
    </button>
  );
}

function CodeEntry({ onJoined, cta = "Continue" }: { onJoined: () => void | Promise<void>; cta?: string }) {
  const join = useServerFn(joinCanteenByCode);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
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
      <label className="rd-code" data-invalid={err ? "true" : undefined}>
        <input
          value={code}
          onChange={(e) => { setErr(""); setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7)); }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-label="University / Canteen code"
          aria-invalid={err ? true : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={7}
          className="rd-code-input"
        />
        <span className="rd-code-boxes" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} data-filled={code[i] ? "true" : undefined} data-active={focused && i === Math.min(code.length, 6) ? "true" : undefined}>{code[i] ?? ""}</span>
          ))}
        </span>
      </label>
      <p className="rd-code-hint">{code.length}/7 characters · letters and numbers</p>
      {err && <p className="rd-form-error" role="alert">{err}</p>}
      <button disabled={busy || code.length !== 7} className="rd-btn w-full">
        {busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Verifying…</> : cta}
      </button>
    </form>
  );
}

function CodeGate({ name, onJoined, onSignOut }: { name: string; onJoined: () => void; onSignOut: () => void }) {
  return (
    <div className="hz-customer-app hz-rd rd-gate relative min-h-screen">
      <div className="rd-gate-shell">
        <header className="rd-gate-bar">
          <BackButton inline />
          <p className="rd-gate-bar-title">Campus Code</p>
          <ThemeToggle className="rd-gate-round" />
        </header>
        <div className="rd-gate-hero"><span className="rd-gate-plate"><img src="/hungryz-logo-h.webp" alt="HUNGRY Z" /></span></div>
        <div className="rd-gate-strip"><span>Welcome, <span data-no-translate>{name.split(" ")[0]}</span></span><strong>7-character code</strong></div>
        <div className="rd-gate-panel">
          <h1 className="rd-gate-title">Enter your campus code</h1>
          <p className="rd-gate-sub">Your university or canteen shares a verified 7-character HUNGRY Z code. It opens that canteen's live menu.</p>
          <CodeEntry onJoined={onJoined} />
          <button type="button" onClick={onSignOut} className="rd-btn-outline mt-4 w-full"><LogOut className="h-4 w-4" /> Log out</button>
        </div>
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
    <div className="rd-switch px-5 pb-4">
      <p className="rd-sheet-title">Switch Canteen</p>
      <div className="rd-switch-hero" aria-hidden="true">
        <span className="rd-switch-disc"><img src="/hungryz-logo-h.webp" alt="" /></span>
      </div>
      <h3 className="rd-switch-title">Where are you eating?</h3>
      <p className="rd-switch-sub">Enter the code shared by your university or canteen.</p>
      <div className="rd-current-canteen mt-4">
        <span className="rd-canteen-pin"><Store className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p data-no-translate className="truncate text-sm font-semibold">{current.name}</p>
          <p className="truncate text-xs text-muted-foreground"><span data-no-translate>{current.university_name}</span></p>
        </div>
        <span className="rd-current-chip"><Check className="h-3.5 w-3.5" aria-hidden="true" /> Current</span>
      </div>
      <p className="rd-switch-label">Enter another approved code</p>
      <CodeEntry onJoined={onJoined} cta="Switch canteen" />
      {pub.filter((p) => p.id !== current.id).length > 0 && (
        <>
          <p className="rd-switch-label">Public canteens</p>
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
                className="rd-option"
              >
                <span className="rd-canteen-pin"><Store className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <p data-no-translate className="truncate text-sm font-semibold">{p.name}</p>
                  <p data-no-translate className="truncate text-xs text-muted-foreground">{p.university_name} · {p.campus_location}</p>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
          </div>
          {err && <p className="rd-form-error mt-3" role="alert">{err}</p>}
        </>
      )}
    </div>
  );
}

function Sheet({ open, onClose, children, variant }: { open: boolean; onClose: () => void; children: React.ReactNode; variant?: "detail" }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div className={cn("rd-sheet fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92vh] max-h-[92dvh] max-w-xl overscroll-contain overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+1.5rem)]", variant === "detail" && "rd-sheet-detail")} initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", damping: 30, stiffness: 300 }}>
            <div className="rd-sheet-handle" aria-hidden="true" />
            <button type="button" onClick={onClose} aria-label="Close" className="rd-sheet-close"><ChevronLeft className="h-5 w-5" /></button>
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="rd-empty mt-6">
      <span className="rd-empty-icon" aria-hidden="true"><UtensilsCrossed className="h-6 w-6" /></span>
      <p>{title}</p>
      <p>{text}</p>
    </div>
  );
}

function FoodPhoto({ item, className }: { item: MenuItem; className?: string }) {
  const src = foodImage(item.image);
  if (!src) return <span className={cn("grid h-full w-full place-items-center text-muted-foreground", className)}><UtensilsCrossed className="h-7 w-7" aria-hidden="true" /></span>;
  return <img data-no-translate src={src} alt={item.name} loading="lazy" decoding="async" className={className} />;
}

function VegMark({ veg }: { veg: boolean }) {
  return <span role="img" aria-label={veg ? "Veg" : "Non-veg"} title={veg ? "Veg" : "Non-veg"} className={cn("rd-veg", !veg && "is-nonveg")} />;
}

/** Stable pastel tone (1-4) per category, so every dish in a category shares one colour. */
function categoryTone(category: string | null | undefined): number {
  let h = 0;
  for (const ch of (category ?? "").trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 4) + 1;
}

export function FoodCard({ item, onOpen, onAdd, favourite = false, onToggleFavourite, tone, wide = false }: { item: MenuItem; onOpen: (i: MenuItem) => void; onAdd: (i: MenuItem) => void; favourite?: boolean; onToggleFavourite?: (i: MenuItem) => void; tone?: number; wide?: boolean }) {
  return (
    <motion.div whileTap={{ scale: 0.985 }} data-tone={tone ?? categoryTone(item.category)} className={cn("rd-food group min-w-0 overflow-hidden", wide && "is-wide")}>
      <div className="rd-food-media">
        {item.tag && <span data-no-translate className="rd-tag">{item.tag}</span>}
        {onToggleFavourite && <FavouriteButton item={item} active={favourite} onToggle={onToggleFavourite} />}
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => onOpen(item)} className="rd-food-img">
          <FoodPhoto item={item} />
        </button>
      </div>
      <div className="rd-food-body min-w-0">
        <button type="button" onClick={() => onOpen(item)} className="rd-food-head min-w-0 text-left">
          <span className="rd-food-title-row"><span data-no-translate className="rd-food-name min-w-0 break-words">{item.name}</span><VegMark veg={item.veg} /></span>
          <span className="rd-food-pills"><span>{item.prep_minutes} min</span><span>{item.veg ? "Veg" : "Non-veg"}</span></span>
        </button>
        {item.stock != null && item.stock > 0 && item.stock <= 5 && <p className="rd-stock max-w-full break-words">{`Only ${item.stock} left`}</p>}
        <div className="rd-food-bottom min-w-0">
          <span className="rd-price">₹{item.price}</span>
          {item.stock === 0 ? (
            <span className="rd-soldout shrink-0">Sold out</span>
          ) : (
            <button type="button" onClick={() => onAdd(item)} aria-label={`Add ${item.name}`} className="rd-add grid h-9 w-9 shrink-0 place-items-center"><Plus className="h-4 w-4" /></button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

const FAVOURITES = "Favourites";

function categoryThumb(menu: MenuItem[], category: string) {
  return menu.find((m) => m.category === category && foodImage(m.image));
}

export function HomeTab({ menu, canteen, template, onOpen, onAdd, selectedCategory, onCategoryChange, favourites = [], onToggleFavourite }: { menu: MenuItem[]; canteen: Canteen; template: CanteenTemplate | null; onOpen: (i: MenuItem) => void; onAdd: (i: MenuItem) => void; goMenu: (category?: string) => void; selectedCategory?: string; favourites?: string[]; onToggleFavourite?: (i: MenuItem) => void; onCategoryChange?: (category: string) => void }) {
  const [q, setQ] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [localCategory, setLocalCategory] = useState("All");
  const hasFavourites = menu.some((m) => favourites.includes(m.id));
  const cats = useMemo(() => ["All", ...(hasFavourites ? [FAVOURITES] : []), ...Array.from(new Set(menu.map((m) => m.category)))], [menu, hasFavourites]);
  // One pastel per category, assigned in menu order so adjacent categories never share a colour.
  const toneFor = useMemo(() => {
    const order = Array.from(new Set(menu.map((m) => m.category)));
    return (category: string) => { const i = order.indexOf(category); return i < 0 ? categoryTone(category) : (i % 4) + 1; };
  }, [menu]);
  const requested = selectedCategory ?? localCategory;
  const cat = cats.includes(requested) ? requested : "All";
  const setCat = (c: string) => { setLocalCategory(c); onCategoryChange?.(c); };
  const query = q.trim().toLowerCase();
  const list = useMemo(() => menu.filter((m) => (cat === "All" || (cat === FAVOURITES ? favourites.includes(m.id) : m.category === cat)) && (!vegOnly || m.veg) && (!query || m.name.toLowerCase().includes(query) || m.category.toLowerCase().includes(query))), [menu, cat, vegOnly, query, favourites]);
  const [showAll, setShowAll] = useState(false);
  // Popular Now: tagged dishes first, as a horizontal rail; the rest of the menu follows as Recommended.
  const popular = useMemo(() => [...list.filter((m) => m.tag), ...list.filter((m) => !m.tag)].slice(0, Math.min(6, Math.ceil(list.length / 2))), [list]);
  const recommended = useMemo(() => list.filter((m) => !popular.includes(m)), [list, popular]);
  const templateBanner = template ? <section aria-label={canteen.name}><div className="rd-section-head"><h2 data-no-translate>{canteen.name}</h2></div><div className="hz-customer-template-banner"><CanteenTemplateBanner layout="dashboard" imageUrl={template.banner_image_url} heading={template.heading} description={template.description} canteenName={canteen.name} universityName={canteen.university_name} cropX={template.banner_crop_x} cropY={template.banner_crop_y} cropZoom={template.banner_crop_zoom} onOrder={() => setCat("All")} /></div></section> : null;

  if (!menu.length) return <div className="rd-stack">{templateBanner}<Empty title="Your canteen is getting ready" text={`${canteen.name} hasn't published its menu yet. It will appear here live as soon as it does.`} /></div>;

  return (
    <div className="rd-stack min-w-0">
      <div className="rd-search-row">
        <label className="rd-search">
          <Search aria-hidden="true" />
          <input type="search" aria-label="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} maxLength={50} placeholder="Search dishes…" />
        </label>
        <button type="button" className="rd-filter" aria-pressed={vegOnly} aria-label="Veg only" title="Veg only" onClick={() => setVegOnly((v) => !v)}>
          {vegOnly ? <Leaf className="h-5 w-5" /> : <SlidersHorizontal className="h-5 w-5" />}
        </button>
      </div>


      <section aria-label="Categories">
        <div className="rd-section-head"><h2>Categories</h2>{cat !== "All" && <button type="button" onClick={() => setCat("All")}>See All</button>}</div>
        <div className="rd-cats">
          {cats.map((c) => {
            const special = c === "All" || c === FAVOURITES;
            const thumb = special ? undefined : categoryThumb(menu, c);
            return (
              <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className="rd-cat">
                <span className="rd-cat-bubble" aria-hidden="true">
                  {c === "All" ? <UtensilsCrossed className="h-6 w-6" /> : c === FAVOURITES ? <Heart className="h-6 w-6 fill-current" /> : thumb ? <img src={foodImage(thumb.image)} alt="" loading="lazy" /> : <UtensilsCrossed className="h-6 w-6" />}
                </span>
                <span data-no-translate={special ? undefined : true} className="rd-cat-label">{c}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="Popular Now">
        <div className="rd-section-head">
          <h2 data-no-translate={cat === "All" || cat === FAVOURITES ? undefined : true}>{cat === "All" ? "Popular Now" : cat}</h2>
          {list.length > 2 && <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>{showAll ? "Show less" : "See All"}</button>}
        </div>
        {list.length ? (
          <div className={showAll ? "rd-grid" : "rd-rail"}>{(showAll ? list : popular).map((m) => <FoodCard key={m.id} item={m} tone={toneFor(m.category)} onOpen={onOpen} onAdd={onAdd} favourite={favourites.includes(m.id)} onToggleFavourite={onToggleFavourite} />)}</div>
        ) : <Empty title="No dishes found" text="Try another search or choose a different category." />}
      </section>
      {!showAll && recommended.length > 0 && (
        <section aria-label="Recommended">
          <div className="rd-section-head"><h2>Recommended</h2><button type="button" onClick={() => setShowAll(true)}>See All</button></div>
          <div className="rd-wide-list">{recommended.map((m) => <FoodCard key={m.id} item={m} wide tone={toneFor(m.category)} onOpen={onOpen} onAdd={onAdd} favourite={favourites.includes(m.id)} onToggleFavourite={onToggleFavourite} />)}</div>
        </section>
      )}
    </div>
  );
}

function ItemDetail({ item, qty, onAdd, favourite = false, onToggleFavourite }: { item: MenuItem; qty: number; onAdd: (d: number) => void; favourite?: boolean; onToggleFavourite?: (i: MenuItem) => void }) {
  const [expanded, setExpanded] = useState(false);
  const description = item.description ?? "";
  const longDescription = description.length > 120;
  const shownDescription = longDescription && !expanded ? `${description.slice(0, 115).trimEnd()}…` : description;
  return (
    <div className="rd-detail">
      <p className="rd-sheet-title">Details</p>
      {onToggleFavourite && <FavouriteButton item={item} active={favourite} onToggle={onToggleFavourite} className="rd-heart-detail" />}
      <div className="rd-detail-hero">
        <span className="rd-detail-curve" aria-hidden="true" />
        <div className="rd-detail-img"><FoodPhoto item={item} /></div>
        <span className="rd-detail-dots" aria-hidden="true"><i /><i className="is-on" /><i /></span>
      </div>
      <div className="rd-detail-panel">
        <div className="rd-detail-head">
          <h3 data-no-translate className="rd-detail-title break-words">{item.name}</h3>
          <span className="rd-detail-price">₹{item.price * Math.max(qty, 1)}</span>
        </div>
        {qty > 1 && <p className="rd-detail-unit">₹{item.price} each</p>}
        <div className="rd-detail-meta">
          {item.tag && <span data-no-translate className="is-tag">{item.tag}</span>}
          <span data-no-translate>{item.category}</span>
          <span>{item.prep_minutes} min</span>
          <span className="is-veg"><VegMark veg={item.veg} />{item.veg ? "Veg" : "Non-veg"}</span>
        </div>
        <div className="rd-detail-facts">
          <span className="is-a"><small>Prep time</small><strong>{item.prep_minutes} min</strong></span>
          <span className="is-b"><small>Type</small><strong>{item.veg ? "Veg" : "Non-veg"}</strong></span>
          <span className="is-c"><small>Category</small><strong data-no-translate>{item.category}</strong></span>
          <span className="is-d"><small>Pickup</small><strong data-no-translate>{item.counter || "Counter"}</strong></span>
        </div>
        {description && (
          <>
            <p className="rd-detail-h">Description</p>
            <p className="rd-detail-desc">
              <span data-no-translate>{shownDescription}</span>
              {longDescription && <button type="button" className="rd-detail-more" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "Read less" : "Read more"}</button>}
            </p>
          </>
        )}
        {item.stock != null && item.stock > 0 && item.stock <= 5 && <p className="rd-stock mt-3">{`Only ${item.stock} left`}</p>}
        <div className="rd-detail-bar">
          {item.stock === 0 ? (
            <span className="rd-soldout w-full py-3 text-center text-xs">Sold out</span>
          ) : (
            <>
              <Stepper qty={qty} onAdd={onAdd} />
              <button type="button" onClick={() => onAdd(1)} className="rd-btn rd-detail-add">Add to Cart</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Stepper({ qty, onAdd }: { qty: number; onAdd: (d: number) => void }) {
  return (
    <div className="rd-stepper">
      <button type="button" aria-label="Remove one" onClick={() => onAdd(-1)} disabled={qty === 0} className="disabled:opacity-40"><Minus className="h-4 w-4" /></button>
      <span aria-live="polite">{String(qty).padStart(2, "0")}</span>
      <button type="button" aria-label="Add one" onClick={() => onAdd(1)}><Plus className="h-4 w-4" /></button>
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
              // A verified payment is always reported as a success; email delivery never blocks or clouds it.
              if (out.state === "paid") resolve({ ok: true, message: "Payment successful. Order received — your countdown has started." });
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
                if (out.state === "paid") return { ok: true, message: "Payment was confirmed by Razorpay. Order received — your countdown has started." };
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

function Checkout({ cart, subtotal, ordering, closedMessage, canteenName, onAdd, onPlaced, onPaymentStarting }: { cart: CartLine[]; subtotal: number; ordering: boolean; canteenName?: string; closedMessage: string; onAdd: (i: MenuItem, d: number) => void; onPlaced: (id: string, message?: string) => void; onPaymentStarting: (id: string) => void }) {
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
      const emailNotice = !r.payment && r.emailSent === false ? " The email update could not be delivered yet; contact hungryofficialx@gmail.com if you need help." : "";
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
    <div className="px-5 pb-2">
      <p className="rd-sheet-title">Your cart</p>
      {canteenName && <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><Store className="h-3.5 w-3.5 text-[var(--hz-rd-green-text)]" aria-hidden="true" />Ordering from <span data-no-translate className="font-semibold text-foreground">{canteenName}</span></p>}
      <div className="mt-5 space-y-3">
        {cart.map((l) => (
          <div key={l.item.id} className="rd-card rd-cart-line flex items-center gap-3 p-3">
            <span className="rd-cart-thumb block h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[var(--ink-soft)]"><FoodPhoto item={l.item} className="h-full w-full object-cover" /></span>
            <div className="min-w-0 flex-1">
              <p data-no-translate className="truncate text-sm font-medium">{l.item.name}</p>
              <p className="rd-price mt-0.5">₹{l.item.price}</p>
            </div>
            <Stepper qty={l.qty} onAdd={(d) => onAdd(l.item, d)} />
          </div>
        ))}
      </div>

      <h4 className="rd-label mt-7">Order type</h4>
      <div className="rd-segment mt-3">
        {(["dine_in", "parcel"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setOrderType(t)} aria-pressed={orderType === t}>
            {ORDER_TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Choose UPI / online payment now or pay at the counter.</p>

      <h4 className="rd-label mt-7 flex items-center gap-2">
        Payment {cfg?.testMode && method === "razorpay" && <span className="rd-pill">TEST MODE</span>}
      </h4>
      <div className="mt-3 space-y-2">
        {methods.map((m) => (
          <button key={m} type="button" onClick={() => setMethod(m)} aria-pressed={method === m} className="rd-option">
            <span className="rd-radio">{method === m && <Check className="h-3 w-3" />}</span>
            <span className="flex-1">{PAYMENT_METHOD_LABELS[m]}</span>
          </button>
        ))}
        {cfg && !cfg.onlineEnabled && <p className="text-xs text-muted-foreground">Online payment isn't available at the moment.</p>}
      </div>

      <h4 className="rd-label mt-7">Coupon</h4>
      {applied ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border-[1.5px] border-dashed border-primary bg-secondary p-4">
          <div className="min-w-0">
            <p className="font-mono text-sm font-bold tracking-widest">{applied.code}</p>
            <p className="truncate text-xs text-muted-foreground">{applied.description || "Coupon applied"} · −₹{applied.discount}</p>
          </div>
          <button type="button" onClick={() => setApplied(null)} className="text-xs font-semibold text-muted-foreground hover:text-foreground">Remove</button>
        </div>
      ) : (
        <div className="rd-coupon mt-3 flex gap-2">
          <input value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 20))} placeholder="Enter code" aria-label="Coupon code" className="rd-input min-w-0 flex-1 font-mono uppercase tracking-widest" />
          <button type="button" disabled={checking || !couponInput} onClick={applyCoupon} className="rd-btn-outline shrink-0 disabled:opacity-50">{checking ? "Checking…" : "Apply"}</button>
        </div>
      )}
      {couponMsg && <p className="mt-2 text-xs text-destructive">{couponMsg}</p>}

      <div className="rd-soft mt-6 space-y-2.5 p-4">
        <Row k="Subtotal" v={`₹${subtotal}`} />
        {discount > 0 && <Row k="Coupon discount" v={`−₹${discount}`} />}
        <Row k="Platform fee" v="₹0" />
        <Row k="Total" v={`₹${total}`} bold />
      </div>
      {err && <p className="mt-3 text-center text-xs text-destructive">{err}</p>}
      {!ordering && <p role="status" className="rd-warn mt-4 text-center">Orders are paused. {closedMessage}</p>}
      <button disabled={busy || !ordering || !cfg} onClick={submit} className="rd-btn mt-5 w-full">
        {!ordering ? "Canteen not accepting orders" : busy ? (method === "razorpay" ? "Opening payment…" : "Placing order…") : method === "razorpay" ? `Pay ₹${total}` : `Place order · ₹${total}`}
      </button>
    </div>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return <div className={cn("rd-row", bold && "is-total")}><span>{k}</span><span>{v}</span></div>;
}

function displayedCustomerOrderStatus(order: Order) {
  if (order.status === "cancelled") return "cancelled";
  // Only the canteen's Mark Collected completes an order. Older printed-bill orders that the
  // customer already confirmed stay completed.
  if (order.completion_workflow === "printed" && order.food_received_confirmed_at) return "collected";
  return order.status;
}

function OrdersTab({ orders, menu, onOpen }: { orders: Order[]; menu: MenuItem[]; onOpen: (o: Order) => void }) {
  const heading = <div className="mb-4"><h1 className="rd-page-title">Orders</h1><p className="rd-page-sub">Your orders, countdowns and pickup codes will show up here.</p></div>;
  if (!orders.length) return <div>{heading}<Empty title="No orders yet" text="Your orders, countdowns and pickup codes will show up here." /></div>;
  const card = (o: Order) => {
    const status = displayedCustomerOrderStatus(o);
    const first = o.lines[0];
    const photo = first ? menuItemForLine(menu, first.name) : null;
    const itemCount = o.lines.reduce((sum, l) => sum + l.qty, 0);
    return (
      <button key={o.id} type="button" onClick={() => onOpen(o)} data-status={status} className="rd-order-card w-full min-w-0 text-left">
        <span className="rd-order-thumb">{photo ? <FoodPhoto item={photo} className="h-full w-full object-cover" /> : <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />}</span>
        <span className="rd-order-main">
          <span className="rd-order-top">
            <span data-no-translate className="rd-order-id">{o.order_number}</span>
            <span className="rd-order-price">₹{o.total}</span>
          </span>
          <span data-no-translate className="rd-order-lines line-clamp-2">{o.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</span>
          <span className="rd-order-meta">{itemCount} {itemCount === 1 ? "item" : "items"} · {orderPaymentStatusLabel(o.payment_status)}</span>
          <span className="rd-order-foot">
            <span className="rd-status" data-status={status}>{ORDER_LABELS[status] ?? status}</span>
            {status !== "collected" && status !== "cancelled" && <OrderTimePill order={o} />}
            <span className="rd-order-go" aria-hidden="true"><ChevronRight className="h-4 w-4" /></span>
          </span>
        </span>
      </button>
    );
  };
  const active = orders.filter((o) => { const st = displayedCustomerOrderStatus(o); return st !== "collected" && st !== "cancelled"; });
  const past = orders.filter((o) => !active.includes(o));
  return (
    <div className="rd-orders min-w-0">
      {heading}
      {active.length > 0 && (
        <section aria-label="In progress" className="rd-orders-group">
          <h2 className="rd-orders-h">In progress <span>{active.length}</span></h2>
          <div className="grid gap-3 lg:grid-cols-2">{active.map(card)}</div>
        </section>
      )}
      {past.length > 0 && (
        <section aria-label="Past orders" className="rd-orders-group">
          <h2 className="rd-orders-h">Past orders <span>{past.length}</span></h2>
          <div className="grid gap-3 lg:grid-cols-2">{past.map(card)}</div>
        </section>
      )}
    </div>
  );
}

function customerCountdownEnd(order: Order) {
  // Server timestamps only: the countdown start is set by the database when the order is paid/placed.
  const end = orderCountdownEnd(order);
  if (end !== null) return end;
  const start = Date.parse(order.paid_at ?? order.created_at);
  return (Number.isFinite(start) ? start : Date.now()) + (Math.max(1, Number(order.prep_minutes) || 0) + Math.max(0, Number(order.prep_delay_minutes) || 0)) * 60_000;
}

function OrderTimePill({ order }: { order: Order }) {
  const counting = (order.status === "placed" || order.status === "preparing") && displayedCustomerOrderStatus(order) !== "collected";
  const now = useNowTicker(counting);
  if (order.status === "ready") return <span className="rd-pill shrink-0"><Clock className="h-3 w-3" />Collect now</span>;
  if (!counting) return <span className="rd-pill shrink-0"><Clock className="h-3 w-3" />{order.prep_minutes} min</span>;
  const remaining = customerCountdownEnd(order) - now;
  return <span className="rd-pill shrink-0 tabular-nums" role="timer"><Clock className="h-3 w-3" />{remaining > 0 ? formatCountdown(remaining) : "Collect now"}</span>;
}

function FoodReceivedConfirmationDialog({ order, busy, error, onConfirm }: { order: Order | null; busy: boolean; error: string; onConfirm: () => void }) {
  const [notReceived, setNotReceived] = useState(false);
  useEffect(() => setNotReceived(false), [order?.id]);
  if (!order) return null;

  return (
    <div className="fixed inset-0 z-[105] grid place-items-center overflow-y-auto bg-black/45 p-4 backdrop-blur-[2px]">
      <section role="dialog" aria-modal="true" aria-labelledby="food-received-title" className="rd-dialog relative my-auto w-full max-w-md p-6 text-center sm:p-8">
        <span className="rd-success-badge" aria-hidden="true"><PackageCheck className="h-9 w-9" /></span>
        <h2 id="food-received-title" className="mt-5 text-xl font-semibold leading-tight">Did you receive your food?</h2>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">Please confirm whether you have collected your food. If you haven't received it, please visit the canteen counter and share your order ID and pickup code with the canteen staff.</p>
        {notReceived && <p role="status" className="rd-notice mt-4 text-left">Please visit {order.counter || "the canteen counter"} and share Order ID <strong className="font-mono">{order.order_number}</strong> and pickup code <strong className="font-mono">{order.pickup_code}</strong> with the staff. You can confirm receipt here later.</p>}
        {error && <p role="alert" className="mt-4 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-300">{error}</p>}
        <div className="mt-6 grid gap-3">
          <button type="button" disabled={busy} onClick={onConfirm} className="rd-btn w-full disabled:opacity-60">{busy ? "Saving…" : "Yes, received"}</button>
          <button type="button" onClick={() => setNotReceived(true)} className="rd-btn-outline w-full">Not received</button>
        </div>
      </section>
    </div>
  );
}

function QrOrderPage({ orderId, order, message }: { orderId: string; order: Order | null; message: string }) {
  const navigate = useNavigate();
  useRedesignBodyScope();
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
    <div className="hz-customer-app hz-rd min-h-screen px-3 pb-8 pt-3 sm:px-5 sm:pt-5">
      <div className="mx-auto w-full max-w-xl">
        <header className="mb-4 flex items-center gap-3 px-1 py-2">
          <button type="button" onClick={() => navigate({ to: "/app", replace: true })} className="rd-btn-outline min-h-10 px-4 text-xs"><ChevronLeft className="h-4 w-4" />Back to HUNGRY Z</button>
          <img src="/hungryz-logo-h.webp" alt="HUNGRY Z" className="ml-auto h-9 w-9 rounded-full object-contain" />
        </header>
        <div className="rd-card overflow-hidden">
          {currentOrder ? (
            <OrderDetail order={currentOrder} canteenName={currentOrder.canteen_name ?? "Canteen"} refund={refund} refundStatusReady={refundStatusReady} notice={notice} onNotice={setNotice} onOrderUpdated={setCurrentOrder} onHome={() => navigate({ to: "/app", replace: true })} />
          ) : (
            <p className="p-8 text-center text-sm text-muted-foreground" role="status">{message || "Loading secure order details…"}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function useNowTicker(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  return `${String(minutes).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function menuItemForLine(menu: MenuItem[], name: string) {
  const key = name.trim().toLowerCase();
  return menu.find((item) => item.name.trim().toLowerCase() === key) ?? null;
}

function OrderCountdown({ order }: { order: Order }) {
  const syncDue = useServerFn(syncDueOrders);
  const counting = order.status === "placed" || order.status === "preparing";
  const end = customerCountdownEnd(order);
  const now = useNowTicker(counting);
  const totalMs = (Math.max(1, Number(order.prep_minutes) || 1) + Math.max(0, Number(order.prep_delay_minutes) || 0)) * 60_000;
  const remaining = end - now;
  const timeUp = order.status === "ready" || (counting && remaining <= 0);
  const progress = timeUp ? 1 : Math.min(1, Math.max(0, 1 - remaining / totalMs));
  const delayed = Math.max(0, Number(order.prep_delay_minutes) || 0);
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const readyTime = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(end));
  const counter = order.counter || "the counter";

  // The moment the countdown ends, ask the server to switch the order to "time to collect" (which
  // sends the pickup notification). A database job does the same every minute if the app is closed.
  const asked = useRef(false);
  useEffect(() => {
    if (!counting || !timeUp || asked.current) return;
    asked.current = true;
    void syncDue().catch(() => null);
  }, [counting, timeUp, syncDue]);

  return (
    <section className="rd-countdown" aria-label="Preparation countdown" data-state={timeUp ? "ready" : "preparing"}>
      <div className="rd-countdown-ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r={radius} className="rd-countdown-track" />
          <circle cx="100" cy="100" r={radius} className={cn("rd-countdown-bar", timeUp && "is-ready")} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} />
        </svg>
        <div className="rd-countdown-center" role="timer" aria-live="off">
          {timeUp ? (
            <><span className="rd-countdown-done" aria-hidden="true"><Check className="h-8 w-8" strokeWidth={3} /></span><span className="rd-countdown-label">Ready</span></>
          ) : (
            <><span className="rd-countdown-time">{formatCountdown(remaining)}</span><span className="rd-countdown-label">Time left</span></>
          )}
        </div>
      </div>
      {timeUp ? (
        <>
          <p className="rd-countdown-headline" role="status">Time to Collect Your Order</p>
          <p className="rd-countdown-note">Please collect it from <strong data-no-translate>{counter}</strong> and show your pickup code.</p>
        </>
      ) : (
        <>
          <p className="rd-countdown-status"><span className="rd-status is-busy">Preparing your food</span></p>
          <p className="rd-countdown-note">Ready by about <strong>{readyTime}</strong> IST. We’ll notify you when it’s time to collect.</p>
          {delayed > 0 && <p className="rd-countdown-delay" role="status">The canteen added {delayed} min — your food needs a little more time.</p>}
        </>
      )}
    </section>
  );
}

function OrderItemsList({ order, menu }: { order: Order; menu: MenuItem[] }) {
  return (
    <div className="rd-order-items">
      {order.lines.map((line, index) => {
        const item = menuItemForLine(menu, line.name);
        return (
          <div key={index} className="rd-order-item">
            <span className="rd-order-item-img">
              {item ? <FoodPhoto item={item} className="h-full w-full object-cover" /> : <UtensilsCrossed className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1" data-no-translate>
              <span className="block break-words text-sm font-medium text-foreground">{line.name}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{line.qty} &times; &#8377;{line.price}</span>
            </span>
            <span className="shrink-0 text-sm font-semibold text-foreground">&#8377;{line.qty * line.price}</span>
          </div>
        );
      })}
      <div className="space-y-1.5 border-t border-border pt-3 text-sm">
        <div className="flex justify-between gap-3 text-muted-foreground"><span>Subtotal</span><span className="shrink-0">&#8377;{order.subtotal}</span></div>
        {order.discount > 0 && <div className="flex justify-between gap-3 text-muted-foreground"><span className="min-w-0 break-words">Coupon {order.coupon_code}</span><span className="shrink-0">-&#8377;{order.discount}</span></div>}
        <div className="flex justify-between gap-3 pt-1 text-base font-semibold text-foreground"><span>Total</span><span className="rd-price shrink-0 text-base">&#8377;{order.total}</span></div>
      </div>
    </div>
  );
}

function createSupportSubmissionId() {
  if (typeof window.crypto?.randomUUID === "function") return window.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const ratingStorageKey = (orderId: string) => `hungry:order-rated:${orderId}`;

function OrderExperienceRating({ order, onFeedback }: { order: Order; onFeedback: () => void }) {
  const send = useServerFn(submitSupportRequest);
  const submissionId = useRef<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(() => {
    try { return localStorage.getItem(ratingStorageKey(order.id)) === "1"; } catch { return false; }
  });

  async function submit() {
    if (!rating || sending) return;
    setSending(true);
    setError("");
    submissionId.current ??= createSupportSubmissionId();
    try {
      await send({ data: { submissionId: submissionId.current, category: "Rate Us", rating, orderId: order.order_number, description: comment.trim().length >= 3 ? comment.trim() : `${rating}-star food experience rating for order ${order.order_number}.` } });
      setSent(true);
      try { localStorage.setItem(ratingStorageKey(order.id), "1"); } catch { /* Optional. */ }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your rating. Please try again.");
    } finally {
      setSending(false);
    }
  }

  if (sent) return <div className="rd-notice text-center text-sm" role="status"><p className="font-semibold">Thanks for rating your meal!</p><p className="mt-1 text-xs text-muted-foreground">Your feedback helps the canteen serve you better.</p></div>;

  return (
    <section className="rd-card p-4 text-center sm:p-5" aria-labelledby="food-experience-title">
      <h3 id="food-experience-title" className="text-base font-semibold">How was your food experience?</h3>
      <div className="mt-3 flex justify-center gap-1.5" role="radiogroup" aria-label="Rate your food">
        {[1, 2, 3, 4, 5].map((value) => (
          <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} star${value > 1 ? "s" : ""}`} onClick={() => setRating(value)} className="rd-star-btn">
            <Star className={cn("h-8 w-8 transition", value <= rating ? "fill-[var(--hz-rd-star)] text-[var(--hz-rd-star)]" : "text-muted-foreground/50")} />
          </button>
        ))}
      </div>
      {rating > 0 && (
        <div className="mt-4 space-y-3 text-left">
          <textarea value={comment} onChange={(e) => setComment(e.target.value.slice(0, 500))} rows={2} placeholder="Tell us more (optional)" aria-label="Rating comment" className="rd-input min-h-[4.5rem] w-full resize-none py-3" />
          {error && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{error}</p>}
          <button type="button" disabled={sending} onClick={() => void submit()} className="rd-btn w-full disabled:opacity-60">{sending ? "Sending…" : "Submit rating"}</button>
        </div>
      )}
      <button type="button" onClick={onFeedback} className="mt-3 text-xs font-medium text-primary-bright underline">Share detailed feedback</button>
    </section>
  );
}

function OrderDetail({ order, canteenName, menu = [], refund, refundStatusReady, notice, onNotice, onOrderUpdated, onHome }: { order: Order; canteenName: string; menu?: MenuItem[]; refund: Refund | null; refundStatusReady: boolean; notice: string; onNotice: (m: string) => void; onOrderUpdated?: (order: Order) => void; onHome?: () => void }) {
  const resume = useServerFn(resumePayment);
  const reloadOrder = useServerFn(getOwnOrderDetails);
  const cancel = useServerFn(cancelPendingOrder);
  const askRefund = useServerFn(requestRefund);
  const pay = useRazorpayPay();
  const [busy, setBusy] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [support, setSupport] = useState<null | { mode: "student-report"; category: "Order issue" | "Feedback" }>(null);
  const trackingStatus = displayedCustomerOrderStatus(order);
  const awaiting = order.status === "pending_payment";
  const cancelled = order.status === "cancelled";
  const collected = trackingStatus === "collected";
  const paidOnline = order.payment_method === "razorpay" && order.payment_status === "paid";
  const itemCount = order.lines.reduce((sum, line) => sum + line.qty, 0);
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

  const summary = (
    <dl className="rd-order-summary">
      <div><dt>{paidOnline ? "Amount paid" : "Amount"}</dt><dd className="rd-price">&#8377;{order.total}</dd></div>
      <div><dt>Items</dt><dd>{itemCount} {itemCount === 1 ? "item" : "items"}</dd></div>
      <div><dt>Order ID</dt><dd className="font-mono" data-no-translate>{order.order_number}</dd></div>
      <div><dt>Canteen</dt><dd data-no-translate>{canteenName}</dd></div>
    </dl>
  );

  const actions = (
    <div className="grid gap-2.5">
      <button type="button" onClick={() => void downloadBill()} className="rd-btn-outline w-full"><Download className="h-4 w-4" />View Invoice</button>
      {!collected && <button type="button" onClick={() => setSupport({ mode: "student-report", category: "Order issue" })} className="rd-btn-outline w-full"><MessageSquareWarning className="h-4 w-4" />Something Wrong?</button>}
      {onHome && <button type="button" onClick={onHome} className="rd-btn w-full"><Home className="h-4 w-4" />Back to Home</button>}
    </div>
  );

  const refundPanel = (
    <>
      {refund && !cancelled && (
        <div className="rd-notice text-sm">
          <p className="font-semibold text-primary-bright">{REFUND_STATUS_LABELS[refund.status] ?? refund.status} · ₹{refund.amount}</p>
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
          <div className="space-y-3">
            <textarea value={reason} onChange={(e) => setReason(e.target.value.slice(0, 500))} rows={3} placeholder="Why do you need a refund?" aria-label="Refund reason" className="w-full rounded-2xl border border-input bg-card px-4 py-3 text-sm outline-none focus:border-primary" />
            <div className="flex gap-2">
              <button disabled={busy || reason.trim().length < 3} onClick={() => run(async () => { const result = await askRefund({ data: { orderId: order.id, reason } }); setRefundOpen(false); return result.emailSent ? "Refund requested. Confirmation email sent." : "Refund request saved, but the confirmation email could not be delivered. Please check your email settings or contact support."; })} className="rd-btn min-h-10 px-5 text-xs">Send request</button>
              <button onClick={() => setRefundOpen(false)} className="rd-btn-outline min-h-10 px-5 text-xs">Back</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setRefundOpen(true)} className="w-full py-1 text-center text-xs font-medium text-muted-foreground underline">Request a refund</button>
        )
      )}
    </>
  );

  const supportDialog = support && <FeedbackDialog design="user" mode={support.mode} initialCategory={support.category} initialOrderId={order.order_number} onClose={() => setSupport(null)} />;
  const noticeBox = notice && !cancelled && <p className="rd-notice" role="status">{notice}</p>;

  if (!awaiting && !cancelled) {
    return (
      <div className="space-y-5 px-5 pb-2 pt-6">
        <div className="text-center">
          <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }} className={cn("rd-success-badge", collected && "is-meal")} aria-hidden="true">
            {collected ? <UtensilsCrossed className="h-9 w-9" /> : (
              <svg viewBox="0 0 52 52" className="h-10 w-10"><motion.path d="M14 27 l8 8 l16 -18" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.25, duration: 0.45, ease: "easeOut" }} /></svg>
            )}
          </motion.span>
          <h2 className="mt-4 text-2xl font-semibold tracking-tight">{collected ? "Order Completed!" : "Order Received!"}</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">
            {collected ? "Your order has been collected. Thank you for using HUNGRY Z." : paidOnline ? "Payment successful. Your food is being prepared — the countdown has started." : order.payment_method === "razorpay" ? "Your order is placed. We’re confirming your payment with Razorpay." : "Your order is placed. Please pay at the counter when you collect your food."}
          </p>
        </div>
        {noticeBox}
        {summary}
        {!collected && <OrderCountdown order={order} />}
        {collected && <OrderExperienceRating order={order} onFeedback={() => setSupport({ mode: "student-report", category: "Feedback" })} />}
        {!collected && (
          <div className="rd-pickup-card">
            <p className="rd-pickup-label">Pickup code</p>
            <p className="rd-pickup-code">{order.pickup_code}</p>
            <p className="rd-pickup-note"><span>Show this code at</span> <span data-no-translate>{order.counter || "the canteen counter"}</span></p>
          </div>
        )}
        <div className="rd-soft p-4">
          <p className="mb-3 text-sm font-semibold text-foreground">Your items</p>
          <OrderItemsList order={order} menu={menu} />
        </div>
        {!collected && (
          <div className="rd-card p-4 text-xs leading-relaxed text-muted-foreground">
            <p className="mb-1.5 text-sm font-semibold text-foreground">Pickup instructions</p>
            <ul className="list-disc space-y-1 pl-4">
              <li>Go to <span data-no-translate>{order.counter || "the canteen counter"}</span> when the countdown ends — we’ll notify you.</li>
              <li>Show your pickup code to the canteen staff.</li>
              {!paidOnline && <li>Pay &#8377;{order.total} at the counter before collecting.</li>}
              <li>{ORDER_TYPE_LABELS[order.order_type as OrderType] ?? "Dine In"} · {orderPaymentMethodLabel(order.payment_method)} · {orderPaymentStatusLabel(order.payment_status)} · {placedAt} IST</li>
            </ul>
          </div>
        )}
        {refundPanel}
        {actions}
        {supportDialog}
      </div>
    );
  }

  return (
    <div className="space-y-5 px-5 pb-2 pt-1">
      <p className="rd-sheet-title">Order Details</p>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">Order ID</p>
        <p className="mt-1 truncate font-mono text-2xl font-semibold sm:text-3xl">{order.order_number}</p>
        <p className="mt-1 flex flex-wrap gap-x-1 text-xs text-muted-foreground"><span data-no-translate>{canteenName}</span><span aria-hidden="true">·</span><span>{placedAt} IST</span><span aria-hidden="true">·</span><span>{orderPaymentStatusLabel(order.payment_status)}</span></p>
      </div>
      {noticeBox}
      {awaiting ? (
        <div className="rd-card border-[1.5px] border-primary p-4">
          <p className="text-sm font-semibold">{order.payment_status === "failed" ? "Your last payment attempt failed." : "This order is waiting for payment."}</p>
          <p className="mt-1 text-xs text-muted-foreground">The kitchen starts once Razorpay confirms your payment. Unpaid orders are cancelled after 30 minutes.</p>
          <p className="mt-2 text-xs text-muted-foreground">If money was deducted but this order is still not confirmed, do not pay again. Email <a href="mailto:hungryofficialx@gmail.com" className="text-primary-bright underline">hungryofficialx@gmail.com</a> with your Order ID and payment reference or UPI transaction ID.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={busy} onClick={() => run(payPendingOrder)} className="rd-btn min-h-10 px-5 text-xs">Pay ₹{order.total} now</button>
            <button disabled={busy} onClick={() => run(async () => { const result = await cancel({ data: { orderId: order.id } }); return result.notificationsSent === false ? "Order cancelled. Nothing was charged, but an email update could not be delivered." : "Order cancelled. Nothing was charged."; })} className="rd-btn-outline min-h-10 px-5 text-xs disabled:opacity-50">Cancel order</button>
          </div>
        </div>
      ) : (
        <div className="rd-warn text-sm">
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
      )}
      <div className="rd-soft p-4">
        <p className="mb-3 text-sm font-semibold text-foreground">Food items</p>
        <OrderItemsList order={order} menu={menu} />
      </div>
      {actions}
      {supportDialog}
    </div>
  );
}


const HUNGRY_SUPPORT_EMAIL = "hungryofficialx@gmail.com";
const HUNGRY_SITE_URL = "https://hungryz.in";
const HUNGRY_APP_VERSION = "1.0.0";
const cancellationRefundPolicy = {
  title: "Cancellation & Refund Policy",
  intro: "How order cancellations and refunds work on HUNGRY Z. This is the cancellations and refunds section of the HUNGRY Z Terms & Conditions.",
  sections: termsConditions.sections.filter((section) => /cancellation|refund/i.test(section.title)),
};
const aboutHungryZ = {
  title: "About HUNGRY Z",
  intro: "HUNGRY Z is a smart campus food ordering platform. No queues. Save time. Save food.",
  sections: [
    { title: "What HUNGRY Z does", paragraphs: ["Students, faculty and guests can view the live menu of a participating campus canteen, place an order, pay online through Razorpay or at the counter, follow the preparation countdown and collect their food with a pickup code or QR — without waiting in a queue.", "Faculty can request and manage canteen-supported campus events, and students can request participation tokens for published events. HUNGRY AI offers an informational food scan."] },
    { title: "Verified canteens", paragraphs: ["Canteens are reviewed and approved before they can accept orders. Each canteen manages its own menu, prices, preparation times, availability and order fulfilment."] },
    { title: "Contact", paragraphs: [`For account, order, payment, refund, event or operational help, email ${HUNGRY_SUPPORT_EMAIL}. Website: hungryz.in.`] },
  ],
};

function openNotificationsPanel() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  const bell = document.querySelector<HTMLButtonElement>("[data-hz-notification-bell] button[aria-expanded]");
  if (bell && bell.getAttribute("aria-expanded") !== "true") bell.click();
}

function YouRow({ Icon, label, hint, onClick, href, danger }: { Icon: typeof User; label: string; hint?: string; onClick?: () => void; href?: string; danger?: boolean }) {
  const body = (
    <>
      <span className={cn("rd-you-icon", danger && "is-danger")}><Icon className="h-[1.1rem] w-[1.1rem]" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className={cn("rd-you-row-label block", danger && "text-[#e5372b]")}>{label}</span>
        {hint && <span className="rd-you-row-hint block break-words">{hint}</span>}
      </span>
      <span className="rd-you-chev" aria-hidden="true"><ChevronRight className="h-4 w-4" /></span>
    </>
  );
  return href
    ? <a href={href} className="rd-you-row">{body}</a>
    : <button type="button" onClick={onClick} className="rd-you-row">{body}</button>;
}

function YouSection({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rd-you-section" aria-label={title}>
      <div className="rd-you-section-head">
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      <div className="rd-card rd-you-list">{children}</div>
    </section>
  );
}

/** One-time setup for a new Google sign-in: role, registration number and consent. */
function CompleteGoogleProfile({ initialName, onDone, onSignOut }: { initialName: string; onDone: () => void; onSignOut: () => void }) {
  const complete = useServerFn(completeGoogleProfile);
  const confirmRegistration = useServerFn(sendRegistrationConfirmation);
  const [role, setRole] = useState<"student" | "faculty" | "guest">("student");
  const [fullName, setFullName] = useState(initialName);
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [legalPage, setLegalPage] = useState<null | "privacy" | "terms">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useRedesignBodyScope();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (fullName.trim().length < 2) return setError("Enter your full name");
    if (role !== "guest" && !registrationNumber.trim()) return setError("Registration number is required for students and faculty");
    if (!accepted) return setError("Please agree to the Privacy Policy and Terms & Conditions.");
    setBusy(true);
    try {
      await complete({ data: { role, fullName: fullName.trim(), registrationNumber: registrationNumber.trim(), acceptedTerms: true } });
      const { data } = await supabase.auth.getSession();
      if (data.session?.user.id) void confirmRegistration({ data: { userId: data.session.user.id } }).catch(() => {});
      onDone();
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "We couldn't save your profile. Please try again.");
    }
  }

  return (
    <div className="hz-customer-app hz-rd grid min-h-screen place-items-center px-5 py-8">
      <form onSubmit={submit} className="rd-card w-full max-w-md space-y-4 p-6" noValidate>
        <div className="text-center">
          <img src="/hungryz-logo-h.webp" alt="HUNGRY Z" className="mx-auto mb-3 h-14 w-14 rounded-full object-contain" />
          <h1 className="text-xl font-semibold">Complete your profile</h1>
          <p className="mt-1 text-sm text-muted-foreground">One quick step before you start ordering.</p>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">I am a</p>
          <div className="grid grid-cols-3 gap-2">
            {(["student", "faculty", "guest"] as const).map((r) => (
              <button key={r} type="button" onClick={() => setRole(r)} aria-pressed={role === r} className={cn("min-h-[2.6rem] rounded-full border text-sm font-medium transition", role === r ? "border-transparent bg-[var(--hz-black)] text-white" : "border-[var(--border)] text-muted-foreground")}>
                {r === "student" ? "Student" : r === "faculty" ? "Faculty" : "Guest"}
              </button>
            ))}
          </div>
        </div>
        <input value={fullName} onChange={(e) => setFullName(e.target.value.slice(0, 100))} placeholder="Full name" aria-label="Full name" autoComplete="name" className="rd-input" />
        {role !== "guest" && <input value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value.slice(0, 40))} placeholder="Registration number" aria-label="Registration number" className="rd-input" />}
        <label className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.currentTarget.checked)} className="mt-1 h-4 w-4 accent-[var(--hz-rd-green)]" />
          <span>
            I agree to the{" "}
            <button type="button" onClick={() => setLegalPage("privacy")} className="text-[var(--hz-rd-green-text)] underline underline-offset-2">Privacy Policy</button>
            {" and "}
            <button type="button" onClick={() => setLegalPage("terms")} className="text-[var(--hz-rd-green-text)] underline underline-offset-2">Terms &amp; Conditions</button>.
          </span>
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" disabled={busy || !accepted} className="rd-btn w-full disabled:opacity-60">{busy ? "Saving…" : "Continue"}</button>
        <button type="button" onClick={onSignOut} className="block w-full text-center text-xs text-muted-foreground underline underline-offset-4">Use a different account</button>
      </form>
      {legalPage && <LegalDialog design="user" legalDocument={legalPage === "privacy" ? privacyPolicy : termsConditions} onClose={() => setLegalPage(null)} />}
    </div>
  );
}

function YouTab({ profile, canteen, onSwitch, onSignOut, onOrders, onEvents, eventCount = 0 }: { profile: Profile; canteen: Canteen; onSwitch: () => void; onSignOut: () => void; onOrders: () => void; onEvents: () => void; eventCount?: number }) {
  const send = useServerFn(submitSupportRequest);
  const [feedback, setFeedback] = useState<null | { mode: "rate" | "student-report"; category?: "Feedback" | "Report an issue" }>(null);
  const [legalPage, setLegalPage] = useState<null | "privacy" | "terms" | "refunds" | "about">(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [deleteStep, setDeleteStep] = useState<"idle" | "confirm" | "sending" | "sent">("idle");
  const removeAccount = useServerFn(deleteOwnAccount);
  const [message, setMessage] = useState("");
  const memberSince = profile.created_at ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(profile.created_at)) : null;
  const roleLabel = profile.role ? profile.role.charAt(0).toUpperCase() + profile.role.slice(1) : "";
  const legalDocument = legalPage === "privacy" ? privacyPolicy : legalPage === "terms" ? termsConditions : legalPage === "refunds" ? cancellationRefundPolicy : legalPage === "about" ? aboutHungryZ : null;
  const correctionMail = `mailto:${HUNGRY_SUPPORT_EMAIL}?subject=${encodeURIComponent("HUNGRY Z profile correction request")}`;

  async function share() {
    const data = { title: "HUNGRY Z", text: "Order campus canteen food on HUNGRY Z — no queues, save time, save food.", url: HUNGRY_SITE_URL };
    try {
      if (typeof navigator.share === "function") { await navigator.share(data); return; }
      await navigator.clipboard.writeText(HUNGRY_SITE_URL);
      setMessage("Link copied: hungryz.in");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setMessage("Share this link with your friends: hungryz.in");
    }
  }

  async function requestDeletion() {
    setDeleteStep("sending");
    setMessage("");
    try {
      await removeAccount({ data: { confirm: "DELETE" } });
      setDeleteStep("sent");
      await supabase.auth.signOut().catch(() => null);
      window.location.replace("/auth");
    } catch (e) {
      setDeleteStep("confirm");
      setMessage(e instanceof Error ? e.message : "Could not delete your account. Please try again.");
    }
  }

  return (
    <div className="rd-you mx-auto max-w-3xl space-y-6">
      <h1 className="rd-page-title">Profile</h1>

      <section className="rd-you-hero" aria-label="Profile">
        <span className="rd-you-avatar" aria-hidden="true">{profile.full_name.trim()[0]?.toUpperCase()}</span>
        <p data-no-translate className="rd-you-name break-words">{profile.full_name}</p>
        <p className="rd-you-email break-all">{profile.email}</p>
        <div className="rd-you-chips">
          {roleLabel && <span className="rd-you-chip is-solid">{roleLabel}</span>}
          {profile.registration_number && <span className="rd-you-chip" data-no-translate>{profile.registration_number}</span>}
        </div>
        {memberSince && <p className="rd-you-since">Member since <strong>{memberSince}</strong></p>}
      </section>

      <div className="rd-you-quick" role="group" aria-label="Shortcuts">
        <button type="button" onClick={onOrders} className="rd-you-tile is-a"><span className="rd-you-tile-icon"><Receipt className="h-5 w-5" aria-hidden="true" /></span><span className="rd-you-tile-label">Orders</span><span className="rd-you-tile-hint">Track &amp; history</span></button>
        <button type="button" onClick={openNotificationsPanel} className="rd-you-tile is-c"><span className="rd-you-tile-icon"><Bell className="h-5 w-5" aria-hidden="true" /></span><span className="rd-you-tile-label">Alerts</span><span className="rd-you-tile-hint">Order updates</span></button>
        <button type="button" onClick={onEvents} className="rd-you-tile is-d"><span className="rd-you-tile-icon"><Ticket className="h-5 w-5" aria-hidden="true" />{eventCount > 0 && <span className="rd-you-tile-badge">{eventCount}</span>}</span><span className="rd-you-tile-label">Events</span><span className="rd-you-tile-hint">{eventCount > 0 ? `${eventCount} published` : "Campus events"}</span></button>
      </div>

      <section className="rd-you-canteen" aria-label="Current canteen">
        <span className="rd-you-canteen-icon" aria-hidden="true"><Store className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="rd-you-canteen-label">Current canteen</p>
          <p data-no-translate className="rd-you-canteen-name break-words">{canteen.name}</p>
          <p className="rd-you-canteen-meta">{canteen.university_name} · {canteen.campus_location}</p>
          <VerifiedCanteenLabel />
        </div>
        <button type="button" onClick={onSwitch} className="rd-you-switch">Switch</button>
      </section>

      {message && <p className="rd-notice" role="status">{message}</p>}

      <YouSection title="Account" subtitle="Your details and campus canteen">
        <YouRow Icon={User} label="Personal Details" hint="Name, email, register number and role" onClick={() => setDetailsOpen((open) => !open)} />
        {detailsOpen && (
          <dl className="rd-you-details">
            <div><dt>Full name</dt><dd data-no-translate>{profile.full_name}</dd></div>
            <div><dt>Email</dt><dd className="break-all">{profile.email}</dd></div>
            <div><dt>Register number</dt><dd data-no-translate>{profile.registration_number || "—"}</dd></div>
            <div><dt>Role</dt><dd>{roleLabel}</dd></div>
            {memberSince && <div><dt>Member since</dt><dd>{memberSince}</dd></div>}
            <p className="col-span-full text-xs text-muted-foreground">Need a correction? <a href={correctionMail} className="font-medium text-primary-bright underline">Email HUNGRY Z Support</a> from your account email.</p>
          </dl>
        )}
        <YouRow Icon={Repeat} label="Switch Canteen" hint="Enter another approved canteen code" onClick={onSwitch} />
        <div className="rd-you-row rd-you-theme">
          <span className="rd-you-icon"><Moon className="h-[1.1rem] w-[1.1rem]" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1"><span className="rd-you-row-label block">Appearance</span><span className="rd-you-row-hint block">Switch between light and dark mode</span></span>
          <ThemeToggle />
        </div>
      </YouSection>

      <YouSection title="Help & Support" subtitle="We’re here to help with orders and payments">
        <YouRow Icon={Mail} label="Email Us" hint={HUNGRY_SUPPORT_EMAIL} href={`mailto:${HUNGRY_SUPPORT_EMAIL}`} />
        <YouRow Icon={MessageSquareWarning} label="Report an Issue" hint="Order, payment or account problems" onClick={() => setFeedback({ mode: "student-report", category: "Report an issue" })} />
      </YouSection>

      <YouSection title="HUNGRY Z" subtitle="Share, rate and learn more">
        <YouRow Icon={Share2} label="Share with Friends" hint="hungryz.in" onClick={() => void share()} />
        <YouRow Icon={Star} label="Rate HUNGRY Z" hint="Share a rating and comments" onClick={() => setFeedback({ mode: "rate" })} />
        <YouRow Icon={MessageSquare} label="Feedback" hint="Tell us what to improve" onClick={() => setFeedback({ mode: "student-report", category: "Feedback" })} />
        <YouRow Icon={Info} label="About HUNGRY Z" hint="Smart campus food ordering" onClick={() => setLegalPage("about")} />
      </YouSection>

      <YouSection title="Legal" subtitle="Policies that apply to your account">
        <YouRow Icon={ShieldCheck} label="Privacy Policy" onClick={() => setLegalPage("privacy")} />
        <YouRow Icon={FileText} label="Terms & Conditions" onClick={() => setLegalPage("terms")} />
        <YouRow Icon={RotateCcw} label="Cancellation & Refund Policy" onClick={() => setLegalPage("refunds")} />
      </YouSection>

      <div className="space-y-3">
        <button type="button" onClick={onSignOut} className="rd-btn w-full"><LogOut className="h-4 w-4" /> Log out</button>
        {deleteStep === "idle" && <button type="button" onClick={() => { setMessage(""); setDeleteStep("confirm"); }} className="w-full py-2 text-center text-sm font-medium text-[#e5372b]"><Trash2 className="mr-1.5 inline h-4 w-4 align-[-3px]" aria-hidden="true" />Delete Account</button>}
        {(deleteStep === "confirm" || deleteStep === "sending") && (
          <div className="hz-rd-portal fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-black/45 p-4 backdrop-blur-[2px]" onClick={(e) => { if (e.target === e.currentTarget && deleteStep !== "sending") setDeleteStep("idle"); }}>
            <section role="alertdialog" aria-modal="true" aria-labelledby="delete-account-title" aria-describedby="delete-account-text" className="rd-dialog rd-delete-dialog relative my-auto w-full max-w-sm p-6 text-center">
              <span className="rd-delete-icon" aria-hidden="true"><Trash2 className="h-7 w-7" /></span>
              <h2 id="delete-account-title" className="mt-4 text-lg font-semibold">Delete your HUNGRY Z account?</h2>
              <p id="delete-account-text" className="mt-2 text-sm leading-relaxed text-muted-foreground">Your login, profile, notifications and saved settings for <span data-no-translate className="font-medium text-foreground">{profile.email}</span> will be permanently deleted right away. This can’t be undone. Past order and payment records stay with the canteen without your name, as described in the Privacy Policy.</p>
              {message && <p className="mt-3 rounded-xl bg-[#fdecea] px-3 py-2 text-left text-sm text-[#b42318]" role="alert">{message}</p>}
              <div className="mt-5 grid gap-2">
                <button type="button" disabled={deleteStep === "sending"} onClick={() => void requestDeletion()} className="rd-btn-danger">{deleteStep === "sending" ? "Deleting…" : "Delete permanently"}</button>
                <button type="button" disabled={deleteStep === "sending"} onClick={() => setDeleteStep("idle")} className="rd-btn-outline w-full">Cancel</button>
              </div>
            </section>
          </div>
        )}
        {deleteStep === "sent" && <p className="rd-notice" role="status">Your account has been deleted. Signing you out…</p>}
      </div>

      <footer className="flex flex-col items-center gap-1.5 pb-2 pt-2 text-center">
        <img src="/hungryz-logo-h.webp" alt="HUNGRY Z" className="h-10 w-10 rounded-full object-contain" />
        <p className="text-sm font-semibold tracking-wide">HUNGRY Z</p>
        <p className="text-[11px] font-bold tracking-[0.18em] text-[var(--hz-orange-text)]">NO QUEUES. SAVE TIME. SAVE FOOD.</p>
        <p className="text-[11px] text-muted-foreground">Version {HUNGRY_APP_VERSION}</p>
      </footer>

      {feedback && <FeedbackDialog design="user" mode={feedback.mode} initialCategory={feedback.category} onClose={() => setFeedback(null)} />}
      {legalDocument && <LegalDialog design="user" legalDocument={legalDocument} onClose={() => setLegalPage(null)} />}
    </div>
  );
}

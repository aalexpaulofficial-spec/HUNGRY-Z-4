import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Search, Receipt, User, Plus, Minus, Clock, Check, LogOut, Repeat, MapPin, Store, Download, ChevronLeft, ChevronRight, SlidersHorizontal, UtensilsCrossed, ShieldCheck, FileText, Star, MessageSquareWarning, Home, Heart, Package, PackageCheck, Bell, Mail, Share2, MessageSquare, Info, BadgeCheck, RotateCcw, Trash2, Loader2, CreditCard, Wallet, AlignLeft, ShoppingCart, ChevronDown, X, ChefHat, TicketPercent, Cookie } from "lucide-react";
import { CategoryArt } from "@/components/foodexa/FoodArt";
import { AuthFrame, ConfirmedBoxArt, PageHead, SauceSplash, TapRipple, USER_ART } from "@/components/foodexa/UserKit";
import { CanteenDefaultBanner } from "@/components/foodexa/CanteenDefaultBanner";
import { GlobalLoadingScreen } from "@/components/foodexa/GlobalLoadingScreen";
import { RefundProgress, RefundRequest, type Refund } from "@/components/foodexa/RefundRequest";
import { FeedbackDialog } from "@/components/foodexa/FeedbackDialog";
import { LegalDialog } from "@/components/foodexa/LegalDialog";
import { afterScreensClose, useScreenBack } from "@/lib/phone-back";
import { firstName } from "@/lib/first-name";
import { liveBackup } from "@/lib/live-backup";
import { supabase } from "@/integrations/supabase/client";
import { foodImage } from "@/lib/foodexa-images";
import { ORDER_LABELS, ORDER_STATUSES, MAINTENANCE_MESSAGE, canAcceptOrders, type MenuItem } from "@/lib/access";
import { NotificationBell } from "@/components/foodexa/NotificationBell";
import { ScannerTab } from "@/components/foodexa/ScannerTab";
import { canUseHungryAi } from "@/lib/scanner";
import { SocialThankYouDialog } from "@/components/foodexa/SocialThankYouDialog";
import { VerifiedCanteenLabel } from "@/components/foodexa/VerifiedCanteenLabel";
import {
  chooseForLateOrder,
  cancelPendingOrder,
  checkOrderPayment,
  acknowledgeCollectedOrderThankYou,
  confirmOwnPrintedOrderFoodReceived,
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
  resumePayment,
  sendRegistrationConfirmation,
  deleteOwnAccount,
  syncDueOrders,
  submitSupportRequest,
  verifyRazorpayPayment,
} from "@/lib/hungry.functions";
import {
  ORDER_TYPE_HINTS,
  ORDER_TYPE_LABELS,
  PAYMENT_METHOD_HINTS,
  PAYMENT_METHOD_LABELS,
  counterSecondsLeft,
  needsCounterPayment,
  allowedPaymentMethods,
  PAYMENT_NOTICE,
  isPaymentLocked,
  isPaymentAllowed,
  orderPaymentMethodLabel,
  orderPaymentStatusLabel,
  type OrderType,
  type PaymentMethod,
  orderCountdownEnd, lateFood, LATE_SECONDS, COLLECT_SECONDS, clockText, collectSecondsLeft } from "@/lib/order-rules";
import { closeRazorpay, openRazorpay, type CheckoutParams } from "@/lib/razorpay-checkout";
import { readStoredDashboardLanguage, translateDashboardText } from "@/lib/dashboard-language";
import { watchPayment, type PaymentCheck } from "@/lib/payment-watch";
import { cn } from "@/lib/utils";
import { clearSessionState, useSessionState } from "@/lib/session-state";
import { STAFF_LOGIN } from "@/lib/canteen-staff";
import { useFavourites } from "@/lib/use-favourites";
import { WalkMap } from "@/components/maps/WalkMap";
import { isInstalledMobileStudentApp } from "@/lib/pwa-install";
import { resetStudentIntro } from "@/components/foodexa/MobileAppIntro";
import { LEGAL_DOCUMENTS, privacyPolicy, termsConditions, type LegalDocument, type LegalPath } from "@/content/legal";
import { downloadOrderBillPdf } from "@/lib/order-bill-pdf";
import { CanteenHours } from "@/components/foodexa/CanteenHours";
import { canteenHours, describeTodayHours, type WeeklyHours } from "@/lib/canteen-availability";
import { EventsPromo } from "@/components/events/EventsPromo";
import { FacultyEvents, ParticipantEvents } from "@/components/events/FacultyEvents";
import { canCreateFacultyEvent, isPublishedEventViewerRole } from "@/lib/faculty-event-access";
import { useFacultyEvents } from "@/lib/use-faculty-events";
import { QRCodeSVG } from "qrcode.react";
import { isOrderReference } from "@/lib/order-qr";
import { pickupQrText } from "@/lib/pickup-qr";
import { PlanNote, SubscribeDialog, SubscriptionPage, useMySubscription, type SubscriptionState } from "@/components/foodexa/Subscription";
import { isSubscriptionNeeded, subscriptionDate } from "@/lib/subscription-plans";
import { z } from "zod";

export const Route = createFileRoute("/_authenticated/app")({
  validateSearch: z.object({ orderId: z.string().uuid().optional(), eventId: z.string().uuid().optional(), subscription: z.literal(1).optional().catch(undefined) }),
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
type Canteen = { id: string; name: string; university_name: string; campus_location: string; visibility: string; is_active: boolean; availability_mode: "schedule" | "open" | "closed"; operating_hours: WeeklyHours; timezone: string; parcel_charge?: number };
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
  subtotal: number; discount: number; parcel_charge?: number; total: number; coupon_code: string | null; payment: string; payment_method: string; payment_status: string;
  order_type: string; created_at: string; prep_minutes: number; counter: string; status: string; canteen_id: string;
  bill_print_confirmed_at: string | null; bill_print_thank_you_seen_at: string | null; completion_workflow: string | null;
  food_received_confirmed_at: string | null; collection_thank_you_seen_at: string | null;
  paid_at?: string | null; payment_due_at?: string | null; cancel_reason?: string | null; ready_at?: string | null; collect_by?: string | null; late_since?: string | null; wait_until?: string | null;
  preparing_started_at?: string | null; prep_delay_minutes?: number | null;
};
type Tab = "home" | "menu" | "saved" | "events" | "orders" | "you" | "scan";
/** HUNGRY AI is hidden from customers for now. Its scanner, server functions and data are untouched; set to true to bring it back. */
const HUNGRY_AI_VISIBLE: boolean = false;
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
  const { orderId: qrOrderId, eventId: notificationEventId, subscription: openSubscription } = Route.useSearch();
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  // A new Google sign-in has no profile yet (Google sends no role or registration number).
  const [googleSetup, setGoogleSetup] = useState<null | { fullName: string }>(null);
  const [profileLoadError, setProfileLoadError] = useState("");
  const [canteen, setCanteen] = useState<Canteen | null>(null);
  const [menuLoadedFor, setMenuLoadedFor] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useSessionState<Tab>("hungry-student-dashboard-tab", "home");
  const [menuCategory, setMenuCategory] = useState("All");
  const [cart, setCart] = useSessionState<CartLine[]>("hungry-student-dashboard-cart", [], isSavedCart);
  // Dishes opened one after another ("Add More Food"); Back returns to the previous one, then to the list.
  const [detailTrail, setDetailTrail] = useState<MenuItem[]>([]);
  const detail = detailTrail[detailTrail.length - 1] ?? null;
  const setDetail = useCallback((item: MenuItem | null) => setDetailTrail((trail) => item ? [...trail.filter((seen) => seen.id !== item.id), item] : []), []);
  const closeDetail = useCallback(() => setDetailTrail((trail) => trail.slice(0, -1)), []);
  const [checkout, setCheckout] = useState(false);
  const [openOrderId, setOpenOrderId] = useSessionState<string | null>("hungry-student-dashboard-order", null);
  const [switching, setSwitching] = useState(false);
  const [subscriptionPage, setSubscriptionPage] = useState(false);
  const [subscriptionPaid, setSubscriptionPaid] = useState(false);
  const [subscribePopup, setSubscribePopup] = useState(false);
  const [justSubscribed, setJustSubscribed] = useState(false);
  const subscription = useMySubscription(profile?.id);
  const closeSubscribePopup = useCallback(() => setSubscribePopup(false), []);
  const onSubscriptionPaid = useCallback(() => setSubscriptionPaid(true), []);
  const onSubscribed = useCallback(() => { setSubscribePopup(false); setJustSubscribed(true); }, []);
  const [drawer, setDrawer] = useState(false);
  const [menuIntent, setMenuIntent] = useState<MenuIntent>(null);
  const [justPlacedId, setJustPlacedId] = useState<string | null>(null);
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
  const [availabilityNow, setAvailabilityNow] = useState(() => new Date());
  useScreenBack(tab !== "home", () => setTab("home"));
  useScreenBack(!!detail, closeDetail);
  useScreenBack(checkout, () => setCheckout(false));
  function closeOrderDetails() {
    setOpenOrderId(null);
    setJustPlacedId(null);
    setNotice("");
    setQrOrder(null);
    setQrOrderMessage("");
    if (qrOrderId) afterScreensClose(() => navigate({ to: "/app", search: {}, replace: true }));
  }
  useScreenBack(!!openOrderId, closeOrderDetails);
  useScreenBack(switching, () => setSwitching(false));
  function closeSubscription() {
    setSubscriptionPage(false);
    if (subscriptionPaid) { setSubscriptionPaid(false); goTab("home"); }
    if (openSubscription) afterScreensClose(() => navigate({ to: "/app", search: {}, replace: true }));
  }
  function continueOrdering() {
    closeSubscription();
    openCart();
  }
  useScreenBack(subscriptionPage, closeSubscription);
  useScreenBack(subscribePopup, closeSubscribePopup);
  const welcome = useServerFn(ensureWelcomeEmail);
  // Tried once each time the app opens. A failed email changes the profile, which reloads it, so trying again there would never stop.
  const welcomed = useRef("");
  const getOwnOrder = useServerFn(getOwnOrderDetails);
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
        .select("*, canteen:canteens!profiles_current_canteen_id_fkey(id, name, university_name, campus_location, visibility, is_active, availability_mode, operating_hours, timezone, parcel_charge)")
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
        if (isAdmin) {
          // Admin has its own login (login-area.ts). Leaving this one behind would send every customer page back to admin.
          await supabase.auth.signOut({ scope: "local" });
          return navigate({ to: "/admin", replace: true });
        }
        if (owned?.length) return navigate({ to: "/canteen", replace: true });
        const sessionUser = s.session?.user;
        if (sessionUser?.app_metadata?.["hungry_login"] === STAFF_LOGIN) return navigate({ to: "/canteen", replace: true });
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
      if (!rest.welcome_email_sent_at && welcomed.current !== uidv) { welcomed.current = uidv; welcome().catch(() => {}); }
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
    if (profile && tab === "scan" && !(HUNGRY_AI_VISIBLE && canUseHungryAi(profile.role))) setTab("home");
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
    // Public, private and maintenance must be right even if a live update was missed while the connection was down.
    const loadCanteen = async () => {
      const { data } = await supabase.from("canteens").select("id, name, university_name, campus_location, visibility, is_active, availability_mode, operating_hours, timezone, parcel_charge").eq("id", canteenId).maybeSingle();
      if (alive && data) setCanteen((c) => (c?.id === data.id ? { ...c, ...(data as unknown as Canteen) } : c));
    };
    loadMenu();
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
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "canteens", filter: `id=eq.${canteenId}` }, (p) => setCanteen((c) => (c ? { ...c, ...(p.new as Canteen) } : c)))
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // Reconcile after the first connection and every reconnect so no change
        // is lost between the initial query, app suspension, or socket recovery.
        void loadMenu();
        void loadCanteen();
      });
    const refreshOnResume = () => {
      if (document.visibilityState === "visible") {
        void loadMenu();
        void loadCanteen();
        setAvailabilityNow(new Date());
      }
    };
    document.addEventListener("visibilitychange", refreshOnResume);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", refreshOnResume);
      void supabase.removeChannel(ch);
    };
  }, [canteenId]);

  // Students, faculty and guests take part in published events. Only faculty can create one.
  const isFaculty = canCreateFacultyEvent(profile?.role);
  const seesEvents = isPublishedEventViewerRole(profile?.role);
  const { events: facultyEvents } = useFacultyEvents(canteenId, seesEvents);
  const [chosenEvent, setChosenEvent] = useState<string>();

  const userId = profile?.id;
  useRedesignBodyScope();
  const { favourites, toggleFavourite } = useFavourites(userId);
  const checkPayment = useServerFn(checkOrderPayment);
  const refreshOwnOrder = useCallback(async (orderId: string) => {
    if (!userId) throw new Error("Please sign in again to view this order.");
    const { order } = await getOwnOrder({ data: { orderId } });
    if (order.user_id !== userId) throw new Error("Order not found or unavailable for this account.");
    const freshOrder = order as unknown as Order;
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
    let done = false;
    const recoverOrder = async () => {
      if (!active || loading || done || document.visibilityState === "hidden") return;
      loading = true;
      setTab("orders");
      setOpenOrderId(orderId);
      setQrOrderMessage("Checking your payment and loading live order tracking…");
      try {
        // Ask Razorpay through our server first: the payment may have finished while the app was closed.
        await checkPayment({ data: { orderId } }).catch(() => null);
        const recovered = await refreshOwnOrder(orderId);
        if (!active) return;
        done = recovered.status !== "pending_payment";
        setQrOrderMessage("");
        if (done && recovered.payment_status === "paid") {
          setNotice("Payment successful. Order received — your countdown has started.");
          setJustPlacedId(orderId);
        }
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
  }, [checkPayment, qrOrderId, refreshOwnOrder, setOpenOrderId, setTab, userId]);

  // An order left open before a restart may not be in the list yet: load it, so the page never stays on "Loading".
  const openOrderMissing = !!openOrderId && !qrOrderId && qrOrder?.id !== openOrderId && !orders.some((order) => order.id === openOrderId);
  useEffect(() => {
    if (!userId || !openOrderId || !openOrderMissing) return;
    let active = true;
    const loadOpenOrder = () => {
      if (document.visibilityState === "hidden") return;
      refreshOwnOrder(openOrderId)
        .then(() => { if (active) setQrOrderMessage(""); })
        .catch(() => { if (active) setQrOrderMessage("We couldn't load the latest order status. Check your connection and try again from Orders."); });
    };
    const timer = window.setTimeout(loadOpenOrder, 2000);
    window.addEventListener("online", loadOpenOrder);
    document.addEventListener("visibilitychange", loadOpenOrder);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("online", loadOpenOrder);
      document.removeEventListener("visibilitychange", loadOpenOrder);
    };
  }, [openOrderId, openOrderMissing, refreshOwnOrder, userId]);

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
    // Counts live changes, so an answer that was already on its way can't put an older status back.
    let changes = 0;
    const load = async (): Promise<void> => {
      const before = changes;
      const { data, error } = await supabase.from("orders").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
      // A failed refresh (weak signal on the way back from a UPI app) must not empty the list.
      if (!active || error) return;
      if (changes !== before) return load();
      const nextOrders = (data as unknown as Order[]) ?? [];
      queueThankYou(nextOrders);
      setOrders(nextOrders);
      setQrOrder((current) => { const fresh = current && nextOrders.find((order) => order.id === current.id); return fresh ? { ...current, ...fresh } : current; });
    };
    const loadRefunds = async () => {
      const { data, error } = await supabase.from("refunds").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
      if (active && !error) {
        setRefunds((data as Refund[]) ?? []);
        setRefundsLoadedFor(userId);
      }
    };
    load();
    loadRefunds();
    const backup = liveBackup(() => { void load(); void loadRefunds(); });
    const ch = supabase
      .channel(`my-orders-${uid()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `user_id=eq.${userId}` }, (payload) => {
        changes += 1;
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
      .subscribe(backup.status);
    return () => {
      active = false;
      backup.stop();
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
    // A faculty member may be typing an event request: leave that page open.
    if (tab !== "events") setTab("home");
    try {
      await acknowledgeOrderThankYou({ data: { orderId: order.id } });
    } catch {
      dismissedThankYouOrderIds.current.delete(order.id);
      setThankYouQueue((current) => current.some((queuedOrder) => queuedOrder.id === order.id) ? current : [order, ...current]);
      setNotice("The thank-you message could not be dismissed yet. Please try again.");
    }
  }

  useEffect(() => {
    if (notificationEventId && seesEvents) setTab("events");
  }, [notificationEventId, seesEvents, setTab]);

  // Opened from a subscription notification or its email.
  useEffect(() => { if (openSubscription) setSubscriptionPage(true); }, [openSubscription]);

  useEffect(() => {
    if (!qrOrderId || !userId) return;
    let active = true;
    setTab("orders");
    setOpenOrderId(qrOrderId);
    setQrOrderMessage("");
    setQrOrder(null);
    getOwnOrder({ data: { orderId: qrOrderId } })
      .then(({ order }) => {
        if (active && order.user_id === userId) setQrOrder(order as unknown as Order);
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
    clearSessionState("hungry-student-dashboard-tab", "hungry-student-dashboard-cart", "hungry-student-dashboard-order", "hungry-student-dashboard-checkout");
    if (isInstalledMobileStudentApp()) resetStudentIntro();
    await supabase.auth.signOut({ scope: "local" });
    navigate({ to: "/auth", replace: true });
  }

  if (profile === undefined && profileLoadError) return (
    <div className="hz-customer-app hz-rd grid min-h-screen place-items-center px-5">
      <div className="rd-empty max-w-sm">
        <span className="rd-empty-icon"><Repeat /></span>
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
          <span className="rd-empty-icon"><Store /></span>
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
          <span className="rd-empty-icon"><Repeat /></span>
          <p role="alert" className="text-sm text-muted-foreground">{profileLoadError}</p>
          <button type="button" onClick={() => void loadProfile()} className="rd-btn mt-3">Try again</button>
        </div>
      </div>
    );
    return <CodeGate name={profile.full_name} onJoined={loadProfile} onSignOut={signOut} />;
  }

  const ordering = canAcceptOrders(canteen, availabilityNow);
  const maintenance = canteen.visibility === "maintenance";
  const hoursNow = canteenHours(canteen, availabilityNow);
  const todayHours = ordering && canteen.availability_mode === "open" ? "Taking orders now" : describeTodayHours(canteen, availabilityNow);
  const hoursCard = maintenance ? <p role="status" className="rd-closed-note">{MAINTENANCE_MESSAGE}</p> : <CanteenHours canteen={canteen} now={availabilityNow} />;
  const aiVisible = HUNGRY_AI_VISIBLE && canUseHungryAi(profile.role);
  const home = tab === "home" || (tab === "scan" && !aiVisible) || (tab === "events" && !seesEvents);
  const browsing = home || tab === "menu" || tab === "saved";
  const pageTitle = tab === "menu" ? (menuCategory === "All" ? "Menu" : menuCategory) : tab === "saved" ? "Favourites" : tab === "orders" ? "My Orders" : tab === "events" ? "Events" : tab === "you" ? "Profile" : "HUNGRY AI";
  const goTab = (next: Tab) => { setMenuIntent(null); setChosenEvent(undefined); setTab(next); window.scrollTo({ top: 0 }); };
  const openEvents = (eventId?: string) => { goTab("events"); setChosenEvent(eventId); };
  const goMenu = (category?: string, intent: MenuIntent = null) => { setMenuCategory(category ?? "All"); setMenuIntent(intent); setTab("menu"); window.scrollTo({ top: 0 }); };
  const openCart = () => { if (count > 0) setCheckout(true); else goMenu("All"); };
  const cartLabel = count > 0 ? `Cart, ${count} ${count === 1 ? "item" : "items"}, ₹${subtotal}` : "Cart is empty — browse the menu";
  const closedMessage = maintenance ? MAINTENANCE_MESSAGE : canteen.availability_mode === "closed" ? "The owner has temporarily closed this canteen." : `The canteen is closed now. ${hoursNow.next ? `It opens ${hoursNow.next} (IST).` : "Please check its opening hours."}`;
  const navItems: { id: string; label: string; aria?: string; Icon: typeof User; active: boolean; badge?: number; onClick: () => void }[] = [
    { id: "home", label: "Home", Icon: Home, active: home, onClick: () => goTab("home") },
    { id: "cart", label: "Cart", aria: cartLabel, Icon: ShoppingCart, active: false, badge: count, onClick: openCart },
    { id: "search", label: "Menu", aria: "Search the menu", Icon: Search, active: tab === "menu", onClick: () => goMenu("All", "search") },
    { id: "saved", label: "Saved", aria: "Favourites", Icon: Heart, active: tab === "saved", onClick: () => goTab("saved") },
    ...(seesEvents ? [{ id: "events", label: "Events", Icon: CalendarDays, active: tab === "events", badge: facultyEvents.length, onClick: () => goTab("events") }] : []),
    { id: "you", label: "Profile", Icon: User, active: tab === "you" || tab === "orders", onClick: () => goTab("you") },
  ];

  return (
    <div className="hz-customer-app hz-rd min-h-screen">
      <TapRipple />
      <div className="hz-customer-shell relative mx-auto min-h-screen w-full">
        <header className={cn("oz-top", home ? "is-home" : "is-page")} data-tab={tab}>
          {home
            ? <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" aria-haspopup="dialog" className="oz-round"><AlignLeft aria-hidden="true" /></button>
            : <button type="button" onClick={() => goTab("home")} aria-label="Back to Home" className="oz-round"><ChevronLeft aria-hidden="true" /></button>}
          {home ? (
            <button type="button" onClick={() => setSwitching(true)} className="oz-loc" title={`Today's hours: ${todayHours}`} aria-label={`Switch canteen, current: ${canteen.name}. ${hoursNow.status}. Today's hours: ${todayHours}`}>
              <span className="oz-loc-label">Pickup location</span>
              <span className="oz-loc-name"><MapPin aria-hidden="true" /><span data-no-translate>{canteen.name}, {canteen.university_name}</span></span>
            </button>
          ) : <h1 data-no-translate={tab === "menu" && menuCategory !== "All" ? true : undefined}>{pageTitle}</h1>}
          <span className="oz-head-right">
            {(tab === "menu" || tab === "saved" || tab === "orders") && <CartButton count={count} label={cartLabel} onClick={openCart} />}
            <span data-hz-notification-bell className="oz-bell"><NotificationBell userId={profile.id} appearance="customer" /></span>
          </span>
        </header>

        <main key={home ? "home" : tab} className={cn("hz-customer-content min-w-0", home && "is-home")}>
          {browsing && !home && !ordering && hoursCard}
          {(home || tab === "menu") && <PlanNote sub={subscription} onOpen={() => setSubscriptionPage(true)} />}
          {browsing && <HomeTab view={tab === "menu" ? "menu" : tab === "saved" ? "saved" : "home"} name={profile.full_name} orders={orders} menu={liveMenu} canteen={canteen} onOpen={setDetail} onAdd={add} goMenu={goMenu} intent={menuIntent} selectedCategory={menuCategory} onCategoryChange={setMenuCategory} favourites={favourites} onToggleFavourite={toggleFavourite} cart={cart} onSeeOrders={() => goTab("orders")} onOpenOrder={(o) => setOpenOrderId(o.id)} notice={hoursCard} events={seesEvents ? <EventsPromo events={facultyEvents} canCreate={isFaculty} onOpen={openEvents} /> : null} />}
          {tab === "events" && isFaculty && <FacultyEvents key={canteen.id} canteenId={canteen.id} canteenName={canteen.name} userId={profile.id} focusEventId={chosenEvent ?? notificationEventId} />}
          {tab === "events" && seesEvents && !isFaculty && <ParticipantEvents key={canteen.id} canteenId={canteen.id} canteenName={canteen.name} focusEventId={chosenEvent ?? notificationEventId} />}
          {tab === "orders" && <OrdersTab orders={orders} menu={menu} onOpen={(o) => setOpenOrderId(o.id)} onBrowse={() => goMenu("All")} />}
          {tab === "scan" && aiVisible && <ScannerTab userId={profile.id} />}
          {tab === "you" && <YouTab subscription={subscription} onSubscription={() => setSubscriptionPage(true)} profile={profile} canteen={canteen} ordering={ordering} orderCount={orders.length} favouriteCount={liveMenu.filter((m) => favourites.includes(m.id)).length} onSwitch={() => setSwitching(true)} onSignOut={signOut} onOrders={() => goTab("orders")} onSaved={() => goTab("saved")} onEvents={seesEvents ? () => goTab("events") : undefined} eventCount={facultyEvents.length} />}
        </main>

        <nav aria-label="Main navigation" className="oz-nav">
          {navItems.map(({ id, label, aria, Icon, active, badge, onClick }) => (
            <button key={id} type="button" aria-label={aria ?? label} title={label} aria-current={active ? "page" : undefined} onClick={onClick}>
              {active && <motion.span layoutId="oz-nav-pill" className="oz-nav-pill" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
              <Icon aria-hidden="true" />
              {active && <b aria-hidden="true">{label}</b>}
              {!!badge && <i aria-hidden="true">{badge}</i>}
            </button>
          ))}
        </nav>
      </div>

      <SideMenu open={drawer} onClose={() => setDrawer(false)} profile={profile} canteen={canteen} items={[
        { Icon: Receipt, label: "My Orders", onClick: () => goTab("orders") },
        { Icon: UtensilsCrossed, label: "Full Menu", onClick: () => goMenu("All") },
        { Icon: Heart, label: "Favourites", onClick: () => goTab("saved") },
        ...(seesEvents ? [{ Icon: CalendarDays, label: "Faculty Events", badge: facultyEvents.length, onClick: () => goTab("events") }] : []),
        { Icon: BadgeCheck, label: "My Subscription", onClick: () => setSubscriptionPage(true) },
        { Icon: Bell, label: "Notifications", onClick: openNotificationsPanel },
        { Icon: Repeat, label: "Switch Canteen", onClick: () => setSwitching(true) },
        { Icon: User, label: "Profile", onClick: () => goTab("you") },
      ]} onSignOut={signOut} />

      <Sheet open={!!detail} variant="detail">
        {detail && <ItemDetail key={detail.id} canteenName={canteen.name} item={detail} qty={cart.find((l) => l.item.id === detail.id)?.qty ?? 0} onBack={closeDetail} onAdd={(d) => { add(detail, d); setDetail(null); setCheckout(true); }} more={[...liveMenu.filter((m) => m.id !== detail.id && m.category === detail.category), ...liveMenu.filter((m) => m.id !== detail.id && m.category !== detail.category)].filter((m) => m.stock !== 0).slice(0, 10)} onOpen={setDetail} favourite={favourites.includes(detail.id)} onToggleFavourite={toggleFavourite} />}
      </Sheet>
      <Sheet open={checkout} variant="page">
        <Checkout
          cart={cart}
          subtotal={subtotal}
          ordering={ordering}
          canteen={canteen}
          closedMessage={closedMessage}
          subscribed={!subscription.blocked}
          planNote={<PlanNote sub={subscription} onOpen={() => { setSubscribePopup(true); void subscription.refresh(); }} />}
          unlocked={justSubscribed && subscription.active}
          onNeedSubscription={() => { setSubscribePopup(true); void subscription.refresh(); }}
          onAdd={add}
          onClose={() => setCheckout(false)}
          onPaymentStarting={(id) => { if (userId) savePendingPaymentOrder(userId, id); }}
          onPlaced={(id, msg) => {
            setCart([]);
            setCheckout(false);
            void subscription.refresh();
            setNotice(msg ?? "");
            setTab("orders");
            setQrOrder(null);
            setQrOrderMessage("Loading live order tracking…");
            setJustPlacedId(id);
            setOpenOrderId(id);
            void refreshOwnOrder(id).then(() => setQrOrderMessage("")).catch(() => setQrOrderMessage("The order was placed, but its latest status could not be loaded. Check your connection and open it again from Orders."));
          }}
        />
      </Sheet>
      <Sheet open={!!openOrderId} variant="page">
        {openOrder && openOrder.id === justPlacedId && openOrder.status !== "pending_payment" && openOrder.status !== "cancelled"
          ? <OrderConfirmed order={openOrder} onTrack={() => { setJustPlacedId(null); setNotice(""); }} onHome={() => { closeOrderDetails(); goTab("home"); }} />
          : openOrder ? <OrderDetail order={openOrder} onBack={closeOrderDetails} canteenName={openOrder.canteen_name ?? (openOrder.canteen_id === canteen.id ? canteen.name : "Canteen")} refund={refunds.find((r) => r.order_id === openOrder.id) ?? null} menu={menu} refundStatusReady={refundsLoadedFor === userId} notice={notice} onNotice={setNotice} onHome={() => { closeOrderDetails(); goTab("home"); }} onOrderUpdated={(updated) => {
          setOrders((current) => [updated, ...current.filter((existing) => existing.id !== updated.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50));
          setQrOrder(updated);
          if (userId && updated.status !== "pending_payment") clearPendingPaymentOrder(userId);
        }} /> : (
          <><PageHead title="Order Details" onBack={closeOrderDetails} /><div className="p-8 text-center text-sm text-muted-foreground" role="status">{qrOrderMessage || "Loading order details…"}</div></>
        )}
      </Sheet>
      <Sheet open={switching} variant="page">
        <SwitchCampus
          current={canteen}
          onBack={() => setSwitching(false)}
          onJoined={async () => {
            setSwitching(false);
            setTab("home");
            setCart([]);
            setOpenOrderId(null);
            await loadProfile();
          }}
        />
      </Sheet>
      <Sheet open={subscriptionPage} variant="page">
        <SubscriptionPage sub={subscription} customer={{ name: profile.full_name, email: profile.email }} paid={subscriptionPaid} onPaid={onSubscriptionPaid} onBack={closeSubscription} onContinue={continueOrdering} />
      </Sheet>
      {subscribePopup && <SubscribeDialog sub={subscription} onClose={closeSubscribePopup} onSubscribed={onSubscribed} />}
      <FoodReceivedConfirmationDialog order={foodReceiptQueue[0] ?? null} busy={foodReceiptBusy} error={foodReceiptError} onConfirm={() => void confirmCurrentPrintedOrderReceived()} />
      <SocialThankYouDialog open={foodReceiptQueue.length === 0 && thankYouQueue.length > 0} onClose={() => void acknowledgeCurrentThankYou()} />
    </div>
  );
}

function CartButton({ count, label, onClick }: { count: number; label: string; onClick?: () => void }) {
  return <button type="button" className="oz-cart-btn" aria-label={label} onClick={onClick}><ShoppingCart aria-hidden="true" />{count > 0 && <i aria-hidden="true">{count}</i>}</button>;
}

/** Side menu behind the round menu button on Home. */
function SideMenu({ open, onClose, profile, canteen, items, onSignOut }: { open: boolean; onClose: () => void; profile: Profile; canteen: Canteen; items: { Icon: typeof User; label: string; badge?: number; onClick: () => void }[]; onSignOut: () => void }) {
  useScreenBack(open, onClose);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="oz-drawer-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
          <motion.aside role="dialog" aria-modal="true" aria-label="Menu" className="oz-drawer" initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}>
            <div className="oz-drawer-top">
              <button type="button" onClick={onClose} aria-label="Close menu" className="oz-round is-glass" autoFocus><X aria-hidden="true" /></button>
              <span className="oz-avatar" aria-hidden="true" data-no-translate>{profile.full_name.trim()[0]?.toUpperCase() ?? "H"}</span>
              <p data-no-translate>{profile.full_name}</p>
              <span data-no-translate>{canteen.name}</span>
            </div>
            <ul>
              {items.map(({ Icon, label, badge, onClick }) => (
                <li key={label}><button type="button" onClick={() => { onClose(); onClick(); }}><Icon aria-hidden="true" /><span>{label}</span>{!!badge && <i>{badge}</i>}</button></li>
              ))}
            </ul>
            <button type="button" className="rd-btn-outline" onClick={onSignOut}><LogOut className="h-4 w-4" aria-hidden="true" />Log out</button>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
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
    <div className="hz-customer-app hz-rd">
      <TapRipple />
      <AuthFrame
        headline={["Find Your", "Canteen"]}
        back={<button type="button" onClick={onSignOut} aria-label="Log out" className="oz-round is-glass"><LogOut aria-hidden="true" /></button>}
        foot={<p className="fx-auth-foot">Not your account? <button type="button" onClick={onSignOut}>Log out</button></p>}
      >
        <h1 className="fx-auth-title">Hi <span data-no-translate>{firstName(name)}</span>, enter your campus code</h1>
        <p className="fx-auth-sub">Your university or canteen shares a verified 7-character HUNGRY Z code. It opens that canteen's live menu.</p>
        <CodeEntry onJoined={onJoined} />
        <PublicCanteens title="Or choose a public canteen" onJoined={onJoined} />
      </AuthFrame>
    </div>
  );
}

/** Every public canteen, with one tap to join. Shows nothing when there is none. */
function PublicCanteens({ title, except, onJoined }: { title: string; except?: string; onJoined: () => void }) {
  const list = useServerFn(listPublicCanteens);
  const joinPublic = useServerFn(joinPublicCanteen);
  const [pub, setPub] = useState<{ id: string; name: string; university_name: string; campus_location: string }[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // Private and maintenance canteens leave this list, and newly public ones appear, while the page is open.
  useEffect(() => {
    const load = () => { if (document.visibilityState === "visible") list().then(setPub).catch(() => {}); };
    load();
    const timer = window.setInterval(load, 20_000);
    document.addEventListener("visibilitychange", load);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, [list]);
  async function join(id: string) {
    setErr("");
    setBusy(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error("Your session has expired. Please sign in again.");
      await joinPublic({ data: { id, accessToken: session.access_token } });
      onJoined();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not switch");
    } finally {
      setBusy(false);
    }
  }
  const shown = pub.filter((p) => p.id !== except);
  if (!shown.length) return null;
  return (
    <>
      <p className="fx-h">{title}</p>
      <div className="space-y-2">
        {shown.map((p) => (
          <button key={p.id} type="button" disabled={busy} onClick={() => void join(p.id)} className="rd-option">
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
  );
}

function SwitchCampus({ current, onJoined, onBack }: { current: Canteen; onJoined: () => void; onBack: () => void }) {
  return (
    <div className="fx-order">
      <PageHead title="Switch Canteen" onBack={onBack} />
      <div className="oz-order-sheet is-flat oz-stagger">
      <p className="fx-note">Enter the code shared by your university or canteen.</p>
      <div className="rd-card rd-current-canteen">
        <span className="rd-canteen-pin"><Store className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p data-no-translate className="truncate text-sm font-semibold">{current.name}</p>
          <p className="truncate text-xs text-muted-foreground"><span data-no-translate>{current.university_name}</span></p>
        </div>
        <span className="rd-current-chip"><Check className="h-3.5 w-3.5" aria-hidden="true" /> Current</span>
      </div>
      <p className="fx-h">Enter another approved code</p>
      <CodeEntry onJoined={onJoined} cta="Switch canteen" />
      <PublicCanteens title="Public canteens" except={current.id} onJoined={onJoined} />
      </div>
    </div>
  );
}

/** Full page that dissolves in over the current one, as in the approved design. */
function Sheet({ open, children, variant }: { open: boolean; children: React.ReactNode; variant?: "detail" | "page" }) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className={cn("rd-sheet fixed inset-0 z-50 overflow-y-auto overscroll-contain", variant === "detail" && "rd-sheet-detail")} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.28, ease: "easeOut" }}>
          <div className="rd-sheet-in">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Empty({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="rd-empty">
      <span className="rd-empty-icon" aria-hidden="true"><UtensilsCrossed /></span>
      <p>{title}</p>
      <p>{text}</p>
      {action}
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

export function FoodCard({ item, onOpen, onAdd, qty = 0 }: { item: MenuItem; onOpen: (i: MenuItem) => void; onAdd: (i: MenuItem) => void; qty?: number }) {
  return (
    <motion.div whileTap={{ scale: 0.98 }} className="rd-food min-w-0 overflow-hidden">
      <div className="rd-food-img">
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => onOpen(item)}><FoodPhoto item={item} /></button>
        {item.stock === 0
          ? <span className="rd-soldout">Sold out</span>
          : <button type="button" onClick={() => onAdd(item)} aria-label={`Add ${item.name}`} className={cn("rd-add", qty > 0 && "is-in")}>{qty > 0 ? <motion.b key={qty} initial={{ scale: 0.4 }} animate={{ scale: 1 }} aria-hidden="true">{qty}</motion.b> : <Plus aria-hidden="true" />}</button>}
      </div>
      <button type="button" onClick={() => onOpen(item)} className="rd-food-head min-w-0">
        <span className="rd-food-title-row"><span data-no-translate className="rd-food-name min-w-0">{item.name}</span><VegMark veg={item.veg} /></span>
        <span className="rd-food-sub"><span data-no-translate className="min-w-0">{item.category}</span><span className="rd-price">₹{item.price}</span></span>
      </button>
      {item.stock != null && item.stock > 0 && item.stock <= 5 && <p className="rd-stock max-w-full break-words">{`Only ${item.stock} left`}</p>}
    </motion.div>
  );
}

type MenuIntent = "search" | "filter" | null;
type FoodType = "all" | "veg" | "nonveg";
type SortBy = "default" | "low" | "high" | "quick";

/** Pill-shaped dropdown chip ("Sort ⌄"). */
function FilterChip({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  const active = value !== options[0]![0];
  return (
    <label className={cn("oz-chip", active && "is-on")}>
      <span>{active ? options.find(([v]) => v === value)?.[1] : label}</span><ChevronDown aria-hidden="true" />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
    </label>
  );
}

/** Home (hero, categories, popular dishes); view="menu" is the dish list and view="saved" the favourites. */
export function HomeTab({ menu, canteen, onOpen, onAdd, goMenu, selectedCategory, onCategoryChange, favourites = [], onToggleFavourite, orders = [], onSeeOrders, onOpenOrder, notice, events, cart = [], intent = null, view = "home" }: { menu: MenuItem[]; canteen: Canteen; onOpen: (i: MenuItem) => void; onAdd: (i: MenuItem) => void; goMenu: (category?: string, intent?: MenuIntent) => void; selectedCategory?: string; favourites?: string[]; onToggleFavourite?: (i: MenuItem) => void; onCategoryChange?: (category: string) => void; orders?: Order[]; onSeeOrders?: () => void; onOpenOrder?: (o: Order) => void; events?: React.ReactNode; notice?: React.ReactNode; cart?: CartLine[]; intent?: MenuIntent; name?: string; view?: "home" | "menu" | "saved" }) {
  const [q, setQ] = useState("");
  const [foodType, setFoodType] = useState<FoodType>("all");
  const [sort, setSort] = useState<SortBy>("default");
  const [time, setTime] = useState("any");
  const [price, setPrice] = useState("any");
  const [localCategory, setLocalCategory] = useState("All");
  const categories = useMemo(() => Array.from(new Set(menu.map((m) => m.category))), [menu]);
  const requested = selectedCategory ?? localCategory;
  const cat = categories.includes(requested) ? requested : "All";
  const setCat = (c: string) => { setLocalCategory(c); onCategoryChange?.(c); };
  const query = q.trim().toLowerCase();
  const saved = view === "saved";
  const list = useMemo(() => {
    const found = menu.filter((m) => (saved ? favourites.includes(m.id) : cat === "All" || m.category === cat)
      && (foodType === "all" || m.veg === (foodType === "veg"))
      && (time === "any" || m.prep_minutes <= Number(time))
      && (price === "any" || m.price <= Number(price))
      && (!query || m.name.toLowerCase().includes(query) || m.category.toLowerCase().includes(query)));
    if (sort === "low") return [...found].sort((a, b) => a.price - b.price);
    if (sort === "high") return [...found].sort((a, b) => b.price - a.price);
    if (sort === "quick") return [...found].sort((a, b) => a.prep_minutes - b.prep_minutes);
    return found;
  }, [menu, cat, saved, foodType, time, price, sort, query, favourites]);
  // Popular Now: the canteen's own tagged dishes first, then the rest of its menu.
  const popular = useMemo(() => [...menu.filter((m) => m.tag), ...menu.filter((m) => !m.tag)].slice(0, 6), [menu]);
  // Order Again: dishes from this user's own past orders that are still on the menu.
  const reorder = useMemo(() => {
    const seen = new Set<string>();
    const items: MenuItem[] = [];
    for (const order of orders) for (const line of order.lines ?? []) {
      const item = menuItemForLine(menu, line.name);
      if (item && !seen.has(item.id)) { seen.add(item.id); items.push(item); }
    }
    return items.slice(0, 8);
  }, [orders, menu]);
  const running = orders.find((o) => !isOrderFinished(displayedCustomerOrderStatus(o)));
  const qtyOf = (m: MenuItem) => cart.find((l) => l.item.id === m.id)?.qty ?? 0;
  const card = (m: MenuItem) => <FoodCard key={m.id} item={m} qty={qtyOf(m)} onOpen={onOpen} onAdd={onAdd} />;
  const filtersOn = foodType !== "all" || sort !== "default" || time !== "any" || price !== "any";

  if (view !== "home") return (
    <div className="oz-list">
      {!saved && (cat === "All" || query) && (
        <label className="oz-search">
          <Search aria-hidden="true" />
          <input type="search" aria-label="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} maxLength={50} placeholder="Search" autoFocus={intent === "search"} />
        </label>
      )}
      {(!saved || favourites.length > 0) && (
        <div className="oz-chips" role="group" aria-label="Filters">
          <button type="button" className={cn("oz-chip is-icon", filtersOn && "is-on")} aria-label={filtersOn ? "Clear filters" : "Filters"} disabled={!filtersOn} onClick={() => { setFoodType("all"); setSort("default"); setTime("any"); setPrice("any"); }}>{filtersOn ? <X aria-hidden="true" /> : <SlidersHorizontal aria-hidden="true" />}</button>
          <FilterChip label="Sort" value={sort} onChange={(v) => setSort(v as SortBy)} options={[["default", "Menu order"], ["low", "Price: low to high"], ["high", "Price: high to low"], ["quick", "Quickest first"]]} />
          {!saved && categories.length > 1 && <FilterChip label="Category" value={cat} onChange={setCat} options={[["All", "All dishes"], ...categories.map((c): [string, string] => [c, c])]} />}
          <FilterChip label="Food type" value={foodType} onChange={(v) => setFoodType(v as FoodType)} options={[["all", "Veg and non-veg"], ["veg", "Veg only"], ["nonveg", "Non-veg only"]]} />
          <FilterChip label="Price" value={price} onChange={setPrice} options={[["any", "Any price"], ["50", "Up to ₹50"], ["100", "Up to ₹100"], ["200", "Up to ₹200"]]} />
          <FilterChip label="Time" value={time} onChange={setTime} options={[["any", "Any time"], ["10", "10 min or less"], ["20", "20 min or less"]]} />
        </div>
      )}
      <section aria-label={saved ? "Favourites" : cat === "All" ? "All dishes" : cat}>
        {list.length
          ? <div className="fx-grid oz-stagger" key={`${cat}-${view}`}>{list.map(card)}</div>
          : saved && !filtersOn ? <Empty title="No favourites yet" text="Tap the heart on any dish to keep it here." action={<button type="button" className="rd-btn" onClick={() => goMenu("All")}>Browse the menu</button>} />
          : <Empty title={menu.length ? "No dishes found" : "Your canteen is getting ready"} text={menu.length ? "Try another search or choose a different filter." : `${canteen.name} hasn't published its menu yet. It will appear here live as soon as it does.`} />}
      </section>
    </div>
  );

  return (
    <div className="oz-home">
      <section className="oz-hero" aria-label="HUNGRY Z">
        <img className="oz-hero-plate" src={USER_ART.plate} alt="" />
        <div className="oz-hero-copy">
          <p className="oz-hero-big"><b>₹0</b><span>Platform<br />fee</span></p>
          <p className="oz-hero-sub">Order ahead, skip the queue and collect it hot!</p>
        </div>
        <div className="oz-hero-search">
          <button type="button" className="oz-search" onClick={() => goMenu("All", "search")}><Search aria-hidden="true" /><span>Search</span></button>
          <button type="button" className="oz-hero-filter" aria-label="Filter the menu" onClick={() => goMenu("All", "filter")}><SlidersHorizontal aria-hidden="true" /></button>
        </div>
      </section>

      {notice}

      {running && onOpenOrder && (
        <button type="button" className="oz-running" onClick={() => onOpenOrder(running)}>
          <span className="oz-running-icon"><ChefHat aria-hidden="true" /></span>
          <span className="min-w-0 flex-1"><b>{ORDER_LABELS[displayedCustomerOrderStatus(running)] ?? "In progress"}</b><em data-no-translate>{running.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</em></span>
          <OrderTimePill order={running} />
        </button>
      )}

      {events}

      {!menu.length ? (
        <>
          <section aria-label={canteen.name}><div className="hz-customer-template-banner"><CanteenDefaultBanner canteenName={canteen.name} universityName={canteen.university_name} onOrder={() => goMenu("All")} /></div></section>
          <Empty title="Your canteen is getting ready" text={`${canteen.name} hasn't published its menu yet. It will appear here live as soon as it does.`} />
        </>
      ) : (
        <>
          <section aria-label="Food Category">
            <div className="fx-cats oz-stagger">
              {categories.map((c) => {
                const pictured = menu.find((m) => m.category === c && foodImage(m.image));
                return (
                  <button key={c} type="button" onClick={() => goMenu(c)}>
                    <span>{pictured ? <img src={foodImage(pictured.image)} alt="" loading="lazy" decoding="async" /> : <CategoryArt category={c} />}</span>
                    <b data-no-translate>{c}</b>
                  </button>
                );
              })}
            </div>
          </section>

          <section aria-label="Popular Now">
            <div className="fx-head"><h2 className="fx-h">Popular Now</h2><button type="button" onClick={() => goMenu("All")}>See All</button></div>
            <div className="oz-pop oz-stagger">
              {popular.map((m) => (
                <article key={m.id}>
                  <div className="oz-pop-img">
                    <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => onOpen(m)}><FoodPhoto item={m} /></button>
                    {m.tag && <span data-no-translate className="rd-tag">{m.tag}</span>}
                    {onToggleFavourite && <FavouriteButton item={m} active={favourites.includes(m.id)} onToggle={onToggleFavourite} />}
                  </div>
                  <button type="button" onClick={() => onOpen(m)} className="oz-pop-copy">
                    <span><b data-no-translate>{m.name}</b><i><Clock aria-hidden="true" />{m.prep_minutes} min</i></span>
                    <span><em><VegMark veg={m.veg} /><span data-no-translate>{m.category}</span></em><strong>₹{m.price}</strong></span>
                  </button>
                </article>
              ))}
            </div>
          </section>

          {reorder.length > 0 && (
            <section aria-label="Order Again">
              <div className="fx-head"><h2 className="fx-h">Order Again</h2>{onSeeOrders && <button type="button" onClick={onSeeOrders}>My Orders</button>}</div>
              <div className="fx-again">
                {reorder.map((m) => (
                  <button key={m.id} type="button" onClick={() => onOpen(m)}>
                    <span className="fx-again-img"><FoodPhoto item={m} /></span>
                    <span className="min-w-0"><b data-no-translate>{m.name}</b><em>₹{m.price}</em></span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section aria-label="Today's Menu">
            <div className="fx-head"><h2 className="fx-h">Today's Menu</h2>{menu.length > 8 && <button type="button" onClick={() => goMenu("All")}>See All</button>}</div>
            <div className="fx-grid">{menu.slice(0, 8).map(card)}</div>
          </section>
        </>
      )}
    </div>
  );
}

function ItemDetail({ item, qty, onAdd, onBack, more, onOpen, canteenName, favourite = false, onToggleFavourite }: { item: MenuItem; qty: number; onAdd: (d: number) => void; onBack: () => void; more: MenuItem[]; onOpen: (i: MenuItem) => void; canteenName: string; favourite?: boolean; onToggleFavourite?: (i: MenuItem) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [wanted, setWanted] = useState(1);
  const [expanded, setExpanded] = useState(false);
  // The same limits as the cart: 20 of one dish, or what is left in stock.
  const room = Math.max(0, Math.min(20, item.stock ?? 20) - qty);
  const amount = Math.min(wanted, Math.max(1, room));
  const description = item.description ?? "";
  const longDescription = description.length > 220;
  const shownDescription = longDescription && !expanded ? `${description.slice(0, 210).trimEnd()}…` : description;
  useEffect(() => { root.current?.closest(".rd-sheet")?.scrollTo?.({ top: 0 }); }, [item.id]);
  return (
    <div className="rd-detail" ref={root}>
      <div className="rd-detail-hero">
        <PageHead tone="red" title="Details" onBack={onBack} right={onToggleFavourite && <FavouriteButton item={item} active={favourite} onToggle={onToggleFavourite} className="oz-round is-glass" />} />
        <div className="rd-detail-img"><SauceSplash className="rd-detail-splash" /><span><FoodPhoto item={item} /></span></div>
      </div>
      <div className="rd-detail-panel oz-stagger">
        <div className="rd-detail-head">
          <h3 data-no-translate className="rd-detail-title break-words">{item.name}</h3>
          <p className="rd-detail-meta">
            <span><VegMark veg={item.veg} /><span>{item.veg ? "Veg" : "Non-veg"}{item.tag && <> · <span data-no-translate>{item.tag}</span></>}</span></span>
            <span><Clock aria-hidden="true" />Ready in {item.prep_minutes} Min</span>
          </p>
        </div>
        <div className="rd-detail-buy">
          <span className="rd-detail-price">₹{item.price * amount}{amount > 1 && <small>₹{item.price} each</small>}</span>
          {item.stock !== 0 && <Stepper qty={amount} min={1} max={room} pad onAdd={(d) => setWanted(amount + d)} />}
        </div>
        {description && (
          <div>
            <h4 className="rd-detail-h">About this dish</h4>
            <p className="rd-detail-desc">
              <span data-no-translate>{shownDescription}</span>
              {longDescription && <button type="button" className="rd-detail-more" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "Read less" : "Read more"}</button>}
            </p>
          </div>
        )}
        <div>
          <h4 className="rd-detail-h">Pickup</h4>
          <p className="rd-detail-desc"><span data-no-translate>{item.counter || "Counter"}, {canteenName}</span>{item.stock != null && item.stock > 0 && item.stock <= 5 && <b className="rd-stock"> · {`Only ${item.stock} left`}</b>}{qty > 0 && <> · {qty} in your cart</>}</p>
        </div>
        {more.length > 0 && (
          <div>
            <h4 className="rd-detail-h">Add More Food</h4>
            <div className="rd-detail-more-list">
              {more.map((m) => <button key={m.id} type="button" onClick={() => onOpen(m)} aria-label={`${m.name}, ₹${m.price}`}><FoodPhoto item={m} /></button>)}
            </div>
          </div>
        )}
      </div>
      <div className="oz-sticky">
        {item.stock === 0 ? <span className="rd-soldout">Sold out</span> : <button type="button" disabled={room === 0} onClick={() => onAdd(amount)} className="rd-btn w-full">{room === 0 ? "Already in your cart" : "Add To Cart"}</button>}
      </div>
    </div>
  );
}

function Stepper({ qty, onAdd, min = 0, max = 99, vertical = false, pad = false }: { qty: number; onAdd: (d: number) => void; min?: number; max?: number; vertical?: boolean; pad?: boolean }) {
  return (
    <div className={cn("rd-stepper", vertical && "is-vertical")}>
      <button type="button" aria-label="Remove one" onClick={() => onAdd(-1)} disabled={qty <= min}><Minus aria-hidden="true" /></button>
      <span aria-live="polite">{pad ? String(qty).padStart(2, "0") : qty}</span>
      <button type="button" aria-label="Add one" onClick={() => onAdd(1)} disabled={qty >= max}><Plus aria-hidden="true" /></button>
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
    return `Payment failed: ${detail}. You can retry below, or order again and choose Pay at Counter.`;
  }
  return "Razorpay could not complete this payment. You can retry below, or order again and choose Pay at Counter.";
}

const PAYMENT_TIMED_OUT = "Payment wasn't completed within 5 minutes, so this order was cancelled. If money was deducted, don't pay again. We'll confirm your order, or our team will refund you.";

const COUNTER_TIMED_OUT = "The canteen didn't confirm a payment in time, so this order was cancelled. Nothing was charged.";

/** What to tell the customer once the payment has a final answer. */
function settledPayment(state: PaymentCheck["state"], atCounter = false): PayResult | null {
  if (state === "paid") return { ok: true, message: "Payment successful. Order received — your countdown has started." };
  if (state === "refunding") return { ok: false, message: "Your payment arrived after the time limit. Our team will refund it, so please don't pay again." };
  if (state === "cancelled") return { ok: false, message: atCounter ? COUNTER_TIMED_OUT : PAYMENT_TIMED_OUT };
  return null;
}
const UNCONFIRMED_PAYMENT = "We're still confirming your payment with Razorpay. Please don't pay again. Your order will update automatically.";

/**
 * Opens Razorpay, then lets the server confirm the payment before showing success. The result does
 * not depend on Razorpay's window: our server is asked as well, so a payment is still picked up when
 * the window crashes or the phone closes it while the customer is in their UPI app.
 */
function useRazorpayPay() {
  const verify = useServerFn(verifyRazorpayPayment);
  const reportFail = useServerFn(reportPaymentFailure);
  const check = useServerFn(checkOrderPayment);
  return useCallback(
    (p: CheckoutParams) =>
      new Promise<PayResult>((resolve) => {
        let settled = false;
        let verifying = false;
        let failureCheck: Promise<PayResult | null> = Promise.resolve(null);
        const finish = (result: PayResult) => {
          if (settled) return;
          settled = true;
          watch.stop();
          closeRazorpay();
          resolve(result);
        };
        const language = readStoredDashboardLanguage();
        const watch = watchPayment({
          check: () => check({ data: { orderId: p.orderId } }),
          onResolved: (result) => finish(settledPayment(result.state) ?? { ok: false, message: UNCONFIRMED_PAYMENT }),
          onLeave: () => finish({ ok: false, message: UNCONFIRMED_PAYMENT }),
          expiresIn: p.expiresIn,
          t: (text) => translateDashboardText(text, language),
        });
        openRazorpay(p, {
          onSuccess: async (r) => {
            if (settled) return;
            verifying = true;
            const confirmed = watch.confirm();
            try {
              const out = await verify({ data: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } });
              const result = out.state === "failed" ? { ok: false, message: "Payment failed. You can retry below." } : settledPayment(out.state);
              if (result) return finish(result);
            } catch { /* A dropped connection or slow capture: keep asking the server below. */ }
            await confirmed;
            finish({ ok: false, message: UNCONFIRMED_PAYMENT });
          },
          onFailed: async (paymentId, reason) => {
            failureCheck = (async () => {
              if (!paymentId) return { ok: false, message: failedPaymentMessage(reason) };
              try {
                const out = await reportFail({ data: { razorpayOrderId: p.razorpayOrderId, razorpayPaymentId: paymentId } });
                if (out.state === "failed") return { ok: false, message: failedPaymentMessage(out.failureReason ?? reason) };
                return settledPayment(out.state) ?? { ok: false, message: UNCONFIRMED_PAYMENT };
              } catch {
                return { ok: false, message: `${failedPaymentMessage(reason)} Check your order status before retrying if money was deducted.` };
              }
            })();
            // Razorpay keeps its window open so the customer can try another method.
            const result = await failureCheck;
            if (result?.ok) finish(result);
          },
          onDismiss: async () => {
            if (settled || verifying) return;
            verifying = true;
            const failure = await failureCheck;
            if (settled) return;
            // The customer may have paid and then closed the window, so ask before saying it wasn't paid.
            const last = await watch.confirm(6_000);
            if (last?.attempt?.status === "created" || last?.state === "processing" || !last) return finish({ ok: false, message: UNCONFIRMED_PAYMENT });
            finish(failure ?? { ok: false, message: "Payment not completed. You can pay or cancel from this order." });
          },
        }).catch((e) => finish({ ok: false, message: e instanceof Error ? e.message : "Couldn't open the payment window." }));
      }),
    [verify, reportFail, check],
  );
}

type LastChoice = { orderType: OrderType; method: PaymentMethod };
const isLastChoice = (value: unknown): value is LastChoice | null => value === null || (["dine_in", "parcel"].includes((value as LastChoice)?.orderType) && ["razorpay", "counter"].includes((value as LastChoice)?.method));

function Checkout({ cart, subtotal, ordering, closedMessage, subscribed, unlocked, planNote, onNeedSubscription, canteen, onAdd, onPlaced, onPaymentStarting, onClose }: { cart: CartLine[]; subtotal: number; ordering: boolean; canteen: Canteen; closedMessage: string; subscribed: boolean; unlocked: boolean; planNote: React.ReactNode; onNeedSubscription: () => void; onAdd: (i: MenuItem, d: number) => void; onPlaced: (id: string, message?: string) => void; onPaymentStarting: (id: string) => void; onClose: () => void }) {
  const [step, setStep] = useState<"products" | "purchase">("products");
  const [priceOpen, setPriceOpen] = useState(false);
  useScreenBack(step === "purchase", () => setStep("products"));
  const toTop = () => document.querySelector(".rd-sheet")?.scrollTo?.({ top: 0 });
  const place = useServerFn(placeOrder);
  const quote = useServerFn(quoteOrder);
  const cfgFn = useServerFn(getPaymentConfig);
  const pay = useRazorpayPay();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cfg, setCfg] = useState<{ onlineEnabled: boolean; testMode: boolean } | null>(null);
  // What the customer chose last time is chosen again.
  const [last, setLast] = useSessionState<LastChoice | null>("hungry-student-dashboard-checkout", null, isLastChoice);
  const [orderType, setOrderType] = useState<OrderType>(last?.orderType ?? "dine_in");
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
        if (c.onlineEnabled && last?.method !== "counter") setMethod("razorpay");
      })
      .catch(() => setCfg({ onlineEnabled: false, testMode: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  if (!cart.length) return <div className="fx-cart"><PageHead title="My Cart" onBack={onClose} /><Empty title="Cart is empty" text="Add something tasty from the menu." action={<button type="button" className="rd-btn" onClick={onClose}>Back to the menu</button>} /></div>;

  const discount = applied?.discount ?? 0;
  const parcelRate = Math.max(0, Number(canteen.parcel_charge) || 0);
  const parcelCharge = orderType === "parcel" ? parcelRate : 0;
  const total = subtotal - discount + parcelCharge;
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
    if (!subscribed) return onNeedSubscription();
    setBusy(true);
    try {
      const r = await place({ data: { lines, orderType, paymentMethod: method, couponCode: applied?.code ?? null, idempotencyKey: idemKey, parcelCharge } });
      setLast({ orderType, method });
      // A counter order opens its own page with the amount, the counter and the time left to pay.
      if (!r.payment) return onPlaced(r.orderId);
      onPaymentStarting(r.orderId);
      const res = await pay(r.payment);
      onPlaced(r.orderId, res.message);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not place order";
      // The server has the last word, for example when a plan ended a moment ago.
      if (isSubscriptionNeeded(message)) onNeedSubscription();
      else setErr(message);
    } finally {
      setBusy(false);
    }
  }

  const bill = (
    <div className="oz-bill">
      <h3>Bill Details</h3>
      <Row k="Product Price" v={`₹${subtotal}`} />
      {discount > 0 && <Row k="Coupon discount" v={`−₹${discount}`} />}
      {orderType === "parcel" && <Row k="Parcel Packaging Charge" v={`₹${parcelCharge}`} />}
      <Row k="Total Amount" v={`₹${total}`} bold />
    </div>
  );
  const alerts = (
    <>
      {err && <p role="alert" className="rd-form-error">{err}</p>}
      {!ordering && <p role="status" className="rd-warn">Orders are paused. {closedMessage}</p>}
      {unlocked && <p role="status" className="rd-notice">Your subscription is active. You can place your order now.</p>}
    </>
  );
  const count = cart.reduce((sum, l) => sum + l.qty, 0);
  // Sold out while it was in the cart: named here, not only refused when the order is placed.
  const short = cart.some((l) => l.item.stock != null && l.qty > l.item.stock);

  if (step === "products") return (
    <div className="fx-cart" key="products">
      <PageHead title="My Cart" onBack={onClose} right={<span className="oz-cart-btn" aria-hidden="true"><ShoppingCart /><i>{count}</i></span>} />
      <div className="fx-lines oz-stagger">
        {cart.map((l) => (
          <div key={l.item.id} className="fx-line">
            <span className="fx-line-img"><FoodPhoto item={l.item} /></span>
            <div className="min-w-0 flex-1">
              <p data-no-translate className="fx-line-name">{l.item.name}</p>
              <p className="fx-line-from"><span data-no-translate>{l.item.category}</span> · {l.item.prep_minutes} min</p>
              <p className="rd-price">₹{l.item.price}</p>
              {l.item.stock != null && l.qty > l.item.stock && <p role="alert" className="rd-stock">{l.item.stock > 0 ? `Only ${l.item.stock} left` : "Sold out. Please remove it."}</p>}
            </div>
            <Stepper vertical qty={l.qty} max={Math.min(20, l.item.stock ?? 20)} onAdd={(d) => onAdd(l.item, d)} />
          </div>
        ))}
        {applied ? (
          <div className="rd-coupon is-on">
            <TicketPercent aria-hidden="true" />
            <p className="min-w-0 flex-1"><b>{applied.code}</b><span>{applied.description || "Coupon applied"} · −₹{applied.discount}</span></p>
            <button type="button" onClick={() => setApplied(null)} className="rd-btn-outline">Remove</button>
          </div>
        ) : (
          <form className="rd-coupon" onSubmit={(e) => { e.preventDefault(); if (!checking && couponInput) void applyCoupon(); }}>
            <TicketPercent aria-hidden="true" />
            <input value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 20))} placeholder="Promo Code" aria-label="Coupon code" />
            <button type="submit" disabled={checking || !couponInput} className="rd-btn">{checking ? "Checking…" : "Apply Code"}</button>
          </form>
        )}
        {couponMsg && <p role="alert" className="rd-form-error">{couponMsg}</p>}
        {bill}
        {planNote}
        {alerts}
      </div>
      <div className="oz-sticky"><button type="button" disabled={short} onClick={() => { setStep("purchase"); toTop(); }} className="rd-btn w-full">Continue Order</button></div>
    </div>
  );

  return (
    <div className="fx-cart" key="purchase">
      <PageHead title="Payment" onBack={() => { if (!busy) { setStep("products"); toTop(); } }} />
      <div className="fx-lines oz-stagger">
        <div>
          <h3 className="fx-h">Order Type</h3>
          <div className="fx-pay" role="radiogroup" aria-label="Order type">
            {(["dine_in", "parcel"] as const).map((t) => (
              <button key={t} type="button" role="radio" onClick={() => setOrderType(t)} aria-checked={orderType === t} className="fx-pay-row">
                <i aria-hidden="true" />
                <span className="min-w-0 flex-1"><span>{ORDER_TYPE_LABELS[t]}</span><small>{ORDER_TYPE_HINTS[t]}</small></span>
                {t === "parcel" && parcelRate > 0 && <span className="fx-pay-charge">+ ₹{parcelRate}</span>}
                {t === "dine_in" ? <UtensilsCrossed className="fx-pay-type" aria-hidden="true" /> : <Package className="fx-pay-type" aria-hidden="true" />}
              </button>
            ))}
            {parcelCharge > 0 && <p className="fx-note">{`A parcel packaging charge of ₹${parcelCharge} is added to this order.`}</p>}
          </div>
        </div>
        <div>
          <h3 className="fx-h">Payment Method</h3>
          <div className="fx-pay" role="radiogroup" aria-label="Payment method">
            {methods.map((m) => (
              <button key={m} type="button" role="radio" onClick={() => setMethod(m)} aria-checked={method === m} className="fx-pay-row">
                <i aria-hidden="true" />
                <span className="min-w-0 flex-1"><span>{PAYMENT_METHOD_LABELS[m]}</span>{cfg?.testMode && m === "razorpay" && <em className="rd-pill">TEST MODE</em>}<small>{PAYMENT_METHOD_HINTS[m]}</small></span>
                {m === "razorpay" ? <span className="fx-pay-marks" aria-hidden="true"><b>UPI</b><CreditCard /><Wallet /></span> : <span className="fx-pay-marks" aria-hidden="true"><Store /></span>}
              </button>
            ))}
            {method === "razorpay"
              ? <p className="fx-note">You enter your UPI or card details in Razorpay's secure window after you tap Place Order. HUNGRY Z never sees them.</p>
              : <p className="fx-note">Your order is held for 30 minutes, or until the canteen closes. Pay at the counter in that time. Your food is prepared after the canteen confirms your payment.</p>}
            {cfg && !cfg.onlineEnabled && <p className="fx-note">Online payment isn't available at the moment.</p>}
          </div>
        </div>
        <div className="oz-pickup">
          <h3><MapPin aria-hidden="true" />Pickup Location</h3>
          <WalkMap canteenId={canteen.id} canteenName={canteen.name} />
          <p><b data-no-translate>{canteen.name}</b><span data-no-translate>{canteen.university_name} · {canteen.campus_location}</span></p>
        </div>
        <div className="oz-amount">
          <div><b>Total Amount</b><button type="button" aria-expanded={priceOpen} onClick={() => setPriceOpen((v) => !v)}>{priceOpen ? "Hide price details" : "See price details"}</button></div>
          <strong>₹{total}</strong>
        </div>
        {priceOpen && bill}
        {method === "razorpay" && <p className="rd-notice" role="note">{PAYMENT_NOTICE}</p>}
        {alerts}
      </div>
      <div className="oz-sticky">
        <button type="button" disabled={busy || !ordering || !cfg} onClick={submit} className="rd-btn w-full">
          {!ordering ? "Orders paused" : busy ? (method === "razorpay" ? "Opening payment…" : "Placing order…") : "Place Order"}
        </button>
      </div>
    </div>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return <div className={cn("rd-row", bold && "is-total")}><span>{k}</span><span>{v}</span></div>;
}

/** Nothing more will happen to the food of this order. */
const isOrderFinished = (status: string) => ["collected", "uncollected", "cancelled"].includes(status);

function displayedCustomerOrderStatus(order: Order) {
  if (order.status === "cancelled") return "cancelled";
  // Only the canteen's Mark Collected completes an order. Older printed-bill orders that the
  // customer already confirmed stay completed.
  if (order.completion_workflow === "printed" && order.food_received_confirmed_at) return "collected";
  return order.status;
}

function OrdersTab({ orders, menu, onOpen, onBrowse }: { orders: Order[]; menu: MenuItem[]; onOpen: (o: Order) => void; onBrowse?: () => void }) {
  if (!orders.length) return <div className="oz-list"><Empty title="No orders yet" text="Your orders, countdowns and pickup codes will show up here." action={onBrowse && <button type="button" className="rd-btn" onClick={onBrowse}>Browse the menu</button>} /></div>;
  const card = (o: Order) => {
    const status = displayedCustomerOrderStatus(o);
    const first = o.lines[0];
    const photo = first ? menuItemForLine(menu, first.name) : null;
    const itemCount = o.lines.reduce((sum, l) => sum + l.qty, 0);
    return (
      <button key={o.id} type="button" onClick={() => onOpen(o)} data-status={status} className="rd-order-card w-full min-w-0 text-left">
        <span className="rd-order-thumb">{photo ? <FoodPhoto item={photo} className="h-full w-full object-cover" /> : <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />}</span>
        <span className="rd-order-main">
          <span data-no-translate className="rd-order-lines line-clamp-2">{o.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</span>
          <span className="rd-order-meta"><span data-no-translate>{o.order_number}</span> · {itemCount} {itemCount === 1 ? "item" : "items"} · {orderPaymentStatusLabel(o.payment_status, o.status)}</span>
          <span className="rd-order-foot">
            <span className="rd-order-price">₹{o.total}</span>
            {!isOrderFinished(status) && <OrderTimePill order={o} />}
            <span className="rd-status" data-status={status}>{ORDER_LABELS[status] ?? status}</span>
          </span>
        </span>
      </button>
    );
  };
  const active = orders.filter((o) => !isOrderFinished(displayedCustomerOrderStatus(o)));
  const past = orders.filter((o) => !active.includes(o));
  return (
    <div className="oz-list">
      {active.length > 0 && (
        <section aria-label="In progress">
          <h2 className="fx-h">In Progress</h2>
          <div className="oz-orders oz-stagger">{active.map(card)}</div>
        </section>
      )}
      {past.length > 0 && (
        <section aria-label="Past orders">
          <h2 className="fx-h">Past Orders</h2>
          <div className="oz-orders oz-stagger">{past.map(card)}</div>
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

/** The time an unpaid counter order is kept until, as the server set it. */
function heldUntil(order: Order) {
  return new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + counterSecondsLeft(order) * 1000));
}

function OrderTimePill({ order }: { order: Order }) {
  const counting = (order.status === "placed" || order.status === "preparing") && displayedCustomerOrderStatus(order) !== "collected";
  const toPay = needsCounterPayment(order);
  const now = useNowTicker(counting || order.status === "ready");
  const collectLeft = collectSecondsLeft(order, now);
  if (toPay) return <span className="rd-pill shrink-0"><Clock className="h-3 w-3" /><span>Held until</span> <span data-no-translate>{heldUntil(order)}</span></span>;
  if (collectLeft !== null) return <span className="rd-pill shrink-0 tabular-nums" role="timer"><Clock className="h-3 w-3" />{collectLeft > 0 ? <><span>Collect within</span> <span data-no-translate>{clockText(collectLeft)}</span></> : "Collect now"}</span>;
  if (!counting) return <span className="rd-pill shrink-0"><Clock className="h-3 w-3" />{order.prep_minutes} min</span>;
  const remaining = customerCountdownEnd(order) - now;
  const late = lateFood(order, now);
  if (late && late.phase !== "more-time") return <span className="rd-pill shrink-0 tabular-nums" role="timer"><Clock className="h-3 w-3" />{late.left ? <><span>A little longer</span> <span data-no-translate>{clockText(late.left)}</span></> : "Your food is late"}</span>;
  if (remaining <= 0) return <span className="rd-pill shrink-0"><Clock className="h-3 w-3" />Preparing</span>;
  return <span className="rd-pill shrink-0 tabular-nums" role="timer"><Clock className="h-3 w-3" />{formatCountdown(remaining)}</span>;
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
    const backup = liveBackup(() => void loadRefund());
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
      .subscribe(backup.status);
    return () => { active = false; backup.stop(); supabase.removeChannel(channel); };
  }, [order?.user_id, orderId]);

  return (
    <div className="hz-customer-app hz-rd min-h-screen">
      <TapRipple />
      <div className="oz-qr">
        {currentOrder ? (
          <OrderDetail order={currentOrder} onBack={() => navigate({ to: "/app", replace: true })} canteenName={currentOrder.canteen_name ?? "Canteen"} refund={refund} refundStatusReady={refundStatusReady} notice={notice} onNotice={setNotice} onOrderUpdated={setCurrentOrder} onHome={() => navigate({ to: "/app", replace: true })} />
        ) : (
          <><PageHead title="Order Details" onBack={() => navigate({ to: "/app", replace: true })} /><p className="p-8 text-center text-sm text-muted-foreground" role="status">{message || "Loading secure order details…"}</p></>
        )}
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

function OrderCountdown({ order, canteenName }: { order: Order; canteenName: string }) {
  const syncDue = useServerFn(syncDueOrders);
  const counting = order.status === "placed" || order.status === "preparing";
  const end = customerCountdownEnd(order);
  const now = useNowTicker(counting || order.status === "ready");
  const totalMs = (Math.max(1, Number(order.prep_minutes) || 1) + Math.max(0, Number(order.prep_delay_minutes) || 0)) * 60_000;
  const remaining = end - now;
  // Only the canteen says that the food is ready. When the estimate is over, 10 more minutes run.
  const timeUp = order.status === "ready";
  const almost = counting && remaining <= 0;
  // Nobody tapped Ready in time: extra minutes first, then the customer's choice (LateChoice below).
  const lateState = lateFood(order, now);
  const slow = lateState && lateState.phase !== "more-time" ? lateState : null;
  const collectLeft = timeUp ? collectSecondsLeft(order, now) ?? 0 : 0;
  const late = timeUp && collectLeft === 0;
  const progress = timeUp ? (late ? 1 : collectLeft / COLLECT_SECONDS) : slow ? 1 - slow.left / LATE_SECONDS : Math.min(1, Math.max(0, 1 - remaining / totalMs));
  const delayed = Math.max(0, Number(order.prep_delay_minutes) || 0);
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const readyTime = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(end));
  const counter = order.counter || "the counter";

  // The moment the estimate or the extra time ends, the server reminds the canteen. A database job does the same if the
  // app is closed.
  const over = almost ? slow?.phase ?? "over" : "";
  useEffect(() => {
    if (over) void syncDue().catch(() => null);
  }, [over, syncDue]);

  return (
    <section className="oz-track" aria-label="Preparation countdown" data-state={timeUp ? "ready" : "preparing"}>
      <WalkMap canteenId={order.canteen_id} canteenName={canteenName} className="is-tall" />
      <div className="oz-eta">
        <span className="oz-eta-icon" aria-hidden="true">
          <svg viewBox="0 0 44 44"><circle cx="22" cy="22" r={radius} /><circle cx="22" cy="22" r={radius} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} /></svg>
          {timeUp ? <Check strokeWidth={3} /> : <ChefHat />}
        </span>
        <div>
          <p>{late ? "You can still collect it" : timeUp ? "Food ready. Collect within" : slow ? slow.phase === "choose" ? "Sorry, your food is late" : "A little longer" : almost ? "Order status" : "Estimated time"}</p>
          <b role="timer" aria-live="off">{late ? "Collect now" : timeUp ? clockText(collectLeft) : slow ? slow.left ? clockText(slow.left) : "Preparing" : almost ? "Preparing" : formatCountdown(remaining)}</b>
        </div>
      </div>
      <p className="oz-track-note" role={timeUp ? "status" : undefined}>
        {late
          ? <><b>Your order is still waiting</b> <span>Please collect it now, before the canteen closes. Show your pickup code at</span> <strong data-no-translate>{counter}</strong>.</>
          : timeUp
          ? <><b>Time to Collect Your Order</b> Please collect it from <strong data-no-translate>{counter}</strong> and show your pickup code.{order.collect_by && <> <span>If you are late, it waits for you until the canteen closes.</span></>}</>
          : slow ? slow.phase === "choose"
            ? <><b>Your food is still not ready</b> <span>We asked the canteen. We’ll tell you the moment it is ready.</span></>
            : <><b>Your food is taking a little longer</b> <span>We asked the canteen. We’ll tell you the moment it is ready.</span></>
          : almost ? <><b>Preparing your food</b> <span>The canteen will tell you the moment you can collect it.</span></>
          : <><b>Preparing your food</b> Ready by about <strong>{readyTime}</strong> IST. We’ll notify you when it’s time to collect.</>}
        {!timeUp && !almost && delayed > 0 && <em role="status">The canteen added {delayed} min — your food needs a little more time.</em>}
      </p>
    </section>
  );
}

/** Paid food that is late: wait longer, or cancel and ask for the money back. The food may be ready without anyone tapping Ready. */
function LateChoice({ order, onChanged }: { order: Order; onChanged: (message: string) => Promise<void> }) {
  const choose = useServerFn(chooseForLateOrder);
  const now = useNowTicker(true);
  const late = lateFood(order, now);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!late || late.phase === "extra") return null;
  async function cancel() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await choose({ data: { orderId: order.id, choice: "cancel" } });
      setAsking(false);
      await onChanged("Order cancelled. Your refund request was sent.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      await onChanged("");
    } finally { setBusy(false); }
  }
  return (
    <section className="rd-warn grid gap-2.5 text-sm" aria-label="Your food is late">
      {asking ? <>
        <p className="font-semibold">Cancel this order?</p>
        <p className="text-xs leading-relaxed text-muted-foreground">The canteen will stop making it. Our team reviews your refund request of the full amount and tells you the decision.</p>
        <button type="button" className="rd-btn w-full" disabled={busy} onClick={() => void cancel()}>{busy ? "Cancelling…" : "Yes, cancel and request refund"}</button>
        <button type="button" className="rd-btn-outline w-full" disabled={busy} onClick={() => setAsking(false)}>Go back</button>
      </> : <>
        <p className="font-semibold">You can wait, or cancel and ask for a full refund.</p>
        <p className="text-xs leading-relaxed text-muted-foreground">It may already be at the counter. You can ask there and show your pickup code.</p>
        <button type="button" className="rd-btn-outline w-full" onClick={() => setAsking(true)}>Cancel & Request Full Refund</button>
      </>}
      {error && <p role="alert" className="rd-form-error">{error}</p>}
    </section>
  );
}

/** Vertical order timeline built only from this order's real status and server timestamps. */
function OrderTimeline({ order }: { order: Order }) {
  const status = displayedCustomerOrderStatus(order);
  const time = (value?: string | null) => value ? new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value)) : "";
  const uncollected = status === "uncollected";
  const ready = status === "ready" || status === "collected" || uncollected;
  const online = order.payment_method === "razorpay";
  const paid = order.payment_status === "paid";
  const steps: [string, string, "done" | "now" | "next"][] = [
    ["Order Accepted", time(order.created_at), "done"],
    ...(online || paid ? [[paid ? "Payment Confirmed" : "Confirming Payment", time(order.paid_at), paid ? "done" : "now"] as [string, string, "done" | "now"]] : []),
    ["Preparing Food", ready ? time(order.preparing_started_at) : `${order.prep_minutes} min`, ready ? "done" : online && !paid ? "next" : "now"],
    ["Ready to Collect", ready ? time(order.ready_at) : customerCountdownEnd(order) > Date.now() ? time(new Date(customerCountdownEnd(order)).toISOString()) : "", status === "collected" || uncollected ? "done" : ready ? "now" : "next"],
    [uncollected ? "Not Collected" : "Collected", status === "collected" ? time(order.food_received_confirmed_at) : "", status === "collected" ? "done" : uncollected ? "now" : "next"],
  ];
  return (
    <ol className="oz-timeline" aria-label="Order progress">
      {steps.map(([label, at, state]) => (
        <li key={label} data-state={state} aria-current={state === "now" ? "step" : undefined}><i aria-hidden="true">{state === "done" && <Check strokeWidth={3} />}</i><span>{label}</span><time>{at}</time></li>
      ))}
    </ol>
  );
}

/** The celebration page shown once, straight after an order goes through. */
/** The countdown, items and total, so everything needed at the counter is on the first screen. */
function OrderConfirmedSummary({ order }: { order: Order }) {
  const counting = order.status === "placed" || order.status === "preparing";
  const now = useNowTicker(counting || order.status === "ready");
  const left = Math.max(0, Math.ceil((customerCountdownEnd(order) - now) / 1000));
  const collectLeft = collectSecondsLeft(order, now);
  const late = lateFood(order, now);
  const [label, value, clock] = counting && left > 0 ? ["Ready in", clockText(left), true]
    : late?.left ? ["A little longer", clockText(late.left), true]
    : counting ? ["Order status", late ? "Your food is late" : "Preparing", false]
    : collectLeft ? ["Collect within", clockText(collectLeft), true]
    : ["Order status", collectLeft === 0 ? "Collect now" : ORDER_LABELS[displayedCustomerOrderStatus(order)] ?? "In progress", false];
  return (
    <div className="oz-confirmed-sum">
      <p><span>{label}</span><b role="timer" data-no-translate={clock ? true : undefined}>{value}</b></p>
      {order.lines.map((line, index) => <p key={index} data-no-translate><span>{line.qty} × {line.name}</span><b>₹{line.price * line.qty}</b></p>)}
      {Number(order.parcel_charge) > 0 && <p><span>Parcel Packaging Charge</span><b data-no-translate>₹{order.parcel_charge}</b></p>}
      <p className="is-total"><span>Total Amount</span><b data-no-translate>₹{order.total}</b></p>
    </div>
  );
}

function OrderConfirmed({ order, onTrack, onHome }: { order: Order; onTrack: () => void; onHome: () => void }) {
  const canChoose = lateFood(order, useNowTicker(true))?.phase === "choose";
  return (
    <div className="oz-confirmed">
      <motion.div className="oz-confirmed-in" initial={{ opacity: 0, filter: "blur(14px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} transition={{ duration: 0.6, ease: "easeOut" }}>
        <ConfirmedBoxArt />
        <h2>Order Confirmed</h2>
        <p role="status">{canChoose ? "You can wait, or cancel and ask for a full refund." : order.payment_method === "counter" ? "The canteen confirmed your payment. Your countdown has started." : order.payment_status === "paid" && order.total > 0 ? "Payment successful. Order received — your countdown has started." : "Your order has been placed successfully."}</p>
        <p>Order <b data-no-translate>{order.order_number}</b> · Pickup code <b data-no-translate>{order.pickup_code}</b></p>
        {order.counter && <p><span>Counter Name:</span> <b data-no-translate>{order.counter}</b></p>}
        <OrderConfirmedSummary order={order} />
        <motion.span className="oz-confirmed-tick" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 17, delay: 0.35 }} aria-hidden="true"><Check strokeWidth={2.4} /></motion.span>
      </motion.div>
      <div className="oz-sticky is-two">
        <button type="button" onClick={onTrack} className="rd-btn-outline w-full">Track Order</button>
        <button type="button" onClick={onHome} className="rd-btn w-full">Back to Home</button>
      </div>
    </div>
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
        {Number(order.parcel_charge) > 0 && <div className="flex justify-between gap-3 text-muted-foreground"><span>Parcel Packaging Charge</span><span className="shrink-0">&#8377;{order.parcel_charge}</span></div>}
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
    <section className="oz-bill text-center" aria-labelledby="food-experience-title">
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

function OrderDetail({ order, canteenName, menu = [], refund, refundStatusReady, notice, onNotice, onOrderUpdated, onHome, onBack }: { order: Order; canteenName: string; menu?: MenuItem[]; refund: Refund | null; refundStatusReady: boolean; notice: string; onNotice: (m: string) => void; onOrderUpdated?: (order: Order) => void; onHome?: () => void; onBack: () => void }) {
  const resume = useServerFn(resumePayment);
  const reloadOrder = useServerFn(getOwnOrderDetails);
  const checkPayment = useServerFn(checkOrderPayment);
  const cancel = useServerFn(cancelPendingOrder);
  const pay = useRazorpayPay();
  const [busy, setBusy] = useState(false);
  const [support, setSupport] = useState<null | { mode: "student-report"; category: "Order issue" | "Feedback" }>(null);
  const trackingStatus = displayedCustomerOrderStatus(order);
  const awaiting = order.status === "pending_payment";
  const cancelled = order.status === "cancelled";
  const collected = trackingStatus === "collected";
  const uncollected = trackingStatus === "uncollected";
  const finished = collected || uncollected;
  const atCounter = order.payment_method === "counter";
  const paid = order.payment_status === "paid";
  // Bills are only for money that was received.
  const billable = isPaymentLocked(order);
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
      paymentStatus: orderPaymentStatusLabel(order.payment_status, order.status),
      lines: order.lines,
      subtotal: order.subtotal,
      discount: order.discount,
      parcelCharge: order.parcel_charge ?? 0,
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
    const { state, payment } = await resume({ data: { orderId: order.id } });
    const result = payment ? await pay(payment) : settledPayment(state) ?? { ok: false, message: UNCONFIRMED_PAYMENT };
    onNotice(result.message);
    await reload();
    return result.message;
  }

  async function reload() {
    try {
      const { order: freshOrder } = await reloadOrder({ data: { orderId: order.id } });
      onOrderUpdated?.(freshOrder as unknown as Order);
    } catch { /* Keep the visible status; realtime updates can still refresh it. */ }
  }

  // Time left to pay, from the server so a wrong phone clock doesn't matter.
  const [payBy, setPayBy] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const secondsToPay = payBy === null ? null : Math.max(0, Math.ceil((payBy - now) / 1000));
  useEffect(() => {
    if (!awaiting || payBy === null) return;
    const tick = window.setInterval(() => setNow(Date.now()), 500);
    // Cancelled on the server at the limit: show it straight away.
    const end = window.setTimeout(() => void recheck.current(), Math.max(0, payBy - Date.now()) + 300);
    return () => { window.clearInterval(tick); window.clearTimeout(end); };
  }, [awaiting, payBy]);
  // A cancelled order can still be paid a moment later in the UPI app.
  const mayStillBePaid = cancelled && order.payment_method === "razorpay" && ["pending", "failed"].includes(order.payment_status)
    && Date.now() - new Date(order.created_at).getTime() < 15 * 60_000;

  // An unpaid order on screen keeps checking for a payment that finished outside the app.
  const recheck = useRef(async () => {});
  recheck.current = async () => {
    if (busy || document.visibilityState === "hidden") return;
    const result = await checkPayment({ data: { orderId: order.id } }).catch(() => null);
    if (result?.state === "unpaid") setPayBy(Date.now() + result.secondsLeft * 1000);
    if (result?.state === "cancelled" && order.status === "cancelled") return;
    const settledResult = result && settledPayment(result.state, atCounter);
    if (!settledResult) return;
    onNotice(settledResult.message);
    await reload();
  };
  useEffect(() => {
    if (!awaiting && !mayStillBePaid) return;
    const ask = () => void recheck.current();
    ask();
    const timer = window.setInterval(ask, 10_000);
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("online", ask);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("online", ask);
    };
  }, [awaiting, mayStillBePaid, order.id]);

  const summary = (
    <dl className="rd-order-summary">
      <div><dt>{paid ? "Amount paid" : "Amount"}</dt><dd className="rd-price">&#8377;{order.total}</dd></div>
      {order.counter && <div><dt>Counter Name</dt><dd data-no-translate>{order.counter}</dd></div>}
      <div><dt>Items</dt><dd>{itemCount} {itemCount === 1 ? "item" : "items"}</dd></div>
      <div><dt>Order ID</dt><dd className="font-mono" data-no-translate>{order.order_number}</dd></div>
      <div><dt>Payment</dt><dd>{orderPaymentMethodLabel(order.payment_method)} · {orderPaymentStatusLabel(order.payment_status, order.status)}</dd></div>
      <div><dt>Order type</dt><dd>{ORDER_TYPE_LABELS[order.order_type as OrderType] ?? "Dine In"}</dd></div>
      <div><dt>Placed</dt><dd>{placedAt}</dd></div>
    </dl>
  );

  /** Late food has its own choice, so the usual note about paid orders would only confuse. */
  const canChoose = ["choose", "more-time"].includes(lateFood(order)?.phase ?? "");
  const actions = (
    <div className="grid gap-2.5">
      {billable && <button type="button" onClick={() => void downloadBill()} className="rd-btn-outline w-full"><Download className="h-4 w-4" aria-hidden="true" />View Invoice</button>}
      {(awaiting || cancelled || uncollected) && <button type="button" onClick={() => setSupport({ mode: "student-report", category: "Order issue" })} className="rd-btn-outline w-full"><MessageSquareWarning className="h-4 w-4" aria-hidden="true" />Something Wrong?</button>}
      {onHome && <button type="button" onClick={onHome} className="rd-btn w-full">Back to Home</button>}
    </div>
  );

  const refundPanel = (
    <>
      {refund && !cancelled && <div className="rd-notice text-sm"><RefundProgress refund={refund} number={order.order_number} /></div>}
      {!refund && billable && !canChoose && (
        <div className="rd-notice text-sm">
          <p className="font-semibold">{collected ? "Something Wrong?" : "Paid orders can’t be cancelled"}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{collected ? "If something went wrong, ask for a refund here. HUNGRY Z reviews every request and tells you the decision." : "Uncollected orders are not refunded automatically. If something went wrong, ask for a refund here. HUNGRY Z reviews every request and tells you the decision."}</p>
          {refundStatusReady && <RefundRequest key={order.id} purchase={{ orderId: order.id }} number={order.order_number} />}
        </div>
      )}
    </>
  );

  const supportDialog = support && <FeedbackDialog design="user" mode={support.mode} initialCategory={support.category} initialOrderId={order.order_number} onClose={() => setSupport(null)} />;
  const noticeBox = notice && !cancelled && <p className="rd-notice" role="status">{notice}</p>;

  if (!awaiting && !cancelled) {
    return (
      <div className="fx-order">
        <PageHead title={finished ? "Order Details" : "Track Order"} onBack={onBack} />
        {!finished && <OrderCountdown order={order} canteenName={canteenName} />}
        <div className={cn("oz-order-sheet oz-stagger", finished && "is-flat")}>
          {!finished && paid && <LateChoice order={order} onChanged={async (message) => { if (message) onNotice(message); await reload(); }} />}
          {collected && (
            <div className="oz-done">
              <span aria-hidden="true"><Check strokeWidth={2.4} /></span>
              <h2>Order Completed</h2>
              <p>Your order has been collected. Thank you for using HUNGRY Z.</p>
            </div>
          )}
          {uncollected && (
            <div className="rd-warn text-sm">
              <p className="font-semibold">Order Not Collected</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">This order was not collected before the canteen closed.</p>
            </div>
          )}
          {noticeBox}
          <div className="oz-canteen">
            <span aria-hidden="true"><Store /></span>
            <p className="min-w-0 flex-1"><b data-no-translate>{canteenName}</b><em>Collect at <span data-no-translate>{order.counter || "the canteen counter"}</span></em></p>
            {!finished && <button type="button" onClick={() => setSupport({ mode: "student-report", category: "Order issue" })} aria-label="Report a problem with this order" title="Something wrong?"><MessageSquareWarning aria-hidden="true" /></button>}
          </div>
          {!finished && (
            <div className="rd-pickup-card">
              <div><p className="rd-pickup-label">Pickup code</p><p className="rd-pickup-note">{order.counter ? <><span>Show it at</span> <b data-no-translate>{order.counter}</b></> : "Show it at the counter"}</p></div>
              <p className="rd-pickup-code">{order.pickup_code}</p>
              {isOrderReference(order.id) && <span className="rd-pickup-qr"><QRCodeSVG value={pickupQrText(order.id, order.pickup_code)} size={112} marginSize={1} level="M" title="Pickup QR" /><small>Or let the canteen scan this</small></span>}
            </div>
          )}
          <OrderTimeline order={order} />
          {collected && <OrderExperienceRating order={order} onFeedback={() => setSupport({ mode: "student-report", category: "Feedback" })} />}
          <div className="oz-bill">
            <h3>Your Items</h3>
            <OrderItemsList order={order} menu={menu} />
          </div>
          {summary}
          {!paid && !finished && <p className="rd-notice">{atCounter ? `Pay ₹${order.total} at the counter before collecting.` : "We’re confirming your payment with Razorpay."}</p>}
          {refundPanel}
          {actions}
        </div>
        {supportDialog}
      </div>
    );
  }

  return (
    <div className="fx-order">
      <PageHead title="Order Details" onBack={onBack} />
      <div className="oz-order-sheet is-flat oz-stagger">
      {noticeBox}
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">Order ID</p>
        <p className="mt-1 truncate text-xl font-bold">{order.order_number}</p>
        <p className="mt-1 flex flex-wrap gap-x-1 text-xs text-muted-foreground"><span data-no-translate>{canteenName}</span><span aria-hidden="true">·</span><span>{placedAt} IST</span><span aria-hidden="true">·</span><span>{orderPaymentStatusLabel(order.payment_status, order.status)}</span></p>
      </div>
      {awaiting && atCounter ? (
        <>
          <div className="rd-pickup-card">
            <div><p className="rd-pickup-label">Held until</p><p className="rd-pickup-note"><span>Pay at</span> <b data-no-translate>{order.counter || canteenName}</b></p></div>
            <p className="rd-pickup-code is-time" data-no-translate>{heldUntil(order)}</p>
          </div>
          <div className="oz-bill">
            <h3>{`Pay ₹${order.total} at the counter`}</h3>
            <p className="text-sm text-muted-foreground">Go to the counter, show your Order ID and pay the canteen directly. Your food is prepared after the canteen confirms your payment. Your pickup code appears here then.</p>
            <p className="mt-2 text-sm text-muted-foreground">There is no hurry. If you don’t pay by then, the order is cancelled and nothing is charged.</p>
            <button type="button" disabled={busy} onClick={() => run(async () => { await cancel({ data: { orderId: order.id } }); await reload(); return "Order cancelled. Nothing was charged."; })} className="rd-btn-outline mt-4 w-full disabled:opacity-50">Cancel order</button>
          </div>
          {summary}
        </>
      ) : awaiting ? (
        <div className="oz-bill">
          <p className="text-sm font-semibold">{order.payment_status === "failed" ? "Your last payment attempt failed." : "This order is waiting for payment."}</p>
          <p className="mt-1 text-xs text-muted-foreground">The kitchen starts once Razorpay confirms your payment. Unpaid orders are cancelled after 5 minutes.</p>
          {secondsToPay !== null && <p className="mt-2 text-sm font-semibold" role="timer">Time left to pay: <span className="tabular-nums" data-no-translate>{Math.floor(secondsToPay / 60)}:{String(secondsToPay % 60).padStart(2, "0")}</span></p>}
          <p className="mt-2 text-xs text-muted-foreground">If money was deducted but this order is still not confirmed, do not pay again. Email <a href="mailto:official@flamesone.com" className="text-primary-bright underline">official@flamesone.com</a> with your Order ID and payment reference or UPI transaction ID.</p>
          <p className="rd-notice mt-3 text-xs" role="note">{PAYMENT_NOTICE}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={busy || secondsToPay === 0} onClick={() => run(payPendingOrder)} className="rd-btn min-h-10 px-5 text-xs">{order.payment_status === "failed" ? "Try again" : `Pay ₹${order.total} now`}</button>
            <button disabled={busy} onClick={() => run(async () => { const result = await cancel({ data: { orderId: order.id } }); await reload(); return result.notificationsSent === false ? "Order cancelled. Nothing was charged, but an email update could not be delivered." : "Order cancelled. Nothing was charged."; })} className="rd-btn-outline min-h-10 px-5 text-xs disabled:opacity-50">Cancel order</button>
          </div>
        </div>
      ) : (
        <div className="rd-warn text-sm">
          <p className="font-semibold">{order.cancel_reason === "sold_out" ? "The canteen could not make this order." : order.cancel_reason === "canteen_late" ? "You cancelled this order because it was late." : "This order was cancelled."}</p>
          {order.cancel_reason === "sold_out" && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Sorry about that. The canteen cancelled it, and your money comes back to you.</p>}
          {order.cancel_reason === "canteen_late" && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Sorry about the long wait. We asked for a refund of the full amount.</p>}
          {atCounter && !billable && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{order.cancel_reason === "payment_timeout" ? COUNTER_TIMED_OUT : order.cancel_reason === "canteen" ? "The canteen cancelled this order before it was paid. Nothing was charged." : "This order was cancelled before it was paid. Nothing was charged."}</p>}
          {!atCounter && ["pending", "failed"].includes(order.payment_status) && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Payment wasn&apos;t received. If money was deducted, don&apos;t pay again. We&apos;ll confirm your order, or our team will refund you.</p>}
          {refundStatusReady && billable && (
            <div className="mt-2">
              {refund ? <RefundProgress refund={refund} number={order.order_number} /> : <p className="text-xs leading-relaxed text-muted-foreground">We’re checking the refund for this order. Need help? Email official@flamesone.com with your Order ID.</p>}
            </div>
          )}
        </div>
      )}
      <div className="oz-bill">
        <h3>Your Items</h3>
        <OrderItemsList order={order} menu={menu} />
      </div>
      {actions}
      </div>
      {supportDialog}
    </div>
  );
}


const HUNGRY_SUPPORT_EMAIL = "official@flamesone.com";
const HUNGRY_SITE_URL = "https://hungryz.in";
const HUNGRY_APP_VERSION = "1.0.0";
const LEGAL_ICONS: Record<LegalPath, typeof User> = { "/privacy": ShieldCheck, "/terms": FileText, "/refund-policy": RotateCcw, "/payment-policy": CreditCard, "/cookie-policy": Cookie, "/canteen-owner-terms": Store, "/data-retention": Trash2, "/disclaimer": Info, "/grievance": MessageSquare };
const aboutHungryZ = {
  title: "About HUNGRY Z",
  intro: "HUNGRY Z is a smart campus food ordering platform. No queues. Save time. Save food.",
  sections: [
    { title: "What HUNGRY Z does", paragraphs: ["Students, faculty and guests can view the live menu of a participating campus canteen, place an order, pay online through Razorpay or at the counter, follow the preparation countdown and collect their food with a pickup code or QR — without waiting in a queue.", "Students, faculty and guests can take part in the events their canteen publishes, with a food token. Only faculty can request and manage an event."] },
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
        <span className={cn("rd-you-row-label block", danger && "text-primary-bright")}>{label}</span>
        {hint && <span className="rd-you-row-hint block break-words">{hint}</span>}
      </span>
      <span className="rd-you-chev" aria-hidden="true"><ChevronRight className="h-4 w-4" /></span>
    </>
  );
  return href
    ? <a href={href} className="rd-you-row">{body}</a>
    : <button type="button" onClick={onClick} className="rd-you-row">{body}</button>;
}

function YouSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rd-you-section" aria-label={title}>
      <h2 className="fx-h">{title}</h2>
      <div className="rd-you-list">{children}</div>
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
    <div className="hz-customer-app hz-rd">
      <TapRipple />
      <AuthFrame headline={["One Last", "Step"]} back={<button type="button" onClick={onSignOut} aria-label="Use a different account" className="oz-round is-glass"><ChevronLeft aria-hidden="true" /></button>}>
      <form onSubmit={submit} className="fx-form" noValidate>
        <div>
          <h1 className="fx-auth-title">Complete your profile</h1>
          <p className="fx-auth-sub">One quick step before you start ordering.</p>
        </div>
        <div>
          <p className="fx-label">I am a</p>
          <div className="rd-segment">
            {(["student", "faculty", "guest"] as const).map((r) => (
              <button key={r} type="button" onClick={() => setRole(r)} aria-pressed={role === r}>
                {r === "student" ? "Student" : r === "faculty" ? "Faculty" : "Guest"}
              </button>
            ))}
          </div>
        </div>
        <input value={fullName} onChange={(e) => setFullName(e.target.value.slice(0, 100))} placeholder="Full name" aria-label="Full name" autoComplete="name" className="rd-input" />
        {role !== "guest" && <input value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value.slice(0, 40))} placeholder="Registration number" aria-label="Registration number" className="rd-input" />}
        <label className="fx-terms">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.currentTarget.checked)} />
          <span>
            I agree to the{" "}
            <button type="button" onClick={() => setLegalPage("privacy")} className="text-primary-bright underline underline-offset-2">Privacy Policy</button>
            {" and "}
            <button type="button" onClick={() => setLegalPage("terms")} className="text-primary-bright underline underline-offset-2">Terms &amp; Conditions</button>.
          </span>
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" disabled={busy || !accepted} className="rd-btn w-full disabled:opacity-60">{busy ? "Saving…" : "Continue"}</button>
        <button type="button" onClick={onSignOut} className="block w-full text-center text-xs text-muted-foreground underline underline-offset-4">Use a different account</button>
      </form>
      </AuthFrame>
      {legalPage && <LegalDialog design="user" legalDocument={legalPage === "privacy" ? privacyPolicy : termsConditions} onClose={() => setLegalPage(null)} />}
    </div>
  );
}

function YouTab({ profile, canteen, ordering, orderCount, favouriteCount, onSwitch, onSignOut, onOrders, onSaved, onEvents, subscription, onSubscription, eventCount = 0 }: { subscription: SubscriptionState; onSubscription: () => void; profile: Profile; canteen: Canteen; ordering: boolean; orderCount: number; favouriteCount: number; onSwitch: () => void; onSignOut: () => void; onOrders: () => void; onSaved: () => void; onEvents?: (() => void) | undefined; eventCount?: number }) {
  const send = useServerFn(submitSupportRequest);
  const [feedback, setFeedback] = useState<null | { mode: "rate" | "student-report"; category?: "Feedback" | "Report an issue" }>(null);
  const [legalDocument, setLegalDocument] = useState<LegalDocument | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [deleteStep, setDeleteStep] = useState<"idle" | "confirm" | "sending" | "sent">("idle");
  const removeAccount = useServerFn(deleteOwnAccount);
  const [message, setMessage] = useState("");
  const memberSince = profile.created_at ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(profile.created_at)) : null;
  const roleLabel = profile.role ? profile.role.charAt(0).toUpperCase() + profile.role.slice(1) : "";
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
    <div className="rd-you">
      <section className="oz-hub" aria-label="Profile">
        <div className="oz-hub-banner"><p className="oz-display" aria-hidden="true">Good Food<br />No Queue</p><img src={USER_ART.burger} alt="" /></div>
        <span className="oz-avatar" aria-hidden="true" data-no-translate>{profile.full_name.trim()[0]?.toUpperCase()}</span>
        <p data-no-translate className="oz-hub-name">{profile.full_name}</p>
        <p className="oz-hub-sub"><span className="break-all">{profile.email}</span></p>
        <dl className={cn("oz-stats", !onEvents && "is-two")}>
          <div><dd>{orderCount >= 50 ? "50+" : orderCount}</dd><dt>Orders</dt></div>
          <div><dd>{favouriteCount}</dd><dt>Favourites</dt></div>
          {onEvents && <div><dd>{eventCount}</dd><dt>Events</dt></div>}
        </dl>
        <div className="oz-hub-actions">
          <button type="button" onClick={onOrders} className="rd-btn">My Orders</button>
          <button type="button" onClick={onSwitch} className="rd-btn-outline">Switch Canteen</button>
        </div>
        <p className="oz-hub-pill"><Store aria-hidden="true" /><span data-no-translate>{canteen.name}</span><i className={ordering ? "is-open" : undefined}>{ordering ? "Open" : "Closed"}</i></p>
        <VerifiedCanteenLabel />
      </section>

      {message && <p className="rd-notice" role="status">{message}</p>}

      <YouSection title="Account">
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
        <YouRow Icon={BadgeCheck} label="My Subscription" hint={subscription.active ? `Active until ${subscriptionDate(subscription.data!.until!)}` : subscription.blocked ? "Choose a plan to order food" : subscription.freeLeft > 0 ? `${subscription.freeLeft} free ${subscription.freeLeft === 1 ? "order" : "orders"} left` : "Plans, renewal and invoices"} onClick={onSubscription} />
        <YouRow Icon={Heart} label="Favourites" hint="Dishes you saved" onClick={onSaved} />
        <YouRow Icon={Bell} label="Notifications" hint={onEvents ? "Order and event updates" : "Order updates"} onClick={openNotificationsPanel} />
        {onEvents && <YouRow Icon={CalendarDays} label="Faculty Events" hint={eventCount > 0 ? `${eventCount} published` : "Events and participation tokens"} onClick={onEvents} />}
        <YouRow Icon={Repeat} label="Switch Canteen" hint="Enter another approved canteen code" onClick={onSwitch} />
      </YouSection>

      <YouSection title="Help & Support">
        <YouRow Icon={Mail} label="Email Us" hint={HUNGRY_SUPPORT_EMAIL} href={`mailto:${HUNGRY_SUPPORT_EMAIL}`} />
        <YouRow Icon={MessageSquareWarning} label="Report an Issue" hint="Order, payment or account problems" onClick={() => setFeedback({ mode: "student-report", category: "Report an issue" })} />
      </YouSection>

      <YouSection title="HUNGRY Z">
        <YouRow Icon={Share2} label="Share with Friends" hint="hungryz.in" onClick={() => void share()} />
        <YouRow Icon={Star} label="Rate HUNGRY Z" hint="Share a rating and comments" onClick={() => setFeedback({ mode: "rate" })} />
        <YouRow Icon={MessageSquare} label="Feedback" hint="Tell us what to improve" onClick={() => setFeedback({ mode: "student-report", category: "Feedback" })} />
        <YouRow Icon={Info} label="About HUNGRY Z" hint="Smart campus food ordering" onClick={() => setLegalDocument(aboutHungryZ)} />
      </YouSection>

      <YouSection title="Legal">
        {LEGAL_DOCUMENTS.map((document) => <YouRow key={document.path} Icon={LEGAL_ICONS[document.path]} label={document.title} onClick={() => setLegalDocument(document)} />)}
      </YouSection>

      <div className="space-y-3">
        <button type="button" onClick={onSignOut} className="rd-btn w-full"><LogOut className="h-4 w-4" /> Log out</button>
        {deleteStep === "idle" && <button type="button" onClick={() => { setMessage(""); setDeleteStep("confirm"); }} className="oz-delete"><Trash2 className="mr-1.5 inline h-4 w-4 align-[-3px]" aria-hidden="true" />Delete Account</button>}
        {(deleteStep === "confirm" || deleteStep === "sending") && (
          <div className="hz-rd-portal fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-black/45 p-4 backdrop-blur-[2px]" onClick={(e) => { if (e.target === e.currentTarget && deleteStep !== "sending") setDeleteStep("idle"); }}>
            <section role="alertdialog" aria-modal="true" aria-labelledby="delete-account-title" aria-describedby="delete-account-text" className="rd-dialog rd-delete-dialog relative my-auto w-full max-w-sm p-6 text-center">
              <span className="rd-delete-icon" aria-hidden="true"><Trash2 className="h-7 w-7" /></span>
              <h2 id="delete-account-title" className="mt-4 text-lg font-semibold">Delete your HUNGRY Z account?</h2>
              <p id="delete-account-text" className="mt-2 text-sm leading-relaxed text-muted-foreground">Your login, profile, notifications and saved settings for <span data-no-translate className="font-medium text-foreground">{profile.email}</span> will be permanently deleted right away. This can’t be undone. Past order and payment records stay with the canteen without your name, as described in the Privacy Policy.{subscription.active && <b className="mt-2 block text-foreground">Your subscription ends too, and the days left on it are not refunded.</b>}</p>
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

      <footer className="oz-foot">
        <img src="/hungryz-logo-h.webp" alt="HUNGRY Z" />
        <p>No queues. Save time. Save food.</p>
        <p>Version {HUNGRY_APP_VERSION}</p>
      </footer>

      {feedback && <FeedbackDialog design="user" mode={feedback.mode} initialCategory={feedback.category} onClose={() => setFeedback(null)} />}
      {legalDocument && <LegalDialog design="user" legalDocument={legalDocument} onClose={() => setLegalDocument(null)} />}
    </div>
  );
}

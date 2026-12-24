import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Activity, AlignLeft, BadgeCheck, Banknote, Calculator, CalendarDays, ClipboardCheck, ClipboardList, CreditCard, Globe, LogOut, Mail, MapPin, MessageSquare, Store, Ticket, Users, X, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { BackButton, useBackStep } from "@/lib/back-nav";
import { useSessionState } from "@/lib/session-state";
import { NotificationBell } from "@/components/foodexa/NotificationBell";
import { TapRipple } from "@/components/foodexa/UserKit";
import { AccountsPanel, SubscriptionsPanel } from "@/components/admin/BusinessPanels";
import { StaffAccountsPanel } from "@/components/admin/StaffAccountsPanel";
import { EventsPanel } from "@/components/admin/EventsPanel";
import { SupportPanel } from "@/components/admin/SupportPanel";
import { ActivityPanel } from "@/components/admin/ActivityPanel";
import { ApplicationsPanel, CanteensPanel, CouponsPanel, EmailLogPanel, LocationRequestsPanel, PaymentsPanel, RefundsPanel, type Application, type Canteen } from "@/components/admin/AdminPanels";

type Tab = "activity" | "pending" | "reviewed" | "canteens" | "locations" | "refunds" | "coupons" | "payments" | "emails" | "subscriptions" | "accounts" | "staff" | "events" | "support";
const TABS: { id: Tab; label: string; title: string; text: string; icon: LucideIcon }[] = [
  { id: "pending", label: "Applications", title: "Canteen applications", text: "Review each canteen before it can take orders.", icon: ClipboardList },
  { id: "reviewed", label: "Reviewed", title: "Reviewed applications", text: "Applications you approved or rejected.", icon: ClipboardCheck },
  { id: "canteens", label: "Canteens", title: "Canteens", text: "Visibility and owner access for approved canteens.", icon: Store },
  { id: "staff", label: "Canteen staff", title: "Canteen staff", text: "Workers registered by canteen owners, their counters and their activity.", icon: Users },
  { id: "events", label: "Faculty Events", title: "Faculty Events", text: "Every event, its canteen, its tokens and who served them.", icon: CalendarDays },
  { id: "locations", label: "Locations", title: "Location changes", text: "Check the pin before customers see it.", icon: MapPin },
  { id: "refunds", label: "Refunds", title: "Refunds", text: "Approve or reject refund requests and follow them to completion.", icon: Banknote },
  { id: "support", label: "Support", title: "Support", text: "Questions, complaints and feedback from everyone who uses HUNGRY Z.", icon: MessageSquare },
  { id: "subscriptions", label: "Subscriptions", title: "Subscriptions", text: "Plans, the order rule and every subscription.", icon: BadgeCheck },
  { id: "accounts", label: "Accounts", title: "Accounts", text: "Canteen money, income, costs and profit, kept apart.", icon: Calculator },
  { id: "activity", label: "Activity", title: "Activity", text: "Everything happening on HUNGRY Z, as it happens.", icon: Activity },
  { id: "coupons", label: "Coupons", title: "Coupons", text: "Create coupons and switch them on or off.", icon: Ticket },
  { id: "payments", label: "Payments", title: "Payments", text: "The latest 200 online payments.", icon: CreditCard },
  { id: "emails", label: "Email log", title: "Email log", text: "The latest 200 emails HUNGRY Z sent.", icon: Mail },
];
const BOTTOM: Tab[] = ["pending", "canteens", "locations", "refunds"];

export function AdminDashboard({ userId, onSignOut }: { userId: string; onSignOut: () => void }) {
  const [tab, setTab] = useSessionState<Tab>("hungry-admin-dashboard-tab", "pending");
  const [menu, setMenu] = useState(false);
  const [apps, setApps] = useState<Application[] | null>(null);
  const [canteens, setCanteens] = useState<Canteen[] | null>(null);
  const [waiting, setWaiting] = useState({ locations: 0, refunds: 0, support: 0 });
  // A notification can open one section directly.
  useEffect(() => {
    const asked = TABS.find((item) => item.id === new URLSearchParams(window.location.search).get("tab"));
    if (!asked) return;
    setTab(asked.id);
    window.history.replaceState(window.history.state, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The invoice an admin chose in Subscriptions, ready in the refund form.
  const [refundFor, setRefundFor] = useState("");
  const [loadError, setLoadError] = useState(false);
  // Goes up whenever something new is recorded, so the open page reloads what it shows.
  const [version, setVersion] = useState(0);
  useBackStep(tab !== "pending", () => setTab("pending"));
  useBackStep(menu, () => setMenu(false));

  const load = useCallback(async () => {
    const [a, c, locations, refunds, support] = await Promise.all([
      supabase.from("canteen_applications").select("*").order("created_at", { ascending: false }),
      supabase.from("canteens").select("id, code, name, university_name, visibility, owner_user_id, application_id, campus_location, address, created_at").order("created_at", { ascending: false }),
      supabase.from("canteen_location_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("refunds").select("id", { count: "exact", head: true }).eq("status", "requested"),
      supabase.from("support_requests").select("id", { count: "exact", head: true }).is("seen_at", null),
    ]);
    setLoadError(!!(a.error || c.error));
    const applications = (a.data as Application[] | null) ?? [];
    setApps(applications);
    // The contact email comes from the application: customers can read the canteens table, so it is not served from there.
    setCanteens(((c.data ?? []) as Omit<Canteen, "contact_email">[]).map((canteen) => ({ ...canteen, contact_email: applications.find((entry) => entry.id === canteen.application_id)?.contact_email ?? "" })));
    setWaiting({ locations: locations.count ?? 0, refunds: refunds.count ?? 0, support: support.count ?? 0 });
  }, []);
  useEffect(() => { void load(); }, [load, version]);
  useEffect(() => {
    let timer: number | undefined;
    const bump = () => { window.clearTimeout(timer); timer = window.setTimeout(() => setVersion((n) => n + 1), 600); };
    const channel = supabase.channel(`admin-activity-${userId}`).on("postgres_changes", { event: "*", schema: "public", table: "admin_activity" }, bump).subscribe();
    // Catches up on anything missed while the phone was locked or offline.
    const onShow = () => { if (document.visibilityState === "visible") bump(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onShow); void supabase.removeChannel(channel); };
  }, [userId]);
  useEffect(() => {
    if (!menu) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menu]);

  const counts: Partial<Record<Tab, number>> = { pending: apps?.filter((a) => a.status === "pending").length ?? 0, locations: waiting.locations, refunds: waiting.refunds, support: waiting.support };
  const current = TABS.find((item) => item.id === tab) ?? TABS[0]!;
  const open = (next: Tab) => { setMenu(false); setRefundFor(""); setTab(next); window.scrollTo({ top: 0 }); };

  const links = (layout: string) => (
    <ul className="ad-links">
      {TABS.map(({ id, label, icon: Icon }) => (
        <li key={id}>
          <button type="button" aria-current={tab === id ? "page" : undefined} onClick={() => open(id)}>
            {tab === id && <motion.span layoutId={layout} className="ad-link-pill" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
            <Icon aria-hidden="true" /><span>{label}</span>{!!counts[id] && <i aria-label={id === "support" ? `${counts[id]} unread` : undefined}>{counts[id]}</i>}
          </button>
        </li>
      ))}
    </ul>
  );
  const leave = <div className="ad-leave"><a href="/"><Globe aria-hidden="true" />View website</a><button type="button" onClick={onSignOut}><LogOut aria-hidden="true" />Log out</button></div>;
  const stats = [
    { id: "pending" as const, value: apps ? counts.pending : null, label: "To review" },
    { id: "locations" as const, value: apps ? waiting.locations : null, label: "Location changes" },
    { id: "refunds" as const, value: apps ? waiting.refunds : null, label: "Refund requests" },
    { id: "canteens" as const, value: canteens?.length ?? null, label: "Canteens" },
  ];

  return (
    <div className="oz-page ad">
      <TapRipple />
      <aside className="ad-side">
        <p className="ad-brand"><img src="/hungryz-logo-h.webp" alt="" /><span>HUNGRY Z<small>Admin</small></span></p>
        <nav aria-label="Admin sections">{links("ad-side-pill")}</nav>
        {leave}
      </aside>

      <div className="ad-main">
        <section className="ad-hero">
          <div className="ad-bar">
            <button type="button" className="oz-round is-glass ad-menu" aria-label="Open menu" aria-haspopup="dialog" onClick={() => setMenu(true)}><AlignLeft aria-hidden="true" /></button>
            {tab !== "pending" && <span className="ad-back"><BackButton inline /></span>}
            <span className="ad-bar-title">HUNGRY Z Admin</span>
            <span className="oz-bell"><NotificationBell userId={userId} appearance="customer" /></span>
          </div>
          <div key={tab} className="ad-hero-copy"><h1 className="oz-display">{current.title}</h1><p>{current.text}</p></div>
          {tab === "pending" && <ul className="ad-stats">{stats.map((s) => <li key={s.id}><button type="button" onClick={() => open(s.id)}><b>{s.value ?? "–"}</b><span>{s.label}</span></button></li>)}</ul>}
        </section>

        <main key={tab} className="ad-content">
          {loadError && <p role="alert" className="rd-notice ad-notice">Some admin data could not be loaded. <button type="button" onClick={() => void load()}>Try again</button></p>}
          {tab === "locations" ? <LocationRequestsPanel onReviewed={load} />
            : tab === "refunds" ? <RefundsPanel onChanged={load} invoice={refundFor} />
            : tab === "support" ? <SupportPanel version={version} onChanged={load} />
            : tab === "coupons" ? <CouponsPanel canteens={canteens ?? []} />
            : tab === "payments" ? <PaymentsPanel version={version} />
            : tab === "subscriptions" ? <SubscriptionsPanel version={version} onRefund={(invoice) => { open("refunds"); setRefundFor(invoice); }} />
            : tab === "accounts" ? <AccountsPanel version={version} />
            : tab === "activity" ? <ActivityPanel version={version} />
            : tab === "staff" ? <StaffAccountsPanel version={version} />
            : tab === "events" ? <EventsPanel version={version} />
            : tab === "emails" ? <EmailLogPanel />
            : tab === "canteens" ? <CanteensPanel applications={apps} rows={canteens} reload={load} />
            : <ApplicationsPanel rows={apps} pending={tab === "pending"} reload={load} />}
        </main>
      </div>

      <nav aria-label="Main admin sections" className="oz-nav ad-bottom">
        {BOTTOM.map((id) => {
          const { label, icon: Icon } = TABS.find((item) => item.id === id)!;
          const on = tab === id;
          return (
            <button key={id} type="button" aria-label={counts[id] ? `${label}, ${counts[id]} waiting` : label} aria-current={on ? "page" : undefined} onClick={() => open(id)}>
              {on && <motion.span layoutId="ad-bottom-pill" className="oz-nav-pill" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
              <Icon aria-hidden="true" />{on && <b>{label}</b>}{!on && !!counts[id] && <i aria-hidden="true">{counts[id]}</i>}
            </button>
          );
        })}
      </nav>

      <AnimatePresence>
        {menu && (
          <motion.div className="oz-drawer-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={() => setMenu(false)}>
            <motion.aside role="dialog" aria-modal="true" aria-label="Admin menu" className="oz-drawer" initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }} onClick={(event) => event.stopPropagation()}>
              <div className="oz-drawer-top">
                <button type="button" onClick={() => setMenu(false)} aria-label="Close menu" className="oz-round is-glass" autoFocus><X aria-hidden="true" /></button>
                <span className="oz-avatar" aria-hidden="true">A</span><p>HUNGRY Z</p><span>Admin</span>
              </div>
              {links("ad-drawer-pill")}
              {leave}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

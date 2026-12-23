import { useEffect, useState } from "react";
import { ChevronDown, TriangleAlert, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { STAFF_ACTIONS, STAFF_STATUS_LABELS, type StaffAccount, type StaffActivity, type StaffCollection, type StaffStatus } from "@/lib/canteen-staff";
import { CopyCode, EmailLink, Empty, Facts, Loading, SearchBox, Status, useSearch, when } from "@/components/admin/AdminKit";

type Row = StaffAccount & { canteens: { name: string; university_name: string } | null };
const FILTERS: { id: StaffStatus | "all"; label: string }[] = [{ id: "all", label: "All" }, { id: "active", label: "Active" }, { id: "inactive", label: "Deactivated" }, { id: "revoked", label: "Revoked" }];

/** Every staff account canteen owners registered. View only: owners manage their own staff. */
export function StaffAccountsPanel({ version }: { version: number }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<StaffStatus | "all">("all");
  useEffect(() => {
    let active = true;
    void supabase.from("canteen_staff" as never).select("id,canteen_id,staff_code,full_name,email,counter,status,must_change_code,last_sign_in_at,created_at,canteens(name,university_name)").order("created_at", { ascending: false }).limit(1000)
      .then(({ data, error }) => {
        if (!active) return;
        setFailed(!!error);
        setRows((data as unknown as Row[] | null) ?? []);
      });
    return () => { active = false; };
  }, [version]);
  const { query, setQuery, found } = useSearch((rows ?? []).filter((row) => filter === "all" || row.status === filter), (r) => `${r.full_name} ${r.staff_code} ${r.email} ${r.counter} ${r.canteens?.name ?? ""} ${r.canteens?.university_name ?? ""}`);

  return (
    <>
      <div className="oz-chips ad-chips" role="group" aria-label="Filter staff">
        {FILTERS.map((f) => <button key={f.id} type="button" className={cn("oz-chip", filter === f.id && "is-on")} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
      </div>
      <SearchBox label="Search staff or canteen" value={query} onChange={setQuery} />
      {!rows ? <Loading /> : failed ? <Empty icon={TriangleAlert} title="Staff accounts could not be loaded" text="Check your connection and open this page again." />
        : !found.length ? <Empty icon={Users} title={query || filter !== "all" ? "No staff match" : "No staff accounts yet"} text={query || filter !== "all" ? "" : "Accounts appear here when a canteen owner adds a worker."} /> : (
          <div className="ad-list is-two oz-stagger">
            {found.map((r) => (
              <article key={r.id} className="ad-card" aria-label={r.full_name}>
                <header><div><h3>{r.full_name}</h3><p>{r.canteens?.name ?? "Canteen"}{r.canteens?.university_name && ` · ${r.canteens.university_name}`}</p></div><Status status={r.status === "active" ? "approved" : r.status === "revoked" ? "rejected" : "waiting"}>{STAFF_STATUS_LABELS[r.status]}</Status></header>
                <Facts items={[
                  ["Staff ID", <CopyCode label={`Staff ID of ${r.full_name}`} value={r.staff_code} />],
                  ["Assigned counter", r.counter],
                  ["Last login", r.last_sign_in_at ? when(r.last_sign_in_at) : "Never"],
                  ["Created", when(r.created_at)],
                  ["Email", <EmailLink email={r.email} />, "wide"]]} />
                <StaffHistory staffId={r.id} version={version} />
              </article>
            ))}
          </div>
        )}
    </>
  );
}

function StaffHistory({ staffId, version }: { staffId: string; version: number }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ activity: StaffActivity[]; orders: StaffCollection[] } | "failed" | null>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.all([
      supabase.from("canteen_staff_activity" as never).select("id,staff_id,action,detail,created_at").eq("staff_id", staffId).order("created_at", { ascending: false }).limit(50),
      supabase.from("canteen_order_collections" as never).select("*").eq("staff_id", staffId).order("collected_at", { ascending: false }).limit(50),
    ]).then(([activity, orders]) => {
      if (active) setData(activity.error || orders.error ? "failed" : { activity: activity.data as unknown as StaffActivity[], orders: orders.data as unknown as StaffCollection[] });
    });
    return () => { active = false; };
  }, [open, staffId, version]);
  return (
    <details className="ad-more" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Activity and collected orders<ChevronDown aria-hidden="true" /></summary>
      {!data ? <p className="fx-note" role="status">Loading…</p> : data === "failed" ? <p className="rd-form-error" role="alert">The history could not be loaded.</p> : (
        <div className="ad-staff-history">
          <section><h4>Activity</h4>{data.activity.length ? <ul>{data.activity.map((a) => <li key={a.id}><span>{STAFF_ACTIONS[a.action] ?? a.action}{a.detail && ` · ${a.detail}`}</span><time dateTime={a.created_at}>{when(a.created_at)}</time></li>)}</ul> : <p className="fx-note">No activity yet.</p>}</section>
          <section><h4>Collected orders</h4>{data.orders.length ? <ul>{data.orders.map((o) => <li key={o.order_id}><span>{o.order_number} · {o.counter}{o.payment_taken && " · paid at counter"}</span><time dateTime={o.collected_at}>{when(o.collected_at)}</time></li>)}</ul> : <p className="fx-note">No orders collected yet.</p>}</section>
        </div>
      )}
    </details>
  );
}

import { useEffect, useState } from "react";
import { Activity, Banknote, CalendarDays, CreditCard, LifeBuoy, Receipt, Store, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Empty, Loading, SearchBox, Status, useSearch, when } from "@/components/admin/AdminKit";

type Category = "accounts" | "canteens" | "orders" | "payments" | "refunds" | "support" | "events" | "system";
type Row = { id: string; category: Category; severity: "info" | "attention" | "critical"; title: string; detail: string; repeats: number; alert_key: string | null; emailed_at: string | null; last_at: string };

const CATEGORIES: { id: Category; label: string; icon: LucideIcon }[] = [
  { id: "orders", label: "Orders", icon: Receipt },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "refunds", label: "Refunds", icon: Banknote },
  { id: "support", label: "Support", icon: LifeBuoy },
  { id: "canteens", label: "Canteens", icon: Store },
  { id: "accounts", label: "Accounts", icon: Users },
  { id: "events", label: "Events", icon: CalendarDays },
  { id: "system", label: "System", icon: Activity },
];

/** Everything recorded for admins, newest first. `version` changes whenever the database records something new. */
export function ActivityPanel({ version }: { version: number }) {
  const [category, setCategory] = useState<Category | "all" | "urgent">("all");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let request = supabase.from("admin_activity" as never).select("id,category,severity,title,detail,repeats,alert_key,emailed_at,last_at").order("last_at", { ascending: false }).limit(200);
    if (category === "urgent") request = request.eq("severity", "critical");
    else if (category !== "all") request = request.eq("category", category);
    void request.then(({ data, error }) => {
      if (!active) return;
      setFailed(!!error);
      setRows((data as unknown as Row[] | null) ?? []);
    });
    return () => { active = false; };
  }, [category, version]);
  const { query, setQuery, found } = useSearch(rows ?? [], (r) => `${r.title} ${r.detail} ${r.category}`);

  return (
    <>
      <div className="oz-chips ad-chips" role="group" aria-label="Filter activity">
        {[{ id: "all" as const, label: "All" }, { id: "urgent" as const, label: "Urgent" }, ...CATEGORIES].map((c) => (
          <button key={c.id} type="button" className={cn("oz-chip", category === c.id && "is-on")} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.label}</button>
        ))}
      </div>
      <SearchBox label="Search activity" value={query} onChange={setQuery} />
      {!rows ? <Loading /> : failed ? <Empty icon={TriangleAlert} title="Activity could not be loaded" text="Check your connection and open this page again." />
        : !found.length ? <Empty icon={Activity} title={query ? "No activity matches" : "Nothing here yet"} text={query ? "" : "New activity appears here by itself."} /> : (
          <ul className="ad-rows" aria-live="polite">
            {found.map((r) => {
              const Icon = r.severity === "critical" ? TriangleAlert : CATEGORIES.find((c) => c.id === r.category)?.icon ?? Activity;
              return (
                <li key={r.id}>
                  <span className="ad-row-icon" aria-hidden="true"><Icon /></span>
                  <div><p><b>{r.title}</b>{r.repeats > 1 && ` × ${r.repeats}`}</p>{r.detail && <p data-no-translate>{r.detail}</p>}<p className="fx-note">{when(r.last_at)}{r.emailed_at && " · also emailed to official@flamesone.com"}</p></div>
                  <div className="ad-row-end">{r.severity !== "info" && <Status status={r.severity === "critical" ? "failed" : "pending"}>{r.severity === "critical" ? "Urgent" : "To check"}</Status>}</div>
                </li>
              );
            })}
          </ul>
        )}
    </>
  );
}

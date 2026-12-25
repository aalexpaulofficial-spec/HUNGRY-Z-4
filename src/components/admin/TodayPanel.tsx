import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { getAdminToday, type AdminToday } from "@/lib/hungry.functions";
import { Empty } from "@/components/admin/AdminKit";

type Target = "pending" | "locations" | "refunds" | "support" | "events" | "activity";
/** The admin's first page: what needs a decision, and today's orders in India time. */
export function TodayPanel({ version, waiting, onOpen }: { version: number; waiting: { pending: number; locations: number; refunds: number; support: number } | null; onOpen: (tab: Target) => void }) {
  const fetchToday = useServerFn(getAdminToday);
  const [today, setToday] = useState<AdminToday | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => fetchToday().then((data) => { if (active) { setToday(data); setFailed(false); } }, () => { if (active) setFailed(true); });
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [fetchToday, version]);

  const todo = ([
    ["refunds", waiting?.refunds, "Refund requests", "Approve or reject them."],
    ["pending", waiting?.pending, "Canteen applications", "Check a new canteen."],
    ["events", today?.faculty, "Faculty members", "Approve them before they plan events."],
    ["locations", waiting?.locations, "Location changes", "Check the new pin."],
    ["support", waiting?.support, "Unread messages", "Someone asked for help."],
    ["activity", today?.late, "Late orders", "Paid food that is more than 10 minutes late."],
  ] as const).filter(([, count]) => count);
  const numbers = [["Paid orders", today?.orders], ["Order money", today && `₹${today.money.toLocaleString("en-IN")}`], ["Preparing", today?.preparing], ["Ready to collect", today?.ready], ["Collected", today?.collected], ["Not collected", today?.uncollected]] as const;

  return (
    <>
      <h2 className="fx-h">Needs you</h2>
      {!todo.length ? waiting && (today || failed) && <Empty icon={CheckCircle2} title="Nothing is waiting for you" />
        : <div className="ad-todo">{todo.map(([tab, count, label, text]) => <button key={tab} type="button" onClick={() => onOpen(tab)}><b>{count}</b><span><strong>{label}</strong><small>{text}</small></span><ChevronRight aria-hidden="true" /></button>)}</div>}
      <h2 className="fx-h">Orders today</h2>
      {failed && <p role="alert" className="rd-form-error">Today&apos;s numbers could not be loaded. Trying again soon.</p>}
      <ul className="ad-event-stats" aria-label="Orders today">{numbers.map(([label, value]) => <li key={label}><b>{value ?? "–"}</b><span>{label}</span></li>)}</ul>
    </>
  );
}

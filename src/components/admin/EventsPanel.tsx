import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, ChevronDown, TriangleAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { EventCollection } from "@/lib/canteen-staff";
import { formatEventDate } from "@/lib/faculty-event-serial";
import { formatEventTime } from "@/lib/faculty-event-flow";
import { listAdminEvents, type AdminEvent } from "@/lib/hungry.functions";
import { cn } from "@/lib/utils";
import { FacultyApprovals } from "@/components/admin/FacultyApprovals";
import { Empty, Facts, Loading, SearchBox, Status, useSearch, when } from "@/components/admin/AdminKit";

type Stage = "waiting" | "open" | "completed" | "ended";
const STAGES: { id: Stage; label: string }[] = [{ id: "open", label: "Open now" }, { id: "waiting", label: "In discussion" }, { id: "completed", label: "Completed" }, { id: "ended", label: "Declined or cancelled" }];
const stageOf = (event: AdminEvent): Stage => event.archived ? "ended" : event.status === "published" ? "open" : event.status === "closed" ? "completed" : event.status === "rejected" || event.status === "cancelled" ? "ended" : "waiting";
const WORDS: Record<string, string> = { requested: "Waiting for quotation", accepted: "Waiting for quotation", changes_requested: "Quotation changes asked", quotation_received: "Waiting for faculty", approved: "Approved", published: "Open now", closed: "Completed", rejected: "Declined", cancelled: "Cancelled" };

/** Every event on HUNGRY Z and how its tokens are used. View only. Access codes, quotations and budgets stay with the organizer and the canteen. */
export function EventsPanel({ version }: { version: number }) {
  const fetchEvents = useServerFn(listAdminEvents);
  const [rows, setRows] = useState<AdminEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [stage, setStage] = useState<Stage | "all">("all");
  useEffect(() => {
    let active = true;
    const load = () => fetchEvents().then((data) => { if (active) { setRows(data); setFailed(false); } }, () => { if (active) setFailed(true); });
    void load();
    // Tokens that people take are not written to the activity list, so the numbers are also fetched regularly.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [fetchEvents, version]);
  const all = rows ?? [];
  const { query, setQuery, found } = useSearch(all.filter((row) => stage === "all" || stageOf(row) === stage), (r) => `${r.name} ${r.canteen_name} ${r.university_name} ${r.organizer_name} ${r.venue}`);
  const open = all.filter((row) => stageOf(row) === "open");
  const sum = (key: "given" | "served") => open.reduce((total, row) => total + row[key], 0);

  return (
    <>
      <FacultyApprovals version={version} />
      <ul className="ad-event-stats" aria-label="Events now">
        {([["Open now", open.length], ["In discussion", all.filter((row) => stageOf(row) === "waiting").length], ["Tokens given", sum("given")], ["Tokens served", sum("served")]] as const).map(([label, value]) => <li key={label}><b>{rows ? value : "–"}</b><span>{label}</span></li>)}
      </ul>
      <div className="oz-chips ad-chips" role="group" aria-label="Filter events">
        {[{ id: "all" as const, label: "All" }, ...STAGES].map((s) => <button key={s.id} type="button" className={cn("oz-chip", stage === s.id && "is-on")} aria-pressed={stage === s.id} onClick={() => setStage(s.id)}>{s.label}</button>)}
      </div>
      <SearchBox label="Search events or canteens" value={query} onChange={setQuery} />
      {failed ? <Empty icon={TriangleAlert} title="Events could not be loaded" text="Check your connection and open this page again." />
        : !rows ? <Loading />
        : !found.length ? <Empty icon={CalendarDays} title={query || stage !== "all" ? "No events match" : "No events yet"} text={query || stage !== "all" ? "" : "Events appear here when faculty request one or a canteen publishes one."} /> : (
          <div className="ad-list is-two oz-stagger">
            {found.map((r) => {
              const at = stageOf(r);
              return (
                <article key={r.id} className="ad-card" aria-label={r.name}>
                  <header><div><h3>{r.name}</h3><p>{r.canteen_name}{r.university_name && ` · ${r.university_name}`}</p></div><Status status={at === "open" || at === "completed" ? "approved" : at === "ended" ? "rejected" : "waiting"}>{r.archived ? "Cancelled" : WORDS[r.status] ?? r.status}</Status></header>
                  <Facts items={[
                    ["Date", [r.event_date && formatEventDate(r.event_date), formatEventTime(r.event_time)].filter(Boolean).join(", ") || "Not set"],
                    ["Venue", r.venue || "Not set"],
                    ["Organizer", r.organizer === "canteen" ? "The canteen" : r.organizer_name || "Faculty"],
                    ["Places", String(r.places)],
                    ["Tokens given", String(r.given)],
                    ["Tokens served", `${r.served} (${r.served_by_staff} by staff)`],
                    ["Created", when(r.created_at)],
                    ...(r.completed_at ? [["Completed", when(r.completed_at)] as const] : [])]} />
                  {r.served_by_staff > 0 && <ServedTokens eventId={r.id} served={r.served_by_staff} />}
                </article>
              );
            })}
          </div>
        )}
    </>
  );
}

function ServedTokens({ eventId, served }: { eventId: string; served: number }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<EventCollection[] | "failed" | null>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void supabase.from("faculty_event_collections" as never).select("token_id,token_number,staff_name,counter,collected_at").eq("event_id", eventId).order("collected_at", { ascending: false }).limit(200)
      .then(({ data, error }) => { if (active) setRows(error ? "failed" : data as unknown as EventCollection[]); });
    return () => { active = false; };
  }, [open, eventId, served]);
  return (
    <details className="ad-more" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Served by staff<ChevronDown aria-hidden="true" /></summary>
      {!rows ? <p className="fx-note" role="status">Loading…</p> : rows === "failed" ? <p className="rd-form-error" role="alert">The list could not be loaded.</p>
        : <div className="ad-staff-history"><section><ul>{rows.map((row) => <li key={row.token_id}><span>{`Token ${row.token_number} · ${row.staff_name} · ${row.counter}`}</span><time dateTime={row.collected_at}>{when(row.collected_at)}</time></li>)}</ul></section></div>}
    </details>
  );
}

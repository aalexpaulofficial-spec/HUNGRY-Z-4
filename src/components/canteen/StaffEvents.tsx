import { memo, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Check, MapPin, Ticket } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { StaffAccess, StaffEvent } from "@/lib/canteen-staff";
import { formatEventDate } from "@/lib/faculty-event-serial";
import { confirmServingDay } from "@/components/events/serving-day";
import { formatEventTime } from "@/lib/faculty-event-flow";
import { getStaffEvents, staffCollectEventToken } from "@/lib/staff.functions";

/** The published events of the worker's canteen, always current. */
export function useStaffEvents(staff: StaffAccess) {
  const fetchEvents = useServerFn(getStaffEvents);
  const [events, setEvents] = useState<StaffEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const result = await fetchEvents().catch(() => "failed" as const);
    setFailed(result === "failed");
    // Null means the access has ended. The dashboard itself goes back to the login.
    if (result && result !== "failed") setEvents(result);
  }, [fetchEvents]);
  useEffect(() => {
    void load();
    let waiting = 0;
    const changed = () => { window.clearTimeout(waiting); waiting = window.setTimeout(() => void load(), 250); };
    const channel = supabase.channel(`staff-events-${staff.staffId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_signals", filter: `canteen_id=eq.${staff.canteenId}` }, changed)
      .subscribe();
    const seen = () => { if (document.visibilityState === "visible") changed(); };
    document.addEventListener("visibilitychange", seen);
    // A safety net for a connection that dropped without saying so.
    const timer = window.setInterval(seen, 20_000);
    return () => { window.clearTimeout(waiting); window.clearInterval(timer); document.removeEventListener("visibilitychange", seen); void supabase.removeChannel(channel); };
  }, [load, staff.canteenId, staff.staffId]);
  return { events, failed, reload: load };
}

export function StaffEvents({ events, failed, reload }: ReturnType<typeof useStaffEvents>) {
  return <>
    {failed && <p className="co-notice" role="alert">Events could not be loaded. <button type="button" className="co-link" onClick={() => void reload()}>Try again</button></p>}
    {!events ? !failed && <p className="co-loading" role="status">Events are loading.</p>
      : !events.length ? <div className="co-card co-empty"><CalendarDays aria-hidden="true" /><p>No events are open now.</p><span>Published events of your canteen appear here by themselves.</span></div>
      : <div className="co-staff-orders">{events.map((event) => <StaffEventCard key={event.id} event={event} reload={reload} />)}</div>}
  </>;
}

/** The worker types the number on the token. The server checks it and serves it only once. */
const StaffEventCard = memo(function StaffEventCard({ event, reload }: { event: StaffEvent; reload: () => Promise<void> }) {
  const collect = useServerFn(staffCollectEventToken);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  const sending = useRef(false);
  const askedDay = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  async function submit(form: FormEvent) {
    form.preventDefault();
    // A double tap must not send the same token twice.
    if (sending.current || !number || !confirmServingDay(event.event_date, askedDay)) return;
    sending.current = true;
    setBusy(true); setAnswer(null);
    try {
      const { tokenNumber, name } = await collect({ data: { eventId: event.id, tokenNumber: number } });
      setAnswer({ ok: true, text: name ? `Token ${tokenNumber} of ${name} is served.` : `Token ${tokenNumber} is served.` });
      setNumber("");
    } catch (cause) {
      setAnswer({ ok: false, text: cause instanceof Error ? cause.message : "Could not verify this token. Please try again." });
    } finally {
      sending.current = false;
      setBusy(false);
      input.current?.focus();
      void reload();
    }
  }
  const when = [event.event_date && formatEventDate(event.event_date), formatEventTime(event.event_time)].filter(Boolean).join(", ");
  return <article className="co-card co-staff-order co-staff-event" data-lane="awaiting" aria-label={event.name}>
    <header><div><strong data-no-translate>{event.name}</strong><small data-no-translate>{when}</small></div></header>
    {event.venue && <p className="co-staff-customer"><MapPin aria-hidden="true" /><span data-no-translate>{event.venue}</span></p>}
    {event.dishes.length > 0 && <ul data-no-translate>{event.dishes.map((dish) => <li key={dish}><b>•</b><span>{dish}</span></li>)}</ul>}
    <dl><div className="is-clock"><dt>Tokens served</dt><dd><Ticket aria-hidden="true" /><span data-no-translate>{`${event.served} / ${event.given}`}</span></dd></div></dl>
    <form onSubmit={(form) => void submit(form)}>
      <div className="co-code-field"><label htmlFor={`token-${event.id}`}>Token number</label><span><input ref={input} id={`token-${event.id}`} className="is-pickup" inputMode="numeric" autoComplete="off" maxLength={12} placeholder="0001" value={number} onChange={(change) => { setNumber(change.target.value.replace(/\s/g, "").toUpperCase()); setAnswer(null); }} data-no-draft /></span></div>
      {answer && <p className="co-staff-answer" data-ok={answer.ok} role={answer.ok ? "status" : "alert"}>{answer.text}</p>}
      <button type="submit" className="co-primary" disabled={busy || !number}><Check aria-hidden="true" /> {busy ? "Checking…" : "Mark Collected"}</button>
    </form>
  </article>;
});

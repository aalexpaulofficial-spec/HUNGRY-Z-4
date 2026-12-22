import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, MapPin, Ticket, X } from "lucide-react";
import { issueFacultyEventToken, listPublishedFacultyEventCards, verifyFacultyEventAccessCode } from "@/lib/hungry.functions";
import { EventLogoImage } from "@/components/foodexa/FacultyEventLogo";
import { SocialIconLinks } from "@/components/foodexa/SocialIconLinks";
import { EventFacts, EventTicket } from "@/components/foodexa/EventTicket";
import { formatEventDate, formatFacultyEventSerial } from "@/lib/faculty-event-serial";

type EventCard = {
  id: string;
  serial_number: number;
  name: string;
  description: string;
  event_date: string | null;
  venue: string;
  event_logo_url: string | null;
};
type SelectedEvent = Pick<EventCard, "id" | "serial_number">;
type EventToken = { id: string; token_number: string; status: string };
type VerifiedEvent = {
  id: string;
  name: string;
  serial_number: number;
  description: string;
  event_date: string | null;
  venue: string;
  tokens_remaining: number | null;
  is_event_creator: boolean;
  capacity_available: boolean;
  my_tokens: EventToken[];
  event_logo_url: string | null;
};

export function StudentEventsTab({ canteenId, canteenName, userId, audience = "student" }: { canteenId: string; canteenName: string; userId: string; audience?: "student" | "faculty" }) {
  const [events, setEvents] = useState<EventCard[]>([]);
  const [selected, setSelected] = useState<SelectedEvent | null>(null);
  const [opened, setOpened] = useState<VerifiedEvent | null>(null);
  const [accessCode, setAccessCode] = useState("");
  const [verifiedCode, setVerifiedCode] = useState("");
  const [error, setError] = useState("");
  const [loadingError, setLoadingError] = useState("");
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const listEvents = useServerFn(listPublishedFacultyEventCards);
  const verifyCode = useServerFn(verifyFacultyEventAccessCode);
  const issueToken = useServerFn(issueFacultyEventToken);
  const openedEventId = opened?.id;
  const openedEventSerial = opened?.serial_number;

  const load = useCallback(async () => {
    try {
      const rows = await listEvents({ data: { canteenId } });
      setEvents(rows);
      setLoadingError("");
    } catch {
      setLoadingError("Could not load published events. Reconnecting…");
    } finally {
      setLoading(false);
    }
  }, [canteenId, listEvents]);

  useEffect(() => {
    void load();
    const retry = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(retry);
  }, [load, userId]);

  // Refresh only after access has been verified. This keeps each open dialog's
  // token and capacity information current without exposing it in the listing.
  useEffect(() => {
    if (!openedEventId || openedEventSerial === undefined || !verifiedCode) return;
    let active = true;
    const refresh = async () => {
      try {
        const details = await verifyCode({ data: { eventId: openedEventId, eventCode: verifiedCode } });
        if (active) setOpened(details);
      } catch {
        if (active) {
          setOpened(null);
          setVerifiedCode("");
          setSelected({ id: openedEventId, serial_number: openedEventSerial });
          setError("This event is no longer available. Enter the access code again.");
        }
      }
    };
    const retry = window.setInterval(() => void refresh(), 15000);
    return () => { active = false; window.clearInterval(retry); };
  }, [openedEventId, openedEventSerial, verifiedCode, verifyCode]);

  function closeDialogs() {
    setSelected(null);
    setOpened(null);
    setAccessCode("");
    setVerifiedCode("");
    setError("");
  }

  async function verifyEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    if (!/^[0-9]{7}$/.test(accessCode)) {
      setError("Enter the complete 7-digit Event Access Code.");
      return;
    }
    setError("");
    setVerifying(true);
    try {
      const details = await verifyCode({ data: { eventId: selected.id, eventCode: accessCode } });
      setOpened(details);
      setVerifiedCode(accessCode);
      setSelected(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invalid Event Access Code. Check the 7-digit code and try again.");
    } finally {
      setVerifying(false);
    }
  }

  async function generateToken() {
    if (!opened || !verifiedCode) return;
    setError("");
    setIssuing(true);
    try {
      await issueToken({ data: { eventId: opened.id, eventCode: verifiedCode } });
      const details = await verifyCode({ data: { eventId: opened.id, eventCode: verifiedCode } });
      setOpened(details);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate the event token. Please try again.");
    } finally {
      setIssuing(false);
    }
  }

  return <section className={`hz-published-events w-full min-w-0${audience === "faculty" ? " is-faculty" : ""}`} aria-label="Published faculty events">
    <div className="hz-customer-section-heading"><p className="hz-customer-eyebrow">PARTICIPATE</p><h2 className="display rd-page-title">{audience === "faculty" ? "Published events" : "Faculty events"}</h2><p>{audience === "faculty" ? "Choose an event, verify its 7-digit access code, then create your participation token." : "Choose a published event and enter its access code to view details and generate a participation token."}</p></div>
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading events…</p>}
    {loadingError && <p role="alert" className="rounded-2xl border border-primary/30 bg-primary/10 p-3 text-sm text-primary-bright">{loadingError}</p>}
    {!loading && !loadingError && events.length === 0 && <div className="hz-events-empty"><span><Ticket aria-hidden="true" /></span><div><h3>No published events yet</h3><p>{audience === "faculty" ? "When the canteen publishes an event, it will appear here. To organize one, use the Plan an event section below." : "New events from this canteen will appear here when they are published."}</p></div></div>}
    {events.length > 0 && <div className="grid min-w-0 gap-3 sm:grid-cols-2 2xl:grid-cols-3">{events.map((event) => <article key={event.id} className="rd-event-card min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-4 sm:p-5">
      {event.event_logo_url
        ? <EventLogoImage src={event.event_logo_url} alt={`${event.name} event image`} />
        : <div aria-hidden="true" className="grid aspect-[16/10] w-full place-items-center rounded-2xl border border-border bg-ink-soft text-primary"><Ticket className="h-8 w-8" /></div>}
      <div className="mt-4 flex items-center justify-between gap-2">
        <span className="text-[10px] font-black tracking-[0.18em] text-primary">{formatFacultyEventSerial(event.serial_number)}</span>
        <span className="rounded-full border border-border px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">Published event</span>
      </div>
      <h3 data-no-translate className="mt-2 break-words text-lg font-bold leading-tight text-foreground">{event.name}</h3>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {event.event_date && <span className="flex items-center gap-1.5"><CalendarDays className="h-4 w-4 shrink-0 text-primary" />{formatEventDate(event.event_date)}</span>}
        {event.venue && <span data-no-translate className="flex items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0 text-primary" />{event.venue}</span>}
      </div>
      {event.description && <p data-no-translate className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{event.description}</p>}
      <button type="button" onClick={() => { setSelected(event); setAccessCode(""); setError(""); }} aria-label={`View event ${formatFacultyEventSerial(event.serial_number)}`} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">View Event</button>
    </article>)}</div>}

    {selected && !opened && <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/45 p-3 backdrop-blur-[2px] sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialogs(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="event-code-dialog-title" className="rd-dialog relative my-auto w-full max-w-md p-5 sm:p-6">
        <button type="button" aria-label="Close event" onClick={closeDialogs} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-border text-muted-foreground"><X className="h-4 w-4" /></button>
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><Ticket className="h-6 w-6" /></div>
        <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.2em] text-primary">{formatFacultyEventSerial(selected.serial_number)}</p>
        <h3 id="event-code-dialog-title" className="display mt-1 pr-9 text-2xl">Verify Event Access</h3>
        <p className="mt-2 text-sm text-muted-foreground">Enter the event’s 7-digit Event Access Code to view its details and generate a token.</p>
        <form className="mt-5 space-y-3" onSubmit={(event) => void verifyEvent(event)}>
          <label htmlFor="faculty-event-access-code" className="block text-xs font-bold uppercase tracking-wide">7-digit Event Access Code</label>
          <input id="faculty-event-access-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{7}" maxLength={7} required value={accessCode} onChange={(event) => setAccessCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 7))} placeholder="1234567" aria-describedby={error ? "event-access-code-error" : undefined} className="w-full rounded-2xl border border-input bg-ink-soft px-4 py-3 text-center font-mono text-xl tracking-[0.35em] text-foreground placeholder:text-sm placeholder:tracking-[0.15em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
          {error && <p id="event-access-code-error" role="alert" className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-sm text-primary-bright">{error}</p>}
          <button type="submit" disabled={verifying || accessCode.length !== 7} className="w-full rounded-full bg-primary py-3.5 text-sm font-bold text-primary-foreground disabled:opacity-50">{verifying ? "Verifying…" : "Verify Code"}</button>
        </form>
      </section>
    </div>}

    {opened && <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/45 p-3 backdrop-blur-[2px] sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialogs(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="event-dialog-title" className="rd-dialog ev-dialog relative my-auto max-h-[90dvh] w-full max-w-md overflow-y-auto">
        <button type="button" aria-label="Close event" onClick={closeDialogs} className="ev-close"><X className="h-5 w-5" /></button>
        <header className="ev-head">
          {opened.event_logo_url
            ? <EventLogoImage src={opened.event_logo_url} alt={`${opened.name} event logo`} className="ev-head-image" />
            : <span className="ev-head-icon" aria-hidden="true"><Ticket className="h-8 w-8" /></span>}
        </header>
        <div className="ev-body">
          <p className="ev-serial">{formatFacultyEventSerial(opened.serial_number)}</p>
          <h3 data-no-translate id="event-dialog-title" className="ev-title">{opened.name}</h3>
          {opened.description && <p data-no-translate className="ev-desc">{opened.description}</p>}
          <EventFacts date={opened.event_date} venue={opened.venue} canteen={canteenName} />
          {opened.is_event_creator && opened.tokens_remaining !== null && <p className="ev-places">{opened.tokens_remaining} places remaining</p>}
          {opened.is_event_creator && !opened.capacity_available && opened.my_tokens.length === 0 && <p role="status" className="rd-warn mt-4">This event has reached its token capacity.</p>}
          {opened.my_tokens.length > 0 ? <>
            {opened.my_tokens.map((item) => <EventTicket key={item.id} serial={formatFacultyEventSerial(opened.serial_number)} number={item.token_number} canteen={canteenName} numberLabel="Your event token number" />)}
            <div className="ev-follow"><p>Subscribe on YouTube</p><SocialIconLinks className="gap-3" /></div>
          </> : <button type="button" disabled={issuing || (opened.is_event_creator && !opened.capacity_available)} onClick={() => void generateToken()} className="rd-btn mt-5 w-full">{issuing ? "Generating…" : opened.is_event_creator && !opened.capacity_available ? "Event full" : "Generate Token"}</button>}
          {error && <p role="alert" className="rd-notice mt-4">{error}</p>}
        </div>
      </section>
    </div>}
  </section>;
}

import { useEffect, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Ticket, X } from "lucide-react";
import { issueFacultyEventToken, verifyFacultyEventAccessCode } from "@/lib/hungry.functions";
import { useFacultyEvents, type FacultyEventCard } from "@/lib/use-faculty-events";
import { EventLogoImage } from "@/components/foodexa/FacultyEventLogo";
import { SocialIconLinks } from "@/components/foodexa/SocialIconLinks";
import { EventFacts, EventTicket } from "@/components/foodexa/EventTicket";
import { EventPicture } from "@/components/events/EventArt";
import { EventEmpty, EventNote, EventWhen } from "@/components/events/EventParts";
import { formatFacultyEventSerial } from "@/lib/faculty-event-serial";

type SelectedEvent = Pick<FacultyEventCard, "id" | "serial_number">;
type EventToken = { id: string; token_number: string; status: string };
type VerifiedEvent = {
  id: string;
  name: string;
  serial_number: number;
  description: string;
  category: string;
  event_date: string | null;
  event_time: string | null;
  venue: string;
  tokens_remaining: number | null;
  is_event_creator: boolean;
  capacity_available: boolean;
  my_tokens: EventToken[];
  event_logo_url: string | null;
};

const TOKEN_STATUS: Record<string, string> = { issued: "Ready to use", collected: "Served" };

/** The events anyone at the canteen can take part in: enter the code, then get a token. */
export function PublishedEventsTab({ canteenId, canteenName }: { canteenId: string; canteenName: string }) {
  const { events, loading, error: loadingError, revision } = useFacultyEvents(canteenId);
  const [selected, setSelected] = useState<SelectedEvent | null>(null);
  const [opened, setOpened] = useState<VerifiedEvent | null>(null);
  const [accessCode, setAccessCode] = useState("");
  const [verifiedCode, setVerifiedCode] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const verifyCode = useServerFn(verifyFacultyEventAccessCode);
  const issueToken = useServerFn(issueFacultyEventToken);
  const openedEventId = opened?.id;
  const openedEventSerial = opened?.serial_number;

  // Refresh only after access has been verified. This keeps each open dialog's
  // token and capacity information current without exposing it in the listing.
  useEffect(() => {
    if (!revision || !openedEventId || openedEventSerial === undefined || !verifiedCode) return;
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
          setError("This event has ended or changed. Enter the access code again.");
        }
      }
    };
    void refresh();
    return () => { active = false; };
  }, [revision, openedEventId, openedEventSerial, verifiedCode, verifyCode]);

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
      // The new token is below the event details, so it is brought into view.
      window.setTimeout(() => document.querySelector(".ev-ticket")?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 80);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate the event token. Please try again.");
    } finally {
      setIssuing(false);
    }
  }

  return <section className="hzev-list" aria-label="Published faculty events">
    {loadingError && <EventNote note={{ ok: false, text: loadingError }} />}
    {loading && <p role="status" className="hzev-help">Loading events…</p>}
    {!loading && !loadingError && events.length === 0 && <EventEmpty art="festival" title="No published events yet">When an event at {canteenName} is confirmed, it appears here for everyone.</EventEmpty>}
    {events.length > 0 && <div className="hzev-grid">{events.map((event) => <article key={event.id} id={`published-${event.id}`} className="hzev-card">
      <EventPicture src={event.event_logo_url} category={event.category} alt={`${event.name} event image`} />
      <div className="hzev-card-badge"><span className="hzev-pill is-ok">Published</span></div>
      <div className="hzev-card-body">
        <h3 data-no-translate>{event.name}</h3>
        <EventWhen event={event} people={event.participants} />
        {event.description && <p data-no-translate className="hzev-card-text">{event.description}</p>}
        <button type="button" onClick={() => { setSelected(event); setAccessCode(""); setError(""); }} aria-label={`View event ${formatFacultyEventSerial(event.serial_number)}`} className="hzev-btn">Get Token</button>
      </div>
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
            : <EventPicture src={null} category={opened.category} alt="" />}
        </header>
        <div className="ev-body">
          <p className="ev-serial">{formatFacultyEventSerial(opened.serial_number)}</p>
          <h3 data-no-translate id="event-dialog-title" className="ev-title">{opened.name}</h3>
          {opened.description && <p data-no-translate className="ev-desc">{opened.description}</p>}
          <EventFacts date={opened.event_date} time={opened.event_time} venue={opened.venue} canteen={canteenName} />
          {opened.is_event_creator && opened.tokens_remaining !== null && <p className="ev-places">{opened.tokens_remaining} places remaining</p>}
          {opened.is_event_creator && !opened.capacity_available && opened.my_tokens.length === 0 && <p role="status" className="rd-warn mt-4">This event has reached its token capacity.</p>}
          {opened.my_tokens.length > 0 ? <>
            {opened.my_tokens.map((item) => <EventTicket key={item.id} serial={formatFacultyEventSerial(opened.serial_number)} number={item.token_number} canteen={canteenName} status={TOKEN_STATUS[item.status]} usable={item.status === "issued"} numberLabel="Your event token number" />)}
            <div className="ev-follow"><p>Subscribe on YouTube</p><SocialIconLinks className="gap-3" /></div>
          </> : <button type="button" disabled={issuing || (opened.is_event_creator && !opened.capacity_available)} onClick={() => void generateToken()} className="rd-btn mt-5 w-full">{issuing ? "Generating…" : opened.is_event_creator && !opened.capacity_available ? "Event full" : "Generate Token"}</button>}
          {error && <p role="alert" className="rd-notice mt-4">{error}</p>}
        </div>
      </section>
    </div>}
  </section>;
}

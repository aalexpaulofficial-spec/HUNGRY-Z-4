import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarPlus, CheckCircle2, ClipboardList, Copy, Download, PartyPopper, Pencil, Plus, Share2, Ticket, Trash2, X } from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import {
  askFacultyApproval, cancelFacultyEventToken, createFacultyEvent, deleteFacultyEvent, distributeFacultyEventTokens, getFacultyApproval, listMyFacultyEventTokens, requestFacultyEventCapacity, reviewFacultyEventQuotation, updateFacultyEvent, updateFacultyEventLogo, type FacultyApproval,
} from "@/lib/hungry.functions";
import { EVENT_CATEGORIES, eventDraft, facultyAction, foodTotal, formatEventTime, formatINR, type EventCategory, type EventDraft } from "@/lib/faculty-event-flow";
import { canEditFacultyEvent } from "@/lib/faculty-event-access";
import { formatEventDate, formatFacultyEventSerial } from "@/lib/faculty-event-serial";
import { createFacultyEventTokenQrUrl } from "@/lib/faculty-event-token-qr";
import { useFacultyEvents } from "@/lib/use-faculty-events";
import { EventArt, EventPicture } from "@/components/events/EventArt";
import { EventCard, EventEmpty, EventNote, EventScreen, EventStatusPill, EventTracker, EventWhen, FoodTable, TokenNumbers, WrittenNote } from "@/components/events/EventParts";
import { EventWizard } from "@/components/events/EventWizard";
import type { EventImage } from "@/components/events/EventImageField";
import { countTokens, saveEventImage, useEventAction, useEventBack, useEventDesk, type EventDesk, type EventRow, type EventToken } from "@/components/events/use-event-desk";
import { EventTicket } from "@/components/foodexa/EventTicket";
import { PublishedEventsTab } from "@/components/foodexa/PublishedEventsTab";

/** Brings the card of one published event into view, as soon as the list has it. */
function showPublished(eventId: string) {
  let tries = 0;
  const look = window.setInterval(() => {
    const card = document.getElementById(`published-${eventId}`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (card || ++tries > 40) window.clearInterval(look);
  }, 200);
  return () => window.clearInterval(look);
}

/** Students and guests take part in published events. Planning one is for faculty, so nothing here can create or manage. */
export function ParticipantEvents({ canteenId, canteenName, focusEventId }: { canteenId: string; canteenName: string; focusEventId?: string | undefined }) {
  const [section, setSection] = useState<"published" | "tokens">("published");
  useEffect(() => { if (!focusEventId) return; setSection("published"); return showPublished(focusEventId); }, [focusEventId]);
  return <div className="hzev is-faculty">
    <nav className="hzev-sections is-two" aria-label="Faculty Events">{SECTIONS.filter(({ id }) => id === "published" || id === "tokens").map(({ id, label, Icon }) => <button key={id} type="button" aria-current={section === id ? "page" : undefined} onClick={() => setSection(id as "published" | "tokens")}><span><Icon aria-hidden="true" /></span>{label}</button>)}</nav>
    {section === "published" ? <PublishedEventsTab canteenId={canteenId} canteenName={canteenName} /> : <MyTokens canteenId={canteenId} onFind={() => setSection("published")} />}
  </div>;
}

type Section = "create" | "mine" | "published" | "tokens";
const SECTIONS = [
  { id: "create", label: "Create Event", Icon: CalendarPlus }, { id: "mine", label: "My Events", Icon: ClipboardList },
  { id: "published", label: "Published Events", Icon: PartyPopper }, { id: "tokens", label: "My Tokens", Icon: Ticket },
] as const;
type Open = { kind: "new"; category?: EventCategory } | { kind: "edit"; id: string } | { kind: "event"; id: string } | { kind: "sent"; id: string; name: string; warning: string } | null;

/** Everything a faculty member does with events: ask for one, follow it, join others, and keep the tokens. */
export function FacultyEvents({ canteenId, canteenName, userId, focusEventId }: { canteenId: string; canteenName: string; userId: string; focusEventId?: string | undefined }) {
  const desk = useEventDesk(canteenId);
  const [section, setSection] = useState<Section>("create");
  const [open, setOpen] = useState<Open>(null);
  const approval = useFacultyApproval();
  const create = useServerFn(createFacultyEvent);
  const update = useServerFn(updateFacultyEvent);
  const saveLogo = useServerFn(updateFacultyEventLogo);
  const needsMe = desk.events.filter(({ status }) => status === "quotation_received").length;
  const close = useCallback(() => setOpen(null), []);
  const goTo = (next: Section) => { setOpen(null); setSection(next); };
  // Every screen starts at its top.
  const screen = open ? `${open.kind}${"id" in open ? open.id : ""}` : section;
  const shown = useRef(screen);
  useEffect(() => { if (shown.current !== screen) { shown.current = screen; window.scrollTo?.({ top: 0 }); } }, [screen]);

  // Opened from a notice: the event itself if it is mine, otherwise its card among the published events.
  const focused = useRef("");
  useEffect(() => {
    if (!focusEventId || desk.loading || focused.current === focusEventId) return;
    focused.current = focusEventId;
    if (desk.events.some(({ id }) => id === focusEventId)) { setSection("mine"); setOpen({ kind: "event", id: focusEventId }); return; }
    setSection("published");
    showPublished(focusEventId);
  }, [focusEventId, desk.loading, desk.events]);

  const details = (draft: EventDraft) => ({
    category: draft.category || "other" as const, name: draft.name.trim(), description: draft.description.trim(), eventDate: draft.date, eventTime: draft.time, venue: draft.venue.trim(),
    foodRequirements: draft.food, customFoodRequest: draft.custom.trim(), foodRequestMessage: draft.request.trim(), facultyBudget: draft.budget ? Number(draft.budget) : null,
  });
  /** The event is what matters. A picture that could not be saved is reported, never lost silently. */
  async function keepImage(eventId: string, image: EventImage) {
    try { await saveEventImage(userId, eventId, image, saveLogo); return ""; } catch { return "The picture could not be saved. You can add it again from My Events."; }
  }
  async function send(draft: EventDraft, image: EventImage) {
    const made = await create({ data: { ...details(draft), initialCapacity: Number(draft.people) } });
    const warning = image ? await keepImage(made.id, image) : "";
    await desk.reload();
    setSection("mine");
    setOpen({ kind: "sent", id: made.id, name: draft.name.trim(), warning });
  }

  const event = open && "id" in open ? desk.events.find(({ id }) => id === open.id) : undefined;
  if (open?.kind === "new" && approval.blocked) return <div className="hzev is-faculty"><ApprovalGate approval={approval} onBack={close} /></div>;
  if (open?.kind === "new") return <div className="hzev is-faculty"><EventWizard side="faculty" title="Create an Event" canteenName={canteenName} menu={desk.menu} start={open.category ? { category: open.category } : {}} submitLabel="Send to Canteen" busyLabel="Sending…" onSubmit={send} onClose={close} draftKey={`hungry-event-draft-${userId}-${canteenId}`} /></div>;
  if (open?.kind === "edit" && event) return <div className="hzev is-faculty"><EventWizard side="faculty" title="Edit Request" canteenName={canteenName} menu={desk.menu} start={eventDraft(event)} image={desk.pictures[event.id] ? { saved: desk.pictures[event.id]! } : null} editing submitLabel="Save Changes" busyLabel="Saving…"
    onClose={() => setOpen({ kind: "event", id: event.id })}
    onSubmit={async (draft, image) => {
      await update({ data: { eventId: event.id, ...details(draft), capacity: Number(draft.people) } });
      if (image ? !("saved" in image) : event.event_logo_path) { const problem = await keepImage(event.id, image); if (problem) throw new Error(problem); }
      await desk.reload();
      setOpen({ kind: "event", id: event.id });
    }} /></div>;
  if (open?.kind === "sent") return <div className="hzev is-faculty"><Sent name={open.name} canteenName={canteenName} warning={open.warning} onView={() => setOpen({ kind: "event", id: open.id })} onClose={close} /></div>;
  if (open?.kind === "event" && event) return <div className="hzev is-faculty"><MyEvent key={event.id} event={event} desk={desk} canteenName={canteenName} onBack={close} onEdit={() => setOpen({ kind: "edit", id: event.id })} /></div>;

  return <div className="hzev is-faculty">
    <nav className="hzev-sections" aria-label="Faculty Events">{SECTIONS.map(({ id, label, Icon }) => <button key={id} type="button" aria-current={section === id ? "page" : undefined} onClick={() => goTo(id)}><span><Icon aria-hidden="true" />{id === "mine" && needsMe > 0 && <i aria-label={`${needsMe} waiting for you`}>{needsMe}</i>}</span>{label}</button>)}</nav>
    {section === "create" && approval.blocked && <ApprovalGate approval={approval} />}
    {section === "create" && !approval.blocked && <Welcome onCreate={(category) => setOpen(category ? { kind: "new", category } : { kind: "new" })} />}
    {section === "mine" && <section className="hzev-list" aria-label="My events">
      {desk.failed && <EventNote note={{ ok: false, text: "Your events could not be refreshed. Trying again…" }} />}
      {desk.loading ? <p role="status" className="hzev-help">Loading your events…</p> : !desk.events.length ? <EventEmpty art="seminar" title="You have not planned an event yet" action={<button type="button" className="hzev-btn" onClick={() => setOpen({ kind: "new" })}>Create an Event</button>}>Send your first request. You can follow it here from quotation to the last token.</EventEmpty>
        : <div className="hzev-grid">{desk.events.map((item) => <EventCard key={item.id} id={`event-${item.id}`} name={item.name} image={desk.pictures[item.id]} event={item} people={item.approved_capacity} badge={<EventStatusPill status={item.status} side="faculty" />} action={facultyAction(item)} primary={["quotation_received", "published"].includes(item.status)} onOpen={() => setOpen({ kind: "event", id: item.id })}><EventTracker status={item.status} /></EventCard>)}</div>}
    </section>}
    {section === "published" && <PublishedEventsTab canteenId={canteenId} canteenName={canteenName} />}
    {section === "tokens" && <MyTokens canteenId={canteenId} onFind={() => goTo("published")} />}
  </div>;
}

/** null while it is loading. If it can't be read, nothing is blocked here: the server decides again. */
function useFacultyApproval() {
  const read = useServerFn(getFacultyApproval);
  const ask = useServerFn(askFacultyApproval);
  const [status, setStatus] = useState<FacultyApproval | null>(null);
  const waiting = status === "waiting" || status === "rejected";
  useEffect(() => {
    let active = true;
    const load = () => { if (document.visibilityState === "visible") read().then((now) => { if (active) setStatus(now); }, () => undefined); };
    load();
    document.addEventListener("visibilitychange", load);
    // The decision arrives as a notification, so the page changes together with the bell.
    window.addEventListener("hungry:notification", load);
    const timer = waiting ? window.setInterval(load, 20_000) : undefined;
    return () => { active = false; document.removeEventListener("visibilitychange", load); window.removeEventListener("hungry:notification", load); window.clearInterval(timer); };
  }, [read, waiting]);
  return { status, blocked: status !== null && status !== "approved", ask: async () => setStatus(await ask()) };
}

/** Anyone can choose "Faculty" when they register, so HUNGRY Z confirms the person once. */
function ApprovalGate({ approval, onBack }: { approval: ReturnType<typeof useFacultyApproval>; onBack?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { status } = approval;
  async function ask() {
    setBusy(true); setError("");
    try { await approval.ask(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not send your request. Please try again."); } finally { setBusy(false); }
  }
  return <>
    <EventEmpty art="seminar" title={status === "waiting" ? "We are checking your account" : status === "rejected" ? "Your faculty account was not approved" : "One quick check first"}
      action={status === "none" ? <button type="button" className="hzev-btn" disabled={busy} onClick={() => void ask()}>{busy ? "Sending…" : "Ask for approval"}</button> : onBack ? <button type="button" className="hzev-btn" onClick={onBack}>Back</button> : undefined}>
      {status === "waiting" ? "HUNGRY Z will approve your faculty account soon. We will send you a notification." : status === "rejected" ? "Email official@flamesone.com if this is a mistake." : "HUNGRY Z approves every faculty member once. After that you can plan as many events as you like."}
    </EventEmpty>
    {error && <EventNote note={{ ok: false, text: error }} />}
  </>;
}

function Welcome({ onCreate }: { onCreate: (category?: EventCategory) => void }) {
  return <section className="hzev-welcome" aria-labelledby="hzev-welcome-title">
    <div className="hzev-hero">
      <div><h2 id="hzev-welcome-title">Great Events. Effortless Food Management.</h2>
        <p>From academic seminars to memorable celebrations, organise your event's food requirements, coordinate with your canteen and manage participant food tokens — all in one place.</p>
        <button type="button" className="hzev-btn is-light" onClick={() => onCreate()}><Plus aria-hidden="true" />Create an Event</button></div>
      <div className="hzev-hero-art" aria-hidden="true"><EventArt category="cultural" /><EventArt category="seminar" /><EventArt category="celebration" /></div>
    </div>
    <h3 className="hzev-title">What are you planning?</h3>
    <div className="hzev-categories">{EVENT_CATEGORIES.map((category) => <button key={category.id} type="button" onClick={() => onCreate(category.id)}><EventArt category={category.id} /><b>{category.label}</b><small>{category.hint}</small></button>)}</div>
  </section>;
}

function Sent({ name, canteenName, warning, onView, onClose }: { name: string; canteenName: string; warning: string; onView: () => void; onClose: () => void }) {
  useEventBack("faculty", true, onClose);
  return <section className="hzev-sent" aria-label="Request sent">
    <CheckCircle2 aria-hidden="true" /><h2>Sent to {canteenName}</h2>
    <p>Your request for <b data-no-translate>{name}</b> is with the canteen. You will be told as soon as its quotation arrives.</p>
    <EventTracker status="requested" />
    {warning && <EventNote note={{ ok: false, text: warning }} />}
    <div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" onClick={onClose}>My Events</button><button type="button" className="hzev-btn" onClick={onView}>View Request</button></div>
  </section>;
}

function MyEvent({ event, desk, canteenName, onBack, onEdit }: { event: EventRow; desk: EventDesk; canteenName: string; onBack: () => void; onEdit: () => void }) {
  const answer = useServerFn(reviewFacultyEventQuotation);
  const cancel = useServerFn(deleteFacultyEvent);
  const { busy, note, run } = useEventAction();
  const [answered, setAnswered] = useState("");
  const [changing, setChanging] = useState(false);
  const [message, setMessage] = useState("");
  useEventBack("faculty", true, () => { if (changing) setChanging(false); else onBack(); });
  const { status } = event;
  const quantities = event.food_confirmation.quantities ?? {}, prices = event.food_confirmation.prices ?? {};
  const quoted = Object.keys(quantities).length > 0;
  const counts = countTokens(event, desk.tokensOf(event.id));
  const waiting = ["requested", "accepted", "changes_requested"].includes(status);
  const canCancel = !["closed", "rejected"].includes(status);
  const total = foodTotal(quantities, prices);

  const respond = (approve: boolean) => { setAnswered(approve ? "published" : "changes_requested"); return run(approve ? "approve" : "change", async () => {
    await answer({ data: { eventId: event.id, approve, note: approve ? "" : message.trim() } });
    setChanging(false); setMessage("");
    await desk.reload();
    return approve ? "Your event is confirmed and published. Its access code is ready." : "Your message was sent. The canteen will send a new quotation.";
  }, "Could not update the quotation. Please try again."); };
  async function remove() {
    if (!window.confirm(`Cancel ${event.name}? The canteen and everyone who holds a token will be told.`)) return;
    if (await run("cancel", async () => { await cancel({ data: { eventId: event.id } }); await desk.reload(); }, "Could not cancel this event.")) onBack();
  }

  return <EventScreen title="Event Details" onBack={onBack} aside={<EventStatusPill status={status} side="faculty" />}>
    <div className="hzev-columns">
      <div className="hzev-fields">
        <div className="hzev-lead"><EventPicture src={desk.pictures[event.id]} category={event.category} alt={`${event.name} event image`} /><small>{formatFacultyEventSerial(event.serial_number)}</small><h1 data-no-translate>{event.name}</h1><EventWhen event={event} people={event.approved_capacity} />{event.description && <p data-no-translate className="hzev-text">{event.description}</p>}</div>
        <EventTracker status={status} />
      </div>
      <div className="hzev-side">
        {/* Good news belongs to the status it was about. */}
        <EventNote note={note?.ok && answered !== status ? null : note} />
        {waiting && <div className="hzev-panel is-soft"><h3>{status === "changes_requested" ? "Waiting for a new quotation" : "Waiting for the quotation"}</h3><p className="hzev-help">{canteenName} is checking your dishes and prices. You will be told when the quotation is ready.</p></div>}
        {status === "rejected" && <div className="hzev-panel is-soft"><h3>The canteen declined this request</h3><p className="hzev-help">You can send a new request with another date or menu.</p></div>}
        {status === "approved" && <div className="hzev-panel is-soft"><h3>Almost ready</h3><p className="hzev-help">You approved the quotation. {canteenName} will publish the event.</p></div>}
        {status === "quotation_received" && <div className="hzev-panel is-act"><div className="hzev-panel-head"><h3>Quotation from {canteenName}</h3></div>
          <FoodTable quantities={quantities} prices={prices} total="Total" />
          <p className="hzev-estimate"><span>For each participant</span><strong>{formatINR(total / Math.max(1, event.initial_capacity))}</strong></p>
          {event.faculty_budget && <p className="hzev-estimate"><span>Your budget</span><strong className={total > event.faculty_budget ? "is-over" : ""}>{formatINR(event.faculty_budget)}{total > event.faculty_budget && ` · ${formatINR(total - event.faculty_budget)} over`}</strong></p>}
          <WrittenNote title="Note from the canteen">{event.canteen_note}</WrittenNote>
          {changing ? <><div className="hzev-field"><label htmlFor="hzev-change">What should change?</label><textarea id="hzev-change" autoFocus rows={3} maxLength={500} value={message} placeholder="Please replace the dessert and lower the total" onChange={(input) => setMessage(input.currentTarget.value)} /></div>
            <div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" onClick={() => setChanging(false)}>Back</button><button type="button" className="hzev-btn" disabled={!!busy || !message.trim()} onClick={() => void respond(false)}>{busy === "change" ? "Sending…" : "Send Message"}</button></div></>
            : <><p className="hzev-help">Confirming publishes the event at once and creates its 7-digit access code.</p>
              <div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" disabled={!!busy} onClick={() => setChanging(true)}>Request Changes</button><button type="button" className="hzev-btn" disabled={!!busy} onClick={() => void respond(true)}>{busy === "approve" ? "Confirming…" : "Confirm Event"}</button></div></>}
        </div>}
        {status === "published" && <Tokens event={event} desk={desk} canteenName={canteenName} />}
        {status === "closed" && <div className="hzev-panel"><div className="hzev-panel-head"><h3>What was served</h3></div>
          <p className="hzev-big"><small>Final expenditure</small><strong>{formatINR(foodTotal(event.served_food_quantities, prices))}</strong></p>
          <FoodTable quantities={event.served_food_quantities} prices={prices} />
          <p className="hzev-estimate"><span>Agreed quotation</span><strong>{formatINR(total)}</strong></p><TokenNumbers {...counts} /></div>}
        {["requested", "accepted", "changes_requested", "rejected"].includes(status) && <div className="hzev-panel"><div className="hzev-panel-head"><h3>Your request</h3>{canEditFacultyEvent(event) && <button type="button" className="hzev-edit" onClick={onEdit}><Pencil aria-hidden="true" />Edit</button>}</div>
          <FoodTable quantities={event.food_requirements} /><WrittenNote title="Not on the menu">{event.custom_food_request}</WrittenNote><WrittenNote title="Special instructions">{event.food_request_message}</WrittenNote>
          {event.faculty_budget && <p className="hzev-estimate"><span>Your budget</span><strong>{formatINR(event.faculty_budget)}</strong></p>}
          <WrittenNote title="Your last message">{event.faculty_note}</WrittenNote><WrittenNote title="Note from the canteen">{event.canteen_note}</WrittenNote></div>}
        {status === "published" && quoted && <div className="hzev-panel"><div className="hzev-panel-head"><h3>Confirmed food</h3></div><FoodTable quantities={quantities} prices={prices} total="Total" /><WrittenNote title="Note from the canteen">{event.canteen_note}</WrittenNote></div>}
        {canCancel && <button type="button" className="hzev-link is-danger" disabled={!!busy} onClick={() => void remove()}><Trash2 aria-hidden="true" />Cancel this event</button>}
      </div>
    </div>
  </EventScreen>;
}

const canShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";
/** The phone's own share sheet, or a copy where there is none. Closing the sheet is not an error. */
async function share(title: string, text: string, url: string): Promise<string | void> {
  if (canShare()) {
    try { await navigator.share({ title, text, url }); } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) throw new Error("Could not open sharing on this device."); }
    return;
  }
  await navigator.clipboard.writeText(`${text}\n${url}`);
  return "Copied. Paste it into a message.";
}
const TOKEN_WORDS: Record<string, [string, string]> = { issued: ["Not used yet", "wait"], collected: ["Served", "ok"], cancelled: ["Cancelled", "no"] };

/** After confirmation: the access code for faculty, tokens to hand out, and live collection. */
function Tokens({ event, desk, canteenName }: { event: EventRow; desk: EventDesk; canteenName: string }) {
  const distribute = useServerFn(distributeFacultyEventTokens);
  const cancelToken = useServerFn(cancelFacultyEventToken);
  const askPlaces = useServerFn(requestFacultyEventCapacity);
  const { busy, note, run } = useEventAction();
  const [count, setCount] = useState("");
  const [more, setMore] = useState("");
  const [asking, setAsking] = useState(false);
  const [search, setSearch] = useState("");
  const [printing, setPrinting] = useState<EventToken[]>([]);
  const sheet = useRef<HTMLDivElement>(null);
  const tokens = desk.tokensOf(event.id);
  const counts = countTokens(event, tokens);
  const mine = tokens.filter(({ distributed }) => distributed);
  const usable = mine.filter(({ status }) => status === "issued");
  const shown = mine.filter(({ token_number }) => token_number.includes(search.trim()));
  const requests = desk.places.filter(({ event_id }) => event_id === event.id);
  const pending = requests.find(({ status }) => status === "pending");
  const when = [event.event_date && formatEventDate(event.event_date), formatEventTime(event.event_time)].filter(Boolean).join(", ");
  const wanted = Number(count);

  useEffect(() => {
    if (!printing.length) return;
    // The QR codes are drawn in the same step as this list, so they are ready here.
    void run("print", async () => {
      const { downloadTokenSheet } = await import("@/lib/event-token-sheet");
      const codes = new Map([...sheet.current?.querySelectorAll("canvas") ?? []].map((canvas) => [canvas.id, canvas]));
      if (!await downloadTokenSheet({ name: event.name, when, venue: event.venue, canteen: canteenName }, printing.map((token) => ({ id: token.id, number: token.token_number })), (id) => codes.get(`sheet-${id}`) ?? null)) throw new Error("Could not make the PDF on this device.");
      return "Your tokens are downloaded as a PDF, ready to print.";
    }, "Could not make the PDF on this device.").finally(() => setPrinting([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printing]);

  return <>
    <div className="hzev-code"><div><small>Event access code</small><strong data-no-translate>{event.event_code}</strong><p>Participants open the event with this code and take their own token.</p></div>
      <button type="button" onClick={() => void run("share", () => share(event.name, `You are invited to ${event.name}${when ? ` on ${when}` : ""} at ${event.venue}. Open Faculty Events in HUNGRY Z and use the access code ${event.event_code}.`, "https://www.hungryz.in/app"), "Could not share the code.")}>{canShare() ? <Share2 aria-hidden="true" /> : <Copy aria-hidden="true" />}{canShare() ? "Share" : "Copy"}</button></div>
    <EventNote note={note} />
    <div className="hzev-panel"><div className="hzev-panel-head"><h3>Live collection</h3></div><TokenNumbers {...counts} /></div>
    <div className="hzev-panel"><div className="hzev-panel-head"><h3>Tokens to hand out</h3>{usable.length > 0 && <button type="button" className="hzev-edit" disabled={!!busy} onClick={() => setPrinting(usable)}><Download aria-hidden="true" />{busy === "print" ? "Preparing…" : "Print"}</button>}</div>
      <p className="hzev-help">Create tokens for guests and participants, then share each link or print them all. Every token works once.</p>
      <form className="hzev-inline" onSubmit={(input) => { input.preventDefault(); if (wanted) void run("make", async () => { const { made } = await distribute({ data: { eventId: event.id, count: wanted } }); setCount(""); await desk.reload(); return `${made} ${made === 1 ? "token is" : "tokens are"} ready to share.`; }, "Could not create the tokens. Please try again."); }}>
        <input inputMode="numeric" aria-label="How many tokens" placeholder={counts.left ? `Up to ${Math.min(500, counts.left)}` : "No places left"} disabled={!counts.left} maxLength={3} value={count} onChange={(input) => setCount(input.currentTarget.value.replace(/\D/g, ""))} />
        <button type="submit" className="hzev-btn" disabled={!!busy || !wanted || wanted > counts.left || wanted > 500}>{busy === "make" ? "Creating…" : "Create Tokens"}</button>
      </form>
      {wanted > counts.left && <p role="alert" className="hzev-field-error">Only {counts.left} places are left.</p>}
      {mine.length > 8 && <input className="hzev-find" type="search" inputMode="numeric" aria-label="Find a token number" placeholder="Find a token number" value={search} onChange={(input) => setSearch(input.currentTarget.value)} />}
      {mine.length > 0 && <ul className="hzev-tokens">{shown.map((token) => <li key={token.id}><b>{token.token_number}</b><span className={`hzev-pill is-${TOKEN_WORDS[token.status]?.[1] ?? "wait"}`}>{TOKEN_WORDS[token.status]?.[0]}</span>
        {token.status === "issued" && <span className="hzev-token-actions"><button type="button" aria-label={`Share token ${token.token_number}`} disabled={!!busy} onClick={() => void run("share", () => share(event.name, `Your food token ${token.token_number} for ${event.name}.`, createFacultyEventTokenQrUrl(token.id)), "Could not share this token.")}><Share2 aria-hidden="true" /></button>
          <button type="button" aria-label={`Cancel token ${token.token_number}`} disabled={!!busy} onClick={() => { if (window.confirm(`Cancel token ${token.token_number}? It can no longer be used, and its place becomes free.`)) void run("void", async () => { await cancelToken({ data: { tokenId: token.id } }); await desk.reload(); return `Token ${token.token_number} is cancelled.`; }, "Could not cancel this token."); }}><X aria-hidden="true" /></button></span>}</li>)}</ul>}
    </div>
    <div className="hzev-panel"><div className="hzev-panel-head"><h3>Need more places?</h3>{!pending && !asking && <button type="button" className="hzev-edit" onClick={() => setAsking(true)}><Plus aria-hidden="true" />Ask</button>}</div>
      {pending ? <p className="hzev-help">You asked for {pending.additional_tokens} more places. The canteen is checking the food.</p> : asking ? <form className="hzev-inline" onSubmit={(input) => { input.preventDefault(); if (Number(more)) void run("more", async () => { await askPlaces({ data: { eventId: event.id, additionalTokens: Number(more) } }); setMore(""); setAsking(false); await desk.reload(); return "Your request for more places was sent."; }, "Could not send the request."); }}>
        <input autoFocus inputMode="numeric" aria-label="How many more places" placeholder="How many more?" maxLength={4} value={more} onChange={(input) => setMore(input.currentTarget.value.replace(/\D/g, ""))} /><button type="submit" className="hzev-btn" disabled={!!busy || !Number(more)}>{busy === "more" ? "Sending…" : "Send"}</button></form>
        : <p className="hzev-help">The canteen confirms the extra food before the places are added.</p>}
      {requests.filter(({ status }) => status !== "pending").slice(0, 3).map((request) => <p key={request.id} className="hzev-help">+{request.additional_tokens} places · {request.status === "approved" ? "added" : "declined"}{request.canteen_note && <> · <span data-no-translate>{request.canteen_note}</span></>}</p>)}
    </div>
    {printing.length > 0 && <div ref={sheet} hidden>{printing.map((token) => <QRCodeCanvas key={token.id} id={`sheet-${token.id}`} value={createFacultyEventTokenQrUrl(token.id)} size={256} marginSize={2} level="M" />)}</div>}
  </>;
}

type MyToken = Awaited<ReturnType<typeof listMyFacultyEventTokens>>[number];
const STATES: Record<MyToken["state"], [string, string]> = { ready: ["Ready to use", "ok"], served: ["Served", "done"], cancelled: ["Cancelled", "no"], ended: ["Event ended", "done"] };

function MyTokens({ canteenId, onFind }: { canteenId: string; onFind: () => void }) {
  const list = useServerFn(listMyFacultyEventTokens);
  const { revision } = useFacultyEvents(canteenId);
  const [tokens, setTokens] = useState<MyToken[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const { note, run } = useEventAction();
  useEventBack("faculty", !!open, () => setOpen(null));
  useEffect(() => {
    let live = true;
    list().then((rows) => { if (live) { setTokens(rows); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [list, revision]);
  const token = tokens?.find(({ id }) => id === open);
  if (token) return <EventScreen title="My Token" onBack={() => setOpen(null)}>
    <div className="hzev-ticket">
      <EventPicture src={token.image} category={token.event.category} alt={`${token.event.name} event image`} />
      <h1 data-no-translate>{token.event.name}</h1><EventWhen event={token.event} people={token.event.participants} />
      <EventTicket serial={formatFacultyEventSerial(token.event.serial_number)} number={token.number} canteen={token.canteen} status={STATES[token.state][0]} numberLabel="Your event token number" usable={token.state === "ready"} />
      {token.state === "ready" && <><div className="hzev-qr"><QRCodeCanvas value={createFacultyEventTokenQrUrl(token.id)} size={176} marginSize={1} level="M" aria-label="QR code of your token" /></div>
        <EventNote note={note} /><button type="button" className="hzev-btn is-quiet" onClick={() => void run("share", () => share(token.event.name, `My food token ${token.number} for ${token.event.name}.`, createFacultyEventTokenQrUrl(token.id)), "Could not share this token.")}><Share2 aria-hidden="true" />Share Token</button></>}
    </div>
  </EventScreen>;
  return <section className="hzev-list" aria-label="My tokens">
    {failed && <EventNote note={{ ok: false, text: "Your tokens could not be loaded. Check your connection and open this page again." }} />}
    {!tokens && !failed && <p role="status" className="hzev-help">Loading your tokens…</p>}
    {tokens && !tokens.length && <EventEmpty art="celebration" title="No tokens yet" action={<button type="button" className="hzev-btn" onClick={onFind}>Find an Event</button>}>Open a published event with its access code to get your food token.</EventEmpty>}
    {!!tokens?.length && <div className="hzev-grid">{tokens.map((item) => <EventCard key={item.id} name={item.event.name} image={item.image} event={item.event} people={item.event.participants} badge={<span className={`hzev-pill is-${STATES[item.state][1]}`}>{STATES[item.state][0]}</span>} action="Show Token" primary={item.state === "ready"} onOpen={() => setOpen(item.id)}><p className="hzev-token-line"><Ticket aria-hidden="true" />Token <b>{item.number}</b></p></EventCard>)}</div>}
  </section>;
}

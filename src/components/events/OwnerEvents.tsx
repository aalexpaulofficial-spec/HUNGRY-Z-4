import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  collectFacultyEventToken, completeFacultyEvent, createCanteenEvent, deleteFacultyEvent, publishFacultyEvent, resolveAdditionalFacultyEventTokens, resolveFacultyEventCapacity,
  reviewFacultyEventRequest, submitFacultyEventQuotation, updateFacultyEvent, updateFacultyEventLogo,
} from "@/lib/hungry.functions";
import { confirmInLanguage, dashboardDate } from "@/lib/dashboard-language";
import { confirmServingDay } from "@/components/events/serving-day";
import { eventDraft, foodTotal, formatINR, ownerAction, ownerSection, OWNER_SECTIONS, quotationProblem, startQuotation, todayInIndia, type EventDraft, type FoodAmounts, type OwnerSection, type QuotationLine } from "@/lib/faculty-event-flow";
import { formatFacultyEventSerial } from "@/lib/faculty-event-serial";
import { supabase } from "@/integrations/supabase/client";
import type { EventCollection } from "@/lib/canteen-staff";
import { EventPicture } from "@/components/events/EventArt";
import { EventCard, EventEmpty, EventNote, EventScreen, EventStatusPill, EventTracker, EventWhen, FoodTable, TokenNumbers, WrittenNote } from "@/components/events/EventParts";
import { EventWizard, Quantity } from "@/components/events/EventWizard";
import type { EventImage } from "@/components/events/EventImageField";
import { countTokens, saveEventImage, useEventAction, useEventBack, useEventDesk, type EventDesk, type EventDish, type EventRow, type PlaceRequest } from "@/components/events/use-event-desk";

type Open = { kind: "new" } | { kind: "edit" | "event"; id: string } | null;
const pricesOf = (menu: EventDish[]) => Object.fromEntries(menu.map(({ name, price }) => [name, price]));
const agreed = (event: EventRow) => ({ quantities: event.food_confirmation.quantities ?? {}, prices: event.food_confirmation.prices ?? {} });

/** The canteen's side of Faculty Events. `focus` opens one event, from a notice or from the search. */
export function OwnerEvents({ canteenId, canteenName, userId, focus }: { canteenId: string; canteenName: string; userId: string; focus?: { id: string } | null }) {
  const desk = useEventDesk(canteenId);
  const [chosen, setChosen] = useState<OwnerSection | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [warning, setWarning] = useState("");
  const create = useServerFn(createCanteenEvent);
  const update = useServerFn(updateFacultyEvent);
  const saveLogo = useServerFn(updateFacultyEventLogo);
  const today = todayInIndia();
  const close = useCallback(() => setOpen(null), []);

  const sections = useMemo(() => {
    const sorted: Record<OwnerSection, EventRow[]> = { new: [], awaiting: [], upcoming: [], completed: [] };
    for (const event of desk.events) sorted[ownerSection(event.status)].push(event);
    // The next event comes first. Requests and finished events stay newest first.
    sorted.upcoming.sort((a, b) => `${a.event_date ?? "9"}${a.event_time ?? ""}`.localeCompare(`${b.event_date ?? "9"}${b.event_time ?? ""}`));
    return sorted;
  }, [desk.events]);
  // Until a section is chosen, the page opens where there is work.
  const section = chosen ?? (sections.new.length ? "new" : sections.upcoming.length ? "upcoming" : sections.awaiting.length ? "awaiting" : "new");
  const waitingFor = (event: EventRow) => desk.places.some(({ event_id, status }) => event_id === event.id && status === "pending") || desk.extraTokens.some(({ event_id }) => event_id === event.id);

  const handled = useRef<{ id: string } | null>(null);
  useEffect(() => {
    if (!focus || desk.loading || handled.current === focus) return;
    handled.current = focus;
    const event = desk.events.find(({ id }) => id === focus.id);
    if (event) { setChosen(ownerSection(event.status)); setOpen({ kind: "event", id: event.id }); }
  }, [focus, desk.loading, desk.events]);
  const screen = open ? `${open.kind}${"id" in open ? open.id : ""}` : "list";
  const shown = useRef(screen);
  useEffect(() => { if (shown.current !== screen) { shown.current = screen; window.scrollTo?.({ top: 0 }); } }, [screen]);

  const details = (draft: EventDraft) => ({ category: draft.category || "other" as const, name: draft.name.trim(), description: draft.description.trim(), eventDate: draft.date, eventTime: draft.time, venue: draft.venue.trim(), capacity: Number(draft.people) });
  const keepImage = async (eventId: string, image: EventImage) => { try { await saveEventImage(userId, eventId, image, saveLogo); return true; } catch { return false; } };
  const event = open && "id" in open ? desk.events.find(({ id }) => id === open.id) : undefined;

  if (open?.kind === "new") return <div className="hzev is-owner"><EventWizard side="canteen" title="Create Your Own Event" canteenName={canteenName} menu={desk.menu} submitLabel="Publish Event" busyLabel="Publishing…" onClose={close} draftKey={`hungry-owner-event-draft-${canteenId}`} onSubmit={async (draft, image) => {
    const made = await create({ data: { canteenId, ...details(draft), food: draft.food } });
    setWarning(image && !await keepImage(made.id, image) ? "The event is published, but its picture could not be saved. You can add it again with Edit." : "");
    await desk.reload();
    setChosen("upcoming"); setOpen({ kind: "event", id: made.id });
  }} /></div>;
  if (open?.kind === "edit" && event) return <div className="hzev is-owner"><EventWizard side="canteen" title="Edit Event" canteenName={canteenName} menu={desk.menu} start={{ ...eventDraft(event), people: String(event.approved_capacity) }} image={desk.pictures[event.id] ? { saved: desk.pictures[event.id]! } : null} editing aboutOnly submitLabel="Save Changes" busyLabel="Saving…" onClose={() => setOpen({ kind: "event", id: event.id })} onSubmit={async (draft, image) => {
    await update({ data: { eventId: event.id, ...details(draft), foodRequirements: event.food_requirements } });
    if ((image ? !("saved" in image) : !!event.event_logo_path) && !await keepImage(event.id, image)) throw new Error("The details are saved, but the picture could not be saved. Please try again.");
    await desk.reload();
    setOpen({ kind: "event", id: event.id });
  }} /></div>;
  if (open?.kind === "event" && event) return <div className="hzev is-owner"><OwnerEvent key={event.id} event={event} desk={desk} warning={warning} onBack={() => { setWarning(""); setChosen(ownerSection(event.status)); close(); }} onEdit={() => setOpen({ kind: "edit", id: event.id })} /></div>;

  const { empty, hint } = OWNER_SECTIONS.find(({ id }) => id === section)!;
  return <div className="hzev is-owner">
    <div className="hzev-top"><div><h2>Faculty Events</h2><p>Answer requests with one quotation. The event is published when faculty confirm it.</p></div><button type="button" className="hzev-btn" onClick={() => setOpen({ kind: "new" })}><Plus aria-hidden="true" />Create Your Own Event</button></div>
    <nav className="hzev-tabs" aria-label="Event sections">{OWNER_SECTIONS.map(({ id, label }) => <button key={id} type="button" aria-current={section === id ? "page" : undefined} onClick={() => setChosen(id)}><span>{label}</span><b data-no-translate>{sections[id].length}</b></button>)}</nav>
    <section className="hzev-list" aria-label="Events">
      {desk.failed && <EventNote note={{ ok: false, text: "The events could not be refreshed. Trying again…" }} />}
      {desk.loading ? <p role="status" className="hzev-help">Loading events…</p> : !sections[section].length ? <EventEmpty art={section === "completed" ? "celebration" : section === "upcoming" ? "festival" : "meeting"} title={empty}>{hint}</EventEmpty>
        : <div className="hzev-grid" key={section}>{sections[section].map((item) => {
          const { quantities, prices } = agreed(item);
          const counts = countTokens(item, desk.tokensOf(item.id));
          const dishes = Object.keys(item.food_requirements);
          const asks = item.status === "published" && waitingFor(item);
          return <EventCard key={item.id} id={`event-${item.id}`} name={item.name} image={desk.pictures[item.id]} event={item} people={item.approved_capacity} badge={asks ? <span className="hzev-pill is-act">More places requested</span> : <EventStatusPill status={item.status} side="canteen" />}
            action={asks ? "Review Request" : ownerAction(item, today)} primary={asks || !["quotation_received", "closed", "rejected"].includes(item.status)} onOpen={() => setOpen({ kind: "event", id: item.id })}>
            {section === "new" && <p className="hzev-card-line"><span>{dishes.length ? <span data-no-translate>{dishes.slice(0, 3).join(", ")}{dishes.length > 3 ? ` +${dishes.length - 3}` : ""}</span> : "Custom food request"}</span>{item.faculty_budget && <strong data-no-translate>{formatINR(item.faculty_budget)}</strong>}</p>}
            {section === "awaiting" && <p className="hzev-card-line"><span>Quotation total</span><strong data-no-translate>{formatINR(foodTotal(quantities, prices))}</strong></p>}
            {section === "upcoming" && <p className="hzev-card-line"><span>Tokens served</span><strong data-no-translate>{`${counts.served} / ${counts.given}`}</strong></p>}
            {item.status === "closed" && <p className="hzev-card-line"><span>Final expenditure</span><strong data-no-translate>{formatINR(foodTotal(item.served_food_quantities, prices))}</strong></p>}
          </EventCard>;
        })}</div>}
    </section>
  </div>;
}

function OwnerEvent({ event, desk, warning, onBack, onEdit }: { event: EventRow; desk: EventDesk; warning: string; onBack: () => void; onEdit: () => void }) {
  const remove = useServerFn(deleteFacultyEvent);
  const publish = useServerFn(publishFacultyEvent);
  const answerTokens = useServerFn(resolveAdditionalFacultyEventTokens);
  const { busy, note, run } = useEventAction();
  useEventBack("canteen", true, onBack);
  const { status } = event;
  const own = event.organizer === "canteen";
  const { quantities, prices } = agreed(event);
  const counts = countTokens(event, desk.tokensOf(event.id));
  const answering = ownerSection(status) === "new";
  const places = desk.places.find(({ event_id, status: state }) => event_id === event.id && state === "pending");

  async function cancelOwn() {
    if (!confirmInLanguage("Cancel this event? Everyone who holds a token will be told.")) return;
    if (await run("cancel", async () => { await remove({ data: { eventId: event.id } }); await desk.reload(); }, "Could not cancel this event.")) onBack();
  }
  return <EventScreen title="Event Details" onBack={onBack} aside={<EventStatusPill status={status} side="canteen" />}>
    <div className="hzev-columns">
      <div className="hzev-fields">
        <div className="hzev-lead"><EventPicture src={desk.pictures[event.id]} category={event.category} alt={`${event.name} event image`} /><small data-no-translate>{formatFacultyEventSerial(event.serial_number)}</small><h1 data-no-translate>{event.name}</h1><EventWhen event={event} people={event.approved_capacity} />{event.description && <p data-no-translate className="hzev-text">{event.description}</p>}</div>
        {own ? <p className="hzev-help">Your canteen created this event.</p> : <EventTracker status={status} />}
        {!own && !["published", "closed"].includes(status) && <div className="hzev-panel"><div className="hzev-panel-head"><h3>What faculty asked for</h3></div>
          <FoodTable quantities={event.food_requirements} /><WrittenNote title="Not on the menu">{event.custom_food_request}</WrittenNote><WrittenNote title="Special instructions">{event.food_request_message}</WrittenNote>
          {!Object.keys(event.food_requirements).length && !event.custom_food_request && !event.food_request_message && <p className="hzev-help">No dishes from the menu.</p>}
          {event.faculty_budget && <p className="hzev-estimate"><span>Faculty budget</span><strong data-no-translate>{formatINR(event.faculty_budget)}</strong></p>}</div>}
      </div>
      <div className="hzev-side">
        <EventNote note={note ?? (warning ? { ok: false, text: warning } : null)} />
        {answering && <QuotationEditor event={event} desk={desk} onDone={onBack} />}
        {status === "quotation_received" && <div className="hzev-panel"><div className="hzev-panel-head"><h3>Your quotation</h3></div><FoodTable quantities={quantities} prices={prices} total="Total" /><WrittenNote title="Your note">{event.canteen_note}</WrittenNote><p className="hzev-help">Faculty will confirm it or ask for changes. You will be told at once.</p></div>}
        {status === "approved" && <div className="hzev-panel is-act"><h3>Faculty approved your quotation</h3><p className="hzev-help">Confirm the event to publish it and create its access code.</p><button type="button" className="hzev-btn" disabled={!!busy} onClick={() => void run("publish", async () => { await publish({ data: { eventId: event.id, confirmedFoodQuantities: quantities, confirmedFoodPrices: prices, note: event.canteen_note } }); await desk.reload(); return "The event is confirmed and published."; }, "Could not publish this event.")}>{busy === "publish" ? "Confirming…" : "Confirm Event"}</button></div>}
        {status === "published" && <>
          {places && <PlacesRequest key={places.id} request={places} event={event} desk={desk} />}
          {desk.extraTokens.filter(({ event_id }) => event_id === event.id).map((request) => <div key={request.id} className="hzev-panel is-act"><h3>{`${request.requested_count} more tokens requested`}</h3><p className="hzev-help">They are taken from the places that are still free.</p><div className="hzev-actions">{([[false, "Decline"], [true, "Approve"]] as const).map(([approve, label]) => <button key={label} type="button" className={approve ? "hzev-btn" : "hzev-btn is-quiet"} disabled={!!busy} onClick={() => void run("tokens", async () => { await answerTokens({ data: { requestId: request.id, approve } }); await desk.reload(); return approve ? "The tokens are approved." : "The request is declined."; }, "Could not answer this request.")}>{label}</button>)}</div></div>)}
          <TokenDesk event={event} desk={desk} counts={counts} />
          {own && <OwnCode code={event.event_code} />}
          {Object.keys(quantities).length > 0 && <div className="hzev-panel"><div className="hzev-panel-head"><h3>Confirmed food</h3></div><FoodTable quantities={quantities} prices={prices} total="Total" /><WrittenNote title="Special instructions">{event.food_request_message}</WrittenNote></div>}
          <Finish event={event} desk={desk} left={counts.given - counts.served} />
          {own && <div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" onClick={onEdit}><Pencil aria-hidden="true" />Edit Event</button><button type="button" className="hzev-btn is-quiet" disabled={!!busy} onClick={() => void cancelOwn()}><Trash2 aria-hidden="true" />Cancel Event</button></div>}
        </>}
        {status === "closed" && <div className="hzev-panel"><p className="hzev-big"><small>Final expenditure</small><strong data-no-translate>{formatINR(foodTotal(event.served_food_quantities, prices))}</strong></p><FoodTable quantities={event.served_food_quantities} prices={prices} />
          <p className="hzev-estimate"><span>Agreed quotation</span><strong data-no-translate>{formatINR(foodTotal(quantities, prices))}</strong></p><TokenNumbers {...counts} /><ServedByStaff eventId={event.id} served={counts.served} /></div>}
        {status === "rejected" && <div className="hzev-panel is-soft"><h3>You declined this request</h3><WrittenNote title="Your note">{event.canteen_note}</WrittenNote></div>}
      </div>
    </div>
  </EventScreen>;
}

/** Dishes with quantity and price. `own` allows a dish that is not on the menu. */
function LineEditor({ lines, onChange, menu, asked, own }: { lines: QuotationLine[]; onChange: (lines: QuotationLine[]) => void; menu: EventDish[]; asked?: FoodAmounts; own: boolean }) {
  const [name, setName] = useState("");
  const change = (index: number, next: Partial<QuotationLine>) => onChange(lines.map((line, at) => at === index ? { ...line, ...next } : line));
  const has = (dish: string) => lines.some((line) => line.name.toLowerCase() === dish.trim().toLowerCase());
  const people = lines[0]?.quantity ?? 1;
  const add = () => { if (name.trim() && !has(name)) { onChange([...lines, { name: name.trim(), quantity: people, price: "" }]); setName(""); } };
  const free = menu.filter((dish) => !has(dish.name));
  return <>
    <div className="hzev-lines">{lines.map((line, index) => {
      const wanted = asked?.[line.name];
      const missing = menu.length > 0 && !menu.some((dish) => dish.name === line.name);
      return <div key={line.name} className="hzev-line">
        <div><b data-no-translate>{line.name}</b>{wanted !== undefined && wanted !== line.quantity && <small>{`Faculty asked for ${wanted}`}</small>}{missing && <small>Not on your available menu</small>}</div>
        <button type="button" className="hzev-remove" aria-label={`Remove ${line.name}`} onClick={() => onChange(lines.filter((_, at) => at !== index))}><X aria-hidden="true" /></button>
        <div className="hzev-line-edit"><Quantity name={line.name} value={line.quantity} min={1} onChange={(quantity) => change(index, { quantity })} />
          <div className="hzev-money"><span aria-hidden="true">₹</span><input inputMode="numeric" aria-label={`Price of one ${line.name}`} placeholder="Price" maxLength={8} value={line.price} onChange={(event) => change(index, { price: event.currentTarget.value.replace(/\D/g, "") })} /></div>
          <strong data-no-translate>{formatINR(line.quantity * Number(line.price || 0))}</strong></div>
      </div>;
    })}</div>
    {free.length > 0 && <div className="hzev-field"><select aria-label="Add a dish from your menu" value="" onChange={(event) => { const dish = menu.find(({ id }) => id === event.currentTarget.value); if (dish) onChange([...lines, { name: dish.name, quantity: people, price: String(dish.price) }]); }}><option value="">Add a dish from your menu</option>{free.map((dish) => <option key={dish.id} value={dish.id} data-no-translate>{`${dish.name} · ${formatINR(dish.price)}`}</option>)}</select></div>}
    {own && <div className="hzev-add-own"><input aria-label="Name of another dish" placeholder="Add something not on the menu" maxLength={120} value={name} onChange={(event) => setName(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} /><button type="button" className="hzev-add" disabled={!name.trim() || has(name)} onClick={add}><Plus aria-hidden="true" />Add</button></div>}
  </>;
}
const toAmounts = (lines: QuotationLine[]) => ({ quantities: Object.fromEntries(lines.map(({ name, quantity }) => [name, quantity])), prices: Object.fromEntries(lines.map(({ name, price }) => [name, Number(price)])) });

function QuotationEditor({ event, desk, onDone }: { event: EventRow; desk: EventDesk; onDone: () => void }) {
  const send = useServerFn(submitFacultyEventQuotation);
  const review = useServerFn(reviewFacultyEventRequest);
  const { busy, note, setNote, run } = useEventAction();
  const revising = event.status === "changes_requested";
  const [lines, setLines] = useState(() => startQuotation(event, pricesOf(desk.menu)));
  const [words, setWords] = useState(revising ? event.canteen_note : "");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  // Faculty may still change the request while the canteen prepares its answer. Nothing typed is thrown away silently.
  const asked = JSON.stringify([event.food_requirements, event.custom_food_request, event.food_request_message, event.initial_capacity]);
  const seen = useRef(asked);
  useEffect(() => { if (seen.current !== asked) { seen.current = asked; setNote({ ok: false, text: "Faculty just changed this request. Check the quotation again before you send it." }); } }, [asked, setNote]);
  const { quantities, prices } = toAmounts(lines);
  const total = foodTotal(quantities, prices);
  const over = event.faculty_budget ? total - event.faculty_budget : 0;

  return <div className="hzev-panel is-act">
    <div className="hzev-panel-head"><h3>{revising ? "Revise the quotation" : "Prepare the quotation"}</h3></div>
    <WrittenNote title="Faculty asked for these changes">{revising ? event.faculty_note : ""}</WrittenNote>
    {declining ? <><div className="hzev-field"><label htmlFor="hzev-reason">Why can you not take this event?</label><textarea id="hzev-reason" autoFocus rows={3} maxLength={500} value={reason} placeholder="The canteen is closed on that day" onChange={(input) => setReason(input.currentTarget.value)} /></div>
      <EventNote note={note} />
      <div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" onClick={() => setDeclining(false)}>Back</button><button type="button" className="hzev-btn" disabled={!!busy} onClick={() => void run("decline", async () => { await review({ data: { eventId: event.id, accept: false, note: reason.trim() } }); await desk.reload(); }, "Could not decline this request.").then((ok) => { if (ok) onDone(); })}>{busy === "decline" ? "Sending…" : "Decline Request"}</button></div></>
      : <><p className="hzev-help">Check quantity and price for every dish. Remove what you cannot serve.</p>
        <LineEditor lines={lines} onChange={(next) => { setLines(next); setNote(null); }} menu={desk.menu} asked={event.food_requirements} own />
        <p className="hzev-total"><span>Total</span><strong data-no-translate>{formatINR(total)}</strong></p>
        {event.faculty_budget && <p className="hzev-estimate"><span>{over > 0 ? "Above the faculty budget by" : "Faculty budget"}</span><strong data-no-translate className={over > 0 ? "is-over" : ""}>{formatINR(over > 0 ? over : event.faculty_budget)}</strong></p>}
        <div className="hzev-field"><label htmlFor="hzev-note">Note for faculty<small>Optional</small></label><textarea id="hzev-note" rows={2} maxLength={500} value={words} placeholder="Food will be ready 30 minutes before the event" onChange={(input) => setWords(input.currentTarget.value)} /></div>
        <EventNote note={note} />
        <div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" disabled={!!busy} onClick={() => setDeclining(true)}>Decline</button><button type="button" className="hzev-btn" disabled={!!busy} onClick={() => {
          const problem = quotationProblem(lines);
          if (problem) return setNote({ ok: false, text: problem });
          void run("send", async () => { await send({ data: { eventId: event.id, quantities, prices, note: words.trim() } }); await desk.reload(); }, "Could not send the quotation. Please try again.");
        }}>{busy === "send" ? "Sending…" : "Send Quotation"}</button></div></>}
  </div>;
}

/** Faculty need more places: the canteen confirms the food for them, or declines. */
function PlacesRequest({ request, event, desk }: { request: PlaceRequest; event: EventRow; desk: EventDesk }) {
  const answer = useServerFn(resolveFacultyEventCapacity);
  const { busy, note, setNote, run } = useEventAction();
  const { quantities, prices } = agreed(event);
  const [lines, setLines] = useState<QuotationLine[]>(() => startQuotation({ food_requirements: {}, food_confirmation: { quantities: { ...quantities, ...request.revised_food_quantities }, prices: { ...pricesOf(desk.menu), ...prices } } }, {}));
  const respond = (approve: boolean) => {
    const problem = approve && lines.length ? quotationProblem(lines) : "";
    if (problem) return setNote({ ok: false, text: problem });
    const food = toAmounts(lines);
    void run(approve ? "yes" : "no", async () => { await answer({ data: { requestId: request.id, approve, confirmedFoodQuantities: approve ? food.quantities : {}, confirmedFoodPrices: approve ? food.prices : {} } }); await desk.reload(); }, "Could not answer this request.");
  };
  return <div className="hzev-panel is-act"><h3>{`${request.additional_tokens} more places requested`}</h3><p className="hzev-help">{`The event would then have ${request.proposed_capacity} places. Set the new food quantities.`}</p>
    <LineEditor lines={lines} onChange={(next) => { setLines(next); setNote(null); }} menu={desk.menu} own={false} />
    {lines.length > 0 && <button type="button" className="hzev-edit" onClick={() => setLines(lines.map((line) => ({ ...line, quantity: line.quantity + request.additional_tokens })))}>{`Add ${request.additional_tokens} to every dish`}</button>}
    <p className="hzev-total"><span>New total</span><strong data-no-translate>{formatINR(foodTotal(toAmounts(lines).quantities, toAmounts(lines).prices))}</strong></p>
    <EventNote note={note} /><div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" disabled={!!busy} onClick={() => respond(false)}>Decline</button><button type="button" className="hzev-btn" disabled={!!busy} onClick={() => respond(true)}>{busy === "yes" ? "Saving…" : "Add Places"}</button></div></div>;
}

/** Which worker served which token. Only the owner can read this. Tokens the owner served are not in it. */
function ServedByStaff({ eventId, served }: { eventId: string; served: number }) {
  const [rows, setRows] = useState<EventCollection[]>([]);
  useEffect(() => {
    let active = true;
    void supabase.from("faculty_event_collections" as never).select("token_id,token_number,staff_name,counter,collected_at").eq("event_id", eventId).order("collected_at", { ascending: false }).limit(1000)
      .then(({ data, error }) => { if (active && !error) setRows(data as unknown as EventCollection[]); });
    return () => { active = false; };
  }, [eventId, served]);
  if (!rows.length) return null;
  return <details className="hzev-served"><summary><span>Served by staff</span><b data-no-translate>{rows.length}</b></summary>
    <ul>{rows.map((row) => <li key={row.token_id} data-no-translate><b>{row.token_number}</b><span>{`${row.staff_name} · ${row.counter}`}</span><time dateTime={row.collected_at}>{dashboardDate(row.collected_at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</time></li>)}</ul></details>;
}

/** Checks a token by its number, then serves it once. */
function TokenDesk({ event, desk, counts }: { event: EventRow; desk: EventDesk; counts: ReturnType<typeof countTokens> }) {
  const collect = useServerFn(collectFacultyEventToken);
  const { busy, note, setNote, run } = useEventAction();
  const [number, setNumber] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // Tokens of the first events have letters in their number.
  const token = desk.tokensOf(event.id).find(({ token_number }) => token_number.toUpperCase() === number);
  const unknown = !token && (/^\d{4,}$/.test(number) || number.length > 5);
  const askedDay = useRef(false);
  const serve = () => token && confirmServingDay(event.event_date, askedDay) && void run("serve", async () => { await collect({ data: { tokenId: token.id } }); await desk.reload(); setNumber(""); input.current?.focus(); return `Token ${token.token_number} is served.`; }, "Could not verify this token.").then((ok) => { if (!ok) void desk.reload(); });
  return <div className="hzev-panel"><div className="hzev-panel-head"><h3>Verify a token</h3></div>
    <form className="hzev-field" onSubmit={(form) => { form.preventDefault(); if (token?.status === "issued") serve(); }}><label htmlFor="hzev-token">Token number</label><input ref={input} id="hzev-token" inputMode="numeric" autoComplete="off" maxLength={12} placeholder="0001" value={number} onChange={(change) => { setNumber(change.currentTarget.value.trim().toUpperCase()); setNote(null); }} />
      {token ? token.status === "issued" ? <div className="hzev-verify is-ok" role="status"><div><strong data-no-translate>{token.token_number}</strong><p>Valid. Ready to serve.</p></div><button type="submit" className="hzev-btn" disabled={!!busy}>{busy === "serve" ? "Saving…" : "Mark as Served"}</button></div>
        : <div className="hzev-verify is-no" role="alert"><div><strong data-no-translate>{token.token_number}</strong><p>{token.status === "collected" ? "Already served. Do not serve it again." : "This token was cancelled."}</p>{token.collected_at && <small data-no-translate>{dashboardDate(token.collected_at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</small>}</div></div>
        : unknown && <div className="hzev-verify is-no" role="alert"><p>No token of this event has this number.</p></div>}
    </form>
    <EventNote note={note} /><TokenNumbers {...counts} /><ServedByStaff eventId={event.id} served={counts.served} /></div>;
}

function OwnCode({ code }: { code: string | null }) {
  const { note, run } = useEventAction();
  return <><div className="hzev-code"><div><small>Event access code</small><strong data-no-translate>{code}</strong><p>Participants open the event with this code and take their own token.</p></div><button type="button" onClick={() => void run("copy", async () => { await navigator.clipboard.writeText(code ?? ""); return "The code is copied."; }, "Could not copy the code.")}><Copy aria-hidden="true" />Copy</button></div><EventNote note={note} /></>;
}

/** The last step: what was really served decides the final expenditure. */
function Finish({ event, desk, left }: { event: EventRow; desk: EventDesk; left: number }) {
  const complete = useServerFn(completeFacultyEvent);
  const { busy, note, run } = useEventAction();
  const { quantities, prices } = agreed(event);
  const [open, setOpen] = useState(false);
  const [served, setServed] = useState<FoodAmounts>(event.served_food_quantities);
  const dishes = Object.keys(quantities);
  // Only what was typed is kept: extra places may still change the agreed food while this page is open.
  const current = Object.fromEntries(dishes.map((name) => [name, served[name] ?? quantities[name]!]));
  if (!open) return <button type="button" className="hzev-btn is-quiet" onClick={() => setOpen(true)}>Complete Event</button>;
  return <div className="hzev-panel is-act"><h3>Complete the event</h3>
    {dishes.length > 0 && <><p className="hzev-help">Enter what was really served. The final expenditure is counted from it.</p>
      <div className="hzev-lines">{dishes.map((name) => <div key={name} className="hzev-line is-served"><div><b data-no-translate>{name}</b><small>{`Agreed ${quantities[name]}`}</small></div><Quantity name={name} value={current[name]!} onChange={(value) => setServed({ ...served, [name]: value })} /></div>)}</div>
      <p className="hzev-total"><span>Final expenditure</span><strong data-no-translate>{formatINR(foodTotal(current, prices))}</strong></p></>}
    {left > 0 && <p className="hzev-help">{`${left} tokens are not served yet. They stop working when the event is completed.`}</p>}
    <EventNote note={note} />
    <div className="hzev-actions"><button type="button" className="hzev-btn is-quiet" onClick={() => setOpen(false)}>Not yet</button><button type="button" className="hzev-btn" disabled={!!busy} onClick={() => { if (confirmInLanguage("Complete this event? This cannot be undone.")) void run("done", async () => { await complete({ data: { eventId: event.id, ...(dishes.length ? { quantities: current } : {}) } }); await desk.reload(); }, "Could not complete this event."); }}>{busy === "done" ? "Saving…" : "Complete Event"}</button></div>
  </div>;
}

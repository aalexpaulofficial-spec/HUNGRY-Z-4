import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, Minus, Pencil, Plus, Search, Send, UtensilsCrossed } from "lucide-react";
import { draftProblems, emptyDraft, EVENT_CATEGORIES, eventCategory, foodTotal, formatINR, todayInIndia, type DraftField, type EventDraft } from "@/lib/faculty-event-flow";
import { EventArt } from "@/components/events/EventArt";
import { cropStyle, EventImageField, type EventImage } from "@/components/events/EventImageField";
import { EventNote, EventScreen, EventWhen, FoodTable, WrittenNote } from "@/components/events/EventParts";
import { useEventAction, useEventBack, type EventDish } from "@/components/events/use-event-desk";

const STEPS = ["About Your Event", "Food Requirements", "Review & Submit"] as const;
const MAX_QUANTITY = 100000;

/**
 * The three steps of an event, for faculty and for a canteen's own event. `editing` changes an event that already
 * exists; `aboutOnly` is for a published event, whose food is already agreed.
 */
export function EventWizard({ side, title, canteenName, menu, start, image: startImage = null, editing = false, aboutOnly = false, submitLabel, busyLabel, onSubmit, onClose, draftKey }: {
  side: "faculty" | "canteen"; title: string; canteenName: string; menu: EventDish[]; start?: Partial<EventDraft>; image?: EventImage; editing?: boolean; aboutOnly?: boolean;
  submitLabel: string; busyLabel: string; onSubmit: (draft: EventDraft, image: EventImage) => Promise<void>; onClose: () => void; draftKey?: string;
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [draft, setDraft] = useState<EventDraft>(() => ({ ...emptyDraft, ...readDraft(draftKey), ...start }));
  const [image, setImage] = useState<EventImage>(startImage);
  const [problems, setProblems] = useState<Partial<Record<DraftField, string>>>({});
  const { busy, note, run } = useEventAction();
  const top = useRef<HTMLDivElement>(null);
  const canteen = side === "canteen";
  const keptDate = useRef(start?.date);

  useEffect(() => { if (draftKey) try { sessionStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* A full or blocked storage only means the draft is not remembered. */ } }, [draft, draftKey]);
  const change = (next: Partial<EventDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setProblems((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in next) && !(field === "food" && ("custom" in next || "request" in next)))));
  };
  const show = (next: 0 | 1 | 2) => { setStep(next); setProblems({}); requestAnimationFrame(() => top.current?.scrollIntoView?.({ block: "start" })); };
  const back = () => { if (step === 0) onClose(); else show((step - 1) as 0 | 1); };
  useEventBack(side, true, back);

  function check(which: 0 | 1) {
    const found = draftProblems(draft, which, { today: todayInIndia(), keptDate: keptDate.current ?? null, foodNeeded: !canteen });
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) requestAnimationFrame(() => document.getElementById(`hzev-${first}`)?.focus());
    return !first;
  }
  async function submit() {
    if (!check(0)) { setStep(0); return; }
    if (!aboutOnly && !check(1)) { setStep(1); return; }
    const sent = await run("submit", () => onSubmit(draft, image), "Could not save the event. Please try again.");
    if (sent && draftKey) try { sessionStorage.removeItem(draftKey); } catch { /* Nothing was remembered. */ }
  }
  function next() {
    if (aboutOnly) return void submit();
    if (step === 2) return void submit();
    if (check(step)) show((step + 1) as 1 | 2);
  }

  return <EventScreen title={title} onBack={back}>
    <div ref={top} className="hzev-wizard">
      {!aboutOnly && <ol className="hzev-steps" aria-label="Steps">{STEPS.map((label, index) => <li key={label} className={index < step ? "is-done" : index === step ? "is-now" : ""} aria-current={index === step ? "step" : undefined}>
        <button type="button" disabled={index >= step} onClick={() => show(index as 0 | 1 | 2)}><span>{index < step ? <Check aria-hidden="true" /> : index + 1}</span>{label}</button>
      </li>)}</ol>}
      <form noValidate onSubmit={(event) => { event.preventDefault(); next(); }}>
        <div key={step} className="hzev-step">
          {step === 0 && <About draft={draft} change={change} problems={problems} image={image} setImage={setImage} />}
          {step === 1 && <Food draft={draft} change={change} problems={problems} menu={menu} canteen={canteen} canteenName={canteenName} />}
          {step === 2 && <Review draft={draft} image={image} menu={menu} canteen={canteen} canteenName={canteenName} onEdit={show} />}
        </div>
        <EventNote note={note} />
        <div className="hzev-foot">
          <button type="button" className="hzev-btn is-quiet" onClick={back}>{step === 0 ? "Cancel" : "Back"}</button>
          <button type="submit" className="hzev-btn" disabled={!!busy}>{step === 2 || aboutOnly ? <>{!editing && !canteen && <Send aria-hidden="true" />}{busy ? busyLabel : submitLabel}</> : <>Continue<ChevronRight aria-hidden="true" /></>}</button>
        </div>
      </form>
    </div>
  </EventScreen>;
}

function readDraft(key: string | undefined): Partial<EventDraft> {
  if (!key || typeof window === "undefined") return {};
  try { return JSON.parse(sessionStorage.getItem(key) ?? "{}") as Partial<EventDraft>; } catch { return {}; }
}

type StepProps = { draft: EventDraft; change: (next: Partial<EventDraft>) => void; problems: Partial<Record<DraftField, string>> };

function Field({ id, label, optional, problem, children }: { id: string; label: string; optional?: boolean; problem?: string | undefined; children: ReactNode }) {
  return <div className={`hzev-field${problem ? " is-wrong" : ""}`}><label htmlFor={`hzev-${id}`}>{label}{optional && <small>Optional</small>}</label>{children}{problem && <p id={`hzev-${id}-problem`} role="alert" className="hzev-field-error">{problem}</p>}</div>;
}
const wrong = (field: DraftField, problems: StepProps["problems"]) => problems[field] ? { "aria-invalid": true, "aria-describedby": `hzev-${field}-problem` } as const : {};

function About({ draft, change, problems, image, setImage }: StepProps & { image: EventImage; setImage: (image: EventImage) => void }) {
  const [choosing, setChoosing] = useState(!draft.category);
  const open = choosing || !draft.category;
  return <div className="hzev-columns">
    <div className="hzev-fields">
      <div className={`hzev-field${problems.category ? " is-wrong" : ""}`}>
        <span id="hzev-category-label">What kind of event is it?</span>
        {open ? <div id="hzev-category" tabIndex={-1} role="radiogroup" aria-labelledby="hzev-category-label" className="hzev-kinds">{EVENT_CATEGORIES.map((category) => <button key={category.id} type="button" role="radio" aria-checked={draft.category === category.id} onClick={() => { change({ category: category.id }); setChoosing(false); }}><EventArt category={category.id} /><span>{category.label}</span></button>)}</div>
          : <button type="button" className="hzev-kind" aria-label="Change the kind of event" onClick={() => setChoosing(true)}><EventArt category={draft.category} /><b>{eventCategory(draft.category).label}</b><span>Change</span></button>}
        {problems.category && <p role="alert" className="hzev-field-error">{problems.category}</p>}
      </div>
      <Field id="name" label="Event name" problem={problems.name}><input id="hzev-name" maxLength={120} value={draft.name} placeholder="Annual Science Conference" onChange={(event) => change({ name: event.currentTarget.value })} {...wrong("name", problems)} /></Field>
      <Field id="description" label="Description" optional><textarea id="hzev-description" rows={2} maxLength={1000} value={draft.description} placeholder="What is the event about?" onChange={(event) => change({ description: event.currentTarget.value })} /></Field>
      <div className="hzev-pair">
        <Field id="date" label="Date" problem={problems.date}><input id="hzev-date" type="date" min={todayInIndia()} value={draft.date} onChange={(event) => change({ date: event.currentTarget.value })} {...wrong("date", problems)} /></Field>
        <Field id="time" label="Start time" problem={problems.time}><input id="hzev-time" type="time" value={draft.time} onChange={(event) => change({ time: event.currentTarget.value })} {...wrong("time", problems)} /></Field>
      </div>
      <Field id="venue" label="Venue" problem={problems.venue}><input id="hzev-venue" maxLength={200} value={draft.venue} placeholder="Main Auditorium" onChange={(event) => change({ venue: event.currentTarget.value })} {...wrong("venue", problems)} /></Field>
      <Field id="people" label="Expected participants" problem={problems.people}>
        <div className="hzev-people"><input id="hzev-people" inputMode="numeric" maxLength={4} value={draft.people} placeholder="100" onChange={(event) => change({ people: event.currentTarget.value.replace(/\D/g, "") })} {...wrong("people", problems)} />{["25", "50", "100", "200"].map((people) => <button key={people} type="button" aria-pressed={draft.people === people} aria-label={`${people} people`} onClick={() => change({ people })}>{people}</button>)}</div>
      </Field>
    </div>
    <div className="hzev-side">
      <div className="hzev-field"><span>Event picture<small>Optional</small></span><EventImageField value={image} onChange={setImage} /></div>
      <div className="hzev-preview" aria-label="Live preview"><small>Live preview</small><PreviewCard draft={draft} image={image} /></div>
    </div>
  </div>;
}

/** The card exactly as people will see it, with the picture cropped as it will be saved. */
function PreviewCard({ draft, image }: { draft: EventDraft; image: EventImage }) {
  return <div className="hzev-card">
    <div className="hzev-picture">{image ? "file" in image ? <img src={image.url} alt="" style={cropStyle(image)} className="is-cropped" /> : <img src={image.saved} alt="" /> : <EventArt category={draft.category || "other"} />}</div>
    <div className="hzev-card-body"><h3 data-no-translate={draft.name ? true : undefined}>{draft.name || "Your event name"}</h3><EventWhen event={{ category: draft.category, event_date: draft.date || null, event_time: draft.time || null, venue: draft.venue }} people={Number(draft.people) || 0} /></div>
  </div>;
}

function Food({ draft, change, problems, menu, canteen, canteenName }: StepProps & { menu: EventDish[]; canteen: boolean; canteenName: string }) {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("All");
  const groups = useMemo(() => ["All", ...new Set(menu.map(({ category }) => category).filter(Boolean))], [menu]);
  const words = search.trim().toLowerCase();
  const shown = menu.filter((dish) => (group === "All" || dish.category === group) && (!words || dish.name.toLowerCase().includes(words)));
  // Dishes chosen earlier that have left the menu can still be seen and taken off.
  const gone = Object.keys(draft.food).filter((name) => menu.length > 0 && !menu.some((dish) => dish.name === name));
  const people = Number(draft.people) || 1;
  const set = (name: string, quantity: number) => {
    const food = { ...draft.food };
    if (quantity < 1) delete food[name]; else food[name] = Math.min(MAX_QUANTITY, quantity);
    change({ food });
  };
  const chosen = Object.keys(draft.food).length;
  const estimate = foodTotal(draft.food, Object.fromEntries(menu.map(({ name, price }) => [name, price])));
  return <div className="hzev-columns">
    <div className="hzev-fields">
      <div className="hzev-field" id="hzev-food" tabIndex={-1}>
        <span>Choose from the menu</span><p className="hzev-help">{`Each dish starts with one portion for every participant (${people}). Change it as you like.`}</p>
        {menu.length > 6 && <label className="hzev-search"><Search aria-hidden="true" /><input type="search" aria-label="Search the menu" placeholder="Search the menu" value={search} onChange={(event) => setSearch(event.currentTarget.value)} /></label>}
        {groups.length > 2 && <div className="hzev-chips" role="group" aria-label="Menu categories">{groups.map((name) => <button key={name} type="button" aria-pressed={group === name} onClick={() => setGroup(name)}>{name}</button>)}</div>}
        {!menu.length && <p className="hzev-help">This canteen has no available menu items right now. Write what you need below.</p>}
        {menu.length > 0 && !shown.length && <p className="hzev-help" role="status">No dish matches your search.</p>}
        <ul className="hzev-dishes">{shown.map((dish) => { const quantity = draft.food[dish.name] ?? 0; return <li key={dish.id} className={quantity ? "is-on" : ""}>
          {dish.image ? <img src={dish.image} alt="" loading="lazy" /> : <span className="hzev-dish-icon"><UtensilsCrossed aria-hidden="true" /></span>}
          <div><b data-no-translate>{dish.name}</b><small data-no-translate>{formatINR(dish.price)}</small></div>
          {quantity ? <Quantity name={dish.name} value={quantity} onChange={(value) => set(dish.name, value)} /> : <button type="button" className="hzev-add" aria-label={`Add ${dish.name}`} onClick={() => set(dish.name, people)}><Plus aria-hidden="true" />Add</button>}
        </li>; })}</ul>
        {gone.map((name) => <p key={name} className="hzev-gone"><span><b data-no-translate>{name}</b> <span>is no longer on the menu.</span></span><button type="button" onClick={() => set(name, 0)}>Remove</button></p>)}
        {problems.food && <p role="alert" className="hzev-field-error">{problems.food}</p>}
      </div>
    </div>
    <div className="hzev-side">
      <div className="hzev-panel"><div className="hzev-panel-head"><h3>Your selection</h3><small>{chosen === 1 ? "1 dish" : `${chosen} dishes`}</small></div>
        {chosen ? <FoodTable quantities={draft.food} /> : <p className="hzev-help">Dishes you add appear here.</p>}
        {estimate > 0 && <p className="hzev-estimate"><span>At today's menu prices</span><strong data-no-translate>{formatINR(estimate)}</strong></p>}
      </div>
      {!canteen && <>
        <Field id="custom" label="Something that is not on the menu?" optional><textarea id="hzev-custom" rows={2} maxLength={500} value={draft.custom} placeholder="100 packed lunches with a sweet" onChange={(event) => change({ custom: event.currentTarget.value })} /></Field>
        <Field id="request" label="Special instructions" optional><textarea id="hzev-request" rows={2} maxLength={500} value={draft.request} placeholder="Serve at 1 PM, less spicy, 10 without onion" onChange={(event) => change({ request: event.currentTarget.value })} /></Field>
        <Field id="budget" label="Budget" optional problem={problems.budget}><div className="hzev-money"><span aria-hidden="true">₹</span><input id="hzev-budget" inputMode="numeric" maxLength={9} value={draft.budget} placeholder="10000" onChange={(event) => change({ budget: event.currentTarget.value.replace(/\D/g, "") })} {...wrong("budget", problems)} /></div></Field>
        <p className="hzev-help">{`${canteenName} will confirm the final prices in its quotation. Nothing is charged now.`}</p>
      </>}
    </div>
  </div>;
}

export function Quantity({ name, value, min = 0, onChange }: { name: string; value: number; min?: number; onChange: (value: number) => void }) {
  // While someone is typing, an empty box is not yet "none".
  const [typed, setTyped] = useState<string | null>(null);
  return <div className="hzev-quantity">
    <button type="button" aria-label={`One less ${name}`} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus aria-hidden="true" /></button>
    <input inputMode="numeric" aria-label={`${name} quantity`} value={typed ?? value} maxLength={6} onFocus={(event) => event.currentTarget.select()} onBlur={() => setTyped(null)}
      onChange={(event) => { const text = event.currentTarget.value.replace(/\D/g, ""); setTyped(text); if (Number(text) >= Math.max(1, min)) onChange(Math.min(MAX_QUANTITY, Number(text))); }} />
    <button type="button" aria-label={`One more ${name}`} disabled={value >= MAX_QUANTITY} onClick={() => onChange(value + 1)}><Plus aria-hidden="true" /></button>
  </div>;
}

function Review({ draft, image, menu, canteen, canteenName, onEdit }: { draft: EventDraft; image: EventImage; menu: EventDish[]; canteen: boolean; canteenName: string; onEdit: (step: 0 | 1) => void }) {
  const prices = Object.fromEntries(menu.map(({ name, price }) => [name, price]));
  const estimate = foodTotal(draft.food, prices);
  const edit = (step: 0 | 1, label: string) => <button type="button" className="hzev-edit" aria-label={label} onClick={() => onEdit(step)}><Pencil aria-hidden="true" />Edit</button>;
  return <div className="hzev-columns">
    <div className="hzev-fields"><div className="hzev-panel"><div className="hzev-panel-head"><h3>{eventCategory(draft.category).label}</h3>{edit(0, "Edit event details")}</div><PreviewCard draft={draft} image={image} /><WrittenNote title="Description">{draft.description}</WrittenNote></div></div>
    <div className="hzev-side">
      <div className="hzev-panel"><div className="hzev-panel-head"><h3>Food</h3>{edit(1, "Edit food")}</div>
        {Object.keys(draft.food).length ? <FoodTable quantities={draft.food} /> : <p className="hzev-help">No dishes from the menu.</p>}
        <WrittenNote title="Not on the menu">{draft.custom}</WrittenNote><WrittenNote title="Special instructions">{draft.request}</WrittenNote>
        {estimate > 0 && <p className="hzev-estimate"><span>At today's menu prices</span><strong data-no-translate>{formatINR(estimate)}</strong></p>}
        {draft.budget && <p className="hzev-estimate"><span>Your budget</span><strong data-no-translate>{formatINR(Number(draft.budget))}</strong></p>}
      </div>
      <p className="hzev-help">{canteen ? "The event is published at once. Faculty members of your canteen can see it, and it gets its own 7-digit access code." : `${canteenName} gets your request at once and answers with a quotation. The event is published only after you confirm it.`}</p>
    </div>
  </div>;
}

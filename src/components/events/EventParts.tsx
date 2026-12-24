import type { ReactNode } from "react";
import { ArrowLeft, CalendarDays, Check, Clock3, MapPin, UsersRound } from "lucide-react";
import { dashboardDate } from "@/lib/dashboard-language";
import { EVENT_STAGES, eventStage, eventStatus, formatEventTime, formatINR, type FoodAmounts } from "@/lib/faculty-event-flow";
import { EventPicture } from "@/components/events/EventArt";
import "@/components/events/events.css";

export type EventFactsData = { category: string; event_date: string | null; event_time: string | null; venue: string };
export const eventDay = (date: string | null) => date ? dashboardDate(`${date}T00:00:00`, { day: "numeric", month: "short", year: "numeric" }) : "Date not set";

/** Where the event stands. The four stages are the same on both dashboards. */
export function EventTracker({ status }: { status: string }) {
  const stage = eventStage(status);
  if (stage === null) return null;
  return <ol className="hzev-track" aria-label="Event progress">
    {EVENT_STAGES.map((label, index) => {
      // Being confirmed or completed is an end in itself, so these two are ticked as soon as they are reached.
      const done = index < stage || (index === stage && stage > 1);
      return <li key={label} className={done ? "is-done" : index === stage ? "is-now" : ""} aria-current={index === stage ? "step" : undefined}><span>{done ? <Check aria-hidden="true" /> : index + 1}</span><small>{label}</small></li>;
    })}
  </ol>;
}

export function EventStatusPill({ status, side }: { status: string; side: "faculty" | "canteen" }) {
  const { label, tone } = eventStatus(status, side);
  return <span className={`hzev-pill is-${tone}`}>{label}</span>;
}

export function EventWhen({ event, people }: { event: EventFactsData; people: number }) {
  return <ul className="hzev-when">
    <li><CalendarDays aria-hidden="true" /><span data-no-translate={event.event_date ? true : undefined}>{eventDay(event.event_date)}</span></li>
    {event.event_time && <li><Clock3 aria-hidden="true" /><span data-no-translate>{formatEventTime(event.event_time)}</span></li>}
    <li><MapPin aria-hidden="true" /><span data-no-translate={event.venue ? true : undefined}>{event.venue || "Venue not set"}</span></li>
    <li><UsersRound aria-hidden="true" /><span>{`${people} people`}</span></li>
  </ul>;
}

/** One card design for every list of events. `children` sits above the button. */
export function EventCard({ id, name, image, event, people, badge, action, primary = false, onOpen, children }: {
  id?: string; name: string; image: string | null | undefined; event: EventFactsData; people: number; badge: ReactNode; action: string; primary?: boolean; onOpen: () => void; children?: ReactNode;
}) {
  return <article id={id} className="hzev-card">
    <EventPicture src={image} category={event.category} alt={`${name} event image`} />
    <div className="hzev-card-badge">{badge}</div>
    <div className="hzev-card-body">
      <h3 data-no-translate>{name}</h3>
      <EventWhen event={event} people={people} />
      {children}
      <button type="button" className={primary ? "hzev-btn" : "hzev-btn is-quiet"} onClick={onOpen}>{action}</button>
    </div>
  </article>;
}

export function EventEmpty({ art = "other", title, children, action }: { art?: string; title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="hzev-empty"><EventPicture src={null} category={art} alt="" /><div><h3>{title}</h3><p>{children}</p>{action}</div></div>;
}

export function EventScreen({ title, onBack, children, aside }: { title: string; onBack: () => void; children: ReactNode; aside?: ReactNode }) {
  return <section className="hzev-screen" aria-label={title}>
    <header className="hzev-screen-head"><button type="button" aria-label="Back" onClick={onBack}><ArrowLeft aria-hidden="true" /></button><h2>{title}</h2>{aside}</header>
    {children}
  </section>;
}

export function EventNote({ note }: { note: { ok: boolean; text: string } | null }) {
  return note && <p role={note.ok ? "status" : "alert"} className={`hzev-note${note.ok ? " is-ok" : ""}`}>{note.text}</p>;
}

/** Dishes with their quantities, and their prices once the canteen has given them. */
export function FoodTable({ quantities, prices, total }: { quantities: FoodAmounts; prices?: FoodAmounts; total?: string }) {
  const rows = Object.entries(quantities).filter(([, quantity]) => quantity > 0);
  if (!rows.length) return null;
  return <div className="hzev-food">
    <ul>{rows.map(([food, quantity]) => <li key={food}><span><b data-no-translate>{food}</b>{prices && <small data-no-translate>{`${quantity} × ${formatINR(prices[food] ?? 0)}`}</small>}</span><strong data-no-translate>{prices ? formatINR(quantity * (prices[food] ?? 0)) : `× ${quantity}`}</strong></li>)}</ul>
    {prices && total && <p><span>{total}</span><strong data-no-translate>{formatINR(rows.reduce((sum, [food, quantity]) => sum + quantity * (prices[food] ?? 0), 0))}</strong></p>}
  </div>;
}

/** Live numbers of an event. The bar shows what is served out of what was given out. */
export function TokenNumbers({ places, given, served, left }: { places: number; given: number; served: number; left: number }) {
  return <div className="hzev-numbers">
    <dl>
      <div><dt>Places</dt><dd>{places}</dd></div><div><dt>Given out</dt><dd>{given}</dd></div><div><dt>Served</dt><dd>{served}</dd></div><div><dt>Left</dt><dd>{left}</dd></div>
    </dl>
    <div className="hzev-bar" role="img" aria-label={`${served} of ${given} tokens served`}><i style={{ width: `${places ? (given / places) * 100 : 0}%` }} /><i style={{ width: `${places ? (served / places) * 100 : 0}%` }} /></div>
    <p>{given ? `${served} of ${given} tokens served` : "No tokens given out yet"}</p>
  </div>;
}

export function WrittenNote({ title, children }: { title: string; children: string }) {
  return children ? <div className="hzev-written"><small>{title}</small><p data-no-translate>{children}</p></div> : null;
}

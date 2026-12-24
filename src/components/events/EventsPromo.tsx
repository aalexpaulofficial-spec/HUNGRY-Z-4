import { ArrowRight, CalendarDays, ChevronRight, Plus } from "lucide-react";
import { formatEventDate } from "@/lib/faculty-event-serial";
import type { FacultyEventCard } from "@/lib/use-faculty-events";
import { EventArt, EventPicture } from "@/components/events/EventArt";
import { NewBadge } from "@/components/foodexa/NewBadge";
import "@/components/events/events.css";

/** Faculty Events on the home page: what it is, and what the canteen has published. Only faculty are offered to create one. */
export function EventsPromo({ events, canCreate, onOpen }: { events: FacultyEventCard[]; canCreate: boolean; onOpen: (eventId?: string) => void }) {
  return <section className="hzev is-faculty" aria-labelledby="hzev-promo-title">
    <div className="hzev-promo">
      <div className="hzev-promo-words">
        <NewBadge />
        <h2 id="hzev-promo-title">Faculty Events</h2>
        <p>{canCreate ? "Plan your event, order its food and hand out tokens, all in one place." : "See what is happening on campus, join with the event code and get your food token."}</p>
        <button type="button" className="hzev-btn" onClick={() => onOpen()}>{canCreate ? <><Plus aria-hidden="true" />Create Event</> : <>Explore Events<ArrowRight aria-hidden="true" /></>}</button>
      </div>
      <div className="hzev-promo-art" aria-hidden="true"><EventArt category="festival" /><EventArt category="cultural" /></div>
    </div>
    {events.length > 0 && <>
      <p className="hzev-promo-count"><CalendarDays aria-hidden="true" />{events.length === 1 ? "1 event is open now" : `${events.length} events are open now`}</p>
      <ul className="hzev-promo-list">{events.slice(0, 3).map((event) => <li key={event.id}><button type="button" onClick={() => onOpen(event.id)}>
        <EventPicture src={event.event_logo_url} category={event.category} alt="" />
        <span><b data-no-translate>{event.name}</b><small>{[event.event_date && formatEventDate(event.event_date), event.venue].filter(Boolean).join(" · ")}</small></span><ChevronRight aria-hidden="true" />
      </button></li>)}</ul>
    </>}
  </section>;
}

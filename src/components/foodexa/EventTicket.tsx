import type { ReactNode } from "react";
import { CalendarDays, Clock3, MapPin, Store } from "lucide-react";
import { formatEventTime } from "@/lib/faculty-event-flow";
import { formatEventDate } from "@/lib/faculty-event-serial";

/** Date, venue and canteen of an event, one row each. */
export function EventFacts({ date, time, venue, canteen }: { date: string | null; time?: string | null; venue: string; canteen: string }) {
  const facts: [string, ReactNode, string | null][] = [
    ["Date", <CalendarDays key="d" aria-hidden="true" />, date ? formatEventDate(date) : null],
    ["Starts at", <Clock3 key="t" aria-hidden="true" />, formatEventTime(time) || null],
    ["Venue", <MapPin key="v" aria-hidden="true" />, venue || null],
    ["Canteen", <Store key="c" aria-hidden="true" />, canteen],
  ];
  return <dl className="ev-facts">{facts.map(([label, icon, value]) => value && <div key={label}>
    <span className="ev-fact-icon">{icon}</span>
    <div><dt>{label}</dt><dd data-no-translate={label === "Date" ? undefined : true}>{value}</dd></div>
  </div>)}</dl>;
}

/** The participation token, shown the same way in the event dialog and on the emailed-link page. */
export function EventTicket({ serial, number, canteen, status, numberLabel, usable = true }: { serial: string; number: string; canteen: string; status?: string; numberLabel: string; usable?: boolean }) {
  return <div className="ev-ticket">
    <div className="ev-ticket-top"><span>{serial}</span>{status && <span className="ev-ticket-status">{status}</span>}</div>
    <p className="ev-ticket-label">Your event token</p>
    <p aria-label={numberLabel} className="ev-ticket-number">{number}</p>
    {usable && <p className="ev-ticket-note">Show this token number at <b data-no-translate>{canteen}</b> when you attend.</p>}
  </div>;
}

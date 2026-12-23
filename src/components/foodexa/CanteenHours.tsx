import { ChevronDown, Clock } from "lucide-react";
import { WEEKDAYS, canteenHours, describeHours, type AvailabilityMode, type WeeklyHours } from "@/lib/canteen-availability";

type HoursCanteen = { is_active: boolean; visibility: string; availability_mode: AvailabilityMode; operating_hours: WeeklyHours };

/** What customers see about opening times: the status now, today's hours, the next opening and the whole week, in India time. */
export function CanteenHours({ canteen, now }: { canteen: HoursCanteen; now: Date }) {
  const { open, status, today, next } = canteenHours(canteen, now);
  const hours = describeHours(canteen.operating_hours?.[today]);
  // A manually opened canteen may have no hours for today; "Closed today" beside "Open Now" would contradict it.
  const line = canteen.availability_mode === "closed" ? "The owner has temporarily closed the canteen. Please check again later."
    : !open ? (next ? `Opens ${next}` : "No opening time is planned yet.")
    : canteen.availability_mode === "open" ? "Taking orders now"
    : status === "Open 24 Hours" ? "Order any time today" : `Today: ${hours}`;
  return (
    <details className="oz-hours">
      <summary>
        <span className="oz-hours-icon" aria-hidden="true"><Clock /></span>
        <span className="oz-hours-text"><b className={open ? "is-open" : "is-closed"} role="status">{status}</b><span>{line.replace(/ (?=[AP]M)/g, "\u00a0")}</span></span>
        <span className="oz-hours-more">Hours<ChevronDown aria-hidden="true" /></span>
      </summary>
      <div className="oz-hours-week">
        <p>Today: <b>{hours}</b>{!open && " · New orders are paused. Orders you already paid for are not affected."}</p>
        <ul aria-label="Weekly opening hours">
          {WEEKDAYS.map(({ key, label }) => <li key={key} aria-current={key === today ? "date" : undefined}><span>{label}</span><span>{describeHours(canteen.operating_hours?.[key])}</span></li>)}
        </ul>
        <small>All times are in India time (IST).</small>
      </div>
    </details>
  );
}

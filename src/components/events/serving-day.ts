import { confirmInLanguage } from "@/lib/dashboard-language";
import { todayInIndia } from "@/lib/faculty-event-flow";
import { formatEventDate } from "@/lib/faculty-event-serial";

/** Serving a token on another day is usually a mistake. Asked once per event: `asked` remembers a yes. */
export function confirmServingDay(eventDate: string | null | undefined, asked: { current: boolean }) {
  if (!eventDate || eventDate === todayInIndia() || asked.current) return true;
  asked.current = confirmInLanguage(`This event is on ${formatEventDate(eventDate)}, not today. Serve this token now?`);
  return asked.current;
}

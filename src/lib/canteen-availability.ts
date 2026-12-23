export const WEEKDAYS = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
  { key: "sat", label: "Saturday" },
  { key: "sun", label: "Sunday" },
] as const;

export type WeekdayKey = (typeof WEEKDAYS)[number]["key"];
export type DayHours = { open: string; close: string } | null;
export type WeeklyHours = Record<WeekdayKey, DayHours>;
export type AvailabilityMode = "schedule" | "open" | "closed";
export const CANTEEN_TIMEZONE = "Asia/Kolkata";

export const DEFAULT_WEEKLY_HOURS: WeeklyHours = Object.fromEntries(
  WEEKDAYS.map(({ key }) => [key, { open: "00:00", close: "24:00" }]),
) as WeeklyHours;

type AvailabilitySettings = {
  is_active: boolean;
  visibility: string;
  availability_mode: AvailabilityMode;
  operating_hours: WeeklyHours;
};

function localParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekday = values["weekday"]?.slice(0, 3).toLowerCase();
  return {
    year: Number(values["year"]),
    month: Number(values["month"]),
    day: Number(values["day"]),
    weekday: weekday as WeekdayKey,
    minute: Number(values["hour"]) * 60 + Number(values["minute"]),
  };
}

function isWithinHours(hours: DayHours, minute: number) {
  if (!hours || typeof hours.open !== "string" || typeof hours.close !== "string") return false;
  const [openHour, openMinute] = hours.open.split(":").map(Number);
  const [closeHour, closeMinute] = hours.close.split(":").map(Number);
  const opening = openHour! * 60 + openMinute!;
  const closing = hours.close === "24:00" ? 24 * 60 : closeHour! * 60 + closeMinute!;
  return opening === 0 && closing === 24 * 60 ? true : minute >= opening && minute < closing;
}

export function isCanteenAcceptingOrders(canteen: AvailabilitySettings | null | undefined, now = new Date()) {
  if (!canteen || !canteen.is_active || !["public", "private"].includes(canteen.visibility)) return false;
  if (canteen.availability_mode === "open") return true;
  if (canteen.availability_mode === "closed") return false;
  const parts = localParts(now, CANTEEN_TIMEZONE);
  return isWithinHours(canteen.operating_hours?.[parts.weekday] ?? null, parts.minute);
}

/**
 * "After closing time" for one order: the canteen is closed now, or the order is from an earlier day
 * (for canteens that never close). The database applies the same rule in hungry_order_past_closing.
 */
export function isPastClosing(canteen: Pick<AvailabilitySettings, "availability_mode" | "operating_hours">, orderedAt: string, now = new Date()) {
  const today = localParts(now, CANTEEN_TIMEZONE), ordered = localParts(new Date(orderedAt), CANTEEN_TIMEZONE);
  if (Date.UTC(ordered.year, ordered.month, ordered.day) < Date.UTC(today.year, today.month, today.day)) return true;
  if (canteen.availability_mode === "open") return false;
  if (canteen.availability_mode === "closed") return true;
  return !isWithinHours(canteen.operating_hours?.[today.weekday] ?? null, today.minute);
}

function localDateToUtc(year: number, month: number, day: number, hour: number, minute: number, timezone: string) {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = localParts(new Date(guess), timezone);
    const represented = Date.UTC(parts.year, parts.month - 1, parts.day, Math.floor(parts.minute / 60), parts.minute % 60);
    const delta = target - represented;
    if (delta === 0) break;
    guess += delta;
  }
  return new Date(guess);
}

export function nextScheduledOpening(canteen: AvailabilitySettings, now = new Date()): Date | null {
  const timezone = CANTEEN_TIMEZONE;
  const today = localParts(now, timezone);
  const todayIndex = WEEKDAYS.findIndex(({ key }) => key === today.weekday);
  for (let offset = 0; offset <= 7; offset++) {
    const dayIndex = (todayIndex + offset) % 7;
    const hours = canteen.operating_hours?.[WEEKDAYS[dayIndex]!.key];
    if (!hours) continue;
    const [hour, minute] = hours.open.split(":").map(Number);
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + offset, 12));
    const opening = localDateToUtc(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hour!, minute!, timezone);
    if (opening > now) return opening;
  }
  return null;
}

export function formatCanteenTime(date: Date) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: CANTEEN_TIMEZONE, hour: "numeric", minute: "2-digit" }).format(date);
}

export function splitOperatingTime(value: string) {
  if (value === "24:00") return { hour: "12", minute: "00", period: "AM" as const };
  const [rawHour, minute] = value.split(":");
  const hour = Number(rawHour);
  return { hour: String(hour % 12 || 12).padStart(2, "0"), minute: minute!, period: hour >= 12 ? "PM" as const : "AM" as const };
}

export function joinOperatingTime(hour: string, minute: string, period: "AM" | "PM") {
  const hour12 = Number(hour) % 12;
  const hour24 = hour12 + (period === "PM" ? 12 : 0);
  return `${String(hour24).padStart(2, "0")}:${minute}`;
}

export function formatOperatingTime(value: string) {
  const parts = splitOperatingTime(value);
  return `${parts.hour}:${parts.minute} ${parts.period}`;
}

/** The hours of one day in words, for the weekly list. */
export function describeHours(hours: DayHours | undefined) {
  if (!hours) return "Closed";
  return hours.open === "00:00" && hours.close === "24:00" ? "Open 24 Hours" : `${formatOperatingTime(hours.open)} – ${formatOperatingTime(hours.close)}`;
}

/** The first day whose closing time is not after its opening time. The server and the database refuse it too. */
export function invalidDay(hours: WeeklyHours) {
  const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  return WEEKDAYS.find(({ key }) => { const day = hours[key]; return day && minutes(day.close) <= minutes(day.open); }) ?? null;
}

/** What customers see: the status in plain words, today's hours and when the canteen opens next. */
export function canteenHours(canteen: AvailabilitySettings, now = new Date()) {
  const today = localParts(now, CANTEEN_TIMEZONE).weekday;
  const open = isCanteenAcceptingOrders(canteen, now);
  const allDay = describeHours(canteen.operating_hours?.[today]) === "Open 24 Hours";
  const next = open || canteen.availability_mode !== "schedule" ? null : nextScheduledOpening(canteen, now);
  return { open, today, status: !open ? "Closed" as const : allDay ? "Open 24 Hours" as const : "Open Now" as const, next: next && describeOpening(next, now) };
}

/** The weekday of a moment in India, such as "Monday". */
export const openingDay = (date: Date) => WEEKDAYS.find(({ key }) => key === localParts(date, CANTEEN_TIMEZONE).weekday)!.label;

/** "today at 9:00 AM", "tomorrow at 9:00 AM" or "Monday at 9:00 AM", in India. */
export function describeOpening(date: Date, now = new Date()) {
  const day = (value: Date) => { const p = localParts(value, CANTEEN_TIMEZONE); return Date.UTC(p.year, p.month - 1, p.day) / 86_400_000; };
  const ahead = day(date) - day(now);
  const name = ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : ahead < 7 ? openingDay(date) : `next ${openingDay(date)}`;
  const time = localParts(date, CANTEEN_TIMEZONE).minute;
  return `${name} at ${formatOperatingTime(`${String(Math.floor(time / 60)).padStart(2, "0")}:${String(time % 60).padStart(2, "0")}`)}`;
}

export function describeTodayHours(canteen: AvailabilitySettings, now = new Date()) {
  const { weekday } = localParts(now, CANTEEN_TIMEZONE);
  const hours = canteen.operating_hours?.[weekday];
  if (!hours) return "Closed today";
  if (hours.open === "00:00" && hours.close === "24:00") return "Open all day";
  return `${formatOperatingTime(hours.open)} – ${formatOperatingTime(hours.close)}`;
}

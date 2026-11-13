export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WEEKDAY_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** "09:30:00" | "09:30" -> 570 */
export function toMinutes(time: string | null | undefined): number {
  if (!time) return 0;
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m ?? 0);
}

export function fromMinutes(mins: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Display a stored time as 09:30 */
export function fmtTime(time: string | null | undefined): string {
  if (!time) return "";
  return time.slice(0, 5);
}

export function fmtRange(start?: string | null, end?: string | null): string {
  if (!start) return "Anytime";
  return end ? `${fmtTime(start)} - ${fmtTime(end)}` : fmtTime(start);
}

export function fmtDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function isoDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

/** Monday-based week start for an ISO date */
export function weekStart(iso: string): string {
  const d = parseISODate(iso);
  const shift = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - shift);
  return isoDate(d);
}

export function weekDates(startIso: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(startIso, i));
}

export function weekdayOf(iso: string): number {
  return parseISODate(iso).getDay();
}

export function longDate(iso: string): string {
  const d = parseISODate(iso);
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** "15:54" in this device's own style, e.g. "3:54 PM" or "15:54" */
export function fmtClock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2000, 0, 1, h ?? 0, m ?? 0).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "19 Oct" */
export function shortDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** "26 Oct to 1 Nov": a week that fits on one line. */
export function weekRange(start: string): string {
  return `${shortDate(start)} to ${shortDate(addDays(start, 6))}`;
}

export function daysUntil(iso: string, from: string = isoDate()): number {
  return Math.round((parseISODate(iso).getTime() - parseISODate(from).getTime()) / 86400000);
}

export function nowMinutes(): number {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Reads clock times the way people and timetables write them:
 * "9:00", "09.30", "2pm", "14h15", "2:30 p.m." -> "HH:MM" (24h), or null.
 */
export function parseClock(value: unknown): { time: string; meridiem: boolean } | null {
  if (typeof value !== "string") return null;
  const m = value
    .trim()
    .toLowerCase()
    .match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.[0];
  if (ap && (h < 1 || h > 12)) return null;
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return { time: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`, meridiem: !!ap };
}

const WEEKDAY_WORDS =
  /\s(?:on\s+)?(today|tonight|tomorrow|tmrw|tmr|sunday|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday)(?=[\s,.!?])/i;
const DURATION = /\sfor\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)(?=[\s,.!?])/i;
// "6pm", "6:30 pm", "at 18:30", or a bare "at 6"
const CLOCK =
  /\s(?:at\s+)?(\d{1,2}(?:[:.]\d{2})?\s*[ap]\.?m\.?)(?=[\s,.!?])|\s(?:at\s+)?(\d{1,2}[:.]\d{2})(?=[\s,.!?])|\sat\s+(\d{1,2})(?=[\s,.!?])/i;

/**
 * Picks the when out of a typed title, so "Gym tomorrow at 6pm for 45 min" can fill the form:
 * { title: "Gym", date, start: "18:00", minutes: 45 }. null when there's nothing to pick out.
 */
export function readWhen(
  text: string,
  today: string,
): { title: string; date?: string; start?: string; minutes?: number } | null {
  let rest = ` ${text} `;
  const take = (re: RegExp) => {
    const m = rest.match(re);
    if (m) rest = rest.replace(m[0], " ");
    return m;
  };
  const out: { title: string; date?: string; start?: string; minutes?: number } = { title: "" };

  const day = take(WEEKDAY_WORDS)?.[1]?.toLowerCase();
  if (day === "tomorrow" || day === "tmrw" || day === "tmr") out.date = addDays(today, 1);
  else if (day === "today" || day === "tonight") out.date = today;
  else if (day) {
    const wd = WEEKDAY_FULL.findIndex((w) => w.toLowerCase().startsWith(day.slice(0, 3)));
    out.date = addDays(today, (wd - weekdayOf(today) + 7) % 7);
  }

  const dur = take(DURATION);
  if (dur) {
    const n = Number(dur[1]);
    out.minutes = Math.round(dur[2]!.toLowerCase().startsWith("h") ? n * 60 : n);
    if (out.minutes < 5 || out.minutes > 16 * 60) delete out.minutes;
  }

  const clock = take(CLOCK);
  if (clock) {
    const bare = clock[3];
    // a bare "at 1".."at 7" is read as the afternoon; people rarely plan 3am
    const hour = bare ? Number(bare) : NaN;
    const parsed = parseClock(
      bare ? (hour >= 1 && hour <= 7 ? `${hour}pm` : bare) : (clock[1] ?? clock[2]),
    );
    if (parsed) out.start = parsed.time;
  }

  if (!out.date && !out.start && !out.minutes) return null;
  out.title = rest.replace(/\s+/g, " ").trim();
  return out.title ? out : null;
}

/** The time zone this device is set to, such as "Asia/Kolkata". */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Minutes ahead of UTC a time zone is at midday on a date (daylight saving included). */
export function zoneOffset(zone: string, date: string): number {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(new Date(`${date}T12:00:00Z`))
      .find((p) => p.type === "timeZoneName")?.value;
    const m = name?.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
  } catch {
    return 0;
  }
}

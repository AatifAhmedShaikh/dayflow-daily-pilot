import type { CalendarEvent } from "@/lib/calendar";
import { addDays, daysUntil } from "@/lib/time";

export const YEAR_KINDS = ["term", "exam", "holiday", "deadline", "event"] as const;
export type YearKind = (typeof YEAR_KINDS)[number];

export const YEAR_KIND_LABEL: Record<YearKind, string> = {
  term: "Term",
  exam: "Exam",
  holiday: "Holiday",
  deadline: "Deadline",
  event: "Event",
};

/** One dated thing in a whole-year calendar. `end` is the last day, inclusive. */
export type YearItem = { id: string; title: string; start: string; end: string; kind: YearKind };
export type ParsedYearItem = Omit<YearItem, "id">;

/** An office or academic calendar someone uploaded, kept in their settings. */
export type YearCalendar = { id: string; name: string; remind: boolean; items: YearItem[] };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string =>
  typeof v === "string" && DAY.test(v) && addDays(v, 0) === v;

export const newYearId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);

/** Reads saved calendars back from settings, dropping anything that isn't well formed. */
export function readYearCalendars(raw: unknown): YearCalendar[] {
  if (!Array.isArray(raw)) return [];
  const out: YearCalendar[] = [];
  for (const c of raw.slice(0, 10)) {
    if (!c || typeof c !== "object") continue;
    const cal = c as Record<string, unknown>;
    if (typeof cal["id"] !== "string" || !Array.isArray(cal["items"])) continue;
    const items: YearItem[] = [];
    for (const i of cal["items"].slice(0, 400)) {
      if (!i || typeof i !== "object") continue;
      const it = i as Record<string, unknown>;
      if (typeof it["id"] !== "string" || typeof it["title"] !== "string") continue;
      if (!isDay(it["start"]) || !it["title"].trim()) continue;
      const end = isDay(it["end"]) && it["end"] >= it["start"] ? it["end"] : it["start"];
      items.push({
        id: it["id"],
        title: it["title"].slice(0, 120),
        start: it["start"],
        end,
        kind: YEAR_KINDS.includes(it["kind"] as YearKind) ? (it["kind"] as YearKind) : "event",
      });
    }
    out.push({
      id: cal["id"],
      name:
        typeof cal["name"] === "string" && cal["name"].trim()
          ? cal["name"].slice(0, 60)
          : "My calendar",
      remind: cal["remind"] !== false,
      items,
    });
  }
  return out;
}

/** A best guess at what a dated thing is, from its name alone (for files with no categories). */
export function kindOf(title: string): YearKind {
  if (
    /\b(exams?|tests?|quiz(zes)?|viva|midterms?|mid-?sem\w*|finals?|assessments?|practicals?)\b/i.test(
      title,
    )
  )
    return "exam";
  if (/\b(deadlines?|due|last date|submi\w+|regist\w+|apply|applications?|fees?)\b/i.test(title))
    return "deadline";
  if (
    /\b(holidays?|closed|closure|vacations?|breaks?|recess|festival|diwali|christmas|eid|day off)\b/i.test(
      title,
    )
  )
    return "holiday";
  if (
    /\b(semester|trimester|term|quarter|orientation|convocation|first day|reopen\w*|classes (begin|start|end|resume)|last day of (classes|teaching))\b/i.test(
      title,
    )
  )
    return "term";
  return "event";
}

/**
 * Whole-day events from an .ics file as year items. Timed meetings are left out: they
 * belong on a connected calendar, not on a year-at-a-glance list.
 */
export function itemsFromEvents(events: CalendarEvent[]): ParsedYearItem[] {
  const seen = new Set<string>();
  const out: ParsedYearItem[] = [];
  for (const e of events) {
    const title = e.title.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!e.allDay || !title || !isDay(e.start)) continue;
    const last = isDay(e.end) && e.end > e.start ? addDays(e.end, -1) : e.start;
    const key = `${e.start}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, start: e.start, end: last, kind: kindOf(title) });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start)).slice(0, 400);
}

/** Longer than this, an item would sit on every day for weeks, so it marks only its ends. */
const SPAN_DAYS = 14;

/** Year items as all-day calendar events, so Today, This week and the month show them. */
export function yearEvents(calendars: YearCalendar[]): CalendarEvent[] {
  return calendars.flatMap((c) =>
    c.items.flatMap((i): CalendarEvent[] => {
      const base = { location: null, note: YEAR_KIND_LABEL[i.kind], allDay: true };
      if (daysUntil(i.end, i.start) < SPAN_DAYS)
        return [
          { ...base, id: `year:${i.id}`, title: i.title, start: i.start, end: addDays(i.end, 1) },
        ];
      return [
        {
          ...base,
          id: `year:${i.id}:a`,
          title: `${i.title} begins`,
          start: i.start,
          end: addDays(i.start, 1),
        },
        {
          ...base,
          id: `year:${i.id}:b`,
          title: `${i.title} ends`,
          start: i.end,
          end: addDays(i.end, 1),
        },
      ];
    }),
  );
}

/** What's happening soonest: running now or still ahead, earliest first. */
export function comingUp(calendars: YearCalendar[], today: string, limit: number) {
  return calendars
    .flatMap((c) => c.items.map((item) => ({ item, calendar: c.name })))
    .filter(({ item }) => item.end >= today)
    .sort(
      (a, b) =>
        a.item.start.localeCompare(b.item.start) || a.item.title.localeCompare(b.item.title),
    )
    .slice(0, limit);
}

/** "today", "tomorrow", "in 5 days", "3 days ago", or "now" for something that has started. */
export function whenLabel(item: Pick<YearItem, "start" | "end">, today: string): string {
  if (item.start <= today && today <= item.end) return item.start === item.end ? "today" : "on now";
  const n = daysUntil(item.start, today);
  if (n === 1) return "tomorrow";
  if (n > 1) return `in ${n} days`;
  const gone = daysUntil(today, item.end);
  return gone === 1 ? "yesterday" : `${gone} days ago`;
}

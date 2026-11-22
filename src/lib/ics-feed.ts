import { blockOn } from "@/lib/scheduler";
import type { Json } from "@/integrations/supabase/types";

export type FeedData = {
  tasks: {
    id: string;
    title: string;
    date: string;
    start: string | null;
    end: string | null;
    done: boolean;
    note: string | null;
    /** set when the time was planned away from home */
    zone?: string | null;
  }[];
  deadlines: { id: string; title: string; date: string; time: string | null; type: string }[];
  /** the time zone the person's week is set in; times are sent as exact moments from it */
  zone?: string | null;
  /** the fixed week: classes, shifts and the like */
  blocks?: {
    id: string;
    title: string;
    weekday: number;
    start: string;
    end: string;
    location: string | null;
    rotation: Json;
    /** the term it runs in, when it has one */
    starts_on?: string | null;
    ends_on?: string | null;
  }[];
  /** birthdays, anniversaries and other yearly dates */
  special?: { id: string; title: string; month: number; day: number }[];
};

const esc = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const day = (iso: string) => iso.replace(/-/g, "");
// with no time zone known (older plans), a plan made for 6pm shows at 6pm wherever the
// calendar is
const local = (iso: string, hhmm: string) => `${day(iso)}T${hhmm.slice(0, 5).replace(":", "")}00`;

/** Minutes a time zone is ahead of UTC at a moment. */
function offsetAt(zone: string, ms: number) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
    .formatToParts(new Date(ms))
    .find((p) => p.type === "timeZoneName")?.value;
  const m = name?.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}

/**
 * A wall-clock time in a time zone as the exact moment, in UTC, which every calendar app
 * reads the same way; daylight saving is worked out for that very date.
 */
export function exact(iso: string, hhmm: string, zone: string) {
  const wall = Date.parse(`${iso}T${hhmm.slice(0, 5)}:00Z`);
  const first = wall - offsetAt(zone, wall) * 60_000;
  const ms = wall - offsetAt(zone, first) * 60_000;
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
}
const validZone = (zone: string | null | undefined) => {
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
};
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const nextDay = (iso: string) => shift(iso, 1);
const plus = (hhmm: string, minutes: number) => {
  const m = Math.min(
    23 * 60 + 59,
    Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + minutes,
  );
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Lines longer than 75 bytes are folded, as the iCalendar format requires. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 74) {
    let cut = 70;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

/**
 * The plan, the fixed week, deadlines and yearly dates as an .ics calendar that Google,
 * Outlook and Apple can subscribe to.
 */
export function buildFeed(data: FeedData, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DayFlow//Plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:DayFlow",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  const event = (uid: string, summary: string, when: string[], note?: string | null) =>
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}@dayflow`,
      `DTSTAMP:${stamp}`,
      ...when,
      `SUMMARY:${esc(summary)}`,
      ...(note ? [`DESCRIPTION:${esc(note)}`] : []),
      "END:VEVENT",
    );
  const home = validZone(data.zone);
  const at = (date: string, from: string, to: string, zone?: string | null) => {
    const z = validZone(zone) ?? home;
    return z
      ? [`DTSTART:${exact(date, from, z)}`, `DTEND:${exact(date, to, z)}`]
      : [`DTSTART:${local(date, from)}`, `DTEND:${local(date, to)}`];
  };
  const allDay = (date: string) => [
    `DTSTART;VALUE=DATE:${day(date)}`,
    `DTEND;VALUE=DATE:${day(nextDay(date))}`,
  ];

  // tasks with a time are their own events; the ones for any time that day share one
  // all-day line, so a long to-do list doesn't fill the top of the calendar
  const anyTime = new Map<string, FeedData["tasks"]>();
  for (const t of data.tasks) {
    if (t.start && t.end)
      event(
        `task-${t.id}`,
        `${t.done ? "✓ " : ""}${t.title}`,
        at(t.date, t.start, t.end, t.zone),
        t.note,
      );
    else anyTime.set(t.date, [...(anyTime.get(t.date) ?? []), t]);
  }
  for (const [date, list] of anyTime) {
    const open = list.filter((t) => !t.done);
    const names = (open.length ? open : list).map((t) => t.title);
    const summary =
      names.length > 3
        ? `${names.slice(0, 3).join(", ")} +${names.length - 3} more`
        : names.join(", ");
    event(
      `anytime-${date}`,
      open.length ? `Any time: ${summary}` : `✓ Any time: ${summary}`,
      allDay(date),
      list.map((t) => `${t.done ? "✓" : "•"} ${t.title}`).join("\n"),
    );
  }

  for (const d of data.deadlines) {
    const when = d.time ? at(d.date, d.time, plus(d.time, 15)) : allDay(d.date);
    event(
      `deadline-${d.id}`,
      `Due: ${d.title} (${d.type.charAt(0).toUpperCase()}${d.type.slice(1)})`,
      when,
    );
  }

  // the fixed week, day by day over the same two weeks back to three months ahead, so
  // rotations and daylight saving come out right on every date
  const today = now.toISOString().slice(0, 10);
  for (let i = -14; i <= 90 && data.blocks?.length; i++) {
    const date = shift(today, i);
    for (const b of data.blocks.filter((x) => blockOn(x, date)))
      event(`block-${b.id}-${date}`, b.title, [
        ...at(date, b.start, b.end),
        ...(b.location ? [`LOCATION:${esc(b.location)}`] : []),
      ]);
  }

  // birthdays and other yearly dates, as repeating all-day events; 29 February is the
  // last day of February in other years, as in the app
  const year = now.getUTCFullYear();
  for (const s of data.special ?? []) {
    const leap = s.month === 2 && s.day === 29;
    const dayOf = leap ? new Date(Date.UTC(year, 2, 0)).getUTCDate() : s.day;
    if (new Date(Date.UTC(year, s.month - 1, dayOf)).getUTCDate() !== dayOf) continue;
    const date = `${year}-${String(s.month).padStart(2, "0")}-${String(dayOf).padStart(2, "0")}`;
    event(`special-${s.id}`, s.title, [
      ...allDay(date),
      leap ? "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1" : "RRULE:FREQ=YEARLY",
    ]);
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

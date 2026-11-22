import type { Block } from "@/lib/api";
import { addDays, fromMinutes, parseISODate, weekdayOf } from "@/lib/time";

/**
 * Google Calendar, read through its private iCal address: parsing, repeating events
 * and time zones, then turning events into blocks DayFlow plans around.
 */

/** One occurrence of an event. Timed events use ISO instants, all-day ones YYYY-MM-DD; `end` is exclusive. */
export type CalendarEvent = {
  id: string;
  title: string;
  location: string | null;
  /** first line of the description, e.g. "Public holiday" in holiday calendars */
  note: string | null;
  allDay: boolean;
  start: string;
  end: string;
};

const DAY = 86_400_000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export type CalendarProvider = "google" | "outlook";
const OUTLOOK_HOSTS = ["outlook.office365.com", "outlook.office.com", "outlook.live.com"];

/**
 * Accepts only Google Calendar iCal links and Outlook's published calendar links
 * (webcal:// too), or just one provider's when asked; anything else is null.
 */
export function icalUrl(raw: string, provider?: CalendarProvider): string | null {
  try {
    const url = new URL(raw.trim().replace(/^webcals?:\/\//i, "https://"));
    if (url.protocol !== "https:") return null;
    const google =
      url.hostname === "calendar.google.com" && url.pathname.startsWith("/calendar/ical/");
    const outlook =
      OUTLOOK_HOSTS.includes(url.hostname) && url.pathname.startsWith("/owa/calendar/");
    return (provider !== "outlook" && google) || (provider !== "google" && outlook)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export const providerOf = (url: string): CalendarProvider =>
  url.includes("calendar.google.com") ? "google" : "outlook";

type Prop = { value: string; params: Record<string, string> };
type Props = Record<string, Prop[]>;
type Wall = { y: number; m: number; d: number; hh: number; mm: number; ss: number };
type When = { wall: Wall; tz: string | null; allDay: boolean };

function parseLine(line: string): [string, Prop] | null {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ":" && !quoted) {
      const [name = "", ...rest] = line.slice(0, i).split(";");
      const params: Record<string, string> = {};
      for (const p of rest) {
        const eq = p.indexOf("=");
        if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
      }
      return [name.toUpperCase(), { value: line.slice(i + 1), params }];
    }
  }
  return null;
}

const text = (p?: Prop) =>
  p
    ? p.value.replace(/\\([\\;,nN])/g, (_, c: string) => (c.toLowerCase() === "n" ? " " : c)).trim()
    : "";

const firstLine = (p?: Prop) =>
  p ? text({ ...p, value: p.value.split(/\\n/i)[0] ?? "" }).slice(0, 120) || null : null;

const formatters = new Map<string, Intl.DateTimeFormat>();
/** Minutes a zone is ahead of UTC at a given instant. */
function zoneOffset(utc: number, tz: string): number {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(tz, f);
  }
  const parts = f.formatToParts(new Date(utc));
  const part = (type: string) => Number(parts.find((x) => x.type === type)?.value);
  const local = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  return Math.round((local - utc) / 60_000);
}

/** One STANDARD or DAYLIGHT part of a time zone the calendar file defines itself. */
type ZoneRule = {
  /** minutes ahead of UTC once this part starts */
  to: number;
  start: Wall;
  /** yearly switch, e.g. the last Sunday of March: month 3, nth -1, weekday 0 */
  yearly: { month: number; nth: number; weekday: number } | null;
};
type Zones = Map<string, ZoneRule[]>;

const offsetMinutes = (v: string | undefined) => {
  const m = v?.trim().match(/^([+-])(\d{2})(\d{2})/);
  return m ? (m[1] === "-" ? -1 : 1) * (+m[2]! * 60 + +m[3]!) : null;
};

function zoneRule(p: Props): ZoneRule | null {
  const to = offsetMinutes(p["TZOFFSETTO"]?.[0]?.value);
  const start = parseWhen(p["DTSTART"]?.[0], null);
  if (to === null || !start) return null;
  const rule = Object.fromEntries(
    (p["RRULE"]?.[0]?.value ?? "").split(";").map((kv) => kv.split("=") as [string, string]),
  );
  const byDay = rule["BYDAY"]?.match(/^([+-]?\d)?(SU|MO|TU|WE|TH|FR|SA)$/);
  const yearly =
    rule["FREQ"] === "YEARLY" && byDay && rule["BYMONTH"]
      ? { month: +rule["BYMONTH"], nth: +(byDay[1] ?? 1), weekday: WEEKDAYS.indexOf(byDay[2]!) }
      : null;
  return { to, start: start.wall, yearly };
}

/** Day of the month of, say, the 2nd Sunday (nth 2) or the last one (nth -1). */
function nthWeekday(y: number, month: number, nth: number, weekday: number): number {
  if (nth > 0) {
    const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
  }
  const last = new Date(Date.UTC(y, month, 0));
  return last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7) + (nth + 1) * 7;
}

/** The offset in force at a wall-clock time: whichever part started most recently. */
function ruleOffset(rules: ZoneRule[], w: Wall): number {
  const at = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm);
  let best: { since: number; to: number } | null = null;
  for (const r of rules)
    for (const y of r.yearly ? [w.y - 1, w.y] : [r.start.y]) {
      const since = r.yearly
        ? Date.UTC(
            y,
            r.yearly.month - 1,
            nthWeekday(y, r.yearly.month, r.yearly.nth, r.yearly.weekday),
            r.start.hh,
            r.start.mm,
          )
        : Date.UTC(r.start.y, r.start.m - 1, r.start.d, r.start.hh, r.start.mm);
      if (since <= at && (!best || since > best.since)) best = { since, to: r.to };
    }
  return best?.to ?? rules[0]?.to ?? 0;
}

function toUtc(w: Wall, tz: string | null, zones?: Zones): number {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm, w.ss);
  if (!tz) return guess;
  try {
    const first = guess - zoneOffset(guess, tz) * 60_000;
    return guess - zoneOffset(first, tz) * 60_000;
  } catch {
    // a zone name the runtime doesn't know (Outlook's "India Standard Time"):
    // use the rules the file gives for it, else read it as UTC
    const own = zones?.get(tz);
    return own ? guess - ruleOffset(own, w) * 60_000 : guess;
  }
}

function parseWhen(p: Prop | undefined, calendarTz: string | null): When | null {
  const m = p?.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
  if (!p || !m) return null;
  return {
    wall: { y: +m[1]!, m: +m[2]!, d: +m[3]!, hh: +(m[4] ?? 0), mm: +(m[5] ?? 0), ss: +(m[6] ?? 0) },
    tz: m[7] ? null : (p.params["TZID"] ?? calendarTz),
    allDay: !m[4] || p.params["VALUE"] === "DATE",
  };
}

function durationMs(v: string): number {
  const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const s =
    (+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 86_400 +
    +(m[4] ?? 0) * 3600 +
    +(m[5] ?? 0) * 60 +
    +(m[6] ?? 0);
  return (m[1] === "-" ? -s : s) * 1000;
}

const dayMs = (w: Pick<Wall, "y" | "m" | "d">) => Date.UTC(w.y, w.m - 1, w.d);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Days of a month matching a BYDAY entry such as "2TU", "-1FR" or "MO". */
function weekdaysOfMonth(y: number, m: number, n: number, wd: number): number[] {
  const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const first = 1 + ((wd - new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 7) % 7);
  const all: number[] = [];
  for (let d = first; d <= len; d += 7) all.push(d);
  if (!n) return all;
  const pick = n > 0 ? all[n - 1] : all[all.length + n];
  return pick ? [pick] : [];
}

/** Candidate start days (as UTC midnights) of a repeating event, in order, from its first day on. */
function* repeatDays(start: Wall, rule: Record<string, string>): Generator<number> {
  const first = dayMs(start);
  const interval = Math.max(1, Number(rule["INTERVAL"]) || 1);
  const byDay = (rule["BYDAY"] ?? "")
    .split(",")
    .map((s) => s.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ n: Number(m[1] ?? 0), wd: WEEKDAYS.indexOf(m[2]!) }));
  const byMonthDay = rule["BYMONTHDAY"]?.split(",").map(Number);
  const byMonth = rule["BYMONTH"]?.split(",").map(Number);
  const weekday = (ms: number) => new Date(ms).getUTCDay();

  if (rule["FREQ"] === "DAILY") {
    for (let t = first; ; t += interval * DAY) {
      if (byDay.length && !byDay.some((b) => b.wd === weekday(t))) continue;
      if (byMonth && !byMonth.includes(new Date(t).getUTCMonth() + 1)) continue;
      yield t;
    }
  } else if (rule["FREQ"] === "WEEKLY") {
    const wkst = Math.max(0, WEEKDAYS.indexOf(rule["WKST"] ?? "MO"));
    const offsets = (byDay.length ? byDay.map((b) => b.wd) : [weekday(first)])
      .map((wd) => (wd - wkst + 7) % 7)
      .sort((a, b) => a - b);
    for (let week = first - ((weekday(first) - wkst + 7) % 7) * DAY; ; week += interval * 7 * DAY)
      for (const off of offsets) if (week + off * DAY >= first) yield week + off * DAY;
  } else if (rule["FREQ"] === "MONTHLY" || rule["FREQ"] === "YEARLY") {
    const yearly = rule["FREQ"] === "YEARLY";
    for (let i = 0; ; i += interval) {
      const months = yearly
        ? (byMonth ?? [start.m]).map((m) => [start.y + i, m] as const)
        : [[start.y + Math.floor((start.m - 1 + i) / 12), ((start.m - 1 + i) % 12) + 1] as const];
      for (const [y, m] of months) {
        const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const days = byDay.length
          ? byDay.flatMap((b) => weekdaysOfMonth(y, m, b.n, b.wd))
          : byMonthDay
            ? byMonthDay.map((d) => (d < 0 ? len + 1 + d : d)).filter((d) => d >= 1 && d <= len)
            : start.d <= len
              ? [start.d]
              : [];
        for (const d of [...new Set(days)].sort((a, b) => a - b))
          if (Date.UTC(y, m - 1, d) >= first) yield Date.UTC(y, m - 1, d);
      }
    }
  } else {
    yield first; // hourly and finer rules are rare in calendars: show the first one
  }
}

/** Every event occurrence overlapping [from, to), plus the calendar's name. */
export function expandEvents(
  ics: string,
  from: number,
  to: number,
): { name: string | null; events: CalendarEvent[] } {
  const lines = ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const vevents: Props[] = [];
  const zones: Zones = new Map();
  let zone: { id: string; rules: ZoneRule[] } | null = null;
  let part: Props | null = null;
  let calendarTz: string | null = null;
  let name: string | null = null;
  let current: Props | null = null;
  let nested = 0;
  for (const line of lines) {
    const parsed = parseLine(line);
    if (!parsed) continue;
    const [key, prop] = parsed;
    if (!current && key === "BEGIN" && prop.value === "VTIMEZONE") zone = { id: "", rules: [] };
    else if (zone) {
      if (key === "END" && prop.value === "VTIMEZONE") {
        if (zone.id && zone.rules.length) zones.set(zone.id, zone.rules);
        zone = null;
      } else if (key === "BEGIN") part = {};
      else if (key === "END" && part) {
        const rule = zoneRule(part);
        if (rule) zone.rules.push(rule);
        part = null;
      } else if (part) (part[key] ??= []).push(prop);
      else if (key === "TZID") zone.id = prop.value.trim();
    } else if (key === "BEGIN" && prop.value === "VEVENT") current = {};
    else if (key === "END" && prop.value === "VEVENT") {
      if (current) vevents.push(current);
      current = null;
    } else if (current && key === "BEGIN") nested++;
    else if (current && key === "END") nested--;
    else if (current && !nested) (current[key] ??= []).push(prop);
    else if (!current && key === "X-WR-TIMEZONE") calendarTz = prop.value.trim();
    else if (!current && key === "X-WR-CALNAME") name = text(prop) || null;
  }

  const instantOf = (w: When) => (w.allDay ? dayMs(w.wall) : toUtc(w.wall, w.tz, zones));
  // moved or cancelled single occurrences of a repeating event
  const replaced = new Map<string, Set<number>>();
  for (const e of vevents) {
    const rid = parseWhen(e["RECURRENCE-ID"]?.[0], calendarTz);
    const uid = e["UID"]?.[0]?.value ?? "";
    if (rid) (replaced.get(uid) ?? replaced.set(uid, new Set()).get(uid)!).add(instantOf(rid));
  }

  const out: CalendarEvent[] = [];
  for (const e of vevents) {
    if (e["STATUS"]?.[0]?.value.toUpperCase() === "CANCELLED") continue;
    const start = parseWhen(e["DTSTART"]?.[0], calendarTz);
    if (!start) continue;
    const uid = e["UID"]?.[0]?.value ?? `${out.length}`;
    const end = parseWhen(e["DTEND"]?.[0], calendarTz);
    const firstStart = instantOf(start);
    const length = end
      ? Math.max(0, instantOf(end) - firstStart)
      : e["DURATION"]
        ? durationMs(e["DURATION"][0]!.value)
        : start.allDay
          ? DAY
          : 0;
    const base = {
      title: text(e["SUMMARY"]?.[0]) || "Busy",
      location: text(e["LOCATION"]?.[0]) || null,
      note: firstLine(e["DESCRIPTION"]?.[0]),
      allDay: start.allDay,
    };
    const push = (at: number) => {
      const until = at + length;
      const overlaps = until === at ? at >= from && at < to : until > from && at < to;
      if (!overlaps) return;
      out.push({
        ...base,
        id: `${uid}:${at}`,
        start: start.allDay ? isoDay(at) : new Date(at).toISOString(),
        end: start.allDay ? isoDay(Math.max(until, at + DAY)) : new Date(until).toISOString(),
      });
    };

    const rrule = e["RRULE"]?.[0]?.value;
    if (!rrule || e["RECURRENCE-ID"]) {
      push(firstStart);
      continue;
    }
    const rule = Object.fromEntries(
      rrule.split(";").map((kv) => kv.split("=") as [string, string]),
    );
    const untilWhen = rule["UNTIL"] ? parseWhen({ value: rule["UNTIL"], params: {} }, null) : null;
    const until = untilWhen
      ? untilWhen.allDay
        ? dayMs(untilWhen.wall) + DAY - 1
        : toUtc(untilWhen.wall, null)
      : Infinity;
    const count = Number(rule["COUNT"]) || Infinity;
    const skip = new Set(replaced.get(uid));
    for (const ex of e["EXDATE"] ?? [])
      for (const v of ex.value.split(",")) {
        const w = parseWhen({ value: v, params: ex.params }, calendarTz);
        if (w) skip.add(instantOf(w));
      }

    let n = 0;
    let steps = 0;
    for (const day of repeatDays(start.wall, rule)) {
      if (++steps > 50_000 || n >= count) break;
      n++;
      // far-off days only need counting, not time zone maths
      if (day < from - 2 * DAY - length) continue;
      if (day > to + 2 * DAY) break;
      const d = new Date(day);
      const at = start.allDay
        ? day
        : toUtc(
            { ...start.wall, y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() },
            start.tz,
            zones,
          );
      if (at > until) break;
      if (!skip.has(at)) push(at);
    }
  }
  return { name, events: out.sort((a, b) => a.start.localeCompare(b.start)).slice(0, 2000) };
}

/* ---------------- on the person's own clock ---------------- */

/** A calendar event on one local day: minutes from midnight, or null times for all-day events. */
export type DayEvent = {
  id: string;
  title: string;
  location: string | null;
  start: number | null;
  end: number | null;
};

export function eventsOn(events: CalendarEvent[], date: string): DayEvent[] {
  const dayStart = parseISODate(date).getTime();
  const dayEnd = parseISODate(addDays(date, 1)).getTime();
  const minuteOf = (ms: number) => {
    const d = new Date(ms);
    return d.getHours() * 60 + d.getMinutes();
  };
  const out: DayEvent[] = [];
  for (const e of events) {
    const base = { id: e.id, title: e.title, location: e.location };
    if (e.allDay) {
      if (e.start <= date && date < e.end) out.push({ ...base, start: null, end: null });
      continue;
    }
    const s = Date.parse(e.start);
    const t = Math.max(Date.parse(e.end), s + 15 * 60_000);
    if (t <= dayStart || s >= dayEnd) continue;
    const start = s <= dayStart ? 0 : minuteOf(s);
    const end = t >= dayEnd ? 1439 : minuteOf(t);
    if (end > start) out.push({ ...base, start, end });
  }
  return out.sort((a, b) => (a.start ?? -1) - (b.start ?? -1));
}

export const isCalendarBlock = (b: Pick<Block, "id">) => b.id.startsWith("gcal:");

/** What a notify-at-start bell is saved under: the block, or a Google event's whole series. */
export const alertKey = (b: Pick<Block, "id">) =>
  isCalendarBlock(b) ? `gcal:${b.id.slice(5, b.id.lastIndexOf(":"))}` : `block:${b.id}`;

/** Timed events as fixed blocks, so the timeline, briefing and suggestions plan around them. */
export function asBlocks(items: DayEvent[], date: string): Block[] {
  return items.flatMap((e) =>
    e.start === null || e.end === null
      ? []
      : [
          {
            id: `gcal:${e.id}`,
            user_id: "",
            weekday: weekdayOf(date),
            title: e.title,
            location: e.location,
            start_time: fromMinutes(e.start),
            end_time: fromMinutes(Math.min(e.end, 1439)),
            type: "other" as const,
            locked: true,
            rotation: null,
            starts_on: null,
            ends_on: null,
            created_at: "",
            updated_at: "",
          },
        ],
  );
}

// course sites people use for coursework, and the feed paths they give out when self-hosted
const SCHOOL_HOSTS = [
  ".instructure.com",
  ".blackboard.com",
  ".moodlecloud.com",
  ".brightspace.com",
];
const SCHOOL_PATHS = [
  /^\/feeds\/calendars\/[\w.-]+\.ics$/i, // Canvas
  /^\/calendar\/export_execute\.php$/i, // Moodle
  /^\/d2l\/le\/calendar\/feed\/user\/feed\.ics$/i, // Brightspace
  /^\/webapps\/calendar\/calendarFeed\/[\w.-]+\/learn\.ics$/i, // Blackboard Learn
];

/**
 * A course site's calendar feed (Canvas, Moodle, Blackboard, Brightspace), or null.
 * Only https, only public names (no addresses, no local or internal names), and only
 * those systems' hosts or their feed paths, so the server can't be sent anywhere else.
 */
export function schoolFeedUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim().replace(/^webcals?:\/\//i, "https://"));
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || /^[\d.]+$/.test(host)) return null;
    if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(host)) return null;
    const known = SCHOOL_HOSTS.some((h) => host.endsWith(h));
    return known || SCHOOL_PATHS.some((p) => p.test(url.pathname)) ? url.href : null;
  } catch {
    return null;
  }
}

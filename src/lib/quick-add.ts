import { addDays, fromMinutes, weekdayOf } from "@/lib/time";

export type QuickAdd = {
  title: string;
  /** the day it lands on, or null for the Someday list */
  date: string | null;
  start: string | null;
  end: string | null;
  /** weekdays it repeats on (0 = Sunday); empty = once */
  repeat: number[];
  /** "every other": 2; "every 3 weeks": 3 */
  everyWeeks: number;
  /** "first Monday of the month": 1; "last": -1 */
  nth: number | null;
  /** #words and @places, lowercase */
  tags: string[];
  /** p1 to p3, or !, !! and !!! */
  priority: 1 | 2 | 3 | null;
  /** a #word that names one of their categories */
  category: string | null;
  /** "2h" or "for 45 min" on something with no set time */
  estimate: number | null;
};

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_WORD =
  /\b(?:on\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\b/i;

/** 6 with no am/pm reads as 6pm, because nobody plans a gym session for 6 in the morning by accident. */
function toMinutesOfDay(h: number, m: number, meridiem: string | undefined, guess: boolean) {
  let hour = h;
  const mer = meridiem?.toLowerCase();
  if (mer === "pm" && hour < 12) hour += 12;
  if (mer === "am" && hour === 12) hour = 0;
  if (!mer && guess && hour >= 1 && hour <= 7) hour += 12;
  if (hour > 23 || m > 59) return null;
  return hour * 60 + m;
}

/**
 * Reads one line like "Gym 6pm", "Call mum tomorrow at 7", "Revise 4-6pm fri",
 * "Essay 2h #study p1", "Lab report every other Thursday", "Pay rent first Monday of the
 * month" or "Learn Docker someday" into a task. Anything it doesn't recognise stays in the title.
 */
export function parseQuickAdd(
  text: string,
  today: string,
  /** their category keys and names, so "#study" files it under Study */
  categories: { key: string; name: string }[] = [],
): QuickAdd {
  let rest = ` ${text.trim()} `;
  const take = (re: RegExp) => {
    const m = rest.match(re);
    if (m) rest = rest.replace(m[0], " ");
    return m;
  };

  // tags and places: "#study", "@library"
  const tags: string[] = [];
  let category: string | null = null;
  for (
    let m = take(/\s([#@])([\p{L}\p{N}_-]{1,30})(?=\s)/u);
    m;
    m = take(/\s([#@])([\p{L}\p{N}_-]{1,30})(?=\s)/u)
  ) {
    const word = m[2]!.toLowerCase();
    const cat =
      m[1] === "#" && categories.find((c) => c.key === word || c.name.toLowerCase() === word);
    if (cat && !category) category = cat.key;
    else if (/^[a-z0-9_-]+$/.test(word) && !tags.includes(word) && tags.length < 10)
      tags.push(word);
  }

  // priority: p1 is the most important
  let priority: 1 | 2 | 3 | null = null;
  const p = take(/\s(?:p([1-3])|(!{1,3}))(?=\s)/i);
  if (p) priority = (p[1] ? Number(p[1]) : 4 - p[2]!.length) as 1 | 2 | 3;

  let repeat: number[] = [];
  let everyWeeks = 1;
  let nth: number | null = null;
  const ORD = {
    first: 1,
    "1st": 1,
    second: 2,
    "2nd": 2,
    third: 3,
    "3rd": 3,
    fourth: 4,
    "4th": 4,
    last: -1,
  } as const;
  // "first Monday of the month", "every last Friday"
  const monthly = take(
    /\s(?:on\s+)?(?:every\s+|the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|last)\s+(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?(?:\s+of\s+(?:the|each|every)\s+month)?(?=\s)/i,
  );
  // "every other Thursday", "every 2 weeks on mon", "fortnightly"
  const other = monthly
    ? null
    : take(
        /\s(?:every\s+(other|second|2nd|\d)\s+weeks?(?:\s+on)?|every\s+(other|second|2nd)|fortnightly(?:\s+on)?)(?:\s+(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?)?(?=\s)/i,
      );
  if (monthly) {
    nth = ORD[monthly[1]!.toLowerCase() as keyof typeof ORD];
    repeat = [DAYS.indexOf(monthly[2]!.slice(0, 3).toLowerCase())];
  } else if (other) {
    const n = /^\d$/.test(other[1] ?? "") ? Number(other[1]) : 2;
    everyWeeks = Math.min(8, Math.max(2, n));
    repeat = [other[3] ? DAYS.indexOf(other[3].slice(0, 3).toLowerCase()) : weekdayOf(today)];
  } else if (take(/\s(?:every\s*day|daily)\s/i)) repeat = [0, 1, 2, 3, 4, 5, 6];
  else if (take(/\severy\s+weekdays?\s/i)) repeat = [1, 2, 3, 4, 5];
  else {
    const week = take(/\severy\s+week(end)?s?\s/i);
    const every = week
      ? null
      : take(
          /\severy\s+((?:(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\b(?:\s*(?:,|&|and)\s*|\s+)?)+)/i,
        );
    if (week) repeat = week[1] ? [0, 6] : [weekdayOf(today)];
    else if (every)
      repeat = [
        ...new Set(
          every[1]!
            .match(/sun|mon|tue|wed|thu|fri|sat/gi)!
            .map((d) => DAYS.indexOf(d.toLowerCase())),
        ),
      ];
  }

  let date: string | null = today;
  if (take(/\s(someday|some day|later)\s/i)) date = null;
  else if (take(/\s(tomorrow|tmrw|tmr)\s/i)) date = addDays(today, 1);
  else if (take(/\s(today|tonight)\s/i)) date = today;
  else {
    const d = take(DAY_WORD);
    if (d) {
      const want = DAYS.indexOf(d[1]!.slice(0, 3).toLowerCase());
      date = addDays(today, (want - weekdayOf(today) + 7) % 7);
    }
  }

  let start: number | null = null;
  let end: number | null = null;
  // "3-4" alone could be chapters, so a range needs am/pm, a colon or "from"
  const range = rest.match(
    /\s(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|to|until)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s/i,
  );
  if (range && (range[2] || range[3] || range[5] || range[6] || /from/i.test(range[0]))) {
    rest = rest.replace(range[0], " ");
    const mer2 = range[6];
    end = toMinutesOfDay(+range[4]!, +(range[5] ?? 0), mer2, true);
    start = toMinutesOfDay(+range[1]!, +(range[2] ?? 0), range[3] ?? mer2, true);
    if (start !== null && end !== null && end <= start) end = null;
  } else {
    const at =
      take(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s/i) ??
      take(/\s(?:at\s+)?(\d{1,2}):(\d{2})()\s/i) ??
      take(/\sat\s+(\d{1,2})()()\s/i);
    if (at) start = toMinutesOfDay(+at[1]!, +(at[2] || 0), at[3] || undefined, !at[3]);
  }
  if (date === null) {
    start = end = null;
    repeat = [];
  }
  // a monthly repeat starts on its first coming day
  if (nth !== null && repeat.length) {
    for (let d = today, i = 0; i < 62; d = addDays(d, 1), i++) {
      const day = Number(d.slice(8, 10));
      const [y, m] = d.split("-").map(Number);
      const ok =
        weekdayOf(d) === repeat[0] &&
        (nth === -1 ? day + 7 > new Date(y!, m!, 0).getDate() : Math.ceil(day / 7) === nth);
      if (ok) {
        date = d;
        break;
      }
    }
  }

  const dur =
    take(/\sfor\s+(\d+(?:\.\d+)?)\s*(m|mins?|minutes?|h|hrs?|hours?)\s/i) ??
    take(/\s(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)(?=\s)/i);
  const durMinutes = dur ? Math.round(+dur[1]! * (/^h/i.test(dur[2]!) ? 60 : 1)) : null;
  if (start !== null && end === null) {
    const minutes = durMinutes ?? 60;
    end = Math.min(start + Math.max(5, minutes), 23 * 60 + 59);
  }

  const title = rest
    .replace(/\s+(at|on)\s*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    date,
    start: start === null ? null : fromMinutes(start),
    end: end === null || start === null ? null : fromMinutes(end),
    repeat,
    everyWeeks: repeat.length ? everyWeeks : 1,
    nth: repeat.length ? nth : null,
    tags,
    priority,
    category,
    estimate:
      start === null && durMinutes !== null && durMinutes >= 5 && durMinutes <= 1440
        ? durMinutes
        : null,
  };
}

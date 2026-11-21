import type { Routine } from "@/lib/modes";
import { addDays, daysUntil, weekdayOf } from "@/lib/time";

/**
 * One line of a routine. A time at the end or the start gives the step a limit:
 * "Stretch (5 min)", "Stretch 10 mins", "(5m) Stretch", "5m: Stretch", "10 min Stretch".
 * A bare "m" counts only in brackets or before a colon, so "Swim 400m" stays a distance.
 */
export type RoutineStep = { title: string; minutes: number | null };
const ANY = String.raw`\s*(?:m|mins?|minutes?)\.?\s*`;
const MIN = String.raw`\s*(?:mins?|minutes?)\.?\s*`;
const FORMS = [
  String.raw`\((\d{1,3})${ANY}\)$`,
  String.raw`(?:^|\s)(\d{1,3})${MIN}$`,
  String.raw`^\((\d{1,3})${ANY}\)`,
  String.raw`^(\d{1,3})${ANY}[:\-–—]`,
  String.raw`^(\d{1,3})${MIN}(?=\s)`,
].map((f) => new RegExp(f, "i"));
const EDGES = /^[\s:\-–—]+|[\s:\-–—]+$/g;

export function readStep(text: string): RoutineStep {
  const t = text.trim();
  for (const form of FORMS) {
    const m = t.match(form);
    if (!m) continue;
    const title = (t.slice(0, m.index) + t.slice(m.index! + m[0].length)).replace(EDGES, "");
    if (title) return { title, minutes: Math.min(240, Math.max(1, Number(m[1]))) };
  }
  return { title: t, minutes: null };
}

/**
 * Which steps are ticked, as positions in the list. Ticks are kept as the steps' text, so
 * adding, removing or reordering steps leaves them on the right ones; ticks saved by
 * position (before this) still read.
 */
export function doneSteps(items: string[], saved: unknown): Set<number> {
  const out = new Set<number>();
  if (!Array.isArray(saved)) return out;
  for (const d of saved) {
    const i =
      typeof d === "number"
        ? d < items.length
          ? d
          : -1
        : items.findIndex((t, k) => t === d && !out.has(k));
    if (i >= 0) out.add(i);
  }
  return out;
}

/** Normal days, exam weeks (the seven days up to an exam) and vacation, which wins. */
export type DayKind = "normal" | "exams" | "vacation";

export function dayKind(
  date: string,
  vacation: { from: string; to: string } | null,
  deadlines: { date: string; type: string }[],
): DayKind {
  if (vacation && date >= vacation.from && date <= vacation.to) return "vacation";
  const examSoon = deadlines.some(
    (d) => d.type === "exam" && d.date >= date && daysUntil(d.date, date) <= 7,
  );
  return examSoon ? "exams" : "normal";
}

/** Unless chosen otherwise, a routine runs on normal days and in exam weeks, and rests on vacation. */
export const during = (r: Routine): DayKind[] => r.during ?? ["normal", "exams"];

/** Whether a routine belongs on a date: its weekdays and kind of day, not paused or skipped. */
export const runsOn = (r: Routine, date: string, kind: DayKind) =>
  !r.paused && r.skip !== date && r.days.includes(weekdayOf(date)) && during(r).includes(kind);

/** The step to do next: the first open one after `from`, then any earlier one left open. */
export function nextStep(count: number, done: Set<number>, from = -1): number | null {
  for (let i = from + 1; i < count; i++) if (!done.has(i)) return i;
  for (let i = 0; i <= Math.min(from, count - 1); i++) if (!done.has(i)) return i;
  return null;
}

export type DayState = "done" | "part" | "missed" | "off";

/**
 * The last `days` days of a routine, oldest first, and how many of the days it was meant
 * to run it was finished. Today only counts once something is ticked.
 */
export function routineHistory(
  r: Routine,
  runs: { date: string; done: unknown }[],
  steps: number,
  today: string,
  kindOf: (date: string) => DayKind,
  days = 14,
) {
  const ticked = new Map(runs.map((x) => [x.date, Array.isArray(x.done) ? x.done.length : 0]));
  // nothing before it existed counts as missed; older routines start at their first run
  const start = r.since ?? [...ticked.keys()].sort()[0] ?? today;
  const out = Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1);
    const n = ticked.get(date) ?? 0;
    const meant =
      date >= start &&
      r.days.includes(weekdayOf(date)) &&
      during(r).includes(kindOf(date)) &&
      r.skip !== date;
    const state: DayState =
      steps > 0 && n >= steps ? "done" : n > 0 ? "part" : meant && date < today ? "missed" : "off";
    return { date, state };
  });
  const counted = out.filter((d) => d.state !== "off");
  return {
    days: out,
    scheduled: counted.length,
    finished: counted.filter((d) => d.state === "done").length,
  };
}

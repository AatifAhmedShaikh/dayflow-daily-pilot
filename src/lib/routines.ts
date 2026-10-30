import type { Routine } from "@/lib/modes";
import { addDays, daysUntil, weekdayOf } from "@/lib/time";

/** One line of a routine. "Stretch (5 min)" gives the step a five-minute limit. */
export type RoutineStep = { title: string; minutes: number | null };
const LIMIT = /\s*\((\d{1,3})\s*min(?:ute)?s?\)\s*$/i;

export function readStep(text: string): RoutineStep {
  const m = text.match(LIMIT);
  return m
    ? { title: text.slice(0, m.index).trim(), minutes: Math.min(240, Math.max(1, Number(m[1]))) }
    : { title: text.trim(), minutes: null };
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

import type { FocusSession, Mood, Row, Task } from "@/lib/api";
import { completionRate } from "@/lib/analytics";
import { categoryName } from "@/lib/planner-rules";
import { addDays, isoDate, parseISODate } from "@/lib/time";

export type ReviewPeriod = "month" | "quarter";

/** The first day of the month or quarter a date falls in. */
export function periodStart(period: ReviewPeriod, date: string): string {
  const d = parseISODate(date);
  const month = period === "month" ? d.getMonth() : Math.floor(d.getMonth() / 3) * 3;
  return isoDate(new Date(d.getFullYear(), month, 1));
}

/** The start of the next or previous month or quarter. */
export function shiftPeriod(period: ReviewPeriod, start: string, by: number): string {
  const d = parseISODate(start);
  return isoDate(new Date(d.getFullYear(), d.getMonth() + by * (period === "month" ? 1 : 3), 1));
}

export const periodEnd = (period: ReviewPeriod, start: string) =>
  addDays(shiftPeriod(period, start, 1), -1);

export function periodLabel(period: ReviewPeriod, start: string): string {
  const d = parseISODate(start);
  if (period === "month") return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
}

/** The numbers for a review: what got done, focus, mood and movement over the period. */
export function reviewStats(a: {
  tasks: Task[];
  focus: FocusSession[];
  moods: Mood[];
  workouts: Row<"workouts">[];
  today: string;
}) {
  const rate = completionRate(a.tasks, a.today);
  const kinds = new Map<string, number>();
  for (const t of a.tasks)
    if (t.status === "done") {
      const k = t.category_key ?? t.category;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
  const moodAvg = a.moods.length
    ? Math.round((a.moods.reduce((s, m) => s + m.score, 0) / a.moods.length) * 10) / 10
    : null;
  return {
    done: rate.done,
    pct: rate.pct,
    focusHours: Math.round(a.focus.reduce((s, f) => s + f.duration_seconds, 0) / 360) / 10,
    workouts: a.workouts.length,
    moodAvg,
    top: [...kinds]
      .sort((x, y) => y[1] - x[1])
      .slice(0, 3)
      .map(([k, n]) => ({ name: categoryName(k), n })),
  };
}

export const REVIEW_QUESTIONS = [
  ["wins", "What went well?"],
  ["blocks", "What got in the way?"],
  ["next", "What will you focus on next?"],
] as const;

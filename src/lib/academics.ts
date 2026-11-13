import type { Deadline, Task } from "@/lib/api";
import { addDays, daysUntil, weekStart } from "@/lib/time";

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Current attendance, how many classes in a row you'd need to attend to reach the
 * target, and how many you could miss while staying at or above it.
 */
export function attendance(attended: number, total: number, targetPct: number) {
  const pct = total ? (attended / total) * 100 : 100;
  const t = targetPct / 100;
  const needed =
    pct >= targetPct ? 0 : t >= 1 ? Infinity : Math.ceil((t * total - attended) / (1 - t));
  const canSkip =
    pct < targetPct || t <= 0 ? 0 : Math.max(0, Math.floor(attended / t - total + 1e-9));
  return { pct: round1(pct), needed, canSkip };
}

export type Assessment = { name: string; weight: number; score: number | null; max: number };

/** Final grade if you score `remainingPct` on everything not marked yet. Weights needn't add to 100. */
export function gradeScenario(items: Assessment[], remainingPct: number) {
  const totalWeight = items.reduce((s, a) => s + Math.max(0, a.weight), 0);
  if (!totalWeight)
    return { final: 0, sofar: null as number | null, gradedWeight: 0, remainingWeight: 0 };
  let earned = 0;
  let gradedWeight = 0;
  for (const a of items) {
    if (a.score === null || a.max <= 0) continue;
    earned += a.weight * Math.min(1, Math.max(0, a.score / a.max));
    gradedWeight += a.weight;
  }
  const remainingWeight = totalWeight - gradedWeight;
  return {
    final: round1(((earned + (remainingWeight * remainingPct) / 100) / totalWeight) * 100),
    sofar: gradedWeight ? round1((earned / gradedWeight) * 100) : null,
    gradedWeight,
    remainingWeight,
  };
}

/** What you'd need on the remaining work to finish on `targetPct`: null if nothing's left; above 100 means out of reach. */
export function neededOnRemaining(items: Assessment[], targetPct: number): number | null {
  const s = gradeScenario(items, 0);
  if (!s.remainingWeight) return null;
  const totalWeight = s.gradedWeight + s.remainingWeight;
  return round1(((targetPct - s.final) * totalWeight) / s.remainingWeight);
}

/** Red when it's close (two days, or the last third of its warning window), amber inside the window. */
export function deadlineUrgency(daysAway: number, warnDays: number): "urgent" | "soon" | "later" {
  if (daysAway <= Math.max(2, warnDays / 3)) return "urgent";
  return daysAway <= warnDays ? "soon" : "later";
}

const LOAD: Partial<Record<Deadline["type"], number>> = {
  exam: 3,
  submission: 2,
  presentation: 2,
  assignment: 2,
};

/** Week-by-week view of what's due, with a rough load score (exams count most). */
export function workloadWeeks(deadlines: Deadline[], from: string, weeks: number) {
  const start = weekStart(from);
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDays(start, i * 7);
    const items = deadlines
      .filter((d) => d.date >= week && d.date <= addDays(week, 6))
      .sort((a, b) => a.date.localeCompare(b.date));
    return { week, items, load: items.reduce((s, d) => s + (LOAD[d.type] ?? 1), 0) };
  });
}

/**
 * Deadlines likely to be missed, with the plain reason: close and nothing planned for it,
 * work scheduled after it's due, or its work keeps being postponed.
 */
export function deadlineRisks(deadlines: Deadline[], tasks: Task[], today: string) {
  return deadlines.flatMap((d) => {
    const left = daysUntil(d.date, today);
    if (left < 0 || left > 14) return [];
    const work = tasks.filter((t) => t.deadline_id === d.id && t.status !== "skipped");
    const open = work.filter((t) => t.status !== "done");
    let reason: string | null = null;
    if (!work.length && left <= Math.min(7, Math.max(2, d.warn_days)))
      reason =
        left === 0
          ? "due today and nothing planned for it"
          : `due in ${left} ${left === 1 ? "day" : "days"} and nothing planned for it`;
    else if (open.some((t) => t.date > d.date))
      reason = "some of its work is planned after it's due";
    else if (open.some((t) => t.postpone_count >= 3)) reason = "its work keeps getting moved";
    return reason ? [{ deadline: d, reason }] : [];
  });
}

/** Grade scales: the lowest percentage for each letter, and its grade points. */
export const GRADE_SCALES = {
  "4": {
    name: "4.0 GPA (US style)",
    bands: [
      ["A+", 97, 4],
      ["A", 93, 4],
      ["A-", 90, 3.7],
      ["B+", 87, 3.3],
      ["B", 83, 3],
      ["B-", 80, 2.7],
      ["C+", 77, 2.3],
      ["C", 73, 2],
      ["C-", 70, 1.7],
      ["D+", 67, 1.3],
      ["D", 63, 1],
      ["D-", 60, 0.7],
      ["F", 0, 0],
    ],
  },
  "10": {
    name: "10-point CGPA",
    bands: [
      ["O", 90, 10],
      ["A+", 80, 9],
      ["A", 70, 8],
      ["B+", 60, 7],
      ["B", 50, 6],
      ["C", 45, 5],
      ["P", 40, 4],
      ["F", 0, 0],
    ],
  },
} as const satisfies Record<
  string,
  { name: string; bands: readonly (readonly [string, number, number])[] }
>;
export type GradeScale = keyof typeof GRADE_SCALES;

/** The letter and grade points a percentage earns on a scale. */
export function letterFor(pct: number, scale: GradeScale) {
  const band = GRADE_SCALES[scale].bands.find(([, min]) => pct >= min)!;
  return { letter: band[0], points: band[2] };
}

/** A typed mark: a number is a percentage, a letter becomes the lowest percentage it stands for. */
export function readMark(text: string, scale: GradeScale): number | null {
  const t = text.trim().toUpperCase();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const band = GRADE_SCALES[scale].bands.find(([letter]) => letter === t);
  return band ? band[1] : null;
}

/**
 * Grade point average across courses, weighted by credits (1 each when not set).
 * Courses with nothing marked yet are left out.
 */
export function gradePointAverage(
  courses: { pct: number | null; credits: number | null }[],
  scale: GradeScale,
): { gpa: number; credits: number } | null {
  let points = 0;
  let credits = 0;
  for (const c of courses) {
    if (c.pct === null) continue;
    const w = c.credits && c.credits > 0 ? c.credits : 1;
    points += letterFor(c.pct, scale).points * w;
    credits += w;
  }
  return credits ? { gpa: Math.round((points / credits) * 100) / 100, credits } : null;
}

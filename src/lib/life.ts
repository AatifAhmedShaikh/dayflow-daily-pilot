import type { Json } from "@/integrations/supabase/types";
import { daysUntil, isoDate } from "@/lib/time";

export const AREAS = [
  ["career", "Career"],
  ["education", "Education"],
  ["health", "Health"],
  ["relationships", "Relationships"],
  ["finances", "Finances"],
  ["personal", "Personal growth"],
] as const;
export type Area = (typeof AREAS)[number][0];
export const areaName = (a: string) => AREAS.find(([k]) => k === a)?.[1] ?? "Personal growth";

/** A step towards a big goal, kept in life_goals.milestones. */
export type Milestone = {
  id: string;
  title: string;
  done: boolean;
  due: string | null;
  /** when it was ticked, to notice goals that have stopped moving */
  doneAt: string | null;
};

export function readMilestones(raw: Json | undefined): Milestone[] {
  return Array.isArray(raw)
    ? raw.flatMap((m) =>
        m && typeof m === "object" && !Array.isArray(m) && typeof m["title"] === "string"
          ? [
              {
                id: String(m["id"] ?? m["title"]),
                title: m["title"],
                done: m["done"] === true,
                due: typeof m["due"] === "string" ? m["due"] : null,
                doneAt: typeof m["doneAt"] === "string" ? m["doneAt"] : null,
              },
            ]
          : [],
      )
    : [];
}

/**
 * A goal still open that hasn't moved in three weeks: nothing ticked lately, and it's
 * been around at least that long.
 */
export function stalled(
  goal: { created_at: string; done_at: string | null; milestones: Json },
  today = isoDate(),
): boolean {
  if (goal.done_at) return false;
  const last = [
    goal.created_at.slice(0, 10),
    ...readMilestones(goal.milestones).flatMap((m) => (m.doneAt ? [m.doneAt.slice(0, 10)] : [])),
  ]
    .sort()
    .at(-1)!;
  return daysUntil(today, last) >= 21;
}

/* ---------------- birthdays and other dates ---------------- */

const pad = (n: number) => String(n).padStart(2, "0");
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The next time a yearly date comes round, on or after today. 29 February falls on the 28th in other years. */
export function nextOccurrence(month: number, day: number, today: string): string {
  const year = Number(today.slice(0, 4));
  const on = (y: number) =>
    `${y}-${pad(month)}-${pad(month === 2 && day === 29 && !isLeap(y) ? 28 : day)}`;
  return on(year) >= today ? on(year) : on(year + 1);
}

/** "Mum's birthday" turns into "Mum's 50th birthday" when the year is known. */
export function dateLabel(
  d: { title: string; kind: string; year: number | null },
  on: string,
): string {
  if (d.kind !== "birthday" && d.kind !== "anniversary") return d.title;
  if (!d.year) return d.title;
  const n = Number(on.slice(0, 4)) - d.year;
  if (n <= 0) return d.title;
  const th = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${d.title} (${n}${th})`;
}

/* ---------------- money ---------------- */

/** Bills that fall due in the next `days` days. A bill on the 31st is due on the last day of shorter months. */
export function billsDue(
  bills: { id: string; name: string; amount: number; day: number; active: boolean }[],
  today: string,
  days: number,
) {
  return Array.from({ length: days + 1 }, (_, i) => addDaysIso(today, i)).flatMap((date) => {
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    const last = new Date(y, m, 0).getDate();
    return bills
      .filter((b) => b.active && Math.min(b.day, last) === d)
      .map((b) => ({ bill: b, date }));
  });
}

const addDaysIso = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
};

/** A month of spending: the total, each category against its limit, and the budget left. */
export function monthSpending(
  expenses: { date: string; amount: number; category: string }[],
  month: string,
  money: { budget: number | null; limits: Record<string, number> },
) {
  const inMonth = expenses.filter((e) => e.date.slice(0, 7) === month.slice(0, 7));
  const total = inMonth.reduce((s, e) => s + Number(e.amount), 0);
  const by = new Map<string, number>();
  for (const e of inMonth) by.set(e.category, (by.get(e.category) ?? 0) + Number(e.amount));
  const categories = [...new Set([...by.keys(), ...Object.keys(money.limits)])]
    .map((name) => ({ name, spent: by.get(name) ?? 0, limit: money.limits[name] ?? null }))
    .sort((a, b) => b.spent - a.spent);
  return {
    total,
    categories,
    left: money.budget === null ? null : money.budget - total,
    over: categories.filter((c) => c.limit !== null && c.spent > c.limit).map((c) => c.name),
  };
}

/* ---------------- fitness ---------------- */

/**
 * A word about recovery when it's due: two hard days running, or a workout on five of the
 * last six days. Never a nag about missing workouts.
 */
export function recoveryNote(
  workouts: { date: string; effort: number | null }[],
  today: string,
): string | null {
  const day = (n: number) => addDaysIso(today, -n);
  const hard = (d: string) => workouts.some((w) => w.date === d && w.effort === 3);
  if (hard(day(1)) && (hard(day(2)) || hard(today)))
    return "Two hard days in a row. An easy day or a rest helps you come back stronger.";
  const active = new Set(
    workouts.filter((w) => w.date > day(6) && w.date <= today).map((w) => w.date),
  );
  if (active.size >= 5)
    return "You've trained on five of the last six days. A rest day is part of the plan.";
  return null;
}

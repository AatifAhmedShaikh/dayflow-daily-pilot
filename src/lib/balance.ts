import type { Category, FocusSession, Goal, Habit, Task } from "@/lib/api";
import { categoryGroup } from "@/lib/planner-rules";
import { taskSpan } from "@/lib/scheduler";
import { WEEKDAY_FULL, addDays, daysUntil, isoDate, weekStart, weekdayOf } from "@/lib/time";

export type BalanceStatus = "done" | "on-track" | "planned" | "behind";

export type BalanceRow = {
  category: Category;
  categoryKey: string;
  unit: string;
  target: number;
  /** completed so far this week */
  actual: number;
  /** still scheduled for the rest of the week */
  planned: number;
  pct: number;
  plannedPct: number;
  /** where you'd be by now at an even pace */
  expected: number;
  remaining: number;
  daysLeft: number;
  perDay: number;
  status: BalanceStatus;
  goalId?: string;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

function taskMinutes(t: Task): number {
  if (t.started_at) return t.elapsed_seconds / 60;
  const span = taskSpan(t);
  return span ? span.end - span.start : 60;
}

/**
 * Actual effort per intention for one week: completed tasks (hours or count),
 * focus sessions logged without a task, and exercise logs for fitness sessions.
 * Pace is measured against days already behind you, so Monday morning is never "behind".
 */
export function computeBalance(
  goals: Goal[],
  tasks: Task[],
  habits: Habit[],
  opts: {
    week?: string;
    today?: string;
    focus?: FocusSession[];
    /** any stretch of days instead of a week, such as a month or a term */
    range?: { from: string; to: string };
  } = {},
): BalanceRow[] {
  const today = opts.today ?? isoDate();
  const week = opts.range?.from ?? opts.week ?? weekStart(today);
  const end = opts.range?.to ?? addDays(week, 6);
  const length = daysUntil(end, week) + 1;
  const inWeek = (d: string) => d >= week && d <= end;
  const passed = Math.min(length, Math.max(0, daysUntil(today, week)));
  const daysLeft = length - passed;
  const weekTasks = tasks.filter((t) => inWeek(t.date));
  const focus = (opts.focus ?? []).filter(
    (f) => !f.task_id && inWeek(isoDate(new Date(f.started_at))),
  );

  return goals.map((g) => {
    const key = g.category_key ?? g.category;
    const mine = weekTasks.filter((t) => (t.category_key ?? t.category) === key);
    const done = mine.filter((t) => t.status === "done");
    const ahead = mine.filter(
      (t) => t.status !== "done" && t.status !== "skipped" && t.date >= today,
    );
    const myFocus = focus.filter((f) => f.category_key === key);
    let actual: number;
    let planned: number;
    if (g.target_unit === "sessions") {
      const logged =
        key === "fitness"
          ? habits
              .filter((h) => h.type === "exercise" && inWeek(h.date))
              .reduce((s, h) => s + Number(h.value), 0)
          : 0;
      actual = Math.max(done.length + myFocus.length, logged);
      planned = ahead.length;
    } else {
      const minutes =
        done.reduce((s, t) => s + taskMinutes(t), 0) +
        myFocus.reduce((s, f) => s + f.duration_seconds / 60, 0);
      actual = round1(minutes / 60);
      planned = round1(ahead.reduce((s, t) => s + taskMinutes(t), 0) / 60);
    }
    const target = Number(g.target_value);
    const expected = round1((target * passed) / length);
    const remaining = round1(Math.max(0, target - actual));
    const status: BalanceStatus =
      actual >= target
        ? "done"
        : actual >= expected * 0.8
          ? "on-track"
          : actual + planned >= target
            ? "planned"
            : "behind";
    const pct = target ? Math.min(100, Math.round((actual / target) * 100)) : 0;
    return {
      category: g.category,
      categoryKey: key,
      unit: g.target_unit,
      target,
      actual,
      planned,
      pct,
      plannedPct: target ? Math.min(100 - pct, Math.round((planned / target) * 100)) : 0,
      expected,
      remaining,
      daysLeft,
      perDay: daysLeft ? round1(remaining / daysLeft) : remaining,
      status,
      goalId: g.id,
    };
  });
}

const amount = (n: number, unit: string) =>
  unit === "sessions" ? `${n} session${n === 1 ? "" : "s"}` : `${n}h`;

/**
 * Gentle, specific notes about the week: what's being squeezed out, what's behind
 * and what has been neglected for several weeks running. At most three.
 */
export function balanceInsights(
  rows: BalanceRow[],
  opts: { name: (key: string) => string; history?: BalanceRow[][]; lightestDay?: string | null },
): string[] {
  const notes: string[] = [];
  const name = opts.name;

  const heavy = rows.filter((r) => categoryGroup(r.categoryKey) === "work" && r.pct >= 90);
  const squeezed = rows
    .filter(
      (r) =>
        ["people", "rest", "life", "body"].includes(categoryGroup(r.categoryKey)) &&
        r.pct < 40 &&
        r.status !== "planned",
    )
    .sort((a, b) => a.pct - b.pct)[0];
  if (heavy.length && squeezed) {
    const hours = round1(heavy.filter((h) => h.unit === "hours").reduce((s, r) => s + r.actual, 0));
    const day = opts.lightestDay
      ? `${WEEKDAY_FULL[weekdayOf(opts.lightestDay)]} evening`
      : "an evening this week";
    notes.push(
      `You've put ${hours ? `${hours} hours` : "a lot"} into ${heavy.map((h) => name(h.categoryKey).toLowerCase()).join(" and ")} but almost nothing into ${name(squeezed.categoryKey).toLowerCase()}. Want to keep ${day} free for it?`,
    );
  }

  const neglected = rows.filter(
    (r) =>
      r.status === "behind" &&
      (opts.history ?? []).length >= 2 &&
      (opts.history ?? []).every(
        (week) => (week.find((w) => w.categoryKey === r.categoryKey)?.pct ?? 100) < 40,
      ),
  );
  for (const r of neglected.slice(0, 1)) {
    notes.push(
      `${name(r.categoryKey)} has stayed under 40% for ${(opts.history ?? []).length + 1} weeks running. Maybe the target is too ambitious, or it needs a fixed slot in the week.`,
    );
  }

  for (const r of rows
    .filter((r) => r.status === "behind" && !neglected.includes(r) && r !== squeezed)
    .slice(0, 2)) {
    if (!r.daysLeft) continue;
    notes.push(
      `${name(r.categoryKey)}: ${amount(r.actual, r.unit)} of ${amount(r.target, r.unit)} with ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"} left. About ${amount(r.perDay, r.unit)} a day gets you there.`,
    );
  }

  if (!notes.length && rows.length && rows.every((r) => r.status !== "behind")) {
    notes.push("Everything you're tracking is on pace this week.");
  }
  return notes.slice(0, 3);
}

import type { FocusSession, Goal, Habit, Task } from "@/lib/api";
import { computeBalance, type BalanceRow } from "@/lib/balance";
import { categoryGroup } from "@/lib/planner-rules";
import { taskSpan } from "@/lib/scheduler";
import { WEEKDAY_FULL, addDays, fromMinutes, isoDate, toMinutes, weekdayOf } from "@/lib/time";

const round1 = (n: number) => Math.round(n * 10) / 10;
const doneMinutes = (t: Task) => {
  if (t.started_at) return t.elapsed_seconds / 60;
  const span = taskSpan(t);
  return span ? span.end - span.start : 0;
};

/** Minutes of finished work by hour of day and by weekday (tasks, plus focus sessions not tied to a task). */
export function workRhythm(tasks: Task[], focus: FocusSession[]) {
  const byHour = Array<number>(24).fill(0);
  const byWeekday = Array<number>(7).fill(0);
  const add = (startMinute: number, minutes: number, weekday: number) => {
    byWeekday[weekday]! += minutes;
    for (let m = startMinute; m < startMinute + minutes; m += 15) {
      byHour[Math.floor((m % 1440) / 60)]! += Math.min(15, startMinute + minutes - m);
    }
  };
  for (const t of tasks) {
    if (t.status !== "done" || !t.start_time) continue;
    add(toMinutes(t.start_time), doneMinutes(t), weekdayOf(t.date));
  }
  for (const f of focus) {
    if (f.task_id) continue;
    const d = new Date(f.started_at);
    add(d.getHours() * 60 + d.getMinutes(), f.duration_seconds / 60, d.getDay());
  }
  return { byHour, byWeekday, total: byWeekday.reduce((a, b) => a + b, 0) };
}

/** The two-hour stretch when most of your finished work happens. */
export function bestWindow(byHour: number[]): { start: string; end: string; share: number } | null {
  const total = byHour.reduce((a, b) => a + b, 0);
  if (total < 120) return null;
  let best = 0;
  for (let h = 1; h < 24; h++)
    if (byHour[h]! + byHour[(h + 1) % 24]! > byHour[best]! + byHour[(best + 1) % 24]!) best = h;
  return {
    start: fromMinutes(best * 60),
    end: fromMinutes(((best + 2) % 24) * 60),
    share: Math.round(((byHour[best]! + byHour[(best + 1) % 24]!) / total) * 100),
  };
}

/** Planned hours (everything you scheduled) against what actually got done, per category. */
export function plannedVsActual(tasks: Task[], focus: FocusSession[]) {
  const rows = new Map<string, { planned: number; actual: number }>();
  const row = (key: string) => rows.get(key) ?? rows.set(key, { planned: 0, actual: 0 }).get(key)!;
  for (const t of tasks) {
    if (t.status === "skipped") continue;
    const key = t.category_key ?? t.category;
    const span = taskSpan(t);
    if (span) row(key).planned += span.end - span.start;
    if (t.status === "done") row(key).actual += doneMinutes(t);
  }
  for (const f of focus)
    if (!f.task_id && f.category_key) row(f.category_key).actual += f.duration_seconds / 60;
  return [...rows.entries()]
    .map(([key, r]) => ({ key, planned: round1(r.planned / 60), actual: round1(r.actual / 60) }))
    .filter((r) => r.planned > 0 || r.actual > 0)
    .sort((a, b) => b.planned - a.planned);
}

export function completionRate(tasks: Task[], today = isoDate()) {
  const past = tasks.filter((t) => t.date < today || t.status === "done");
  const done = past.filter((t) => t.status === "done").length;
  return {
    planned: past.length,
    done,
    pct: past.length ? Math.round((done / past.length) * 100) : 0,
  };
}

export function postponedTasks(tasks: Task[]): Task[] {
  return tasks
    .filter((t) => t.postpone_count >= 2 && (t.status === "planned" || t.status === "paused"))
    .sort((a, b) => b.postpone_count - a.postpone_count);
}

/** Each of the last few weeks, measured against the intentions you have now. */
export function goalTrend(
  goals: Goal[],
  tasks: Task[],
  habits: Habit[],
  focus: FocusSession[],
  weeks: string[],
  today = isoDate(),
) {
  return weeks.map((week) => ({
    week,
    rows: computeBalance(
      goals.filter((g) => g.week_start <= addDays(week, 6)),
      tasks,
      habits,
      {
        week,
        today: addDays(week, 7) <= today ? addDays(week, 7) : today,
        focus,
      },
    ),
  }));
}

/** Advice drawn only from your own history. */
export function recommendations(a: {
  window: ReturnType<typeof bestWindow>;
  byWeekday: number[];
  pva: ReturnType<typeof plannedVsActual>;
  rate: ReturnType<typeof completionRate>;
  postponed: Task[];
  trend: { week: string; rows: BalanceRow[] }[];
  name: (key: string) => string;
}): string[] {
  const out: string[] = [];
  if (a.window)
    out.push(
      `You do your best work between ${a.window.start} and ${a.window.end} (${a.window.share}% of everything you finish). Keep that slot for the hardest thing on your list.`,
    );
  const under = a.pva.find((r) => r.planned >= 3 && r.actual < r.planned * 0.6);
  if (under)
    out.push(
      `You plan about ${under.planned}h of ${a.name(under.key).toLowerCase()} but finish ${under.actual}h. Plan less of it${a.window ? `, or book it for ${a.window.start}` : ""}.`,
    );
  const over = a.pva.find((r) => r.planned >= 2 && r.actual > r.planned * 1.3);
  if (over)
    out.push(
      `${a.name(over.key)} keeps taking longer than planned (${over.actual}h done against ${over.planned}h planned). Give it more room when you schedule it.`,
    );
  const stuck = a.postponed[0];
  if (stuck)
    out.push(
      `"${stuck.title}" has moved ${stuck.postpone_count} times. Break it into a 25-minute first step, or let it go.`,
    );
  if (a.rate.planned >= 10 && a.rate.pct < 60)
    out.push(
      `You finish ${a.rate.pct}% of what you plan. Planning one thing fewer each day would make the list honest.`,
    );
  const recent = a.trend.slice(-3);
  if (recent.length === 3) {
    for (const key of new Set(recent.flatMap((w) => w.rows.map((r) => r.categoryKey)))) {
      if (recent.every((w) => (w.rows.find((r) => r.categoryKey === key)?.pct ?? 100) < 50)) {
        out.push(
          `${a.name(key)} has been under half its target for three weeks. A smaller target you actually hit beats one you don't.`,
        );
        break;
      }
    }
  }
  const worked = a.byWeekday.filter((m) => m > 0).length;
  if (worked >= 4) {
    const light = a.byWeekday.indexOf(Math.min(...a.byWeekday.filter((m) => m > 0)));
    out.push(
      `${WEEKDAY_FULL[light]}s tend to be your lightest days, which makes them good for catching up.`,
    );
  }
  return out;
}

export type HeatmapActivity = "tasks" | "study" | "workouts" | "focus" | `category:${string}`;

/** Daily values for the chosen activity. */
export function activitySeries(
  kind: HeatmapActivity,
  tasks: Task[],
  habits: Habit[],
  focus: FocusSession[],
): Map<string, number> {
  const out = new Map<string, number>();
  const add = (date: string, v: number) => out.set(date, (out.get(date) ?? 0) + v);
  const done = tasks.filter((t) => t.status === "done");
  if (kind === "tasks") done.forEach((t) => add(t.date, 1));
  if (kind === "study")
    done
      .filter((t) => categoryGroup(t.category_key ?? t.category) === "work")
      .forEach((t) => add(t.date, Math.round(doneMinutes(t))));
  if (kind === "workouts") {
    done
      .filter((t) => categoryGroup(t.category_key ?? t.category) === "body")
      .forEach((t) => add(t.date, 1));
    habits.filter((h) => h.type === "exercise").forEach((h) => add(h.date, Number(h.value)));
  }
  if (kind === "focus")
    focus.forEach((f) => add(isoDate(new Date(f.started_at)), Math.round(f.duration_seconds / 60)));
  if (kind.startsWith("category:")) {
    const key = kind.slice(9);
    done
      .filter((t) => (t.category_key ?? t.category) === key)
      .forEach((t) => add(t.date, Math.round(doneMinutes(t))));
  }
  return out;
}

/** Cells for a calendar heatmap, Monday-first columns, levels 0 to 4 relative to your own busiest days. */
export function heatmapCells(values: Map<string, number>, from: string, to: string) {
  const nonzero = [...values.entries()]
    .filter(([d, v]) => d >= from && d <= to && v > 0)
    .map(([, v]) => v)
    .sort((a, b) => a - b);
  const q = (p: number) =>
    nonzero[Math.min(nonzero.length - 1, Math.floor(p * nonzero.length))] ?? 0;
  const cuts = [q(0.25), q(0.5), q(0.75)];
  const cells: { date: string; value: number; level: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const value = values.get(d) ?? 0;
    cells.push({
      date: d,
      value,
      level:
        value <= 0 ? 0 : value <= cuts[0]! ? 1 : value <= cuts[1]! ? 2 : value <= cuts[2]! ? 3 : 4,
    });
  }
  return cells;
}

/**
 * How long finished tasks really took against the time planned for them, by kind. Only
 * tasks timed with Start count, and a kind needs three of them before it says anything.
 */
export function realDurations(tasks: Task[]) {
  const by = new Map<string, { planned: number; actual: number; n: number }>();
  for (const t of tasks) {
    const span = taskSpan(t);
    if (t.status !== "done" || !span || !t.elapsed_seconds) continue;
    const planned = span.end - span.start;
    const actual = Math.round(t.elapsed_seconds / 60);
    if (planned < 5 || actual < 1) continue;
    const key = t.category_key ?? t.category;
    const r = by.get(key) ?? { planned: 0, actual: 0, n: 0 };
    by.set(key, { planned: r.planned + planned, actual: r.actual + actual, n: r.n + 1 });
  }
  return [...by]
    .filter(([, r]) => r.n >= 3)
    .map(([key, r]) => ({
      key,
      n: r.n,
      planned: Math.round(r.planned / r.n),
      actual: Math.round(r.actual / r.n),
      ratio: r.actual / r.planned,
    }))
    .sort((a, b) => Math.abs(b.ratio - 1) - Math.abs(a.ratio - 1));
}

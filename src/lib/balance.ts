import type { Category, Goal, Habit, Task } from "@/lib/api";
import { toMinutes } from "@/lib/time";

export type BalanceRow = {
  category: Category;
  categoryKey: string;
  unit: string;
  target: number;
  actual: number;
  pct: number;
  goalId?: string;
};

function taskMinutes(t: Task): number {
  if (t.started_at) return t.elapsed_seconds / 60;
  if (!t.start_time || !t.end_time) return 60;
  return Math.max(0, toMinutes(t.end_time) - toMinutes(t.start_time));
}

/** Actual effort per category for a week, from completed tasks (hours) or sessions (count). */
export function computeBalance(goals: Goal[], tasks: Task[], habits: Habit[]): BalanceRow[] {
  const done = tasks.filter((t) => t.status === "done");
  return goals.map((g) => {
    const unit = g.target_unit;
    let actual: number;
    if (unit === "sessions") {
      const fromTasks = done.filter((t) => (t.category_key ?? t.category) === (g.category_key ?? g.category)).length;
      const fromHabits =
        g.category === "fitness" ? habits.filter((h) => h.type === "exercise").reduce((sum,h)=>sum+Number(h.value),0) : 0;
      actual = Math.max(fromTasks, fromHabits);
    } else {
      actual =
        Math.round(
          (done.filter((t) => (t.category_key ?? t.category) === (g.category_key ?? g.category)).reduce((s, t) => s + taskMinutes(t), 0) / 60) * 10,
        ) / 10;
    }
    const target = Number(g.target_value);
    return {
      category: g.category,
      categoryKey: g.category_key ?? g.category,
      unit,
      target,
      actual,
      pct: target ? Math.min(100, Math.round((actual / target) * 100)) : 0,
      goalId: g.id,
    };
  });
}

export function neglectedNote(rows: BalanceRow[]): string | null {
  if (rows.length < 2) return null;
  const heavy = rows.filter((r) => r.pct >= 90 && ["study", "coding", "career"].includes(r.category));
  const light = rows
    .filter((r) => r.pct < 40 && ["fitness", "friends", "family", "rest", "hobbies"].includes(r.category))
    .sort((a, b) => a.pct - b.pct)[0];
  if (!heavy.length || !light) return null;
  const hours = heavy.reduce((s, r) => s + r.actual, 0);
  return `You've put ${hours} hours into ${heavy.map((h) => h.category).join(" and ")} this week and barely any into ${light.category}. Want to keep an evening for it?`;
}

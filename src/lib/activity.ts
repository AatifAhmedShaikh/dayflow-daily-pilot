import type { FocusSession, Mood, Row, Task } from "@/lib/api";

export type ActivityKind =
  | "task"
  | "focus"
  | "mood"
  | "workout"
  | "journal"
  | "achievement"
  | "expense"
  | "routine";
export type Activity = { at: string; kind: ActivityKind; text: string; detail?: string };

const MOOD = ["", "Very low", "Low", "Okay", "Good", "Great"];

/** Everything that happened, newest first: what got done, logged, written and earned. */
export function activityFeed(a: {
  tasks: Task[];
  focus: FocusSession[];
  moods: Mood[];
  workouts: Row<"workouts">[];
  journal: Row<"journal_entries">[];
  expenses: Row<"expenses">[];
  achievements: { title: string; at: string }[];
  routines: { title: string; date: string; at: string }[];
  currency: string;
}): Activity[] {
  const out: Activity[] = [
    ...a.tasks
      .filter((t) => t.status === "done")
      .map((t) => ({
        at: t.completed_at ?? `${t.date}T12:00:00`,
        kind: "task" as const,
        text: `Finished ${t.title}`,
      })),
    ...a.focus
      .filter((f) => f.duration_seconds >= 60)
      .map((f) => ({
        at: f.started_at,
        kind: "focus" as const,
        text: `Focused for ${Math.round(f.duration_seconds / 60)} min`,
        ...(f.label ? { detail: f.label } : {}),
      })),
    ...a.moods.map((m) => ({
      at: m.created_at,
      kind: "mood" as const,
      text: `Checked in: ${MOOD[m.score] ?? "mood"}`,
      ...(m.note ? { detail: m.note } : {}),
    })),
    ...a.workouts.map((w) => ({
      at: w.created_at,
      kind: "workout" as const,
      text: `${w.kind}, ${w.minutes} min`,
      ...(w.note ? { detail: w.note } : {}),
    })),
    ...a.journal
      .filter((j) => j.body.trim() || j.gratitude.trim() || j.photos.length)
      .map((j) => ({ at: j.updated_at, kind: "journal" as const, text: "Wrote in your journal" })),
    ...a.expenses.map((e) => ({
      at: e.created_at,
      kind: "expense" as const,
      text: `Spent ${a.currency}${Number(e.amount).toLocaleString()} on ${e.category}`,
      ...(e.note ? { detail: e.note } : {}),
    })),
    ...a.achievements.map((x) => ({
      at: x.at,
      kind: "achievement" as const,
      text: `Unlocked ${x.title}`,
    })),
    ...a.routines.map((r) => ({ at: r.at, kind: "routine" as const, text: `Finished ${r.title}` })),
  ];
  return out.sort((x, y) => y.at.localeCompare(x.at));
}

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

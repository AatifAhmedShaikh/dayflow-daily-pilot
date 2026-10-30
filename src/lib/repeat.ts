import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { readSteps } from "@/lib/steps";
import { addDays, weekdayOf } from "@/lib/time";

type Series = Database["public"]["Tables"]["task_series"]["Row"];
type TaskInsert = Omit<Database["public"]["Tables"]["tasks"]["Insert"], "user_id">;

/** How far ahead each repeating task's copies are made, so reminders can reach them. */
export const HORIZON = 13;

export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function repeatLabel(days: number[]): string {
  const set = [...new Set(days)].sort();
  if (set.length === 7) return "Every day";
  if (set.join() === "1,2,3,4,5") return "Every weekday";
  if (set.join() === "0,6") return "Every weekend";
  // Monday first, like everywhere else
  return `Every ${[...set]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((d) => DAY_SHORT[d])
    .join(", ")}`;
}

/**
 * The days a series still needs a copy for: from today (never the past), after the
 * last day already made, up to the horizon. A copy that was deleted or moved is never
 * made again, because those days are already behind materialized_until.
 */
export function seriesDates(
  s: Pick<Series, "weekdays" | "starts_on" | "materialized_until">,
  today: string,
  horizon = HORIZON,
): string[] {
  const after = s.materialized_until ?? addDays(s.starts_on, -1);
  let from = addDays(after, 1);
  if (from < s.starts_on) from = s.starts_on;
  if (from < today) from = today;
  const to = addDays(today, horizon);
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (s.weekdays.includes(weekdayOf(d))) out.push(d);
  return out;
}

/** Makes the missing copies for these series, and notes how far each one now reaches. */
export async function materialize(series: Series[], today: string): Promise<number> {
  const to = addDays(today, HORIZON);
  let made = 0;
  for (const s of series) {
    if (s.materialized_until && s.materialized_until >= to) continue;
    const rows = seriesDates(s, today).map((date) => ({
      user_id: s.user_id,
      series_id: s.id,
      title: s.title,
      date,
      start_time: s.start_time,
      end_time: s.end_time,
      category: s.category,
      category_key: s.category_key,
      priority: s.priority,
      remind_before: s.remind_before,
      steps: s.steps,
      source: "manual" as const,
      status: "planned" as const,
    }));
    if (rows.length) {
      const { error } = await supabase
        .from("tasks")
        .upsert(rows, { onConflict: "series_id,date", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      made += rows.length;
    }
    const { error } = await supabase
      .from("task_series")
      .update({ materialized_until: to })
      .eq("id", s.id);
    if (error) throw new Error(error.message);
  }
  return made;
}

/** Turns a new task into a repeating one and returns its copy on the chosen day, if any. */
export async function createSeries(
  userId: string,
  row: TaskInsert,
  weekdays: number[],
  today: string,
) {
  const { data: series, error } = await supabase
    .from("task_series")
    .insert({
      user_id: userId,
      title: row.title,
      weekdays,
      start_time: row.start_time ?? null,
      end_time: row.start_time ? (row.end_time ?? null) : null,
      category: row.category ?? "personal",
      category_key: row.category_key ?? null,
      priority: row.priority ?? 2,
      remind_before: row.remind_before ?? null,
      steps: readSteps(row.steps).map((s) => ({ ...s, done: false })),
      starts_on: row.date < today ? today : row.date,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  await materialize([series], today);
  const { data: first } = await supabase
    .from("tasks")
    .select("*")
    .eq("series_id", series.id)
    .order("date")
    .limit(1)
    .maybeSingle();
  return first;
}

/** Stops a task repeating: unfinished copies from `from` on go, finished ones stay. */
export async function stopSeries(seriesId: string, from: string) {
  const del = await supabase
    .from("tasks")
    .delete()
    .eq("series_id", seriesId)
    .gte("date", from)
    .eq("status", "planned");
  if (del.error) throw new Error(del.error.message);
  const { error } = await supabase.from("task_series").delete().eq("id", seriesId);
  if (error) throw new Error(error.message);
}

let ranFor = "";
/** Tops up every repeating task's copies; cheap to call, and runs at most once a day per tab. */
export async function topUpSeries(today: string): Promise<number> {
  if (ranFor === today) return 0;
  ranFor = today;
  const { data, error } = await supabase
    .from("task_series")
    .select("*")
    .or(`materialized_until.is.null,materialized_until.lt.${addDays(today, HORIZON)}`);
  if (error) {
    ranFor = "";
    throw new Error(error.message);
  }
  return data.length ? materialize(data, today) : 0;
}

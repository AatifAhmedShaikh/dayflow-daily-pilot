/**
 * Moves a device-only plan into the account signed in on this device. Rows keep their ids, so
 * tasks still point at their deadlines and repeats, routines at their runs and focus sessions
 * at their tasks. What the account already has wins: a set-up account keeps its profile and
 * settings, and a day it already logged keeps its log. Each step can run again safely, so a
 * move cut short (no signal, the write limit) carries on next time DayFlow opens.
 */
import { supabase } from "@/integrations/supabase/client";
import { devicePlan, eraseDeviceData, movePending, stopMove } from "@/lib/device-only";
import { friendlyError, isNetworkError } from "@/lib/errors";

type Row = Record<string, unknown>;

/** In order, so everything a row points to is already there. */
export const MOVED = [
  "custom_categories",
  "courses",
  "exams_deadlines",
  "task_series",
  "checklists",
  "timetable_blocks",
  "tasks",
  "focus_sessions",
  "checklist_runs",
  "goals",
  "habit_logs",
  "mood_entries",
  "journal_entries",
  "meals",
  "reviews",
  "expenses",
  "bills",
  "food_logs",
  "workouts",
  "special_dates",
  "someday_items",
  "life_goals",
  "trash",
] as const;

/** Not moved: the profile and settings are handled on their own, and the rest is the server's
 * own work (suggestions, achievements, usage, reminders) or never exists on a device. */
export const NOT_MOVED = [
  "profiles",
  "user_preferences",
  "ai_suggestions",
  "achievements",
  "ai_usage",
  "ask_usage",
  "notifications",
  "push_subscriptions",
  "shared_days",
  "shared_timetables",
  "calendar_feeds",
] as const;

/** The account's own row wins on these, as the database allows only one. */
const KEYS: Record<string, string> = {
  custom_categories: "user_id,name",
  courses: "user_id,name",
  goals: "user_id,category_key,week_start",
  habit_logs: "user_id,date,type",
  mood_entries: "user_id,date",
  journal_entries: "user_id,date",
  meals: "user_id,date,slot",
  reviews: "user_id,period,starts",
  checklist_runs: "checklist_id,date",
};

export type MoveResult = { moved: number; skipped: number; error: string | null };

// a stop worth waiting out: no signal, the write limit, or a sign-in that ran out
const retryable = (e: { code?: string; message: string }) =>
  isNetworkError(e) || e.code === "P0429" || /jwt|pgrst30/i.test(`${e.code} ${e.message}`);

let running: Promise<MoveResult> | null = null;

/** A move is under way, or waiting for this sign-in to start it. */
export const isMoving = () => running !== null || movePending();

/** Starts the move into this account, if one is waiting; the same move if it's under way. */
export function moveDevicePlan(uid: string): Promise<MoveResult> | null {
  if (!running && !movePending()) return null;
  return (running ??= move(uid).finally(() => {
    running = null;
  }));
}

async function move(uid: string): Promise<MoveResult> {
  const plan = devicePlan();
  if (!plan) return { moved: 0, skipped: 0, error: null };
  const t = plan.tables;
  let moved = 0;
  let skipped = 0;
  const stop = (e: { code?: string; message: string }) => ({
    moved,
    skipped,
    error: friendlyError(e),
  });

  // custom categories first, matched by name: the account's own id wins
  const cats: Row[] = (t["custom_categories"] ?? []).map((c) => ({ ...c, user_id: uid }));
  if (cats.length) {
    const put = await supabase
      .from("custom_categories")
      .upsert(cats as never, { onConflict: "user_id,name", ignoreDuplicates: true });
    if (put.error) return stop(put.error);
    const mine = await supabase.from("custom_categories").select("id,name").eq("user_id", uid);
    if (mine.error) return stop(mine.error);
    const byName = new Map((mine.data ?? []).map((c) => [c.name, c.id]));
    const swap = new Map(
      cats.flatMap((c) => {
        const to = byName.get(c["name"] as string);
        return to && to !== c["id"] ? [[`custom:${c["id"] as string}`, `custom:${to}`]] : [];
      }),
    );
    if (swap.size)
      for (const rows of Object.values(t))
        for (const r of rows) {
          if (typeof r["category_key"] === "string" && swap.has(r["category_key"]))
            r["category_key"] = swap.get(r["category_key"]);
          if (Array.isArray(r["priorities"]))
            r["priorities"] = r["priorities"].map((p) => swap.get(p as string) ?? p);
        }
    moved += cats.length;
  }

  // the profile and settings, only into an account that hasn't been set up yet
  const profile = await supabase.from("profiles").select("onboarded").eq("id", uid).maybeSingle();
  if (profile.error) return stop(profile.error);
  if (!profile.data?.onboarded) {
    const { id: _id, created_at: _c, updated_at: _u, ...mineP } = t["profiles"]?.[0] ?? {};
    if (Object.keys(mineP).length) {
      const r = await supabase
        .from("profiles")
        .update(mineP as never)
        .eq("id", uid);
      if (r.error) return stop(r.error);
    }
    const {
      id: _pid,
      user_id: _uid,
      created_at: _pc,
      updated_at: _pu,
      ...mineS
    } = t["user_preferences"]?.[0] ?? {};
    if (Object.keys(mineS).length) {
      const r = await supabase
        .from("user_preferences")
        .update(mineS as never)
        .eq("user_id", uid);
      if (r.error) return stop(r.error);
    }
  }

  // only one task can be running; the account's own wins
  const live = await supabase
    .from("tasks")
    .select("id")
    .eq("user_id", uid)
    .not("started_at", "is", null)
    .is("completed_at", null)
    .limit(1);
  if (live.error) return stop(live.error);
  const busy = (live.data ?? []).length > 0;

  for (const table of MOVED) {
    if (table === "custom_categories") continue;
    const rows = (t[table] ?? []).map((r) => {
      const row: Row = { ...r, user_id: uid };
      if (table === "tasks") {
        // what a task waits on is set once every task is there
        row["depends_on"] = null;
        if (busy && row["started_at"] != null && row["completed_at"] == null)
          Object.assign(row, { started_at: null, resumed_at: null });
      }
      return row;
    });
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200);
      const put = (list: Row[]) =>
        supabase
          .from(table)
          .upsert(list as never, { onConflict: KEYS[table] ?? "id", ignoreDuplicates: true });
      const res = await put(batch);
      if (res.error) {
        if (retryable(res.error)) return stop(res.error);
        // one odd row shouldn't hold up the rest: send them one at a time and skip it
        for (const one of batch) {
          const r = await put([one]);
          if (!r.error) moved++;
          else if (retryable(r.error)) return stop(r.error);
          else skipped++;
        }
      } else moved += batch.length;
    }
  }

  for (const task of t["tasks"] ?? []) {
    if (!task["depends_on"]) continue;
    const r = await supabase
      .from("tasks")
      .update({ depends_on: task["depends_on"] as string })
      .eq("id", task["id"] as string)
      .eq("user_id", uid);
    if (r.error && retryable(r.error)) return stop(r.error);
  }

  // a few rows the account wouldn't take stay on this device rather than being lost
  if (skipped) {
    stopMove();
    return {
      moved,
      skipped,
      error: `${skipped} ${skipped === 1 ? "thing" : "things"} couldn't be moved, so the plan is still on this device too.`,
    };
  }
  // everything is in the account now, so the device copy goes
  eraseDeviceData();
  return { moved, skipped, error: null };
}

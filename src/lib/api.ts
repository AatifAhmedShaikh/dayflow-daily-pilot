import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type Query,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Constants, type Database, type Json } from "@/integrations/supabase/types";
import { effectiveGoals } from "@/lib/planner-rules";
import { createSeries } from "@/lib/repeat";
import { toast } from "sonner";
import { addDays, isoDate, parseISODate, weekStart } from "@/lib/time";
import { readUi } from "@/lib/modes";
import { wellnessPrefs } from "@/lib/wellness";
import { yearEvents } from "@/lib/year-calendar";
import type { CalendarEvent } from "@/lib/calendar";
import { readCalendar } from "@/lib/calendar.functions";
import { unlockAchievements } from "@/lib/achievements.functions";
import { detectCountry, holidayCalendarUrl, toHolidays } from "@/lib/holidays";

type Tables = Database["public"]["Tables"];
export type Row<T extends keyof Tables> = Tables[T]["Row"];
export type Insert<T extends keyof Tables> = Tables[T]["Insert"];
export type Update<T extends keyof Tables> = Tables[T]["Update"];

export type Profile = Row<"profiles">;
export type Prefs = Row<"user_preferences">;
export type Block = Row<"timetable_blocks">;
export type Task = Row<"tasks">;
export type Goal = Row<"goals">;
export type Suggestion = Row<"ai_suggestions">;
export type Mood = Row<"mood_entries">;
export type Habit = Row<"habit_logs">;
export type Deadline = Row<"exams_deadlines">;
export type FocusSession = Row<"focus_sessions">;
export type Category = Database["public"]["Enums"]["activity_category"];
export type BlockType = Database["public"]["Enums"]["block_type"];
export const DEADLINE_TYPES = Constants.public.Enums.deadline_type;
export { typeLabel } from "@/lib/planner-rules";

export const CATEGORIES: Category[] = [
  "study",
  "coding",
  "career",
  "fitness",
  "family",
  "friends",
  "hobbies",
  "rest",
  "personal",
  "meal",
  "commute",
  "other",
];

export async function currentUserId(): Promise<string> {
  // the saved session answers without a round trip, so changes made offline can be queued;
  // every write is still checked against the signed-in account by the database
  const session = (await supabase.auth.getSession()).data.session;
  if (session?.user.id) return session.user.id;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Not signed in");
  return data.user.id;
}

export { friendlyError, isAuthError, isNetworkError } from "@/lib/errors";
import { localTask, zoneForNewTimes, type ZoneView } from "@/lib/zone";
import { dbError } from "@/lib/errors";

function unwrap<R extends { data: unknown; error: { message: string; code?: string } | null }>(
  res: R,
): NonNullable<R["data"]> {
  if (res.error) throw dbError(res.error);
  return res.data as NonNullable<R["data"]>;
}

/* ---------------- profile & preferences ---------------- */

// things that change rarely — profile, settings, the fixed week, special dates, bills.
// A save here refreshes them straight away, so they're only read again after six hours,
// or sooner when another device changed them and that matters (the stopwatch does this).
const SLOW_CHANGING = 6 * 3600_000;

export function useProfile() {
  return useQuery({
    queryKey: ["profile"],
    staleTime: SLOW_CHANGING,
    queryFn: async () => {
      const uid = await currentUserId();
      const res = await supabase.from("profiles").select("*").eq("id", uid).maybeSingle();
      if (res.error) throw dbError(res.error);
      if (res.data) return res.data;
      // trigger normally creates this row; self-heal for legacy accounts
      return unwrap(await supabase.from("profiles").insert({ id: uid }).select().single());
    },
  });
}

/** Academics, marks and grades are for students; people who set up as anything else go without. */
export const useIsStudent = () => useProfile().data?.role !== "professional";

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Update<"profiles">) => {
      const uid = await currentUserId();
      return unwrap(await supabase.from("profiles").update(patch).eq("id", uid).select().single());
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }),
  });
}

const prefsQuery = {
  queryKey: ["prefs"],
  staleTime: SLOW_CHANGING,
  queryFn: async (): Promise<Prefs> => {
    const uid = await currentUserId();
    const res = await supabase
      .from("user_preferences")
      .select("*")
      .eq("user_id", uid)
      .maybeSingle();
    if (res.error) throw dbError(res.error);
    if (res.data) return res.data;
    return unwrap(
      await supabase.from("user_preferences").insert({ user_id: uid }).select().single(),
    );
  },
};

export function usePrefs() {
  return useQuery(prefsQuery);
}

export function useUpdatePrefs() {
  const qc = useQueryClient();
  return useMutation({
    // one at a time, so quick changes (mode, then theme) land in order and none is lost
    mutationKey: ["prefs"],
    scope: { id: "prefs" },
    mutationFn: async (patch: Update<"user_preferences">) => {
      const uid = await currentUserId();
      return unwrap(
        await supabase.from("user_preferences").update(patch).eq("user_id", uid).select().single(),
      );
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ["prefs"] }) <= 1)
        qc.invalidateQueries({ queryKey: ["prefs"] });
    },
  });
}

/* ---------------- timetable ---------------- */

export function useBlocks() {
  return useQuery({
    queryKey: ["blocks"],
    staleTime: SLOW_CHANGING,
    queryFn: async () =>
      unwrap(
        await supabase.from("timetable_blocks").select("*").order("weekday").order("start_time"),
      ),
  });
}

export function useBlockMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["blocks"] });
  return {
    create: useMutation({
      mutationFn: async (rows: Omit<Insert<"timetable_blocks">, "user_id">[]) => {
        const uid = await currentUserId();
        return unwrap(
          await supabase
            .from("timetable_blocks")
            .insert(rows.map((r) => ({ ...r, user_id: uid })))
            .select(),
        );
      },
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: async ({ id, ...patch }: Update<"timetable_blocks"> & { id: string }) =>
        unwrap(
          await supabase.from("timetable_blocks").update(patch).eq("id", id).select().single(),
        ),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const { error } = await supabase.from("timetable_blocks").delete().eq("id", id);
        if (error) throw dbError(error);
      },
      onSuccess: done,
    }),
    /** swaps the whole fixed week for this list (setup, and redoing it) */
    replace: useMutation({
      mutationFn: async (rows: Omit<Insert<"timetable_blocks">, "user_id">[]) => {
        const uid = await currentUserId();
        const { error } = await supabase.from("timetable_blocks").delete().eq("user_id", uid);
        if (error) throw dbError(error);
        if (!rows.length) return [];
        return unwrap(
          await supabase
            .from("timetable_blocks")
            .insert(rows.map((r) => ({ ...r, user_id: uid })))
            .select(),
        );
      },
      onSuccess: done,
    }),
  };
}

/* ---------------- tasks ---------------- */

export function useTasks(
  fromDate: string,
  toDate: string = fromDate,
  opts: { refetchInterval?: number } = {},
) {
  // on a trip, every task is shown in the time zone being viewed, like the fixed week
  const { ui } = useUi();
  const { homeZone, zoneView } = ui;
  const select = useCallback(
    (rows: Task[]) => rows.map((t) => localTask(t, { homeZone, zoneView })),
    [homeZone, zoneView],
  );
  return useQuery({
    ...opts,
    select,
    queryKey: ["tasks", fromDate, toDate],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("tasks")
          .select("*")
          .gte("date", fromDate)
          .lte("date", toDate)
          .order("date")
          .order("start_time", { nullsFirst: false }),
      ),
  });
}

type TaskCreate = Omit<Insert<"tasks">, "user_id"> & {
  repeat?: number[] | undefined;
  /** every n weeks, or the nth weekday of the month */
  rule?: { everyWeeks?: number; nth?: number | null } | undefined;
};
type TaskUpdate = Update<"tasks"> & { id: string; repeat?: number[] | undefined };

// fixed names for the changes that are kept on the device and sent later when offline
export const TASK_CREATE = ["tasks", "create"] as const;
export const TASK_UPDATE = ["tasks", "update"] as const;

export async function createTask({ repeat, rule, ...row }: TaskCreate) {
  const uid = await currentUserId();
  if (repeat?.length) {
    const first = await createSeries(uid, row, repeat, isoDate(), rule);
    if (!first) throw new Error("None of those days are coming up in the next two months.");
    return first;
  }
  return unwrap(
    await supabase
      .from("tasks")
      .insert({ ...row, user_id: uid })
      .select()
      .single(),
  );
}

export async function updateTask({ id, repeat: _repeat, ...patch }: TaskUpdate) {
  // a copy of a repeating task moved to another day becomes a one-off there
  const row = patch.date ? { ...patch, series_id: null } : patch;
  return unwrap(await supabase.from("tasks").update(row).eq("id", id).select().single());
}

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** A new task in every loaded day list it belongs to, before the server has it. */
function addTaskToCaches(qc: ReturnType<typeof useQueryClient>, row: TaskCreate) {
  const now = new Date().toISOString();
  const task = {
    category: "personal",
    category_key: null,
    completed_at: null,
    created_at: now,
    deadline_id: null,
    depends_on: null,
    description: null,
    elapsed_seconds: 0,
    end_time: null,
    estimate_minutes: null,
    postpone_count: 0,
    priority: 2,
    remind_before: null,
    resumed_at: null,
    series_id: null,
    source: "manual",
    start_time: null,
    started_at: null,
    status: "planned",
    steps: [],
    tags: [],
    updated_at: now,
    user_id: "",
    ...row,
  } as Task;
  for (const [key, data] of qc.getQueriesData<Task[]>({ queryKey: ["tasks"] })) {
    const [, from, to = from] = key;
    if (!Array.isArray(data) || !isDay(from) || !isDay(to)) continue;
    if (task.date >= from && task.date <= to && !data.some((t) => t.id === task.id))
      qc.setQueryData(key, [...data, task]);
  }
}

/** A change to a task in every loaded list, before the server has it. */
function patchTaskCaches(
  qc: ReturnType<typeof useQueryClient>,
  id: string,
  patch: Update<"tasks">,
) {
  qc.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (old) =>
    Array.isArray(old) ? old.map((t) => (t.id === id ? ({ ...t, ...patch } as Task) : t)) : old,
  );
}

/** New tasks get their id on the device, so the one shown now is the one saved later. */
function withId<
  M extends {
    mutate: (v: TaskCreate, o?: never) => void;
    mutateAsync: (v: TaskCreate, o?: never) => Promise<unknown>;
  },
>(m: M, ui: ZoneView): M {
  const give = (v: TaskCreate) =>
    withZone(v.repeat?.length || v.id ? v : { ...v, id: crypto.randomUUID() }, ui);
  return {
    ...m,
    mutate: ((v: TaskCreate, o?: never) => m.mutate(give(v), o)) as M["mutate"],
    mutateAsync: ((v: TaskCreate, o?: never) => m.mutateAsync(give(v), o)) as M["mutateAsync"],
  };
}

/** Changes to a task's time carry the zone they were typed in, before the instant update. */
function zonedUpdate<
  M extends {
    mutate: (v: TaskUpdate, o?: never) => void;
    mutateAsync: (v: TaskUpdate, o?: never) => Promise<unknown>;
  },
>(m: M, ui: ZoneView): M {
  return {
    ...m,
    mutate: ((v: TaskUpdate, o?: never) => m.mutate(withZone(v, ui), o)) as M["mutate"],
    mutateAsync: ((v: TaskUpdate, o?: never) =>
      m.mutateAsync(withZone(v, ui), o)) as M["mutateAsync"],
  };
}

/** A time typed now belongs to the zone it was typed in (home unless away). */
function withZone<V extends { start_time?: string | null; end_time?: string | null }>(
  v: V,
  ui: ZoneView,
): V {
  return "start_time" in v || "end_time" in v ? { ...v, zone: zoneForNewTimes(ui) } : v;
}

/**
 * The task lists a save to one task can have changed: lists that show it, lists whose days
 * cover its new date, and lists not kept by day (overdue, postponed, plans). The rest of the
 * week and month didn't change, so they aren't read again.
 */
export function touchesTask(id: string | undefined, dates: (string | null | undefined)[]) {
  return (q: Pick<Query, "queryKey" | "state">) => {
    const [, from, to = from] = q.queryKey;
    if (!isDay(from) || !isDay(to)) return true;
    if (dates.some((d) => isDay(d) && d >= from && d <= to)) return true;
    const data = q.state.data;
    return !!id && Array.isArray(data) && data.some((t: { id?: unknown }) => t.id === id);
  };
}

export function useTaskMutations() {
  const qc = useQueryClient();
  const { ui } = useUi();
  const done = (only?: ReturnType<typeof touchesTask>) => {
    qc.invalidateQueries({ queryKey: ["tasks"], ...(only ? { predicate: only } : {}) });
    qc.invalidateQueries({ queryKey: ["balance"] });
    qc.invalidateQueries({ queryKey: ["running-task"] });
  };
  return {
    create: withId(
      useMutation({
        mutationKey: TASK_CREATE,
        mutationFn: createTask,
        // a one-off task shows at once, even with no signal; a repeating one waits for its copies
        // the lists it changes are read again by the default for TASK_CREATE (router.tsx)
        onMutate: (row) => {
          if (!row.repeat?.length) addTaskToCaches(qc, row);
        },
      }),
      ui,
    ),
    createMany: useMutation({
      mutationFn: async (rows: Omit<Insert<"tasks">, "user_id">[]) => {
        const uid = await currentUserId();
        return unwrap(
          await supabase
            .from("tasks")
            .insert(rows.map((r) => ({ ...withZone(r, ui), user_id: uid })))
            .select(),
        );
      },
      onSuccess: () => done(),
    }),
    update: zonedUpdate(
      useMutation({
        mutationKey: TASK_UPDATE,
        mutationFn: updateTask,
        // the lists it changes are read again by the default for TASK_UPDATE (router.tsx)
        onMutate: ({ id, repeat: _repeat, ...patch }) => patchTaskCaches(qc, id, patch),
      }),
      ui,
    ),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const { error } = await supabase.from("tasks").delete().eq("id", id);
        if (error) throw dbError(error);
      },
      onSuccess: (_d, id) => done(touchesTask(id, [])),
    }),
    /** A delete someone chose: a copy stays in Recently deleted for 30 days. */
    trash: useMutation({
      mutationFn: async (id: string) => {
        const uid = await currentUserId();
        const row = await supabase.from("tasks").select("*").eq("id", id).maybeSingle();
        if (row.error) throw dbError(row.error);
        if (row.data) {
          const kept = await supabase
            .from("trash")
            .insert({ user_id: uid, kind: "task", data: row.data });
          if (kept.error) throw dbError(kept.error);
        }
        const { error } = await supabase.from("tasks").delete().eq("id", id);
        if (error) throw dbError(error);
      },
      onSuccess: (_d, id) => {
        done(touchesTask(id, []));
        void qc.invalidateQueries({ queryKey: ["trash"] });
      },
    }),
  };
}

/* ---------------- recently deleted ---------------- */

const KEEP_DAYS = 30;

/** Tasks deleted in the last 30 days; anything older is cleared out on the way. */
export function useTrash() {
  return useQuery({
    queryKey: ["trash"],
    queryFn: async () => {
      const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
      await supabase.from("trash").delete().lt("deleted_at", cutoff);
      return unwrap(
        await supabase.from("trash").select("*").order("deleted_at", { ascending: false }),
      );
    },
  });
}

export function useTrashMutations() {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["trash"] });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
  };
  return {
    restore: useMutation({
      mutationFn: async (item: Row<"trash">) => {
        const row = item.data as Insert<"tasks">;
        let back = await supabase.from("tasks").insert(row);
        // a repeating task may have made a fresh copy for that day since; keep this one apart
        if (back.error?.code === "23505")
          back = await supabase.from("tasks").insert({ ...row, series_id: null });
        if (back.error) throw dbError(back.error);
        const gone = await supabase.from("trash").delete().eq("id", item.id);
        if (gone.error) throw dbError(gone.error);
      },
      onSuccess: done,
      onError: (e: Error) => toast.error(e.message),
    }),
    forget: useMutation({
      mutationFn: async (id: string | "all") => {
        const q = supabase.from("trash").delete();
        const { error } = id === "all" ? await q.not("id", "is", null) : await q.eq("id", id);
        if (error) throw dbError(error);
      },
      onSuccess: done,
      onError: (e: Error) => toast.error(e.message),
    }),
  };
}

/* ---------------- suggestions ---------------- */

export function useSuggestions(date: string) {
  return useQuery({
    queryKey: ["suggestions", date],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("ai_suggestions")
          .select("*")
          .eq("date", date)
          .order("start_time", { nullsFirst: false }),
      ),
  });
}

export function useSuggestionMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["suggestions"] });
  return {
    save: useMutation({
      mutationFn: async (rows: Omit<Insert<"ai_suggestions">, "user_id">[]) => {
        if (!rows.length) return [];
        const uid = await currentUserId();
        return unwrap(
          await supabase
            .from("ai_suggestions")
            .upsert(
              rows.map((r) => ({ ...r, user_id: uid })),
              { onConflict: "user_id,date,rule_key", ignoreDuplicates: true },
            )
            .select(),
        );
      },
      onSuccess: done,
    }),
    setStatus: useMutation({
      mutationFn: async ({
        id,
        status,
      }: {
        id: string;
        status: Database["public"]["Enums"]["suggestion_status"];
      }) =>
        unwrap(
          await supabase.from("ai_suggestions").update({ status }).eq("id", id).select().single(),
        ),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: async ({ id, ...patch }: Update<"ai_suggestions"> & { id: string }) =>
        unwrap(await supabase.from("ai_suggestions").update(patch).eq("id", id).select().single()),
      onSuccess: done,
    }),
  };
}

/* ---------------- goals / balance ---------------- */

export function useGoals(week: string = weekStart(isoDate())) {
  return useQuery({
    queryKey: ["goals", week],
    queryFn: async () =>
      effectiveGoals(
        unwrap(await supabase.from("goals").select("*").lte("week_start", week)),
        week,
      ),
  });
}
export function useGoalMutations(week: string) {
  const qc = useQueryClient();
  const upsert = useMutation({
    mutationKey: ["goal-upsert"],
    scope: { id: "goals" },
    mutationFn: async (row: {
      category: Category;
      category_key?: string;
      target_value: number;
      target_unit: string;
      archived?: boolean;
    }) => {
      const uid = await currentUserId();
      return unwrap(
        await supabase
          .from("goals")
          .upsert(
            {
              ...row,
              category_key: row.category_key ?? row.category,
              archived: row.archived ?? false,
              user_id: uid,
              week_start: week,
            },
            { onConflict: "user_id,category_key,week_start" },
          )
          .select()
          .single(),
      );
    },
    onMutate: async (row) => {
      await qc.cancelQueries({ queryKey: ["goals"] });
      const previous = qc.getQueriesData<Goal[]>({ queryKey: ["goals"] });
      for (const [key, rows] of previous) {
        if (String(key[1]) < week) continue;
        const categoryKey = row.category_key ?? row.category;
        const current = rows?.find((g) => (g.category_key ?? g.category) === categoryKey);
        if (current && current.week_start > week) continue;
        const next: Goal = {
          ...current,
          ...row,
          id: current?.id ?? "optimistic",
          user_id: current?.user_id ?? "",
          created_at: current?.created_at ?? "",
          category_key: categoryKey,
          archived: false,
          week_start: week,
        };
        // edited in place, so the list keeps its order
        const list = rows ?? [];
        qc.setQueryData(
          key,
          row.archived
            ? list.filter((g) => g !== current)
            : current
              ? list.map((g) => (g === current ? next : g))
              : [...list, next],
        );
      }
      return { previous };
    },
    onError: (error, _row, ctx) => {
      ctx?.previous.forEach(([key, data]) => qc.setQueryData(key, data));
      toast.error(error.message);
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ["goal-upsert"] }) <= 1)
        qc.invalidateQueries({ queryKey: ["goals"] });
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const rows = qc.getQueryData<Goal[]>(["goals", week]) ?? [];
      const goal = rows.find((g) => g.id === id);
      if (!goal) return;
      return upsert.mutateAsync({
        category: goal.category,
        category_key: goal.category_key ?? goal.category,
        target_value: goal.target_value,
        target_unit: goal.target_unit,
        archived: true,
      });
    },
  });
  return { upsert, remove };
}

/* ---------------- mood & habits ---------------- */

export function useMoods(fromDate: string, toDate: string) {
  return useQuery({
    queryKey: ["moods", fromDate, toDate],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("mood_entries")
          .select("*")
          .gte("date", fromDate)
          .lte("date", toDate)
          .order("date"),
      ),
  });
}

export const MOOD_SAVE = ["moods", "save"] as const;
export type MoodSave = {
  date: string;
  score: number;
  note?: string | null;
  /** 1 low, 3 medium, 5 high; left as it was when not given */
  energy?: number;
};
export async function saveMood({ date, score, note, energy }: MoodSave) {
  const uid = await currentUserId();
  return unwrap(
    await supabase
      .from("mood_entries")
      .upsert(
        { user_id: uid, date, score, note: note ?? null, ...(energy ? { energy } : {}) },
        { onConflict: "user_id,date" },
      )
      .select()
      .single(),
  );
}

export function useLogMood() {
  const qc = useQueryClient();
  return useMutation({
    // kept and sent later when there's no signal, like tasks
    mutationKey: MOOD_SAVE,
    mutationFn: saveMood,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["moods"] }),
  });
}

export function useHabits(fromDate: string, toDate: string) {
  return useQuery({
    queryKey: ["habits", fromDate, toDate],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("habit_logs")
          .select("*")
          .gte("date", fromDate)
          .lte("date", toDate)
          .order("date"),
      ),
  });
}

export const HABIT_SAVE = ["log-habit"] as const;
export type HabitSave = {
  date: string;
  /** water, exercise, sleep, or target:<id> for one you added */
  type: string;
  value: number;
};
export async function saveHabit({ date, type, value }: HabitSave) {
  const uid = await currentUserId();
  return unwrap(
    await supabase
      .from("habit_logs")
      .upsert({ user_id: uid, date, type, value }, { onConflict: "user_id,date,type" })
      .select()
      .single(),
  );
}

export function useLogHabit() {
  const qc = useQueryClient();
  return useMutation({
    // taps run one after another so a fast +,+,+ can never land out of order; kept and
    // sent later when there's no signal, like tasks
    mutationKey: HABIT_SAVE,
    scope: { id: "habits" },
    mutationFn: saveHabit,
    onMutate: async (row) => {
      await qc.cancelQueries({ queryKey: ["habits"] });
      const previous = qc.getQueriesData<Habit[]>({ queryKey: ["habits"] });
      previous.forEach(([key, rows]) => {
        if (row.date < String(key[1]) || row.date > String(key[2])) return;
        const old = rows?.find((h) => h.date === row.date && h.type === row.type);
        qc.setQueryData(key, [
          ...(rows ?? []).filter((h) => h.date !== row.date || h.type !== row.type),
          {
            ...old,
            ...row,
            id: old?.id ?? "optimistic",
            user_id: old?.user_id ?? "",
            created_at: old?.created_at ?? "",
          },
        ]);
      });
      return { previous };
    },
    onError: (error, _row, ctx) => {
      ctx?.previous.forEach(([key, data]) => qc.setQueryData(key, data));
      toast.error(error.message);
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: HABIT_SAVE }) <= 1)
        qc.invalidateQueries({ queryKey: ["habits"] });
    },
  });
}

/* ---------------- deadlines ---------------- */

export function useDeadlines(fromDate?: string) {
  const from = fromDate ?? isoDate();
  return useQuery({
    queryKey: ["deadlines", from],
    queryFn: async () =>
      unwrap(await supabase.from("exams_deadlines").select("*").gte("date", from).order("date")),
  });
}

export function useAllDeadlines() {
  return useQuery({
    queryKey: ["deadlines", "all"],
    queryFn: async () => unwrap(await supabase.from("exams_deadlines").select("*").order("date")),
  });
}

export function useDeadlineMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["deadlines"] });
  return {
    create: useMutation({
      mutationFn: async (row: Omit<Insert<"exams_deadlines">, "user_id">) => {
        const uid = await currentUserId();
        return unwrap(
          await supabase
            .from("exams_deadlines")
            .insert({ ...row, user_id: uid })
            .select()
            .single(),
        );
      },
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: async ({ id, ...patch }: Update<"exams_deadlines"> & { id: string }) =>
        unwrap(await supabase.from("exams_deadlines").update(patch).eq("id", id).select().single()),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const cleared = await supabase
          .from("tasks")
          .delete()
          .eq("deadline_id", id)
          .eq("status", "planned");
        if (cleared.error) throw dbError(cleared.error);
        const { error } = await supabase.from("exams_deadlines").delete().eq("id", id);
        if (error) throw dbError(error);
      },
      onSuccess: () => {
        done();
        qc.invalidateQueries({ queryKey: ["tasks"] });
      },
    }),
  };
}

/**
 * Replaces the unfinished sessions of a study plan with a freshly computed set. Sessions
 * changed since they were made (renamed, moved, given notes or steps) are kept, and no
 * new session goes on a day that has one, so re-planning never undoes your edits.
 */
export function useSavePlan() {
  const qc = useQueryClient();
  const { ui } = useUi();
  return useMutation({
    mutationFn: async ({
      deadlineId,
      rows,
    }: {
      deadlineId: string;
      rows: Omit<Insert<"tasks">, "user_id" | "deadline_id">[];
    }) => {
      const uid = await currentUserId();
      const open = unwrap(
        await supabase
          .from("tasks")
          .select("id,date,description,steps,created_at,updated_at")
          .eq("deadline_id", deadlineId)
          .eq("status", "planned")
          .gte("date", isoDate()),
      );
      const kept = open.filter(editedSession);
      const gone = open.filter((t) => !kept.includes(t)).map((t) => t.id);
      if (gone.length) {
        const cleared = await supabase.from("tasks").delete().in("id", gone);
        if (cleared.error) throw dbError(cleared.error);
      }
      const taken = new Set(kept.map((t) => t.date));
      const fresh = rows.filter((r) => !taken.has(r.date));
      const added = fresh.length
        ? unwrap(
            await supabase
              .from("tasks")
              .insert(
                fresh.map((r) => ({ ...withZone(r, ui), user_id: uid, deadline_id: deadlineId })),
              )
              .select(),
          )
        : [];
      return { added: added.length, kept: kept.length };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["balance"] });
    },
  });
}

/** A planned session someone has changed since it was made. */
export function editedSession(t: {
  description: string | null;
  steps: unknown;
  created_at: string;
  updated_at: string;
}) {
  return (
    !!t.description?.trim() ||
    (Array.isArray(t.steps) && t.steps.length > 0) ||
    Date.parse(t.updated_at) - Date.parse(t.created_at) > 60_000
  );
}

export function usePlanTasks() {
  return useQuery({
    queryKey: ["tasks", "plans"],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("tasks")
          .select("*")
          .not("deadline_id", "is", null)
          .order("date")
          .order("start_time"),
      ),
  });
}

/* ---------------- focus sessions ---------------- */

export function useFocusSessions(limit = 12) {
  return useQuery({
    queryKey: ["focus", limit],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("focus_sessions")
          .select("*")
          .order("started_at", { ascending: false })
          .limit(limit),
      ),
  });
}

export function useSaveFocusSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: {
      label: string;
      task_id?: string | null;
      category_key?: string | null;
      started_at: string;
      duration_seconds: number;
    }) => {
      const uid = await currentUserId();
      return unwrap(
        await supabase
          .from("focus_sessions")
          .insert({ ...row, user_id: uid, ended_at: new Date().toISOString() })
          .select()
          .single(),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["focus"] }),
  });
}

export function useFocusRange(fromDate: string, toDate: string) {
  return useQuery({
    queryKey: ["focus", fromDate, toDate],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("focus_sessions")
          .select("*")
          .gte("started_at", parseISODate(fromDate).toISOString())
          .lt("started_at", new Date(parseISODate(toDate).getTime() + 86400000).toISOString()),
      ),
  });
}

/* ---------------- notifications ---------------- */

export function useUpcomingNotifications() {
  return useQuery({
    queryKey: ["notifications"],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("notifications")
          .select("*")
          .eq("status", "scheduled")
          .gte("scheduled_for", new Date().toISOString())
          .order("scheduled_for")
          .limit(20),
      ),
  });
}

export function useSyncNotifications() {
  const qc = useQueryClient();
  return useMutation({
    // one sync at a time: two overlapping ones would both delete, then both insert
    scope: { id: "notifications-sync" },
    // behind the scenes: nothing on screen changes, so the saved copy isn't out of date
    meta: { background: true },
    mutationFn: async (rows: Omit<Insert<"notifications">, "user_id">[]) => {
      const uid = await currentUserId();
      // replace the upcoming reminders with the freshly computed set; anything already due
      // stays for the server to send, and so does a test notification
      const { error: delErr } = await supabase
        .from("notifications")
        .delete()
        .eq("status", "scheduled")
        .neq("type", "test")
        .gt("scheduled_for", new Date().toISOString());
      if (delErr) throw new Error(delErr.message);
      if (!rows.length) return [];
      return unwrap(
        await supabase
          .from("notifications")
          .insert(rows.map((r) => ({ ...r, user_id: uid })))
          .select(),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/* ---------------- unfinished work from earlier days ---------------- */

export function useOverdueTasks(today: string) {
  return useQuery({
    queryKey: ["tasks", "overdue", today],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("tasks")
          .select("*")
          .gte("date", addDays(today, -14))
          .lt("date", today)
          .in("status", ["planned", "paused"])
          .order("date", { ascending: false }),
      ),
  });
}

/** Every row a query returns, past the API's 1,000-row page limit. */
async function allRows<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const rows = unwrap(await page(i, i + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

/** Tasks, habit logs and focus sessions over a long stretch, for analytics. */
export function useHistory(
  fromDate: string,
  toDate: string,
  opts: { staleTime?: number } = {},
) {
  return useQuery({
    ...opts,
    queryKey: ["history", fromDate, toDate],
    queryFn: async () => {
      const [tasks, habits, focus] = await Promise.all([
        allRows((a, b) =>
          supabase
            .from("tasks")
            .select("*")
            .gte("date", fromDate)
            .lte("date", toDate)
            .order("date")
            .order("id")
            .range(a, b),
        ),
        allRows((a, b) =>
          supabase
            .from("habit_logs")
            .select("*")
            .gte("date", fromDate)
            .lte("date", toDate)
            .order("date")
            .order("id")
            .range(a, b),
        ),
        allRows((a, b) =>
          supabase
            .from("focus_sessions")
            .select("*")
            .gte("started_at", parseISODate(fromDate).toISOString())
            .lt("started_at", new Date(parseISODate(toDate).getTime() + 86400000).toISOString())
            .order("started_at")
            .range(a, b),
        ),
      ]);
      return { tasks, habits, focus };
    },
  });
}

/** Open tasks that keep getting moved, whatever day they're on now. */
export function usePostponedTasks() {
  return useQuery({
    queryKey: ["tasks", "postponed"],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("tasks")
          .select("*")
          .gte("postpone_count", 2)
          .in("status", ["planned", "paused"])
          .order("postpone_count", { ascending: false })
          .limit(20),
      ),
  });
}

/* ---------------- interface: mode, theme rules, heatmaps ---------------- */

export function useUi() {
  const prefs = usePrefs();
  return { ...prefs, ui: readUi(prefs.data?.ui_preferences) };
}

/**
 * Merges a patch into one of the JSON settings, applied straight away so changes feel
 * instant. Pass a function to build the patch from the latest values. A change made
 * before your settings have loaded waits for them, so it never saves over them with
 * defaults.
 */
function useMergePrefs<T extends object>(
  column: "ui_preferences" | "wellness_preferences",
  read: (raw: Json | undefined) => T,
) {
  const qc = useQueryClient();
  const update = useUpdatePrefs();
  const apply = (patch: Partial<T> | ((current: T) => Partial<T>)) => {
    // a refetch still in flight would bring back the old values and undo this change
    void qc.cancelQueries({ queryKey: ["prefs"] });
    const previous = qc.getQueryData<Prefs>(["prefs"]);
    if (!previous) return;
    const current = read(previous[column]);
    const merged = {
      ...current,
      ...(typeof patch === "function" ? patch(current) : patch),
    } as unknown as Json;
    qc.setQueryData<Prefs>(["prefs"], { ...previous, [column]: merged });
    update.mutate(
      { [column]: merged },
      {
        onError: (e) => {
          qc.setQueryData(["prefs"], previous);
          toast.error(e.message);
        },
      },
    );
  };
  return {
    ...update,
    save: (patch: Partial<T> | ((current: T) => Partial<T>)) => {
      if (qc.getQueryData(["prefs"])) apply(patch);
      else
        void qc.ensureQueryData(prefsQuery).then(
          () => apply(patch),
          (e: Error) => toast.error(e.message),
        );
    },
  };
}

export const useUpdateUi = () => useMergePrefs("ui_preferences", readUi);
export const useUpdateWellness = () => useMergePrefs("wellness_preferences", wellnessPrefs);

/* ---------------- achievements ---------------- */

// each part of someone's history, read on its own: a save reads again only the parts it
// touched (ticking a task re-reads tasks, not all fifteen). The latest 1,000 rows of each.
const ACHIEVEMENT_PARTS = {
  tasks: (db: SupabaseClient<Database>) =>
    db.from("tasks").select("*").order("date", { ascending: false }).limit(1000),
  focus: (db: SupabaseClient<Database>) =>
    db.from("focus_sessions").select("*").order("started_at", { ascending: false }).limit(1000),
  habits: (db: SupabaseClient<Database>) =>
    db.from("habit_logs").select("*").order("date", { ascending: false }).limit(1000),
  moods: (db: SupabaseClient<Database>) =>
    db.from("mood_entries").select("*").order("date", { ascending: false }).limit(1000),
  runs: (db: SupabaseClient<Database>) =>
    db
      .from("checklist_runs")
      .select("checklist_id,date,done")
      .order("date", { ascending: false })
      .limit(1000),
  checklists: (db: SupabaseClient<Database>) => db.from("checklists").select("id,title,items"),
  deadlines: (db: SupabaseClient<Database>) => db.from("exams_deadlines").select("*"),
  goals: (db: SupabaseClient<Database>) => db.from("goals").select("*"),
  unlocked: (db: SupabaseClient<Database>) => db.from("achievements").select("*"),
  lifeGoals: (db: SupabaseClient<Database>) =>
    db.from("life_goals").select("area,milestones,done_at"),
  journal: (db: SupabaseClient<Database>) =>
    db
      .from("journal_entries")
      .select("date,body,gratitude,photos")
      .order("date", { ascending: false })
      .limit(1000),
  reviews: (db: SupabaseClient<Database>) => db.from("reviews").select("period,answers"),
  specialDates: (db: SupabaseClient<Database>) => db.from("special_dates").select("id"),
  meals: (db: SupabaseClient<Database>) =>
    db.from("meals").select("date,slot").order("date", { ascending: false }).limit(1000),
  expenses: (db: SupabaseClient<Database>) =>
    db.from("expenses").select("date,amount").order("date", { ascending: false }).limit(1000),
};
type AchievementPart = keyof typeof ACHIEVEMENT_PARTS;
const PART_NAMES = Object.keys(ACHIEVEMENT_PARTS) as AchievementPart[];
type Rows<P extends AchievementPart> = NonNullable<
  Awaited<ReturnType<(typeof ACHIEVEMENT_PARTS)[P]>>["data"]
>;
export type AchievementData = {
  [P in Exclude<AchievementPart, "specialDates">]: Rows<P>;
} & { specialDates: number };

/** Which parts of the history a refreshed list can have changed, by its query name. */
export const ACHIEVEMENT_SOURCES: Record<string, AchievementPart[]> = {
  // finishing a running task records a focus session too
  tasks: ["tasks", "focus"],
  "running-task": ["tasks", "focus"],
  focus: ["focus"],
  habits: ["habits"],
  moods: ["moods"],
  "checklist-runs": ["runs"],
  "checklist-history": ["runs"],
  checklists: ["checklists"],
  deadlines: ["deadlines"],
  goals: ["goals"],
  balance: ["goals"],
  life_goals: ["lifeGoals"],
  journal_entries: ["journal"],
  reviews: ["reviews"],
  special_dates: ["specialDates"],
  meals: ["meals"],
  expenses: ["expenses"],
};

function assemble(parts: Partial<Record<AchievementPart, unknown[]>>): AchievementData {
  const { specialDates, ...rest } = parts;
  return { ...(rest as Omit<AchievementData, "specialDates">), specialDates: specialDates!.length };
}

export function useAchievementData(enabled: boolean) {
  return useQueries({
    queries: PART_NAMES.map((part) => ({
      queryKey: ["achievement-data", part],
      enabled,
      // fresh until a save touches it here; another device's changes show within half an hour
      staleTime: 30 * 60_000,
      queryFn: async () => unwrap(await ACHIEVEMENT_PARTS[part](supabase)) as unknown[],
    })),
    combine: (results) => ({
      isLoading: results.some((r) => r.isLoading),
      data: results.every((r) => r.data)
        ? assemble(Object.fromEntries(PART_NAMES.map((p, i) => [p, results[i]!.data!])))
        : undefined,
    }),
  });
}

/** Someone's history for achievements, read through their own client (so only their rows). */
export async function loadAchievementData(db: SupabaseClient<Database>): Promise<AchievementData> {
  const rows = await Promise.all(
    PART_NAMES.map(async (p) => unwrap(await ACHIEVEMENT_PARTS[p](db))),
  );
  return assemble(Object.fromEntries(PART_NAMES.map((p, i) => [p, rows[i] as unknown[]])));
}

/** Stores what's newly earned. The server works it out from your own data and sets the XP. */
export function useUnlockAchievements() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unlockAchievements({ data: { today: isoDate() } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["achievement-data", "unlocked"] }),
  });
}

/* ---------------- checklists and routines ---------------- */

export type Checklist = Row<"checklists">;

/**
 * Which checklist a version belongs to: its group, kept by the database (migration 0024),
 * or its title on a database that doesn't have groups yet.
 */
export const checklistGroup = (c: Pick<Checklist, "title"> & { group_id?: string | null }) =>
  c.group_id ?? `title:${c.title}`;

/** Whether a routine runs this checklist: by its group, or by title for older routines. */
export const routineIs = (
  r: { title: string; list?: string },
  c: Pick<Checklist, "title"> & { group_id?: string | null },
) => (r.list && c.group_id ? r.list === c.group_id : r.title === c.title);
export const checklistItems = (c: Pick<Checklist, "items">): string[] =>
  Array.isArray(c.items) ? c.items.filter((i): i is string => typeof i === "string") : [];

export function useChecklists() {
  return useQuery({
    queryKey: ["checklists"],
    queryFn: async () =>
      unwrap(await supabase.from("checklists").select("*").order("title").order("created_at")),
  });
}

export function useChecklistRuns(date: string) {
  return useQuery({
    queryKey: ["checklist-runs", date],
    queryFn: async () => unwrap(await supabase.from("checklist_runs").select("*").eq("date", date)),
  });
}

/** Every checklist's ticks over a range of days, for history and consistency. */
export function useChecklistHistory(from: string, to: string) {
  return useQuery({
    queryKey: ["checklist-history", from, to],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("checklist_runs")
          .select("checklist_id,date,done")
          .gte("date", from)
          .lte("date", to),
      ),
  });
}

export function useChecklistMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["checklists"] });
  const fail = (e: Error) => toast.error(e.message);
  return {
    create: useMutation({
      mutationFn: async (row: {
        title: string;
        items: string[];
        version_label?: string;
        /** set for a new version of an existing checklist */
        group_id?: string;
      }) => {
        const uid = await currentUserId();
        // a new version becomes the active one of its checklist
        const off = row.group_id
          ? await supabase.from("checklists").update({ active: false }).eq("group_id", row.group_id)
          : await supabase.from("checklists").update({ active: false }).eq("title", row.title);
        if (off.error) throw dbError(off.error);
        return unwrap(
          await supabase
            .from("checklists")
            .insert({ ...row, user_id: uid, active: true })
            .select()
            .single(),
        );
      },
      onSuccess: done,
      onError: fail,
    }),
    update: useMutation({
      mutationFn: async ({ id, ...patch }: Update<"checklists"> & { id: string }) =>
        unwrap(await supabase.from("checklists").update(patch).eq("id", id).select().single()),
      onSuccess: done,
      onError: fail,
    }),
    activate: useMutation({
      mutationFn: async (c: Checklist) => {
        const off = c.group_id
          ? await supabase.from("checklists").update({ active: false }).eq("group_id", c.group_id)
          : await supabase.from("checklists").update({ active: false }).eq("title", c.title);
        if (off.error) throw dbError(off.error);
        return unwrap(
          await supabase
            .from("checklists")
            .update({ active: true })
            .eq("id", c.id)
            .select()
            .single(),
        );
      },
      onSuccess: done,
      onError: fail,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const { error } = await supabase.from("checklists").delete().eq("id", id);
        if (error) throw dbError(error);
      },
      onSuccess: done,
      onError: fail,
    }),
    tick: useMutation({
      mutationFn: async (row: { checklist_id: string; date: string; done: string[] }) => {
        const uid = await currentUserId();
        return unwrap(
          await supabase
            .from("checklist_runs")
            .upsert({ ...row, user_id: uid }, { onConflict: "checklist_id,date" })
            .select()
            .single(),
        );
      },
      onMutate: async (row) => {
        const key = ["checklist-runs", row.date];
        await qc.cancelQueries({ queryKey: key });
        const previous = qc.getQueryData<Row<"checklist_runs">[]>(key);
        qc.setQueryData<Row<"checklist_runs">[]>(key, (rows = []) => [
          ...rows.filter((r) => r.checklist_id !== row.checklist_id),
          { id: "optimistic", user_id: "", created_at: "", ...row },
        ]);
        return { previous, key };
      },
      onError: (e, _row, ctx) => {
        if (ctx) qc.setQueryData(ctx.key, ctx.previous);
        toast.error(e.message);
      },
      onSettled: (_d, _e, row) => {
        void qc.invalidateQueries({ queryKey: ["checklist-runs", row.date] });
        void qc.invalidateQueries({ queryKey: ["checklist-history"] });
      },
    }),
  };
}

/* ---------------- courses: attendance and grades ---------------- */

export type Course = Row<"courses">;

export function useCourses() {
  return useQuery({
    queryKey: ["courses"],
    queryFn: async () => unwrap(await supabase.from("courses").select("*").order("name")),
  });
}

export function useCourseMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["courses"] });
  const fail = (e: Error) => toast.error(e.message);
  return {
    create: useMutation({
      mutationFn: async (names: string[]) => {
        const uid = await currentUserId();
        return unwrap(
          await supabase
            .from("courses")
            .upsert(
              names.map((name) => ({ name, user_id: uid })),
              { onConflict: "user_id,name", ignoreDuplicates: true },
            )
            .select(),
        );
      },
      onSuccess: done,
      onError: fail,
    }),
    update: useMutation({
      mutationKey: ["course-update"],
      scope: { id: "courses" },
      mutationFn: async ({ id, ...patch }: Update<"courses"> & { id: string }) =>
        unwrap(await supabase.from("courses").update(patch).eq("id", id).select().single()),
      onMutate: async ({ id, ...patch }) => {
        await qc.cancelQueries({ queryKey: ["courses"] });
        const previous = qc.getQueryData<Course[]>(["courses"]);
        qc.setQueryData<Course[]>(["courses"], (rows = []) =>
          rows.map((r) => (r.id === id ? ({ ...r, ...patch } as Course) : r)),
        );
        return { previous };
      },
      onError: (e, _v, ctx) => {
        qc.setQueryData(["courses"], ctx?.previous);
        toast.error(e.message);
      },
      onSettled: () => {
        if (qc.isMutating({ mutationKey: ["course-update"] }) <= 1) done();
      },
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const { error } = await supabase.from("courses").delete().eq("id", id);
        if (error) throw dbError(error);
      },
      onSuccess: done,
      onError: fail,
    }),
  };
}

/* ---------------- the person's own Google Calendar ---------------- */

/** Their Google Calendar events between two dates, when they've connected it and switched it on. */
/**
 * Events from the Google and Outlook calendars this person connected, plus the dates
 * from any office or academic calendars they uploaded, all in one list.
 */
export function useCalendarEvents(from: string, to: string) {
  const { ui } = useUi();
  const urls = [ui.calendar, ui.outlook].flatMap((c) => (c?.enabled ? [c.url] : []));
  const connected = useQueries({
    queries: urls.map((url) => ({
      queryKey: ["calendar", url, from, to],
      staleTime: 10 * 60_000,
      retry: 1,
      queryFn: () => readCalendar({ data: { url, from, to } }),
    })),
    combine: mergeCalendars,
  });
  const saved = ui.yearCalendars;
  const year = useMemo(() => yearEvents(saved), [saved]);
  const events = useMemo(
    () =>
      year.length
        ? [...connected.events, ...year].sort((a, b) => a.start.localeCompare(b.start))
        : connected.events,
    [connected.events, year],
  );
  return { on: urls.length > 0 || year.length > 0, ...connected, events };
}

function mergeCalendars(results: UseQueryResult<{ events: CalendarEvent[] }>[]) {
  return {
    events:
      results.length < 2
        ? (results[0]?.data?.events ?? NO_EVENTS)
        : results
            .flatMap((r) => r.data?.events ?? [])
            .sort((a, b) => a.start.localeCompare(b.start)),
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
}
const NO_EVENTS: CalendarEvent[] = [];

/** Public holidays (and festivals, unless switched off) where this person is. */
export function useHolidays(from: string, to: string) {
  const { ui } = useUi();
  const chosen = ui.holidays?.country;
  const country = chosen === "off" ? null : (chosen ?? detectCountry());
  const festivals = ui.holidays?.festivals ?? true;
  const url = country ? holidayCalendarUrl(country) : null;
  const query = useQuery({
    queryKey: ["holidays", url, from, to],
    enabled: !!url,
    staleTime: 12 * 3600_000,
    retry: 1,
    queryFn: () => readCalendar({ data: { url: url!, from, to } }),
  });
  const holidays = useMemo(
    () => toHolidays(query.data?.events ?? [], festivals),
    [query.data, festivals],
  );
  return { ...query, country, holidays };
}

/* ---------------- starting over ---------------- */

// children before parents, so nothing is held back by a reference
const MY_TABLES = [
  "checklist_runs",
  "checklists",
  "courses",
  "focus_sessions",
  "notifications",
  "ai_suggestions",
  // before tasks, so no repeating task can make new copies after the reset
  "task_series",
  "tasks",
  "calendar_feeds",
  "trash",
  "journal_entries",
  "special_dates",
  "someday_items",
  "meals",
  "workouts",
  "expenses",
  "bills",
  "life_goals",
  "reviews",
  "food_logs",
  "achievements",
  "exams_deadlines",
  "goals",
  "timetable_blocks",
  "mood_entries",
  "habit_logs",
  "custom_categories",
] as const;

/** Clears everything you've added and takes you back to setup. Your account and name stay. */
export function useResetAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const uid = await currentUserId();
      // journal photos are files, so they go before the entries that point to them
      const entries = await supabase.from("journal_entries").select("photos").eq("user_id", uid);
      if (entries.error) throw dbError(entries.error);
      const photos = entries.data.flatMap((e) => (Array.isArray(e.photos) ? e.photos : []));
      if (photos.length) {
        const gone = await supabase.storage.from("journal").remove(photos as string[]);
        if (gone.error) throw dbError(gone.error);
      }
      for (const table of MY_TABLES) {
        const { error } = await supabase.from(table).delete().eq("user_id", uid);
        // a table this database doesn't have yet holds nothing to clear
        if (error && !missingTable(error)) throw dbError(error);
      }
      const prefs = await supabase
        .from("user_preferences")
        .update({
          reminder_settings: {},
          suggestion_preferences: {},
          wellness_preferences: {},
          ui_preferences: {},
        })
        .eq("user_id", uid);
      if (prefs.error) throw dbError(prefs.error);
      const profile = await supabase
        .from("profiles")
        .update({ onboarded: false, priorities: [], preferred_name: null })
        .eq("id", uid);
      if (profile.error) throw dbError(profile.error);
      // this device's timers, checklists of the day and so on
      try {
        for (const key of Object.keys(localStorage))
          if (key.startsWith("dayflow:") && key !== "dayflow:name" && key !== "dayflow:push")
            localStorage.removeItem(key);
      } catch {
        /* private mode */
      }
    },
    onSuccess: () => qc.clear(),
  });
}

/** A table the database doesn't have yet, because a migration hasn't been applied. */
export const missingTable = (e: { code?: string } | null | undefined) =>
  e?.code === "PGRST205" || e?.code === "42P01";

/* ---------------- the Life section: one person's own rows ---------------- */

export type OwnTable =
  | "journal_entries"
  | "special_dates"
  | "meals"
  | "workouts"
  | "expenses"
  | "bills"
  | "life_goals"
  | "reviews"
  | "food_logs"
  | "someday_items";

/** All of a table's rows, or those with `column` between `from` and `to`. */
export function useOwn<T extends OwnTable>(
  table: T,
  range?: { column: string; from: string; to: string },
) {
  return useQuery({
    queryKey: [table, range?.column, range?.from, range?.to],
    // birthdays and bills barely change; the rest of these tables are read as usual
    ...(table === "special_dates" || table === "bills" ? { staleTime: SLOW_CHANGING } : {}),
    queryFn: async () => {
      let q = supabase.from(table as "meals").select("*");
      if (range) q = q.gte(range.column, range.from).lte(range.column, range.to);
      return unwrap(await q) as unknown as Row<T>[];
    },
  });
}

/**
 * Saving and deleting for those tables. A row with an id is updated; one without is added,
 * or merged into the row it would clash with when `onConflict` names the unique columns.
 */
type OwnSave = { table: OwnTable; row: Record<string, unknown>; onConflict?: string | undefined };
type OwnRemove = { table: OwnTable; id: string };
export const OWN_SAVE = ["own", "save"] as const;
export const OWN_REMOVE = ["own", "remove"] as const;

// the table travels with each change, so one kept on the device can be sent after a reload
export async function saveOwn({ table, row, onConflict }: OwnSave) {
  const uid = await currentUserId();
  const q = supabase
    .from(table as "meals")
    .upsert({ ...row, user_id: uid } as never, onConflict ? { onConflict } : undefined);
  return unwrap(await q.select().single());
}
export async function removeOwn({ table, id }: OwnRemove) {
  const { error } = await supabase
    .from(table as "meals")
    .delete()
    .eq("id", id);
  if (error) throw dbError(error);
}

export function useOwnMutations<T extends OwnTable>(table: T, onConflict?: string) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: [table] });
  const fail = (e: Error) => toast.error(e.message);
  const save = useMutation({
    mutationKey: OWN_SAVE,
    mutationFn: saveOwn,
    onSuccess: done,
    onError: fail,
  });
  const remove = useMutation({
    mutationKey: OWN_REMOVE,
    mutationFn: removeOwn,
    onSuccess: done,
    onError: fail,
  });
  type SaveOpts = Parameters<typeof save.mutate>[1];
  type RemoveOpts = Parameters<typeof remove.mutate>[1];
  return {
    save: {
      ...save,
      mutate: (row: Omit<Insert<T>, "user_id">, o?: SaveOpts) =>
        save.mutate({ table, row: row as Record<string, unknown>, onConflict }, o),
      mutateAsync: async (row: Omit<Insert<T>, "user_id">, o?: SaveOpts) =>
        (await save.mutateAsync(
          { table, row: row as Record<string, unknown>, onConflict },
          o,
        )) as unknown as Row<T>,
    },
    remove: {
      ...remove,
      mutate: (id: string, o?: RemoveOpts) => remove.mutate({ table, id }, o),
      mutateAsync: (id: string, o?: RemoveOpts) => remove.mutateAsync({ table, id }, o),
    },
  };
}

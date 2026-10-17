import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { StartNowButton, RunningTaskCard } from "@/components/dayflow/StartNow";
import { useRunningTask } from "@/lib/live-tasks";
import { Stepper } from "@/components/dayflow/Stepper";
import { Timeline } from "@/components/dayflow/Timeline";
import {
  TaskDialog,
  draftFromTask,
  emptyDraft,
  type TaskDraft,
} from "@/components/dayflow/TaskDialog";
import {
  useBlocks,
  useDeadlines,
  useHabits,
  useLogHabit,
  useLogMood,
  useMoods,
  useGoals,
  usePrefs,
  useProfile,
  useSuggestionMutations,
  useSuggestions,
  useSyncNotifications,
  useTaskMutations,
  useTasks,
  type Suggestion,
  type Task,
} from "@/lib/api";
import { planReminders } from "@/lib/notifications";
import { refineSuggestions } from "@/lib/suggestions.functions";
import {
  blocksForDate,
  buildTimeline,
  currentAndNext,
  generateSuggestions,
} from "@/lib/scheduler";
import {
  addDays,
  daysUntil,
  fmtTime,
  fromMinutes,
  greeting,
  isoDate,
  longDate,
  nowMinutes,
  toMinutes,
  weekStart,
} from "@/lib/time";

export const Route = createFileRoute("/_authenticated/today")({
  head: () => ({
    meta: [
      { title: "Today — DayFlow" },
      { name: "description", content: "Your day, planned around the things you can't move." },
      { property: "og:title", content: "Today — DayFlow" },
      { property: "og:description", content: "Your day, planned around the things you can't move." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TodayPage,
});

const MOODS = [
  { score: 1, label: "Rough" },
  { score: 2, label: "Low" },
  { score: 3, label: "Okay" },
  { score: 4, label: "Good" },
  { score: 5, label: "Great" },
];

function TodayPage() {
  const [date, setDate] = useState(isoDate());
  const [now, setNow] = useState<number | null>(null);
  const [draft, setDraft] = useState<TaskDraft | null>(null);

  useEffect(() => {
    setNow(nowMinutes());
    const id = setInterval(() => setNow(nowMinutes()), 60_000);
    return () => clearInterval(id);
  }, []);

  const week = weekStart(date);
  const profile = useProfile();
  const prefs = usePrefs();
  const blocks = useBlocks();
  const tasks = useTasks(date);
  const weekTasks = useTasks(week, addDays(week, 6));
  const suggestions = useSuggestions(date);
  const goals = useGoals(week);
  const deadlines = useDeadlines(date);
  const moods = useMoods(addDays(date, -6), date);
  const habits = useHabits(addDays(date, -6), date);

  const runningTask = useRunningTask();
  const taskM = useTaskMutations();
  const sugM = useSuggestionMutations();
  const logMood = useLogMood();
  const logHabit = useLogHabit();
  const syncNotifications = useSyncNotifications();

  const wake = fmtTime(profile.data?.wake_time) || "07:00";
  const sleep = fmtTime(profile.data?.sleep_time) || "23:00";

  const dayBlocks = useMemo(
    () => blocksForDate(blocks.data ?? [], date),
    [blocks.data, date],
  );

  const pendingSuggestions = useMemo(
    () => (suggestions.data ?? []).filter((s) => s.status === "pending"),
    [suggestions.data],
  );

  const entries = useMemo(
    () => buildTimeline(dayBlocks, tasks.data ?? [], pendingSuggestions, wake, sleep),
    [dayBlocks, tasks.data, pendingSuggestions, wake, sleep],
  );

  const { current, next } = useMemo(
    () => currentAndNext(entries, now ?? 0),
    [entries, now],
  );

  /* ---- generate suggestions once per day, when everything is loaded ---- */
  const generatedFor = useRef<string | null>(null);
  useEffect(() => {
    if (
      !profile.data ||
      !prefs.data ||
      blocks.isLoading ||
      tasks.isLoading ||
      suggestions.isLoading ||
      weekTasks.isLoading
    )
      return;
    if (generatedFor.current === date) return;
    generatedFor.current = date;

    const sp = (prefs.data.suggestion_preferences ?? {}) as Record<string, unknown>;
    const exercise = (habits.data ?? []).filter(
      (h) => h.type === "exercise" && Number(h.value) > 0,
    ).reduce((sum,h)=>sum+Number(h.value),0);
    const lastSleep = (habits.data ?? [])
      .filter((h) => h.type === "sleep")
      .sort((a, b) => b.date.localeCompare(a.date))[0];

    const drafts = generateSuggestions({
      date,
      blocks: blocks.data ?? [],
      tasks: tasks.data ?? [],
      weekTasks: weekTasks.data ?? [],
      goals: goals.data ?? [],
      deadlines: deadlines.data ?? [],
      moods: moods.data ?? [],
      wake,
      sleep,
      priorities: profile.data.priorities ?? [],
      prefs: {
        study: sp["study"] !== false,
        fitness: sp["fitness"] !== false,
        rest: sp["rest"] !== false,
        social: sp["social"] !== false,
        maxPerDay: Number(sp["max_per_day"] ?? 4),
      },
      exerciseSessionsThisWeek: exercise,
      sleepHoursLastNight: lastSleep ? Number(lastSleep.value) : null,
    });

    if (!drafts.length) return;

    const dayFixed = blocksForDate(blocks.data ?? [], date);
    const todaysMood = (moods.data ?? []).find((m) => m.date === date)?.score ?? null;

    void (async () => {
      let wording: Record<string, { title: string; description: string | null; reason: string }> = {};
      try {
        const res = await refineSuggestions({
          data: {
            date,
            name: profile.data?.name ?? null,
            wake,
            sleep,
            priorities: profile.data?.priorities ?? [],
            mood: todaysMood,
            fixed: dayFixed.map((b) => ({
              title: b.title,
              start_time: b.start_time,
              end_time: b.end_time,
            })),
            planned: (tasks.data ?? []).map((t) => ({
              title: t.title,
              start_time: t.start_time,
              end_time: t.end_time,
            })),
            drafts: drafts.slice(0, 8).map((d) => ({
              rule_key: d.rule_key,
              title: d.title,
              description: d.description,
              reason: d.reason,
              category: d.category,
      category_key: d.category_key ?? d.category,
              start_time: d.start_time,
              end_time: d.end_time,
            })),
          },
        });
        wording = Object.fromEntries(res.items.map((i) => [i.rule_key, i]));
      } catch {
        /* the planner's own wording is a fine fallback */
      }

      sugM.save.mutate(
        drafts.map((d) => {
          const w = wording[d.rule_key];
          return w
            ? {
                ...d,
                title: w.title,
                description: w.description ?? d.description,
                reason: w.reason || d.reason,
              }
            : d;
        }),
      );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    date,
    profile.data,
    prefs.data,
    blocks.isLoading,
    tasks.isLoading,
    suggestions.isLoading,
    weekTasks.isLoading,
  ]);

  /* ---- keep today's reminders in sync ---- */
  const syncedFor = useRef<string | null>(null);
  useEffect(() => {
    if (date !== isoDate() || !prefs.data || tasks.isLoading || blocks.isLoading) return;
    const stamp = `${date}:${(tasks.data ?? []).length}:${dayBlocks.length}`;
    if (syncedFor.current === stamp) return;
    syncedFor.current = stamp;
    const rows = planReminders({
      date,
      blocks: dayBlocks,
      tasks: tasks.data ?? [],
      deadlines: deadlines.data ?? [],
      prefs: prefs.data,
      sleepTime: sleep,
    });
    syncNotifications.mutate(rows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, prefs.data, tasks.data, dayBlocks, deadlines.data]);

  /* ---------------- actions ---------------- */

  function saveDraft(d: TaskDraft) {
    if (d.start_time >= d.end_time) {
      toast.error("The end time needs to be after the start time.");
      return;
    }
    const payload = {
      title: d.title.trim(),
      description: d.description.trim() || null,
      date: d.date,
      start_time: d.start_time,
      end_time: d.end_time,
      category: d.category,
      category_key: d.category_key ?? d.category,
      priority: d.priority,
    };
    if (d.id) {
      taskM.update.mutate(
        { id: d.id, ...payload },
        { onSuccess: () => toast.success("Updated.") },
      );
    } else {
      taskM.create.mutate(
        { ...payload, source: "manual", status: "planned" },
        { onSuccess: () => toast.success("Added to your day.") },
      );
    }
    setDraft(null);
  }

  function accept(s: Suggestion) {
    taskM.create.mutate(
      {
        title: s.title,
        description: s.description,
        date: s.date,
        start_time: s.start_time,
        end_time: s.end_time,
        category: s.category,
        category_key: s.category_key ?? s.category,
        source: "suggestion",
        status: "planned",
        priority: 2,
      },
      {
        onSuccess: () => {
          sugM.setStatus.mutate({ id: s.id, status: "accepted" });
          toast.success("Added to your day.");
        },
      },
    );
  }

  function nudge(t: Task, minutes: number) {
    if (!t.start_time || !t.end_time) return;
    const start = toMinutes(t.start_time) + minutes;
    const end = toMinutes(t.end_time) + minutes;
    if (start < 0 || end > 24 * 60 - 1) return;
    const conflict = dayBlocks.some(
      (b) => start < toMinutes(b.end_time) && end > toMinutes(b.start_time),
    );
    if (conflict) {
      toast.error("That would land on something fixed in your timetable.");
      return;
    }
    taskM.update.mutate({ id: t.id, start_time: fromMinutes(start), end_time: fromMinutes(end) });
  }

  function resize(t: Task, minutes: number) {
    if (!t.start_time || !t.end_time) return;
    const start = toMinutes(t.start_time);
    const end = toMinutes(t.end_time) + minutes;
    if (end - start < 15) return;
    const conflict = dayBlocks.some(
      (b) => start < toMinutes(b.end_time) && end > toMinutes(b.start_time),
    );
    if (conflict) {
      toast.error("That would overlap something fixed.");
      return;
    }
    taskM.update.mutate({ id: t.id, end_time: fromMinutes(end) });
  }

  const todayMood = (moods.data ?? []).find((m) => m.date === date);
  const water = (habits.data ?? []).find((h) => h.date === date && h.type === "water");
  const waterTarget = Number(
    ((prefs.data?.wellness_preferences ?? {}) as Record<string, unknown>)["water_target_ml"] ?? 2000,
  );
  const soon = (deadlines.data ?? []).slice(0, 3);
  const isToday = date === isoDate();

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          eyebrow={isToday ? `${greeting(now ?? 9 * 60)}, ${profile.data?.name?.split(" ")[0] || "there"}` : "Planning ahead"}
          title={longDate(date)}
          action={
            <div className="flex flex-wrap gap-2"><StartNowButton /><DFButton onClick={() => setDraft(emptyDraft(date, "18:00", "19:00"))}>Add</DFButton></div>
          }
        />

        <div className="flex items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setDate(addDays(date, -1))}>
            ← Previous day
          </DFButton>
          {!isToday && (
            <DFButton variant="quiet" size="sm" onClick={() => setDate(isoDate())}>
              Today
            </DFButton>
          )}
          <DFButton variant="quiet" size="sm" onClick={() => setDate(addDays(date, 1))}>
            Next day →
          </DFButton>
        </div>

        {isToday && <RunningTaskCard />}
        {isToday && !runningTask.data && (
          <section className="rounded-2xl border-2 border-ink bg-olive/8 p-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-olive">
              Right now
            </p>
            <p className="mt-2 text-[20px] font-extrabold leading-snug">
              {current
                ? current.title
                : next
                  ? "Nothing on right now"
                  : "The rest of today is yours"}
            </p>
            <p className="mt-1 text-[14px] text-inksoft">
              {current
                ? `Until ${fromMinutes(current.end)}${next ? ` · then ${next.title} at ${fromMinutes(next.start)}` : ""}`
                : next
                  ? `Next: ${next.title} at ${fromMinutes(next.start)}`
                  : "Nothing else is scheduled."}
            </p>
          </section>
        )}

        <section>
          <h2 className="mb-1 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
            Your day
          </h2>
          {tasks.isLoading || blocks.isLoading ? (
            <p className="py-8 text-[14px] text-inksoft">Putting your day together…</p>
          ) : (
            <Timeline
              entries={entries}
              now={isToday ? now : null}
              onToggleDone={(t) =>
                taskM.update.mutate({
                  id: t.id,
                  status: t.status === "done" ? "planned" : "done",
                })
              }
              onEditTask={(t) => setDraft(draftFromTask(t))}
              onNudgeTask={nudge}
              onResizeTask={resize}
              onAccept={accept}
              onSnooze={(s) => sugM.setStatus.mutate({ id: s.id, status: "snoozed" })}
              onDismiss={(s) => sugM.setStatus.mutate({ id: s.id, status: "dismissed" })}
              onPlanGap={(start, end) =>
                setDraft(emptyDraft(date, fromMinutes(start + 10), fromMinutes(Math.min(end, start + 70))))
              }
            />
          )}
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-cream p-5">
            <h2 className="text-[16px] font-extrabold">How are you feeling?</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {MOODS.map((m) => (
                <button
                  key={m.score}
                  onClick={() => logMood.mutate({ date, score: m.score })}
                  aria-pressed={todayMood?.score === m.score}
                  className={`rounded-xl border px-3 py-2 text-[14px] font-semibold ${
                    todayMood?.score === m.score
                      ? "border-ink bg-ink text-cream"
                      : "border-line bg-paper text-ink"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[13px] text-inksoft">
              {todayMood
                ? "Noted. DayFlow keeps this in mind when it suggests things."
                : "One tap. It only shapes the suggestions you see."}
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-cream p-5">
            <h2 className="text-[16px] font-extrabold">Quick log</h2>
            <div className="mt-3 space-y-3">
              <Stepper label="Water" value={Number(water?.value??0)} step={250} unit="ml" onChange={value=>logHabit.mutate({date,type:"water",value})}/>
              <progress aria-label="Water target progress" value={Number(water?.value??0)} max={waterTarget} className="h-2 w-full accent-olive"/>
              <p className="text-[12px] text-inksoft">{Number(water?.value??0)} / {waterTarget} ml</p>
              <Stepper label="Exercise" value={Number((habits.data??[]).find(h=>h.date===date&&h.type==="exercise")?.value??0)} unit="sessions" onChange={value=>logHabit.mutate({date,type:"exercise",value})}/>
              <Stepper label="Sleep" value={Number((habits.data??[]).find(h=>h.date===date&&h.type==="sleep")?.value??0)} step={0.5} max={24} unit="hours" onChange={value=>logHabit.mutate({date,type:"sleep",value})}/>
            </div>
          </div>
        </section>

        {soon.length > 0 && (
          <section>
            <h2 className="mb-2 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
              Coming up
            </h2>
            <ul className="divide-y divide-line">
              {soon.map((d) => {
                const away = daysUntil(d.date, date);
                return (
                  <li key={d.id} className="flex items-center justify-between py-2.5">
                    <span className="text-[15px] font-semibold">{d.title}</span>
                    <span className="text-[13px] text-inksoft">
                      {away === 0 ? "today" : away === 1 ? "tomorrow" : `in ${away} days`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <TaskDialog
        draft={draft}
        onClose={() => setDraft(null)}
        onSave={saveDraft}
        onDelete={(id) => {
          taskM.remove.mutate(id, { onSuccess: () => toast.success("Removed.") });
          setDraft(null);
        }}
      />
    </AppShell>
  );
}

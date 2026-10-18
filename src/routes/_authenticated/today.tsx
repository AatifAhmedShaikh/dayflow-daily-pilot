import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { Launchpad } from "@/components/dayflow/Launchpad";
import { ModePanel, ModeSwitcher } from "@/components/dayflow/ModePanel";
import { MoodCard } from "@/components/dayflow/MoodCard";
import { PersonalStrip } from "@/components/dayflow/PersonalStrip";
import { DayChips } from "@/components/dayflow/DayChips";
import { Shutdown, closedKey } from "@/components/dayflow/Shutdown";
import { useRunningTask, useLiveActions } from "@/lib/live-tasks";
import { Stepper } from "@/components/dayflow/Stepper";
import { Timeline } from "@/components/dayflow/Timeline";
import {
  TaskDialog,
  draftFromTask,
  draftPayload,
  emptyDraft,
  type TaskDraft,
} from "@/components/dayflow/TaskDialog";
import {
  useBlocks,
  useCalendarEvents,
  useDeadlines,
  useFocusRange,
  useGoals,
  useHolidays,
  useHabits,
  useLogHabit,
  useMoods,
  useOverdueTasks,
  usePlanTasks,
  usePrefs,
  useProfile,
  useSuggestionMutations,
  useSuggestions,
  useTaskMutations,
  useTasks,
  useUi,
  type Suggestion,
  type Task,
} from "@/lib/api";
import { computeBalance } from "@/lib/balance";
import { buildBriefing, type Mission } from "@/lib/briefing";
import { asBlocks, eventsOn, isCalendarBlock } from "@/lib/calendar";
import { holidaysOn } from "@/lib/holidays";
import { categoryPayload, useCategories } from "@/lib/categories";
import { shows } from "@/lib/modes";
import { analyzeMood, type MoodAction } from "@/lib/mood";
import { callName, cheer, daySummary, greetingLine } from "@/lib/personal";
import { planDay } from "@/lib/suggestions.functions";
import {
  blocksForDate,
  buildTimeline,
  currentAndNext,
  freeGaps,
  nextFreeSlot,
  type Gap,
} from "@/lib/scheduler";
import {
  addDays,
  daysUntil,
  fmtDuration,
  fmtTime,
  fromMinutes,
  isoDate,
  longDate,
  nowMinutes,
  toMinutes,
  weekStart,
} from "@/lib/time";

export const Route = createFileRoute("/_authenticated/today")({
  validateSearch: (search: Record<string, unknown>): { date?: string } =>
    typeof search["date"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search["date"])
      ? { date: search["date"] }
      : {},
  head: () => ({
    meta: [
      { title: "Today | DayFlow" },
      { name: "description", content: "Your day, planned around the things you can't move." },
      { property: "og:title", content: "Today | DayFlow" },
      {
        property: "og:description",
        content: "Your day, planned around the things you can't move.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TodayPage,
});

function TodayPage() {
  const search = Route.useSearch();
  const [date, setDate] = useState(search.date ?? isoDate());
  const [now, setNow] = useState<number | null>(null);
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    setNow(nowMinutes());
    const id = setInterval(() => setNow(nowMinutes()), 60_000);
    return () => clearInterval(id);
  }, []);

  const qc = useQueryClient();
  const profile = useProfile();
  const prefs = usePrefs();
  const blocks = useBlocks();
  const calendar = useCalendarEvents(date, addDays(date, 2));
  const holidayQ = useHolidays(date, addDays(date, 8));
  const holidaysToday = useMemo(
    () => holidaysOn(holidayQ.holidays, date),
    [holidayQ.holidays, date],
  );
  const tasks = useTasks(date);
  const recentTasks = useTasks(addDays(date, -13), date);
  const suggestions = useSuggestions(date);
  const deadlines = useDeadlines(date);
  const planTasks = usePlanTasks();
  const moods = useMoods(addDays(date, -13), date);
  const habits = useHabits(addDays(date, -13), date);
  const week = weekStart(date);
  const goals = useGoals(week);
  const weekTasks = useTasks(week, addDays(week, 6));
  const weekHabits = useHabits(week, addDays(week, 6));
  const weekFocus = useFocusRange(week, addDays(week, 6));
  const overdue = useOverdueTasks(date);
  const tomorrowTasks = useTasks(addDays(date, 1));
  const categories = useCategories();
  const { ui } = useUi();
  const mode = ui.mode;

  const runningTask = useRunningTask();
  const live = useLiveActions();
  const taskM = useTaskMutations();
  const sugM = useSuggestionMutations();
  const logHabit = useLogHabit();

  const isToday = date === isoDate();

  useEffect(() => {
    try {
      setClosed(localStorage.getItem(closedKey(date)) === "1");
    } catch {
      setClosed(false);
    }
  }, [date, shutdownOpen]);
  const name = callName(profile.data);
  const wake = fmtTime(profile.data?.wake_time) || "07:00";
  const sleep = fmtTime(profile.data?.sleep_time) || "23:00";

  // the timetable plus their own Google Calendar, if they've switched it on
  const calendarToday = useMemo(() => eventsOn(calendar.events, date), [calendar.events, date]);
  const dayBlocks = useMemo(
    () =>
      [...blocksForDate(blocks.data ?? [], date), ...asBlocks(calendarToday, date)].sort(
        (a, b) => toMinutes(a.start_time) - toMinutes(b.start_time),
      ),
    [blocks.data, calendarToday, date],
  );
  const tomorrowBlocks = useMemo(() => {
    const d = addDays(date, 1);
    return [...blocksForDate(blocks.data ?? [], d), ...asBlocks(eventsOn(calendar.events, d), d)];
  }, [blocks.data, calendar.events, date]);
  const pendingSuggestions = useMemo(
    () => (suggestions.data ?? []).filter((s) => s.status === "pending"),
    [suggestions.data],
  );
  const entries = useMemo(
    () => buildTimeline(dayBlocks, tasks.data ?? [], pendingSuggestions, wake, sleep),
    [dayBlocks, tasks.data, pendingSuggestions, wake, sleep],
  );
  const { current, next } = useMemo(() => currentAndNext(entries, now ?? 0), [entries, now]);
  const comingUp = entries
    .filter((e) => (e.kind === "fixed" || e.kind === "task") && e.status !== "done")
    .filter((e) => now !== null && !e.anytime && e.start > now)
    .slice(0, 4);
  const mood = useMemo(
    () =>
      analyzeMood({
        moods: moods.data ?? [],
        habits: habits.data ?? [],
        tasks: recentTasks.data ?? [],
        blocks: blocks.data ?? [],
        today: date,
      }),
    [moods.data, habits.data, recentTasks.data, blocks.data, date],
  );

  const balance = useMemo(
    () =>
      computeBalance(goals.data ?? [], weekTasks.data ?? [], weekHabits.data ?? [], {
        week,
        today: date,
        focus: weekFocus.data ?? [],
      }),
    [goals.data, weekTasks.data, weekHabits.data, weekFocus.data, week, date],
  );
  const briefing = useMemo(
    () =>
      isToday && now !== null
        ? buildBriefing({
            date,
            now,
            tasks: tasks.data ?? [],
            overdue: overdue.data ?? [],
            dayBlocks,
            deadlines: deadlines.data ?? [],
            balance,
            mood,
            holidays: holidayQ.holidays,
            wake,
            sleep,
            name: (k) => categories.find(k).name,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      isToday,
      now,
      date,
      tasks.data,
      overdue.data,
      dayBlocks,
      deadlines.data,
      balance,
      mood,
      wake,
      sleep,
      categories.items,
      holidayQ.holidays,
    ],
  );

  /* ---- the suggestion engine runs on the server; once per day unless asked again ---- */
  const engine = useMutation({
    mutationFn: (fresh: boolean) =>
      planDay({
        data: {
          date,
          now: date === isoDate() ? nowMinutes() : null,
          tz: new Date().getTimezoneOffset(),
          fresh,
          busy: calendarToday.flatMap((e) =>
            e.start === null || e.end === null ? [] : [{ ...e, start: e.start, end: e.end }],
          ),
        },
      }),
    onSuccess: (res, fresh) => {
      setEngineNote(res.note);
      qc.invalidateQueries({ queryKey: ["suggestions"] });
      if (fresh)
        toast.success(
          res.count
            ? "Fresh suggestions are on your timeline."
            : "Your day looks full. Nothing new to suggest.",
        );
    },
    onError: (e, fresh) => {
      if (fresh) toast.error(e.message);
    },
  });
  const planned = useRef(new Set<string>());
  useEffect(() => {
    // past days are history; far-off days get planned when they're closer
    if (
      !profile.data?.onboarded ||
      date < isoDate() ||
      date > addDays(isoDate(), 7) ||
      planned.current.has(date) ||
      calendar.isLoading
    )
      return;
    planned.current.add(date);
    engine.mutate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, profile.data?.onboarded, calendar.isLoading]);

  /* ---------------- actions ---------------- */

  const busyFromSuggestions = (except?: string): Gap[] =>
    pendingSuggestions
      .filter((s) => s.id !== except && s.start_time && s.end_time)
      .map((s) => ({ start: toMinutes(s.start_time), end: toMinutes(s.end_time) }));

  function saveDraft(d: TaskDraft) {
    if (d.start_time >= d.end_time) {
      toast.error("The end time needs to be after the start time.");
      return;
    }
    const payload = draftPayload(d);
    if (d.id) {
      taskM.update.mutate(
        { id: d.id, ...payload },
        { onSuccess: () => toast.success("Updated."), onError: (e) => toast.error(e.message) },
      );
    } else {
      taskM.create.mutate(
        { ...payload, source: "manual", status: "planned" },
        {
          onSuccess: () =>
            toast.success(
              payload.date === date ? "Added to your day." : `Added to ${longDate(payload.date)}.`,
            ),
          onError: (e) => toast.error(e.message),
        },
      );
    }
    setDraft(null);
  }

  function toggleDone(t: Task) {
    const finishing = t.status !== "done";
    taskM.update.mutate(
      { id: t.id, status: finishing ? "done" : "planned" },
      {
        onSuccess: () => {
          if (!finishing) return;
          const all = tasks.data ?? [];
          const done = all.filter((x) => x.status === "done" || x.id === t.id).length;
          toast.success(cheer(done, all.length, name));
        },
      },
    );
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
        onError: (e) => toast.error(e.message),
      },
    );
  }

  /** Snooze moves it to the next free stretch later today; if there isn't one, it's tucked away. */
  function snooze(s: Suggestion) {
    const length =
      s.start_time && s.end_time ? toMinutes(s.end_time) - toMinutes(s.start_time) : 45;
    const after = Math.max(isToday ? (now ?? 0) : 0, s.end_time ? toMinutes(s.end_time) : 0);
    const slot = nextFreeSlot(
      dayBlocks,
      tasks.data ?? [],
      wake,
      sleep,
      length,
      after,
      busyFromSuggestions(s.id),
    );
    if (slot) {
      sugM.update.mutate(
        { id: s.id, start_time: slot.start, end_time: slot.end },
        { onSuccess: () => toast(`Moved to ${slot.start}.`) },
      );
    } else {
      sugM.setStatus.mutate(
        { id: s.id, status: "snoozed" },
        { onSuccess: () => toast("No room later today, so it's tucked away.") },
      );
    }
  }

  function planMission(m: Mission) {
    const slot = nextFreeSlot(
      dayBlocks,
      tasks.data ?? [],
      wake,
      sleep,
      45,
      isToday ? now : null,
      busyFromSuggestions(),
    );
    const d = emptyDraft(date, slot?.start, slot?.end);
    setDraft({ ...d, title: m.title, priority: 1 });
  }

  function addMoodAction(a: MoodAction) {
    const slot = nextFreeSlot(
      dayBlocks,
      tasks.data ?? [],
      wake,
      sleep,
      a.minutes,
      isToday ? now : null,
      busyFromSuggestions(),
    );
    if (!slot) {
      toast.error("There's no free gap left today. Maybe swap something out?");
      return;
    }
    taskM.create.mutate(
      {
        title: a.title,
        description: a.description,
        date,
        start_time: slot.start,
        end_time: slot.end,
        ...categoryPayload(a.category_key),
        source: "manual",
        status: "planned",
      },
      {
        onSuccess: () => toast.success(`Added at ${slot.start}.`),
        onError: (e) => toast.error(e.message),
      },
    );
  }

  function nudge(t: Task, minutes: number) {
    if (!t.start_time || !t.end_time) return;
    const start = toMinutes(t.start_time) + minutes;
    const end = toMinutes(t.end_time) + minutes;
    if (start < 0 || end > 24 * 60 - 1) return;
    if (dayBlocks.some((b) => start < toMinutes(b.end_time) && end > toMinutes(b.start_time))) {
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
    if (dayBlocks.some((b) => start < toMinutes(b.end_time) && end > toMinutes(b.start_time))) {
      toast.error("That would overlap something fixed.");
      return;
    }
    taskM.update.mutate({ id: t.id, end_time: fromMinutes(end) });
  }

  const habit = (type: "water" | "exercise" | "sleep") =>
    Number((habits.data ?? []).find((h) => h.date === date && h.type === type)?.value ?? 0);
  const waterTarget = Number(
    ((prefs.data?.wellness_preferences ?? {}) as Record<string, unknown>)["water_target_ml"] ??
      2000,
  );
  const soon = (deadlines.data ?? []).slice(0, 3);

  const exam =
    (deadlines.data ?? []).find((d) => d.type === "exam" && daysUntil(d.date, date) <= 14) ??
    (deadlines.data ?? []).find((d) => daysUntil(d.date, date) <= 7);
  const examSessions = (planTasks.data ?? []).filter((t) => exam && t.deadline_id === exam.id);
  const examToday = examSessions.filter((t) => t.date === date && t.status !== "done");

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          eyebrow={isToday ? longDate(date) : "Planning ahead"}
          title={isToday ? greetingLine(now ?? 9 * 60, name) : longDate(date)}
          subtitle={
            isToday && now !== null && !tasks.isLoading && !blocks.isLoading
              ? daySummary({ entries, now, date, deadlines: deadlines.data ?? [] })
              : undefined
          }
        />

        {isToday && now !== null && !recentTasks.isLoading && (
          <PersonalStrip
            name={name}
            date={date}
            now={now}
            recent={recentTasks.data ?? []}
            focus={weekFocus.data ?? []}
            freeToday={freeGaps(dayBlocks, tasks.data ?? [], wake, sleep, 60, { after: now })}
            balance={balance}
            allDay={calendarToday.filter((e) => e.start === null)}
            holidays={holidaysToday}
            onProtect={(start, end) =>
              setDraft({
                ...emptyDraft(date, fromMinutes(start), fromMinutes(end)),
                title: "Focus block",
                category: "study",
                category_key: "study",
                priority: 1,
              })
            }
          />
        )}
        {!isToday && (
          <DayChips
            holidays={holidaysToday}
            allDay={calendarToday.filter((e) => e.start === null)}
          />
        )}
        {calendar.error && (
          <p className="rounded-xl bg-rose/10 px-3 py-2 text-[13px]">
            Couldn't read your Google Calendar: {calendar.error.message}{" "}
            <Link to="/settings" className="underline">
              Check the link
            </Link>
          </p>
        )}

        <ModeSwitcher />

        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setDate(addDays(date, -1))}>
            ← Previous
          </DFButton>
          {!isToday && (
            <DFButton variant="quiet" size="sm" onClick={() => setDate(isoDate())}>
              Today
            </DFButton>
          )}
          <DFButton variant="quiet" size="sm" onClick={() => setDate(addDays(date, 1))}>
            Next →
          </DFButton>
          {isToday && (
            <DFButton
              size="sm"
              variant={closed ? "ghost" : now !== null && now >= 17 * 60 ? "solid" : "outline"}
              className="ml-auto"
              onClick={() => setShutdownOpen(true)}
            >
              {closed ? "Day closed ✓" : "Close the day"}
            </DFButton>
          )}
        </div>

        {isToday &&
          now !== null &&
          now >= 18 * 60 &&
          !closed &&
          (tasks.data ?? []).some((t) => t.status !== "skipped") && (
            <section
              aria-label="Evening wrap-up"
              className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-ink bg-sky/10 p-5"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-extrabold">
                  Ready to wrap up{name ? `, ${name}` : ""}?
                </span>
                <span className="block text-[14px] text-inksoft">
                  {(() => {
                    const list = (tasks.data ?? []).filter((t) => t.status !== "skipped");
                    const done = list.filter((t) => t.status === "done").length;
                    return done === list.length
                      ? `Everything's done today. Set tomorrow's priorities and switch off.`
                      : `You finished ${done} of ${list.length} today. Two minutes to close the day and you're free.`;
                  })()}
                </span>
              </span>
              <DFButton onClick={() => setShutdownOpen(true)}>Close the day</DFButton>
            </section>
          )}

        {briefing && !tasks.isLoading && !blocks.isLoading && (
          <Launchpad
            briefing={briefing}
            date={date}
            now={now ?? 0}
            name={name}
            onToggleDone={toggleDone}
            onPlanMission={planMission}
            onStart={(t) =>
              live.mutate(
                { task: t, action: "start" },
                {
                  onSuccess: () => toast.success(`Started ${t.title}.`),
                  onError: (e) => toast.error(e.message),
                },
              )
            }
          />
        )}

        <ModePanel
          mode={mode}
          date={date}
          tasks={tasks.data ?? []}
          deadlines={deadlines.data ?? []}
          habits={habits.data ?? []}
          balance={balance}
          onToggleDone={toggleDone}
        />

        {isToday && now !== null && (!runningTask.data || comingUp.length > 0) && (
          <section
            aria-label="Your schedule"
            className="rounded-2xl border-2 border-ink bg-olive/8 p-5"
          >
            {!runningTask.data && (
              <>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-olive">
                  Right now
                </p>
                <p className="mt-1.5 text-[20px] font-extrabold leading-snug">
                  {current
                    ? current.title
                    : comingUp.length
                      ? "Free time"
                      : "The rest of today is yours"}
                </p>
                <p className="mt-0.5 text-[14px] text-inksoft tnum">
                  {current
                    ? `Until ${fromMinutes(current.end)} · ${fmtDuration(current.end - now)} left`
                    : next
                      ? `${fmtDuration(next.start - now)} until ${next.title}`
                      : "Nothing else is scheduled."}
                </p>
              </>
            )}
            {comingUp.length > 0 && (
              <>
                <p
                  className={`text-[11px] font-bold uppercase tracking-[0.16em] text-inksoft ${runningTask.data ? "" : "mt-4"}`}
                >
                  Coming up today
                </p>
                <ol className="mt-1 divide-y divide-ink/10">
                  {comingUp.map((e) => (
                    <li key={e.id} className="flex items-baseline gap-3 py-2">
                      <span className="w-[46px] shrink-0 text-[14px] font-bold tnum">
                        {fromMinutes(e.start)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                        {e.title}
                        {e.kind === "fixed" && (
                          <span className="ml-1.5 text-[12px] font-normal text-inksoft">
                            {e.block && isCalendarBlock(e.block) ? "Google" : "fixed"}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[12px] text-inksoft tnum">
                        in {fmtDuration(e.start - now)}
                      </span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
        )}

        <section>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
              Your day
            </h2>
            {date >= isoDate() && (
              <DFButton
                size="sm"
                variant="quiet"
                disabled={engine.isPending}
                onClick={() => engine.mutate(true)}
              >
                {engine.isPending ? "Looking at your free time…" : "New suggestions"}
              </DFButton>
            )}
          </div>
          {engineNote && <p className="mb-2 text-[12px] text-inksoft">{engineNote}</p>}
          {tasks.isLoading || blocks.isLoading ? (
            <p className="py-8 text-[14px] text-inksoft">Putting your day together…</p>
          ) : (
            <Timeline
              entries={entries}
              now={isToday ? now : null}
              onToggleDone={toggleDone}
              onEditTask={(t) => setDraft(draftFromTask(t))}
              onNudgeTask={nudge}
              onResizeTask={resize}
              onAccept={accept}
              onSnooze={snooze}
              onDismiss={(s) => sugM.setStatus.mutate({ id: s.id, status: "dismissed" })}
              onRestoreTask={(t) =>
                taskM.update.mutate(
                  { id: t.id, status: "planned" },
                  { onSuccess: () => toast(`${t.title} is back on today.`) },
                )
              }
              onPlanGap={(start, end) =>
                setDraft(
                  emptyDraft(date, fromMinutes(start + 10), fromMinutes(Math.min(end, start + 70))),
                )
              }
              onStartTask={
                isToday
                  ? (t) =>
                      live.mutate(
                        { task: t, action: "start" },
                        {
                          onSuccess: () => toast.success(`Started ${t.title}.`),
                          onError: (e) => toast.error(e.message),
                        },
                      )
                  : undefined
              }
            />
          )}
        </section>

        {exam && shows(mode, "exam") && (
          <section className="rounded-2xl border-2 border-ink bg-cream p-5" aria-label="Exam mode">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-rose">Exam mode</p>
            <p className="mt-1.5 text-[19px] font-extrabold leading-snug">
              {exam.title}{" "}
              {(() => {
                const away = daysUntil(exam.date, date);
                return away === 0 ? "is today" : away === 1 ? "is tomorrow" : `in ${away} days`;
              })()}
            </p>
            {examSessions.length ? (
              <>
                <p className="mt-1 text-[14px] text-inksoft">
                  {examSessions.filter((t) => t.status === "done").length} of {examSessions.length}{" "}
                  revision sessions done.
                </p>
                {examToday.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-[14px] tnum">
                    {examToday.map((t) => (
                      <li key={t.id}>
                        {fmtTime(t.start_time)} · {t.title.replace(`${exam.title} · `, "")}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="mt-1 text-[14px] text-inksoft">
                No revision plan yet. DayFlow can spread it around your timetable.
              </p>
            )}
            <Link
              to="/month"
              search={{ plan: exam.id }}
              className="mt-3 inline-flex h-9 items-center rounded-full border-2 border-ink px-3.5 text-[13px] font-semibold hover:bg-ink/5"
            >
              {examSessions.length ? "Adjust the plan" : "Plan revision"}
            </Link>
          </section>
        )}

        <section className="grid gap-4 sm:grid-cols-2">
          {shows(mode, "mood") && (
            <MoodCard
              name={name}
              date={date}
              today={(moods.data ?? []).find((m) => m.date === date)}
              report={mood}
              onAdd={date >= isoDate() ? addMoodAction : null}
            />
          )}

          {shows(mode, "log") && (
            <div className="rounded-2xl border border-line bg-cream p-5">
              <h2 className="text-[16px] font-extrabold">Quick log</h2>
              <div className="mt-3 space-y-3">
                <Stepper
                  label="Water"
                  value={habit("water")}
                  step={250}
                  max={9000}
                  unit="ml"
                  onChange={(value) => logHabit.mutate({ date, type: "water", value })}
                />
                <div
                  role="progressbar"
                  aria-label="Water target progress"
                  aria-valuenow={habit("water")}
                  aria-valuemax={waterTarget}
                  className="h-2 overflow-hidden rounded-full bg-line"
                >
                  <div
                    className="h-full rounded-full bg-olive"
                    style={{
                      width: `${Math.min(100, (habit("water") / Math.max(1, waterTarget)) * 100)}%`,
                    }}
                  />
                </div>
                <p className="text-[12px] text-inksoft">
                  {habit("water")} / {waterTarget} ml
                </p>
                <Stepper
                  label="Exercise"
                  value={habit("exercise")}
                  max={10}
                  unit="sessions"
                  onChange={(value) => logHabit.mutate({ date, type: "exercise", value })}
                />
                <Stepper
                  label="Sleep last night"
                  value={habit("sleep")}
                  step={0.5}
                  max={16}
                  unit="hours"
                  onChange={(value) => logHabit.mutate({ date, type: "sleep", value })}
                />
              </div>
            </div>
          )}
        </section>

        {soon.length > 0 && shows(mode, "soon") && (
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
                Coming up
              </h2>
              <Link to="/deadlines" className="text-[13px] font-semibold text-olive underline">
                All deadlines
              </Link>
            </div>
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

      <Shutdown
        open={shutdownOpen}
        onClose={() => setShutdownOpen(false)}
        date={date}
        name={name}
        tasks={tasks.data ?? []}
        tomorrowBlocks={tomorrowBlocks}
        tomorrowTasks={tomorrowTasks.data ?? []}
        wake={wake}
        sleep={sleep}
      />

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

import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { ShareDay } from "@/components/dayflow/ShareDay";
import { DFButton } from "@/components/dayflow/Button";
import { Launchpad } from "@/components/dayflow/Launchpad";
import { ModePanel, ModeSwitcher } from "@/components/dayflow/ModePanel";
import { BalanceExams } from "@/components/dayflow/ExamPlanner";
import { MoodCard } from "@/components/dayflow/MoodCard";
import { NotificationNudge } from "@/components/dayflow/NotificationNudge";
import { GuestNudge } from "@/components/dayflow/GuestNudge";
import { QuickCapture, SomedayList } from "@/components/dayflow/QuickCapture";
import { GettingStarted } from "@/components/dayflow/GettingStarted";
import { Intention, PersonalStrip } from "@/components/dayflow/PersonalStrip";
import { DayChips } from "@/components/dayflow/DayChips";
import { Shutdown, closedKey } from "@/components/dayflow/Shutdown";
import { useRunningTask, useLiveActions } from "@/lib/live-tasks";
import { useClock, useFollowing } from "@/hooks/useClock";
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
  usePlanTasks,
  usePrefs,
  useProfile,
  useSuggestionMutations,
  useSuggestions,
  useTaskMutations,
  useTasks,
  useUi,
  useUpdateUi,
  type Suggestion,
  type Task,
  useHistory,
  useOwn,
} from "@/lib/api";
import { realDurations } from "@/lib/analytics";
import { computeBalance } from "@/lib/balance";
import { buildBriefing, type Mission } from "@/lib/briefing";
import { asBlocks, eventsOn } from "@/lib/calendar";
import { holidaysOn } from "@/lib/holidays";
import { readWellness, targetProgress } from "@/lib/wellness";
import { categoryPayload, useCategories } from "@/lib/categories";
import { MODES, shows, zoneShift, hoursOn } from "@/lib/modes";
import { deadlineRisks } from "@/lib/academics";
import { analyzeMood, energyLevel, type MoodAction } from "@/lib/mood";
import { callName, cheer, daySummary, greetingLine } from "@/lib/personal";
import { planDay } from "@/lib/suggestions.functions";
import {
  blocksForDate,
  buildTimeline,
  currentAndNext,
  dayLoad,
  freeGaps,
  shiftLater,
  spillOver,
  withTravel,
  nextFreeSlot,
  type Gap,
} from "@/lib/scheduler";
import {
  deviceZone,
  zoneOffset,
  addDays,
  daysUntil,
  fmtDuration,
  fmtTime,
  fromMinutes,
  longDate,
  toMinutes,
  weekStart,
} from "@/lib/time";
import { haptic } from "@/lib/haptics";
import { removeWithUndo, toastUndo } from "@/lib/undo";
import { TodayRoutines } from "@/components/dayflow/Routines";
import { WeatherLine } from "@/components/dayflow/Weather";
import { dateLabel, nextOccurrence } from "@/lib/life";
import { LoadingRows } from "@/components/dayflow/States";

export const Route = createFileRoute("/_authenticated/today")({
  // an explicit undefined replaces a bad value, which the router would otherwise keep as typed
  validateSearch: (search: Record<string, unknown>): { date?: string | undefined } => {
    const date = search["date"];
    const real =
      typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date;
    return { date: real ? date : undefined };
  },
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
  // follows the real date, so at midnight Today becomes the new day by itself
  const { today, now } = useClock();
  const [date, setDate] = useFollowing(today, search.date);
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [closed, setClosed] = useState(false);

  const qc = useQueryClient();
  const specialDates = useOwn("special_dates");
  const profile = useProfile();
  const prefs = usePrefs();
  const blocks = useBlocks();
  const calendar = useCalendarEvents(date, addDays(date, 2));
  const holidayQ = useHolidays(date, addDays(date, 8));
  const holidaysToday = useMemo(
    () => holidaysOn(holidayQ.holidays, date),
    [holidayQ.holidays, date],
  );
  const week = weekStart(date);
  // one read for every task list on this page — today, the last two weeks, this week,
  // tomorrow and what's overdue all come out of it, instead of asking for the same rows
  // five times. A day either side is included so a task shown in another time zone,
  // which can move it a day, isn't missed at the edges.
  const taskRange = useTasks(
    addDays(date, -15),
    addDays(week, 7) > addDays(date, 2) ? addDays(week, 7) : addDays(date, 2),
  );
  const taskSlices = useMemo(() => {
    const all = taskRange.data;
    const between = (from: string, to: string) =>
      all?.filter((t) => t.date >= from && t.date <= to);
    return {
      day: between(date, date),
      recent: between(addDays(date, -13), date),
      week: between(week, addDays(week, 6)),
      tomorrow: between(addDays(date, 1), addDays(date, 1)),
      overdue: all
        ?.filter(
          (t) =>
            t.date >= addDays(date, -14) &&
            t.date < date &&
            (t.status === "planned" || t.status === "paused"),
        )
        .sort((a, b) => b.date.localeCompare(a.date)),
    };
  }, [taskRange.data, date, week]);
  const tasks = { data: taskSlices.day, isLoading: taskRange.isLoading };
  const recentTasks = { data: taskSlices.recent, isLoading: taskRange.isLoading };
  const weekTasks = { data: taskSlices.week, isLoading: taskRange.isLoading };
  const tomorrowTasks = { data: taskSlices.tomorrow, isLoading: taskRange.isLoading };
  const overdue = { data: taskSlices.overdue, isLoading: taskRange.isLoading };
  const suggestions = useSuggestions(date);
  const deadlines = useDeadlines(date);
  const planTasks = usePlanTasks();
  const moods = useMoods(addDays(date, -13), date);
  // the same for habit logs: the last two weeks and this week in one read
  const habitRange = useHabits(addDays(date, -13), addDays(week, 6));
  const habitSlices = useMemo(
    () => ({
      recent: habitRange.data?.filter((h) => h.date <= date),
      week: habitRange.data?.filter((h) => h.date >= week),
    }),
    [habitRange.data, date, week],
  );
  const habits = { data: habitSlices.recent, isLoading: habitRange.isLoading };
  const weekHabits = { data: habitSlices.week, isLoading: habitRange.isLoading };
  const goals = useGoals(week);
  const weekFocus = useFocusRange(week, addDays(week, 6));
  const categories = useCategories();
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const mode = ui.mode;

  const runningTask = useRunningTask();
  const live = useLiveActions();
  const taskM = useTaskMutations();
  const sugM = useSuggestionMutations();
  const logHabit = useLogHabit();

  const isToday = date === today;

  useEffect(() => {
    try {
      setClosed(localStorage.getItem(closedKey(date)) === "1");
    } catch {
      setClosed(false);
    }
  }, [date, shutdownOpen]);
  const name = callName(profile.data);
  const { wake, sleep } = hoursOn(
    {
      wake: fmtTime(profile.data?.wake_time) || "07:00",
      sleep: fmtTime(profile.data?.sleep_time) || "23:00",
    },
    ui,
    date,
  );

  // the timetable plus their own Google Calendar, if they've switched it on
  const calendarToday = useMemo(() => eventsOn(calendar.events, date), [calendar.events, date]);
  // how long each kind of task really takes, from what's been finished lately; eight
  // weeks of history barely move in a day, so it's read again twice a day at most
  const history = useHistory(addDays(today, -56), today, { staleTime: 12 * 3600_000 });
  const usual = useMemo(() => {
    const by = new Map(realDurations(history.data?.tasks ?? []).map((r) => [r.key, r.actual]));
    return (t: Task) => by.get(t.category_key ?? t.category) ?? null;
  }, [history.data]);
  const dayBlocks = useMemo(
    () =>
      [
        ...withTravel(
          blocksForDate(blocks.data ?? [], date, zoneShift(ui, date)),
          ui.commute,
          ui.buffer,
        ),
        ...asBlocks(calendarToday, date),
      ].sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time)),
    [blocks.data, calendarToday, date, ui.commute, ui.buffer, ui.homeZone, ui.zoneView],
  );
  const tomorrowBlocks = useMemo(() => {
    const d = addDays(date, 1);
    return [
      ...withTravel(blocksForDate(blocks.data ?? [], d, zoneShift(ui, d)), ui.commute, ui.buffer),
      ...asBlocks(eventsOn(calendar.events, d), d),
    ];
  }, [blocks.data, calendar.events, date, ui.commute, ui.buffer, ui.homeZone, ui.zoneView]);
  const pendingSuggestions = useMemo(
    () => (suggestions.data ?? []).filter((s) => s.status === "pending"),
    [suggestions.data],
  );
  const entries = useMemo(
    () => buildTimeline(dayBlocks, tasks.data ?? [], pendingSuggestions, wake, sleep),
    [dayBlocks, tasks.data, pendingSuggestions, wake, sleep],
  );
  const { current, next } = useMemo(() => currentAndNext(entries, now ?? 0), [entries, now]);
  // on a low-energy day, plan for a bit less than the clock says is free
  const tired = energyLevel((moods.data ?? []).find((m) => m.date === date)?.energy) === "low";
  const load = useMemo(
    () =>
      dayLoad(
        dayBlocks,
        tasks.data ?? [],
        wake,
        sleep,
        isToday ? now : null,
        tired ? 0.8 : 1,
        usual,
      ),
    [dayBlocks, tasks.data, wake, sleep, isToday, now, tired, usual],
  );
  // late in the evening there's nothing useful to say about fitting more in
  const showLoad =
    load.over >= 30 && date >= today && (!isToday || (now !== null && now < toMinutes(sleep) - 60));
  function moveFlexible() {
    const to = addDays(date, 1);
    const moved = load.movable;
    Promise.all(moved.map((t) => taskM.update.mutateAsync({ id: t.id, date: to })))
      .then(() =>
        toastUndo(
          `Moved ${moved.length} flexible ${moved.length === 1 ? "task" : "tasks"} to ${longDate(to)}.`,
          () => Promise.all(moved.map((t) => taskM.update.mutateAsync({ id: t.id, date: t.date }))),
        ),
      )
      .catch((e: Error) => toast.error(e.message));
  }
  const currentPct =
    current && now !== null
      ? Math.min(
          100,
          Math.round(((now - current.start) / Math.max(1, current.end - current.start)) * 100),
        )
      : 0;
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
            usual,
            windows: {
              focus: ui.focusHours
                ? { from: toMinutes(ui.focusHours.from), to: toMinutes(ui.focusHours.to) }
                : null,
              lightFrom: ui.lightFrom ? toMinutes(ui.lightFrom) : null,
            },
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
      usual,
      ui.focusHours,
      ui.lightFrom,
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
          now: isToday ? now : null,
          tz: new Date().getTimezoneOffset(),
          zone: deviceZone(),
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
      date < today ||
      date > addDays(today, 7) ||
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
    haptic(finishing ? [12, 50, 20] : 10);
    const was = t.status;
    taskM.update.mutate(
      { id: t.id, status: finishing ? "done" : "planned" },
      {
        onSuccess: () => {
          if (!finishing) return;
          const all = tasks.data ?? [];
          const done = all.filter((x) => x.status === "done" || x.id === t.id).length;
          toastUndo(cheer(done, all.length, name), () =>
            taskM.update.mutate({ id: t.id, status: was }),
          );
        },
        onError: (e) => toast.error(e.message),
      },
    );
  }

  // choosing several tasks to finish, move or delete together
  const [picked, setPicked] = useState<Set<string> | null>(null);
  useEffect(() => setPicked(null), [date]);
  function bulk(action: "done" | "move" | "delete", to?: string) {
    const chosen = (tasks.data ?? []).filter((t) => picked?.has(t.id));
    setPicked(null);
    if (!chosen.length) return;
    const n = `${chosen.length} ${chosen.length === 1 ? "task" : "tasks"}`;
    if (action === "delete") {
      removeWithUndo({
        qc,
        queryKey: "tasks",
        id: chosen.map((t) => t.id),
        message: `Deleted ${n}.`,
        commit: () => Promise.all(chosen.map((t) => taskM.trash.mutateAsync(t.id))),
      });
      return;
    }
    const patch = (t: Task) =>
      action === "done" ? { id: t.id, status: "done" as const } : { id: t.id, date: to! };
    Promise.all(chosen.map((t) => taskM.update.mutateAsync(patch(t))))
      .then(() =>
        toastUndo(action === "done" ? `Marked ${n} done.` : `Moved ${n} to ${longDate(to!)}.`, () =>
          Promise.all(
            chosen.map((t) =>
              taskM.update.mutateAsync({ id: t.id, status: t.status, date: t.date }),
            ),
          ),
        ),
      )
      .catch((e: Error) => toast.error(e.message));
  }

  const risks = useMemo(
    () => (isToday ? deadlineRisks(deadlines.data ?? [], planTasks.data ?? [], date) : []),
    [isToday, deadlines.data, planTasks.data, date],
  );

  // running late: move what's still to come back, round anything fixed
  const laterToday =
    isToday && now !== null
      ? (tasks.data ?? []).filter(
          (t) => t.status === "planned" && t.start_time && toMinutes(t.start_time) >= now,
        ).length
      : 0;
  const running = runningTask.data;
  const overrun =
    isToday &&
    now !== null &&
    running?.date === date &&
    running.end_time &&
    toMinutes(running.end_time) < now - 4 &&
    laterToday > 0
      ? { title: running.title, by: Math.ceil((now - toMinutes(running.end_time)) / 5) * 5 }
      : null;
  /**
   * Re-plans the rest of the day: timed tasks after `from` move back by `by` minutes around
   * fixed commitments, and whatever no longer fits before bed goes into tomorrow's free time.
   * When a running task went over, its own end moves to now so it isn't counted twice.
   */
  function pushBack(by: number, from = now, overran?: Task) {
    if (now === null || from === null) return;
    const list = tasks.data ?? [];
    const shifted = shiftLater(list, dayBlocks, by, from, sleep);
    const tomorrow = addDays(date, 1);
    const spilled = spillOver(
      shifted
        .filter((c) => c.start_time === null)
        .map((c) => list.find((t) => t.id === c.id)!)
        .filter(Boolean),
      tomorrow,
      withTravel(
        blocksForDate(blocks.data ?? [], tomorrow, zoneShift(ui, tomorrow)),
        ui.commute,
        ui.buffer,
      ),
      tomorrowTasks.data ?? [],
      wake,
      sleep,
    );
    const changes: {
      id: string;
      date?: string;
      start_time: string | null;
      end_time: string | null;
    }[] = [
      ...shifted.filter((c) => c.start_time !== null),
      ...spilled,
      ...(overran
        ? [
            {
              id: overran.id,
              start_time: overran.start_time,
              end_time: fromMinutes(Math.ceil(now / 5) * 5),
            },
          ]
        : []),
    ];
    if (!changes.length) return;
    const was = new Map(list.map((t) => [t.id, t]));
    const moved = shifted.length - spilled.length;
    Promise.all(changes.map((c) => taskM.update.mutateAsync(c)))
      .then(() =>
        toastUndo(
          [
            moved > 0 && `Moved ${moved} ${moved === 1 ? "task" : "tasks"} later`,
            spilled.length > 0 &&
              `${spilled.length} ${spilled.length === 1 ? "didn't fit, so it's" : "didn't fit, so they're"} on tomorrow`,
          ]
            .filter(Boolean)
            .join(". ") + ".",
          () =>
            Promise.all(
              changes.map((c) =>
                taskM.update.mutateAsync({
                  id: c.id,
                  date: was.get(c.id)?.date ?? date,
                  start_time: was.get(c.id)?.start_time ?? null,
                  end_time: was.get(c.id)?.end_time ?? null,
                }),
              ),
            ),
        ),
      )
      .catch((e: Error) => toast.error(e.message));
  }

  // with automatic re-planning on, an overrun moves the day by itself, once per overrun
  const autoDone = useRef("");
  useEffect(() => {
    if (!ui.autoReplan || !overrun || !running || taskM.update.isPending) return;
    const key = `${running.id}:${running.end_time}`;
    if (autoDone.current === key) return;
    autoDone.current = key;
    pushBack(overrun.by, toMinutes(running.end_time), running);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.autoReplan, overrun?.by, running?.id, running?.end_time]);

  // timed tasks whose time is up but still open: ask rather than guess
  const finishedYet =
    isToday && now !== null
      ? (tasks.data ?? [])
          .filter(
            (t) =>
              t.status === "planned" &&
              !t.started_at &&
              t.start_time &&
              t.end_time &&
              toMinutes(t.end_time) <= now,
          )
          .sort((a, b) => toMinutes(b.end_time) - toMinutes(a.end_time))
          .slice(0, 3)
      : [];
  function notYet(t: Task) {
    const to = addDays(date, 1);
    const was = { date: t.date, start_time: t.start_time, end_time: t.end_time };
    taskM.update.mutate(
      { id: t.id, date: to, start_time: null, end_time: null },
      {
        onSuccess: () =>
          toastUndo(`Moved ${t.title} to tomorrow.`, () =>
            taskM.update.mutate({ id: t.id, ...was }),
          ),
        onError: (e) => toast.error(e.message),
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
    setDraft({
      ...d,
      ...(m.categoryKey ? categoryPayload(m.categoryKey) : {}),
      title: m.title,
      priority: 1,
    });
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

  const habit = (type: string) =>
    Number((habits.data ?? []).find((h) => h.date === date && h.type === type)?.value ?? 0);
  const targets = readWellness(prefs.data?.wellness_preferences);

  const exam =
    (deadlines.data ?? []).find((d) => d.type === "exam" && daysUntil(d.date, date) <= 14) ??
    (deadlines.data ?? []).find((d) => daysUntil(d.date, date) <= 7);
  const examSessions = (planTasks.data ?? []).filter((t) => exam && t.deadline_id === exam.id);
  // more than one exam in the next three weeks: offer one plan for all of them
  const upcomingExams = (deadlines.data ?? []).filter(
    (d) => d.type === "exam" && d.date > date && daysUntil(d.date, date) <= 21,
  );
  const examToday = examSessions.filter((t) => t.date === date && t.status !== "done");

  /** A new task in the next free hour of the day on screen. */
  function addInNextGap() {
    const slot = nextFreeSlot(
      dayBlocks,
      tasks.data ?? [],
      wake,
      sleep,
      60,
      isToday ? now : null,
      busyFromSuggestions(),
    );
    setDraft(emptyDraft(date, slot?.start, slot?.end));
  }

  // on a keyboard: ← → move a day, T comes back to today, N adds something
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (draft || shutdownOpen || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable], [role]"))
      return;
    const k = e.key.toLowerCase();
    if (k === "arrowleft") setDate(addDays(date, -1));
    else if (k === "arrowright") setDate(addDays(date, 1));
    else if (k === "t") setDate(today);
    else if (k === "n") addInNextGap();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => onKey.current(e);
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);

  // on a phone: swipe the timeline sideways to move a day
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const wrapUp =
    isToday &&
    now !== null &&
    now >= 18 * 60 &&
    !closed &&
    (tasks.data ?? []).some((t) => t.status !== "skipped");

  // Today stays calm: of the cards that need an answer, only the most pressing shows until asked
  const needs = [
    overrun && "overrun",
    finishedYet.length > 0 && "finished",
    showLoad && "load",
    risks.length > 0 && "risks",
    wrapUp && "wrap",
  ].filter(Boolean);
  const [allNeeds, setAllNeeds] = useState(false);
  const needShown = (key: string) => allNeeds || needs[0] === key;

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow={isToday ? longDate(date) : "Planning ahead"}
          title={isToday ? greetingLine(now ?? 9 * 60, name) : longDate(date)}
          subtitle={
            isToday && now !== null && !tasks.isLoading && !blocks.isLoading
              ? daySummary({
                  entries,
                  now,
                  date,
                  deadlines: deadlines.data ?? [],
                  student: profile.data?.role !== "professional",
                })
              : undefined
          }
        />

        {(isToday ||
          holidaysToday.length > 0 ||
          (specialDates.data ?? []).length > 0 ||
          calendarToday.length > 0) && (
          <div className="space-y-3">
            {isToday && <Intention date={date} name={name} />}
            <DayChips
              holidays={holidaysToday}
              allDay={[
                ...(specialDates.data ?? [])
                  .filter((d) => nextOccurrence(d.month, d.day, date) === date)
                  .map((d) => ({
                    id: `date:${d.id}`,
                    title: dateLabel(d, date),
                    location: null,
                    start: null,
                    end: null,
                  })),
                ...calendarToday.filter((e) => e.start === null),
              ]}
            />
          </div>
        )}
        <AwayFromHome date={date} />
        {calendar.error && (
          <p className="rounded-xl bg-rose/10 px-3 py-2 text-meta">
            Couldn't read your calendar: {calendar.error.message}{" "}
            <Link to="/settings" search={{ tab: "calendars" }} className="underline">
              Check the link
            </Link>
          </p>
        )}

        <div className="space-y-6 xl:grid xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start xl:gap-8 xl:space-y-0">
          <div className="min-w-0 space-y-6">
            <div className="flex items-center gap-2">
              <DFButton
                variant="quiet"
                size="icon"
                aria-label="Previous day"
                aria-keyshortcuts="ArrowLeft"
                title="Previous day (←)"
                onClick={() => setDate(addDays(date, -1))}
              >
                <ChevronLeft size={18} aria-hidden />
              </DFButton>
              {!isToday && (
                <DFButton variant="quiet" size="sm" onClick={() => setDate(today)}>
                  Today
                </DFButton>
              )}
              <DFButton
                variant="quiet"
                size="icon"
                aria-label="Next day"
                aria-keyshortcuts="ArrowRight"
                title="Next day (→)"
                onClick={() => setDate(addDays(date, 1))}
              >
                <ChevronRight size={18} aria-hidden />
              </DFButton>
              <span className="ml-auto" />
              <ShareDay date={date} />
              <ModeSwitcher compact />
              {/* closing only makes sense once the day is mostly done */}
              {isToday && !wrapUp && (closed || (now ?? 0) >= 17 * 60) && (
                <DFButton
                  size="sm"
                  variant={closed ? "ghost" : "quiet"}
                  onClick={() => setShutdownOpen(true)}
                >
                  {closed ? "Day closed ✓" : "Close the day"}
                </DFButton>
              )}
            </div>

            {mode !== "general" && (
              <p className="-mt-3 text-meta text-inksoft">
                {MODES.find((m) => m.key === mode)?.label} mode keeps Today to what matters for it
                {(() => {
                  const hidden = (
                    [
                      ["exam", "exam countdown"],
                      ["mood", "mood check-in"],
                      ["log", "quick log"],
                    ] as const
                  )
                    .filter(([k]) => !shows(mode, k))
                    .map(([, label]) => label);
                  return hidden.length
                    ? `, so the ${hidden.join(" and ")} ${hidden.length > 1 ? "are" : "is"} hidden`
                    : "";
                })()}
                .{" "}
                <button
                  onClick={() => updateUi.save({ mode: "general" })}
                  className="font-semibold text-ink underline"
                >
                  Show everything
                </button>
              </p>
            )}

            {isToday && now !== null && !runningTask.data && (
              <section
                aria-label="Right now"
                className="now-card relative overflow-hidden rounded-[28px] p-5 shadow-soft sm:p-7"
              >
                <p className="caps relative flex items-center gap-2 text-white/85">
                  <span className="size-2 rounded-full bg-white animate-pulse-ring" aria-hidden />
                  Right now
                </p>
                <p className="relative mt-2 font-display text-display font-extrabold tracking-[-0.03em] sm:text-display-lg">
                  {current ? current.title : next ? "Free time" : "The rest of today is yours"}
                </p>
                <p className="relative mt-1 text-body text-white/90 tnum">
                  {current
                    ? `Until ${fromMinutes(current.end)} · ${fmtDuration(current.end - now)} left`
                    : next
                      ? `${fmtDuration(next.start - now)} until ${next.title}${next.kind === "fixed" ? ` at ${fromMinutes(next.start)}` : ""}`
                      : "Nothing else is scheduled."}
                </p>
                {current && (
                  <div
                    role="progressbar"
                    aria-label={`${current.title} progress`}
                    aria-valuenow={currentPct}
                    className="relative mt-4 h-2 overflow-hidden rounded-full bg-white/20"
                  >
                    <div
                      className="h-full rounded-full bg-white transition-[width] duration-700 animate-fill"
                      style={{ width: `${currentPct}%` }}
                    />
                  </div>
                )}
                {laterToday > 0 && <RunningLate onPush={pushBack} />}
              </section>
            )}

            {briefing && !tasks.isLoading && !blocks.isLoading && (
              <Launchpad
                briefing={briefing}
                date={date}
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

            {/* the cards that need an answer: one at a time, most pressing first */}
            {overrun && needShown("overrun") && (
              <section
                aria-label="Running over"
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber/40 bg-amber/10 p-5"
              >
                <span className="min-w-[14rem] flex-1 text-body-sm">
                  <span className="block text-lead font-bold">
                    {overrun.title} is {fmtDuration(overrun.by)} over
                  </span>
                  Move the rest of today back so nothing gets squeezed? Anything that no longer fits
                  goes into tomorrow's free time.
                </span>
                <DFButton
                  size="sm"
                  onClick={() =>
                    running && pushBack(overrun.by, toMinutes(running.end_time), running)
                  }
                >
                  Push back {fmtDuration(overrun.by)}
                </DFButton>
                <label className="flex w-full items-center gap-2 text-meta text-inksoft">
                  <input
                    type="checkbox"
                    checked={ui.autoReplan}
                    onChange={(e) => updateUi.save({ autoReplan: e.target.checked })}
                    className="size-4 accent-[var(--olive)]"
                  />
                  Do this by itself whenever something runs over
                </label>
              </section>
            )}

            {finishedYet.length > 0 && needShown("finished") && (
              <section aria-label="Did you finish these?" className="card p-5">
                <p className="caps text-olive">Quick check-in</p>
                <ul className="mt-2 divide-y divide-line">
                  {finishedYet.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold">
                          Did you finish {t.title}?
                        </span>
                        <span className="block text-meta text-inksoft tnum">
                          Its time ended at {fmtTime(t.end_time)}.
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleDone(t)}
                        aria-label={`Yes, I finished ${t.title}`}
                        title="Yes, done"
                        className="grid size-10 shrink-0 place-items-center rounded-full bg-olive text-cream hover:bg-olive/90"
                      >
                        <Check size={18} aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => notYet(t)}
                        aria-label={`No, move ${t.title} to tomorrow`}
                        title="Not done, move to tomorrow"
                        className="grid size-10 shrink-0 place-items-center rounded-full border border-line text-rose hover:bg-rose/10"
                      >
                        <X size={18} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {showLoad && needShown("load") && (
              <section
                aria-label="Too much planned"
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber/40 bg-amber/10 p-5"
              >
                <span className="min-w-[14rem] flex-1">
                  <span className="block text-lead font-bold">
                    {isToday ? "The rest of today is overfull" : "This day is overfull"}
                  </span>
                  <span className="block text-body-sm text-inksoft">
                    About {fmtDuration(load.need)} planned, {fmtDuration(load.free)} free
                    {tired ? " for a low-energy day" : ""}.
                    {load.movable.length === 0 &&
                      " Nothing here is flexible, so moving something with a set time would help."}
                  </span>
                </span>
                {load.movable.length > 0 && (
                  <DFButton size="sm" onClick={moveFlexible}>
                    Move {load.movable.length} flexible{" "}
                    {load.movable.length === 1 ? "task" : "tasks"} to tomorrow
                  </DFButton>
                )}
              </section>
            )}

            {risks.length > 0 && needShown("risks") && (
              <section
                aria-label="Deadlines at risk"
                className="rounded-2xl border border-rose/30 bg-rose/8 p-5"
              >
                <p className="caps text-rose">At risk</p>
                <ul className="mt-2 space-y-1.5">
                  {risks.slice(0, 3).map((r) => (
                    <li key={r.deadline.id} className="text-body-sm">
                      <span className="font-semibold">{r.deadline.title}</span>: {r.reason}.
                    </li>
                  ))}
                </ul>
                <Link
                  to="/deadlines"
                  className="mt-3 inline-block text-meta font-semibold underline"
                >
                  Open Deadlines
                </Link>
              </section>
            )}

            {wrapUp && needShown("wrap") && (
              <section
                aria-label="Evening wrap-up"
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-sky/30 bg-sky/10 p-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-lead font-bold">
                    Ready to wrap up{name ? `, ${name}` : ""}?
                  </span>
                  <span className="block text-body-sm text-inksoft">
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
            {needs.length > 1 && !allNeeds && (
              <button
                type="button"
                onClick={() => setAllNeeds(true)}
                className="-mt-2 text-left text-body-sm font-semibold text-olive underline"
              >
                {needs.length - 1 === 1
                  ? "1 more thing needs a look"
                  : `${needs.length - 1} more things need a look`}
              </button>
            )}

            {isToday && now !== null && (
              <TodayRoutines date={date} minute={now} wake={wake} sleep={sleep} />
            )}

            {isToday && <NotificationNudge name={name} />}
            {isToday && (
              <GuestNudge
                worthKeeping={
                  (blocks.data ?? []).length > 0 ||
                  (recentTasks.data ?? []).length > 0 ||
                  (tasks.data ?? []).length > 0
                }
              />
            )}
            {isToday && !blocks.isLoading && !recentTasks.isLoading && (
              <GettingStarted
                hasTimetable={(blocks.data ?? []).length > 0}
                hasTask={
                  (recentTasks.data ?? []).length > 0 || (tomorrowTasks.data ?? []).length > 0
                }
                hasCalendar={!!ui.calendar || !!ui.outlook}
                onAddTask={() =>
                  document
                    .querySelector<HTMLInputElement>('input[aria-label="Add a task"]')
                    ?.focus()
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

            <section
              onTouchStart={(e) => {
                const t = e.touches[0];
                // the far left edge belongs to the phone's own back gesture
                swipe.current = t && t.clientX > 24 ? { x: t.clientX, y: t.clientY } : null;
              }}
              onTouchEnd={(e) => {
                const from = swipe.current;
                const t = e.changedTouches[0];
                swipe.current = null;
                if (!from || !t) return;
                const dx = t.clientX - from.x;
                if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(t.clientY - from.y)) return;
                haptic(8);
                setDate(addDays(date, dx < 0 ? 1 : -1));
              }}
            >
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h2 className="caps text-inksoft">Your day</h2>
                <span className="flex-1" />
                {(tasks.data ?? []).length > 1 && (
                  <DFButton
                    size="sm"
                    variant="quiet"
                    aria-pressed={!!picked}
                    onClick={() => setPicked(picked ? null : new Set())}
                  >
                    {picked ? "Cancel" : "Select"}
                  </DFButton>
                )}
                {date >= today && !picked && (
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
              {engineNote && <p className="mb-2 text-caption text-inksoft">{engineNote}</p>}
              {picked && (
                <BulkBar
                  count={picked.size}
                  date={date}
                  onDone={() => bulk("done")}
                  onMove={(to) => bulk("move", to)}
                  onDelete={() => bulk("delete")}
                />
              )}
              {date >= today && <QuickCapture date={date} today={today} />}
              {tasks.isLoading || blocks.isLoading ? (
                <LoadingRows label="Putting your day together" rows={4} />
              ) : (
                <Timeline
                  selected={picked ?? undefined}
                  onSelect={(t) => {
                    const next = new Set(picked);
                    if (next.has(t.id)) next.delete(t.id);
                    else next.add(t.id);
                    setPicked(next);
                  }}
                  entries={entries}
                  now={isToday ? now : null}
                  onToggleDone={toggleDone}
                  onEditTask={(t) => setDraft(draftFromTask(t))}
                  onNudgeTask={nudge}
                  onResizeTask={resize}
                  onAccept={accept}
                  onSnooze={snooze}
                  onDismiss={(s) =>
                    sugM.setStatus.mutate(
                      { id: s.id, status: "dismissed" },
                      {
                        onSuccess: () =>
                          toastUndo(`Dismissed ${s.title}.`, () =>
                            sugM.setStatus.mutate({ id: s.id, status: "pending" }),
                          ),
                      },
                    )
                  }
                  onMoveTask={(t, to) =>
                    taskM.update.mutate(
                      { id: t.id, date: to },
                      {
                        onSuccess: () =>
                          toastUndo(`Moved ${t.title} to ${longDate(to)}.`, () =>
                            taskM.update.mutate({ id: t.id, date: t.date }),
                          ),
                        onError: (e) => toast.error(e.message),
                      },
                    )
                  }
                  onDeleteTask={(t) =>
                    removeWithUndo({
                      qc,
                      queryKey: "tasks",
                      id: t.id,
                      message: `Removed ${t.title}.`,
                      commit: () => taskM.trash.mutateAsync(t.id),
                    })
                  }
                  onRestoreTask={(t) =>
                    taskM.update.mutate(
                      { id: t.id, status: "planned" },
                      { onSuccess: () => toast(`${t.title} is back on today.`) },
                    )
                  }
                  onPlanGap={(start, end) =>
                    setDraft(
                      emptyDraft(
                        date,
                        fromMinutes(start + 10),
                        fromMinutes(Math.min(end, start + 70)),
                      ),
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

            <SomedayList date={date} />
          </div>

          <aside className="min-w-0 space-y-6" aria-label="Check in">
            {date >= today && (
              <WeatherLine
                date={date}
                tasks={tasks.data ?? []}
                tomorrow={isToday ? tomorrowTasks.data : undefined}
                hour={isToday && now !== null ? Math.floor(now / 60) : 7}
              />
            )}
            {exam && shows(mode, "exam") && (
              <section className="card p-5" aria-label="Exam mode">
                <p className="caps text-rose">Exam mode</p>
                <p className="mt-1.5 text-title font-bold leading-snug">
                  {exam.title}{" "}
                  {(() => {
                    const away = daysUntil(exam.date, date);
                    return away === 0 ? "is today" : away === 1 ? "is tomorrow" : `in ${away} days`;
                  })()}
                </p>
                {examSessions.length ? (
                  <>
                    <p className="mt-1 text-body-sm text-inksoft">
                      {examSessions.filter((t) => t.status === "done").length} of{" "}
                      {examSessions.length} revision sessions done.
                    </p>
                    {examToday.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-body-sm tnum">
                        {examToday.map((t) => (
                          <li key={t.id}>
                            {fmtTime(t.start_time)} · {t.title.replace(`${exam.title} · `, "")}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-body-sm text-inksoft">
                    No revision plan yet. DayFlow can spread it around your timetable.
                  </p>
                )}
                {upcomingExams.length > 1 && (
                  <div className="mt-3">
                    <BalanceExams exams={upcomingExams} />
                  </div>
                )}
                <Link
                  to="/month"
                  search={{ plan: exam.id }}
                  className="mt-3 inline-flex h-9 items-center rounded-full border border-ink/25 px-3.5 text-meta font-semibold hover:bg-ink/5"
                >
                  {examSessions.length ? "Adjust the plan" : "Plan revision"}
                </Link>
              </section>
            )}

            {shows(mode, "mood") && (
              <MoodCard
                name={name}
                date={date}
                today={(moods.data ?? []).find((m) => m.date === date)}
                report={mood}
                onAdd={date >= today ? addMoodAction : null}
              />
            )}

            {shows(mode, "log") && (
              <div className="card p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-lead font-bold">Quick log</h2>
                  <Link
                    to="/settings"
                    hash="wellness"
                    className="text-caption text-inksoft underline"
                  >
                    Edit goals
                  </Link>
                </div>
                <ul className="mt-3 space-y-4">
                  {targets.map((t) => {
                    const done = targetProgress(t, weekHabits.data ?? [], date, week);
                    return (
                      <li key={t.key}>
                        <Stepper
                          label={t.key === "sleep" ? "Sleep last night" : t.name}
                          value={habit(t.key)}
                          step={t.step}
                          max={t.max}
                          unit={t.unit}
                          onChange={(value) => logHabit.mutate({ date, type: t.key, value })}
                        />
                        <div
                          role="progressbar"
                          aria-label={`${t.name} target progress`}
                          aria-valuenow={done}
                          aria-valuemax={t.target}
                          className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/8"
                        >
                          <div
                            className="h-full rounded-full bg-olive transition-[width]"
                            style={{ width: `${Math.min(100, (done / t.target) * 100)}%` }}
                          />
                        </div>
                        <p className="mt-1 text-caption text-inksoft tnum">
                          {done} / {t.target} {t.unit}{" "}
                          {t.per === "week"
                            ? "this week"
                            : t.key === "sleep"
                              ? "last night"
                              : "today"}
                          {done >= t.target && " ✓"}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {isToday && now !== null && (recentTasks.data ?? []).length > 0 && (
              <section>
                <h2 className="mb-2 caps text-inksoft">At a glance</h2>
                <PersonalStrip
                  name={name}
                  date={date}
                  now={now}
                  recent={recentTasks.data ?? []}
                  focus={weekFocus.data ?? []}
                  freeToday={freeGaps(dayBlocks, tasks.data ?? [], wake, sleep, 60, { after: now })}
                  balance={balance}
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
              </section>
            )}
          </aside>
        </div>
      </div>

      <Shutdown
        open={shutdownOpen}
        onClose={() => setShutdownOpen(false)}
        date={date}
        now={isToday ? now : null}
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
          removeWithUndo({
            qc,
            queryKey: "tasks",
            id,
            message: "Removed.",
            commit: () => taskM.trash.mutateAsync(id),
          });
          setDraft(null);
        }}
      />
    </AppShell>
  );
}

/** What to do with the tasks chosen in Select mode. */
function BulkBar({
  count,
  date,
  onDone,
  onMove,
  onDelete,
}: {
  count: number;
  date: string;
  onDone: () => void;
  onMove: (to: string) => void;
  onDelete: () => void;
}) {
  const [to, setTo] = useState(addDays(date, 1));
  const none = count === 0;
  return (
    <section
      aria-label="Selected tasks"
      className="sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-cream p-3 shadow-soft"
    >
      <span className="mr-auto text-body-sm font-semibold tnum">
        {none ? "Tick the tasks you want" : `${count} selected`}
      </span>
      <DFButton size="sm" variant="outline" disabled={none} onClick={onDone}>
        Mark done
      </DFButton>
      <span className="flex items-center gap-1">
        <input
          type="date"
          value={to}
          min={date}
          onChange={(e) => setTo(e.target.value)}
          aria-label="Move to"
          className="field-sm"
        />
        <DFButton size="sm" variant="outline" disabled={none || !to} onClick={() => onMove(to)}>
          Move
        </DFButton>
      </span>
      <DFButton size="sm" variant="danger" disabled={none} onClick={onDelete}>
        Delete
      </DFButton>
    </section>
  );
}

/** "Running late?" on the Right now card: push the rest of the day back. */
function RunningLate({ onPush }: { onPush: (minutes: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative mt-4 flex flex-wrap items-center gap-2 text-meta">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="font-semibold text-white/90 underline underline-offset-2"
      >
        Running late?
      </button>
      {open &&
        [15, 30, 60].map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setOpen(false);
              onPush(m);
            }}
            className="h-8 rounded-full border border-white/40 px-3 font-semibold text-white hover:bg-white/15"
          >
            Push back {m === 60 ? "1 hour" : `${m} min`}
          </button>
        ))}
    </div>
  );
}

const place = (zone: string) => zone.split("/").pop()!.replace(/_/g, " ");

/**
 * On a trip: the fixed week was set in another time zone. It's shown in local time unless
 * home times are chosen, and a move can be made permanent.
 */
function AwayFromHome({ date }: { date: string }) {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const [here, setHere] = useState<string | null>(null);
  useEffect(() => setHere(deviceZone()), []);
  if (!here || !ui.homeZone || ui.homeZone === here) return null;
  const diff = zoneOffset(here, date) - zoneOffset(ui.homeZone, date);
  if (!diff) return null;
  const local = ui.zoneView === "local";
  return (
    <section
      aria-label="Away from home"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-sky/40 bg-sky/10 px-4 py-3 text-body-sm"
    >
      <span className="min-w-[14rem] flex-1">
        You're in {place(here)}, {fmtDuration(Math.abs(diff))} {diff > 0 ? "ahead of" : "behind"}{" "}
        {place(ui.homeZone)}, where your fixed week is set.{" "}
        {local ? "It's shown in local time." : "It's shown in home time."}
      </span>
      <DFButton
        size="sm"
        variant="quiet"
        onClick={() => updateUi.save({ zoneView: local ? "home" : "local" })}
      >
        {local ? "Show home times" : "Show local times"}
      </DFButton>
      <DFButton
        size="sm"
        variant="ghost"
        onClick={() => updateUi.save({ homeZone: here, zoneView: "local" })}
      >
        I live here now
      </DFButton>
    </section>
  );
}

import { Check, Pause, Play, SkipForward } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  checklistItems,
  routineIs,
  useAllDeadlines,
  useChecklistHistory,
  useChecklistMutations,
  useChecklistRuns,
  useChecklists,
  useUi,
  useUpdateUi,
  type Checklist,
} from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { partOfDay, type Routine } from "@/lib/modes";
import { notificationPermission, notify } from "@/lib/notify";
import {
  dayKind,
  doneSteps,
  during,
  nextStep,
  readStep,
  routineHistory,
  runsOn,
  type DayKind,
} from "@/lib/routines";
import { addDays, isoDate, shortDate } from "@/lib/time";

const LABEL = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;
const DAYS = {
  every: [0, 1, 2, 3, 4, 5, 6],
  weekdays: [1, 2, 3, 4, 5],
  weekends: [0, 6],
} as const;
const KINDS: [DayKind, string][] = [
  ["normal", "Normal days"],
  ["exams", "Exam weeks"],
  ["vacation", "Vacation"],
];

/** Normal day, exam week or vacation, from someone's vacation dates and their exams. */
export function useDayKind() {
  const { ui } = useUi();
  const deadlines = useAllDeadlines();
  return useMemo(() => {
    const list = deadlines.data ?? [];
    return (date: string) => dayKind(date, ui.vacations, list);
  }, [ui.vacations, deadlines.data]);
}

/** Today's ticks for one checklist. */
export function useRun(list: Checklist, date: string) {
  const m = useChecklistMutations();
  const runs = useChecklistRuns(date);
  const items = checklistItems(list);
  const run = (runs.data ?? []).find((r) => r.checklist_id === list.id);
  const done = doneSteps(items, run?.done);
  const save = (next: Set<number>) =>
    m.tick.mutate(
      { checklist_id: list.id, date, done: [...next].sort((a, b) => a - b).map((i) => items[i]!) },
      {
        onSuccess: () => {
          if (next.size === items.length && items.length) toast.success(`${list.title}: all done.`);
        },
      },
    );
  const tick = (i: number) => {
    const next = new Set(done);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    haptic(next.has(i) ? [12, 40, 16] : 8);
    save(next);
    return next;
  };
  return { items, done, tick, reset: () => save(new Set()) };
}

/** The progress bar and the tick list, with each step's time limit beside it. */
export function RoutineTicks({
  list,
  date,
  bar = true,
}: {
  list: Checklist;
  date: string;
  bar?: boolean;
}) {
  const { items, done, tick } = useRun(list, date);
  return (
    <>
      {bar && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/8">
          <div
            className="h-full rounded-full bg-olive transition-[width]"
            style={{ width: `${items.length ? (done.size / items.length) * 100 : 0}%` }}
          />
        </div>
      )}
      <ul className="mt-3 space-y-1">
        {items.map((item, i) => {
          const step = readStep(item);
          return (
            <li key={`${i}-${item}`}>
              <label className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-body hover:bg-ink/5">
                <input
                  type="checkbox"
                  checked={done.has(i)}
                  onChange={() => tick(i)}
                  className="size-4 accent-[var(--olive)]"
                />
                <span className={`flex-1 ${done.has(i) ? "text-inksoft line-through" : ""}`}>
                  {step.title}
                </span>
                {step.minutes && (
                  <span className="text-meta text-inksoft tnum">{step.minutes} min</span>
                )}
              </label>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** "Show on Today" for a checklist, plus which kinds of day, pausing and reminders. */
export function RoutineSchedule({ list }: { list: Checklist }) {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const title = list.title;
  const mine = ui.routines.find((r) => routineIs(r, list));
  const days =
    (Object.keys(DAYS) as (keyof typeof DAYS)[]).find(
      (k) => mine && [...mine.days].sort().join() === [...DAYS[k]].sort().join(),
    ) ?? "every";
  const put = (patch: Partial<Routine> | null) =>
    updateUi.save((cur) => {
      const was = cur.routines.find((r) => routineIs(r, list));
      return {
        routines: [
          ...cur.routines.filter((r) => !routineIs(r, list)),
          ...(patch === null
            ? []
            : [
                {
                  title,
                  when: "morning" as const,
                  days: [...DAYS.every],
                  since: isoDate(),
                  ...was,
                  ...patch,
                  ...(list.group_id ? { list: list.group_id } : {}),
                },
              ]),
        ],
      };
    });
  return (
    <div className="mt-4 space-y-2 text-meta">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          <span className="font-semibold">Show on Today</span>
          <select
            value={mine?.when ?? "off"}
            onChange={(e) =>
              e.target.value === "off"
                ? put(null)
                : put({ when: e.target.value as Routine["when"] })
            }
            className="field-sm"
          >
            <option value="off">No</option>
            <option value="morning">Mornings</option>
            <option value="afternoon">Afternoons</option>
            <option value="evening">Evenings</option>
          </select>
        </label>
        {mine && (
          <select
            aria-label="Which days"
            value={days}
            onChange={(e) => put({ days: [...DAYS[e.target.value as keyof typeof DAYS]] })}
            className="field-sm"
          >
            <option value="every">every day</option>
            <option value="weekdays">on weekdays</option>
            <option value="weekends">at weekends</option>
          </select>
        )}
        {mine && (
          <button
            type="button"
            onClick={() => put({ paused: !mine.paused })}
            aria-pressed={!!mine.paused}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 font-semibold hover:bg-ink/5"
          >
            {mine.paused ? <Play size={13} aria-hidden /> : <Pause size={13} aria-hidden />}
            {mine.paused ? "Resume" : "Pause"}
          </button>
        )}
      </div>
      {mine && (
        <>
          <div role="group" aria-label="Runs on" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-semibold">Runs on</span>
            {KINDS.map(([kind, label]) => {
              const on = during(mine).includes(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    put({
                      during: on ? during(mine).filter((k) => k !== kind) : [...during(mine), kind],
                    })
                  }
                  className={`h-8 rounded-full px-3 font-semibold ${
                    on ? "bg-ink text-cream" : "border border-line text-inksoft"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={mine.remind !== false}
              onChange={(e) => put({ remind: e.target.checked })}
              className="size-4 accent-[var(--olive)]"
            />
            Remind me when a step's time is up
          </label>
          {mine.paused && (
            <p className="text-inksoft">Paused. It stays off Today until you resume it.</p>
          )}
        </>
      )}
    </div>
  );
}

/** The last two weeks of a scheduled routine, and how often it was finished. */
export function RoutineHistory({ list }: { list: Checklist }) {
  const { ui } = useUi();
  const kindOf = useDayKind();
  const today = isoDate();
  const runs = useChecklistHistory(addDays(today, -13), today);
  const r = ui.routines.find((x) => routineIs(x, list));
  if (!r) return null;
  const mine = (runs.data ?? []).filter((x) => x.checklist_id === list.id);
  const h = routineHistory(r, mine, checklistItems(list).length, today, kindOf);
  const tone = { done: "bg-olive", part: "bg-olive/40", missed: "bg-line", off: "" } as const;
  const word = { done: "finished", part: "started", missed: "missed", off: "not scheduled" };
  return (
    <div className="mt-4">
      <div className="flex gap-1" role="img" aria-label="The last 14 days">
        {h.days.map((d) => (
          <span
            key={d.date}
            title={`${shortDate(d.date)}: ${word[d.state]}`}
            className={`h-3 flex-1 rounded-sm ${tone[d.state] || "border border-dashed border-line"}`}
          />
        ))}
      </div>
      <p className="mt-1.5 text-meta text-inksoft tnum">
        {h.scheduled
          ? `Finished on ${h.finished} of the last ${h.scheduled} days it was on.`
          : "Nothing to show yet."}
      </p>
    </div>
  );
}

/** The routines meant for right now, ready to run from Today. */
export function TodayRoutines({
  date,
  minute,
  wake,
  sleep,
}: {
  date: string;
  minute: number;
  wake: string;
  sleep: string;
}) {
  const { ui } = useUi();
  const lists = useChecklists();
  const kindOf = useDayKind();
  const part = partOfDay(minute, wake, sleep);
  const kind = kindOf(date);
  const due = ui.routines
    // a routine moved for today shows in the part of the day it was moved to
    .filter(
      (r) => (r.moved?.date === date ? r.moved.when : r.when) === part && runsOn(r, date, kind),
    )
    .flatMap((r) => {
      // the version marked in use, else the newest, as the Checklists page shows it
      const versions = (lists.data ?? []).filter((c) => routineIs(r, c));
      const list = versions.find((c) => c.active) ?? versions[versions.length - 1];
      return list ? [{ r, list }] : [];
    });
  if (!due.length) return null;
  return (
    <>
      {due.map(({ r, list }) => (
        <RoutineCard key={list.id} routine={r} list={list} date={date} />
      ))}
    </>
  );
}

type Guide = { at: number; since: number };
const guideKey = (id: string, date: string) => `dayflow:routine:${id}:${date}`;
function readGuide(key: string): Guide | null {
  try {
    const g = JSON.parse(localStorage.getItem(key) ?? "null") as Guide | null;
    return g && typeof g.at === "number" && typeof g.since === "number" ? g : null;
  } catch {
    return null;
  }
}
function writeGuide(key: string, g: Guide | null) {
  try {
    if (g) localStorage.setItem(key, JSON.stringify(g));
    else localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
}

/** One routine on Today: start it with one tap and it walks you through, step by step. */
function RoutineCard({ routine, list, date }: { routine: Routine; list: Checklist; date: string }) {
  const updateUi = useUpdateUi();
  const { items, done, tick } = useRun(list, date);
  const steps = items.map(readStep);
  const key = guideKey(list.id, date);
  const [guide, setGuide] = useState<Guide | null>(() => readGuide(key));
  const [showAll, setShowAll] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const told = useRef(new Set<number>());
  const finished = steps.length > 0 && done.size >= steps.length;
  const pct = steps.length ? Math.round((done.size / steps.length) * 100) : 0;
  const label = `${LABEL[routine.when]} routine`;

  const go = (g: Guide | null) => {
    setNow(Date.now());
    setGuide(g);
    writeGuide(key, g);
  };
  const current = guide && !finished ? steps[guide.at] : undefined;
  const upNext =
    guide && current ? nextStep(steps.length, new Set([...done, guide.at]), guide.at) : null;
  const left =
    current?.minutes && guide
      ? current.minutes * 60 - Math.floor((now - guide.since) / 1000)
      : null;

  // the clock for a step with a time limit, and a nudge when it runs out
  useEffect(() => {
    if (!current?.minutes) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [current?.minutes]);
  useEffect(() => {
    if (left === null || left > 0 || !guide || told.current.has(guide.at)) return;
    told.current.add(guide.at);
    haptic([20, 60, 20]);
    if (routine.remind !== false && notificationPermission() === "granted")
      void notify(
        `Time's up: ${current?.title}`,
        upNext === null ? "That's the last step." : `Next: ${steps[upNext]!.title}`,
        `routine-${list.id}`,
      );
  }, [left, guide, routine.remind, current?.title, upNext, steps, list.id]);

  const start = () => {
    const first = nextStep(steps.length, done);
    if (first === null) return;
    haptic(12);
    go({ at: first, since: Date.now() });
  };
  const advance = (markDone: boolean) => {
    if (!guide) return;
    const after = markDone ? tick(guide.at) : done;
    const next = nextStep(steps.length, after, guide.at);
    go(next === null ? null : { at: next, since: Date.now() });
  };
  const skipToday = () =>
    updateUi.save((cur) => ({
      routines: cur.routines.map((r) => (routineIs(r, list) ? { ...r, skip: date } : r)),
    }));
  // just today, the routine waits for the next part of the day; the routine itself is unchanged
  const showing = routine.moved?.date === date ? routine.moved.when : routine.when;
  const later = showing === "morning" ? "afternoon" : showing === "afternoon" ? "evening" : null;
  const moveLater = () =>
    later &&
    updateUi.save((cur) => ({
      routines: cur.routines.map((r) =>
        routineIs(r, list) ? { ...r, moved: { date, when: later } } : r,
      ),
    }));

  return (
    <section aria-label={`${label}: ${list.title}`} className="card p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="caps block text-olive">{label}</span>
          <span className="block text-lead font-bold">{list.title}</span>
          <span className="block text-meta text-inksoft tnum">
            {finished ? "All done for today." : `${done.size} of ${steps.length} done · ${pct}%`}
          </span>
        </span>
        {!finished && !guide && (
          <div className="flex items-center gap-2">
            {later && (
              <button
                type="button"
                onClick={moveLater}
                className="h-9 rounded-full px-3 text-body-sm font-semibold text-inksoft hover:bg-ink/5"
              >
                Later today
              </button>
            )}
            <button
              type="button"
              onClick={skipToday}
              className="h-9 rounded-full px-3 text-body-sm font-semibold text-inksoft hover:bg-ink/5"
            >
              Skip today
            </button>
            <button
              type="button"
              onClick={start}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-body-sm font-semibold text-cream hover:bg-ink/90"
            >
              <Play size={14} aria-hidden />
              {done.size ? "Continue" : "Start routine"}
            </button>
          </div>
        )}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/8">
        <div
          className="h-full rounded-full bg-olive transition-[width]"
          style={{ width: `${pct}%` }}
        />
      </div>

      {current && guide && (
        <div className="mt-4 rounded-2xl bg-olive/8 p-4" aria-live="polite">
          <p className="caps text-olive">
            Step {guide.at + 1} of {steps.length}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 text-lead font-bold">{current.title}</p>
            {left !== null && (
              <p
                className={`text-body font-semibold tnum ${left < 0 ? "text-rose" : "text-ink"}`}
                role="timer"
              >
                {left >= 0
                  ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left`
                  : `${Math.ceil(-left / 60)} min over`}
              </p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => advance(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-olive px-4 text-body-sm font-semibold text-cream hover:bg-olive/90"
            >
              <Check size={15} aria-hidden />
              {upNext === null ? "Done" : "Done, next"}
            </button>
            <button
              type="button"
              onClick={() => advance(false)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-body-sm font-semibold hover:bg-ink/5"
            >
              <SkipForward size={14} aria-hidden />
              Skip step
            </button>
            <button
              type="button"
              onClick={() => go(null)}
              className="h-9 rounded-full px-3 text-body-sm font-semibold text-inksoft hover:bg-ink/5"
            >
              Stop
            </button>
          </div>
          {upNext !== null && (
            <p className="mt-2 text-meta text-inksoft">
              Up next: {steps[upNext]!.title}
              {steps[upNext]!.minutes ? `, ${steps[upNext]!.minutes} min` : ""}
            </p>
          )}
        </div>
      )}

      {!finished && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
          className="mt-3 text-meta font-semibold text-inksoft underline"
        >
          {showAll ? "Hide the steps" : "See all steps"}
        </button>
      )}
      {showAll && !finished && <RoutineTicks list={list} date={date} bar={false} />}
    </section>
  );
}

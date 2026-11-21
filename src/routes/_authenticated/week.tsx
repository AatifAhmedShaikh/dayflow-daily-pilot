import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { toastUndo } from "@/lib/undo";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  TaskDialog,
  draftFromTask,
  draftPayload,
  emptyDraft,
  type TaskDraft,
} from "@/components/dayflow/TaskDialog";
import { useCategories } from "@/lib/categories";
import {
  useBlocks,
  useCalendarEvents,
  useHolidays,
  useProfile,
  useOwn,
  useTaskMutations,
  useTasks,
  useUi,
  type Block,
  type Task,
} from "@/lib/api";
import { AlertBell } from "@/components/dayflow/AlertBell";
import { DayChips } from "@/components/dayflow/DayChips";
import { holidaysOn } from "@/lib/holidays";
import { asBlocks, eventsOn, isCalendarBlock } from "@/lib/calendar";
import { blocksForDate, freeGaps } from "@/lib/scheduler";
import { zoneShift, hoursOn } from "@/lib/modes";
import { dateLabel, nextOccurrence } from "@/lib/life";
import { clashes, useTouchDrag } from "@/lib/touch-drag";
import {
  WEEKDAY_LABELS,
  addDays,
  fmtDuration,
  fmtTime,
  fromMinutes,
  longDate,
  parseISODate,
  toMinutes,
  weekDates,
  weekRange,
  weekStart,
} from "@/lib/time";
import { useClock, useFollowing } from "@/hooks/useClock";

export const Route = createFileRoute("/_authenticated/week")({
  head: () => ({
    meta: [
      { title: "This week | DayFlow" },
      { name: "description", content: "See where your week is heavy and where it's still open." },
      { property: "og:title", content: "This week | DayFlow" },
      {
        property: "og:description",
        content: "See where your week is heavy and where it's still open.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: WeekPage,
});

type Item = {
  key: string;
  start: number;
  end: number;
  title: string;
  kind: "fixed" | "calendar" | "task";
  colour?: string | undefined;
  done?: boolean;
  block?: Block;
  task?: Task;
};

const HOUR = 44;

/** Side-by-side lanes for things that overlap, so nothing in the grid hides another. */
function lanes(items: Item[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<string, { lane: number; of: number }>();
  let cluster: Item[] = [];
  let clusterEnd = -1;
  let laneEnds: number[] = [];
  const close = () => {
    for (const it of cluster) out.set(it.key, { ...out.get(it.key)!, of: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };
  for (const it of sorted) {
    if (it.start >= clusterEnd) close();
    let lane = laneEnds.findIndex((e) => e <= it.start);
    if (lane === -1) lane = laneEnds.push(0) - 1;
    laneEnds[lane] = it.end;
    out.set(it.key, { lane, of: 1 });
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  close();
  return out;
}

// one look for each kind of thing, the same here as on Today
const LOOK = {
  fixed: "border-ink/55 bg-ink/[0.06]",
  calendar: "border-sky bg-sky/15",
  task: "category-chip",
} as const;

function WeekPage() {
  const { today, now } = useClock();
  const [start, setStart] = useFollowing(weekStart(today));
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const days = useMemo(() => weekDates(start), [start]);

  const categories = useCategories();
  const profile = useProfile();
  const blocks = useBlocks();
  const { ui } = useUi();
  const tasks = useTasks(start, addDays(start, 6));
  const calendar = useCalendarEvents(start, addDays(start, 7));
  const holidays = useHolidays(start, addDays(start, 7));
  const taskM = useTaskMutations();
  const specialDates = useOwn("special_dates");

  const weekHours = {
    wake: fmtTime(profile.data?.wake_time) || "07:00",
    sleep: fmtTime(profile.data?.sleep_time) || "23:00",
  };
  // the grid spans the earliest waking and the latest bedtime of the week
  const wake = [weekHours.wake, ui.weekendHours?.wake ?? weekHours.wake].sort()[0]!;
  const sleep = [weekHours.sleep, ui.weekendHours?.sleep ?? weekHours.sleep].sort()[1]!;

  const columns = days.map((date) => {
    const events = eventsOn(calendar.events, date);
    // all-day events, and birthdays and other yearly dates that fall on the day
    const allDay = [
      ...(specialDates.data ?? [])
        .filter((d) => nextOccurrence(d.month, d.day, date) === date)
        .map((d) => ({
          id: `date:${d.id}`,
          title: dateLabel(d, date),
          location: null,
          start: null,
          end: null,
        })),
      ...events.filter((e) => e.start === null),
    ];
    const dayBlocks = [
      ...blocksForDate(blocks.data ?? [], date, zoneShift(ui, date)),
      ...asBlocks(events, date),
    ];
    const dayTasks = (tasks.data ?? []).filter((t) => t.date === date);
    const hours = hoursOn(weekHours, ui, date);
    const gaps = freeGaps(dayBlocks, dayTasks, hours.wake, hours.sleep, 40);
    const freeMinutes = gaps.reduce((s, g) => s + (g.end - g.start), 0);
    const timed: Item[] = [
      ...dayBlocks.map((b) => ({
        key: b.id,
        start: toMinutes(b.start_time),
        end: Math.max(toMinutes(b.end_time), toMinutes(b.start_time) + 15),
        title: b.title,
        kind: isCalendarBlock(b) ? ("calendar" as const) : ("fixed" as const),
        block: b,
      })),
      ...dayTasks
        .filter((t) => t.start_time)
        .map((t) => ({
          key: t.id,
          start: toMinutes(t.start_time!),
          end: t.end_time
            ? Math.max(toMinutes(t.end_time), toMinutes(t.start_time!) + 15)
            : toMinutes(t.start_time!) + 30,
          title: t.title,
          kind: "task" as const,
          colour: categories.find(t.category_key ?? t.category)?.colour,
          done: t.status === "done",
          task: t,
        })),
    ];
    const anyTime = dayTasks.filter((t) => !t.start_time);
    return { date, timed, anyTime, freeMinutes, allDay, busy: dayBlocks.length + dayTasks.length };
  });

  const busiest = [...columns].sort((a, b) => a.freeMinutes - b.freeMinutes)[0];

  // the grid runs from waking to bed, stretched for anything earlier or later
  const all = columns.flatMap((c) => c.timed);
  const sleepAt = toMinutes(sleep) > toMinutes(wake) ? toMinutes(sleep) : 24 * 60;
  const from = Math.floor(Math.min(toMinutes(wake), ...all.map((i) => i.start)) / 60) * 60;
  const to = Math.min(24 * 60, Math.ceil(Math.max(sleepAt, ...all.map((i) => i.end)) / 60) * 60);
  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => from / 60 + i);
  const gridFrom = from;
  const thisWeek = days.includes(today);

  function saveDraft(d: TaskDraft) {
    const payload = draftPayload(d);
    const done = { onError: (e: Error) => toast.error(e.message) };
    if (d.id) taskM.update.mutate({ id: d.id, ...payload }, done);
    else taskM.create.mutate({ ...payload, source: "manual", status: "planned" }, done);
    setDraft(null);
  }

  const dayName = (date: string) => WEEKDAY_LABELS[parseISODate(date).getDay()];

  /**
   * A task let go on a day (and a time, in the grid): moved there, keeping its length.
   * It never lands on a class, shift or calendar event; landing on another task is allowed,
   * and said, so it's easy to undo.
   */
  function moveTo(id: string, date: string, minute: number | null, grab = 0) {
    const t = (tasks.data ?? []).find((x) => x.id === id);
    if (!t) return;
    const was = { date: t.date, start_time: t.start_time, end_time: t.end_time };
    let change: { date: string; start_time: string | null; end_time: string | null };
    if (minute === null) change = { date, start_time: t.start_time, end_time: t.end_time };
    else {
      const length =
        t.start_time && t.end_time
          ? toMinutes(t.end_time) - toMinutes(t.start_time)
          : (t.estimate_minutes ?? 60);
      const start = Math.max(0, Math.min(24 * 60 - length, Math.round((minute - grab) / 15) * 15));
      change = {
        date,
        start_time: fromMinutes(start),
        end_time: fromMinutes(Math.min(1439, start + length)),
      };
    }
    if (
      change.date === was.date &&
      change.start_time === fmtTime(was.start_time) &&
      change.end_time === fmtTime(was.end_time)
    )
      return;
    const items = columns.find((c) => c.date === date)?.timed ?? [];
    const s = change.start_time ? toMinutes(change.start_time) : null;
    const hit =
      s === null
        ? { fixed: undefined, task: undefined }
        : clashes(items, s, change.end_time ? toMinutes(change.end_time) : s + 30, t.id);
    if (hit.fixed) {
      toast.error(
        `${t.title} would land on ${hit.fixed.title} (${fromMinutes(hit.fixed.start)} to ${fromMinutes(hit.fixed.end)}). Pick another time.`,
      );
      return;
    }
    taskM.update.mutate(
      { id: t.id, ...change },
      {
        onSuccess: () =>
          toastUndo(
            `Moved ${t.title} to ${dayName(date)}${change.start_time ? ` at ${change.start_time}` : ""}.${hit.task ? ` It overlaps ${hit.task.title}.` : ""}`,
            () => taskM.update.mutate({ id: t.id, ...was }),
          ),
        onError: (err) => toast.error(err.message),
      },
    );
  }
  function dropOn(e: React.DragEvent, date: string, minute: number | null) {
    e.preventDefault();
    const grab = Number(e.dataTransfer.getData("text/dayflow-grab")) || 0;
    moveTo(e.dataTransfer.getData("text/dayflow-task"), date, minute, grab);
  }
  // phones and tablets: press and hold a task, then drag it to another day or time
  useTouchDrag((id, place, y, grab, from) => {
    const date = place.dataset["dropDate"]!;
    if (place.dataset["dropGrid"] === undefined) return moveTo(id, date, null);
    const top = place.getBoundingClientRect().top;
    const minute = gridFrom + ((y - top) / HOUR) * 60;
    moveTo(id, date, minute, from.closest("[data-drop-grid]") ? Math.round((grab / HOUR) * 60) : 0);
  });

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow={thisWeek ? "This week" : start < weekStart(today) ? "Earlier" : "Coming up"}
          title={weekRange(start)}
          action={
            <div className="flex shrink-0 items-center gap-1.5">
              <DFButton
                variant="quiet"
                size="icon"
                aria-label="Last week"
                onClick={() => setStart(addDays(start, -7))}
              >
                <ChevronLeft size={18} aria-hidden />
              </DFButton>
              {!thisWeek && (
                <DFButton variant="quiet" size="sm" onClick={() => setStart(weekStart(today))}>
                  This week
                </DFButton>
              )}
              <DFButton
                variant="quiet"
                size="icon"
                aria-label="Next week"
                onClick={() => setStart(addDays(start, 7))}
              >
                <ChevronRight size={18} aria-hidden />
              </DFButton>
            </div>
          }
        />

        {busiest && busiest.freeMinutes < 120 && (
          <p className="text-body text-inksoft">
            <span className="font-semibold text-ink">{dayName(busiest.date)}</span> is your tightest
            day, with only {fmtDuration(busiest.freeMinutes)} free. Worth keeping it light.
          </p>
        )}

        <Legend />

        {/* wide screens: a real week grid */}
        <section aria-label="Week calendar" className="card hidden overflow-hidden xl:block">
          <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] border-b border-line">
            <span />
            {columns.map(({ date, freeMinutes, busy }) => {
              const isToday = date === today;
              return (
                <div
                  key={date}
                  className={`border-l border-line px-2 py-3 text-center ${isToday ? "bg-olive/[0.07]" : ""}`}
                >
                  <Link
                    to="/today"
                    search={{ date }}
                    aria-label={`Open ${longDate(date)}`}
                    aria-current={isToday ? "date" : undefined}
                    className="group inline-flex flex-col items-center"
                  >
                    <span
                      className={`caps ${isToday ? "text-olive" : "text-inksoft"} group-hover:text-ink`}
                    >
                      {dayName(date)}
                    </span>
                    <span
                      className={`mt-1 grid size-9 place-items-center rounded-full font-display text-title font-extrabold tnum ${
                        isToday ? "bg-olive text-cream" : "group-hover:bg-ink/5"
                      }`}
                    >
                      {parseISODate(date).getDate()}
                    </span>
                  </Link>
                  <p className="mt-1 text-label text-inksoft tnum">
                    {busy ? `${fmtDuration(freeMinutes)} free` : "Open"}
                  </p>
                </div>
              );
            })}
          </div>

          {/* the all-day row: holidays, all-day events and tasks without a time */}
          {columns.some((c) => c.anyTime.length || c.allDay.length) ||
          days.some((d) => holidaysOn(holidays.holidays, d).length) ? (
            <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] border-b border-line">
              <span className="self-center pr-2 text-right text-label text-inksoft">Any time</span>
              {columns.map(({ date, anyTime, allDay }) => (
                <div
                  key={date}
                  data-drop-date={date}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => dropOn(e, date, null)}
                  className={`min-w-0 space-y-1 border-l border-line p-1.5 ${date === today ? "bg-olive/[0.07]" : ""}`}
                >
                  <DayChips holidays={holidaysOn(holidays.holidays, date)} allDay={allDay} />
                  {anyTime.map((t) => (
                    <button
                      key={t.id}
                      draggable
                      data-drag-task={t.id}
                      onDragStart={(e) => e.dataTransfer.setData("text/dayflow-task", t.id)}
                      data-colour={categories.find(t.category_key ?? t.category)?.colour}
                      onClick={() => setDraft(draftFromTask(t))}
                      className={`category-chip block w-full cursor-grab truncate rounded-md px-1.5 py-1 text-left text-caption font-semibold ${t.status === "done" ? "settled line-through" : ""}`}
                    >
                      {t.title}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : null}

          <div className="max-h-[70vh] overflow-y-auto">
            <div className="relative grid grid-cols-[52px_repeat(7,minmax(0,1fr))]">
              <div>
                {hours.map((h) => (
                  <div
                    key={h}
                    className="relative pr-2 text-right text-label text-inksoft tnum"
                    style={{ height: HOUR }}
                  >
                    <span className="relative -top-2">
                      {h > from / 60 ? fromMinutes(h * 60) : ""}
                    </span>
                  </div>
                ))}
              </div>
              {columns.map(({ date, timed }) => {
                const placed = lanes(timed);
                const isToday = date === today;
                return (
                  <div
                    key={date}
                    data-drop-date={date}
                    data-drop-grid=""
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const top = e.currentTarget.getBoundingClientRect().top;
                      dropOn(e, date, from + ((e.clientY - top) / HOUR) * 60);
                    }}
                    className={`relative border-l border-line ${isToday ? "bg-olive/[0.05]" : ""}`}
                    style={{ height: hours.length * HOUR }}
                  >
                    {hours.map((h, i) => (
                      <div
                        key={h}
                        aria-hidden
                        className={`absolute inset-x-0 ${i ? "border-t border-line/60" : ""}`}
                        style={{ top: i * HOUR }}
                      />
                    ))}
                    <button
                      type="button"
                      aria-label={`Add to ${longDate(date)}`}
                      onClick={() => setDraft(emptyDraft(date))}
                      className="absolute inset-0 cursor-copy"
                      tabIndex={-1}
                    />
                    {timed.map((it) => {
                      const lane = placed.get(it.key)!;
                      const top = ((it.start - from) / 60) * HOUR;
                      const height = Math.max(20, ((it.end - it.start) / 60) * HOUR - 2);
                      const roomy = height >= 40;
                      // the start time only shows when there's room under a two-line title
                      const tall = height >= 64;
                      return (
                        <div
                          key={it.key}
                          data-colour={it.colour}
                          // tasks drag to another time or day; fixed blocks stay where they are
                          draggable={!!it.task}
                          data-drag-task={it.task?.id}
                          onDragStart={(e) => {
                            if (!it.task) return;
                            e.dataTransfer.setData("text/dayflow-task", it.task.id);
                            // where in the block it was picked up, so it lands where it's let go
                            const grab = e.clientY - e.currentTarget.getBoundingClientRect().top;
                            e.dataTransfer.setData(
                              "text/dayflow-grab",
                              String(Math.round((grab / HOUR) * 60)),
                            );
                          }}
                          className={`group absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-1 ${LOOK[it.kind]} ${it.done ? "settled" : ""} ${it.task ? "cursor-grab" : ""}`}
                          style={{
                            top: top + 1,
                            height,
                            left: `calc(${(lane.lane / lane.of) * 100}% + 2px)`,
                            width: `calc(${100 / lane.of}% - 4px)`,
                          }}
                        >
                          {it.task ? (
                            <button
                              draggable
                              onDragStart={(e) => {
                                if (!it.task) return;
                                e.dataTransfer.setData("text/dayflow-task", it.task.id);
                                // where in the block it was picked up, so it lands where it's let go
                                const grab =
                                  e.clientY - e.currentTarget.getBoundingClientRect().top;
                                e.dataTransfer.setData(
                                  "text/dayflow-grab",
                                  String(Math.round((grab / HOUR) * 60)),
                                );
                              }}
                              onClick={() => setDraft(draftFromTask(it.task!))}
                              className={`block w-full text-left text-caption font-semibold leading-tight ${roomy ? "line-clamp-2" : "truncate"} ${it.done ? "line-through" : ""}`}
                            >
                              {it.title}
                            </button>
                          ) : (
                            <p
                              className={`text-caption font-semibold leading-tight ${roomy ? "line-clamp-2" : "truncate"}`}
                            >
                              {it.title}
                            </p>
                          )}
                          {tall && (
                            <p className="truncate text-label text-inksoft tnum">
                              {fromMinutes(it.start)}
                            </p>
                          )}
                          {tall && (it.block || (it.task && !it.done)) && (
                            <span className="absolute bottom-0.5 right-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                              <AlertBell block={it.block} task={it.task} />
                            </span>
                          )}
                        </div>
                      );
                    })}
                    {isToday && now >= from && now <= to && (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-olive"
                        style={{ top: ((now - from) / 60) * HOUR }}
                      >
                        <span className="absolute -left-1 -top-[5px] size-2 rounded-full bg-olive" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* phones and tablets: one compact list per day */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:hidden">
          {columns.map(({ date, timed, anyTime, allDay, freeMinutes, busy }) => {
            const isToday = date === today;
            return (
              <section
                key={date}
                data-drop-date={date}
                aria-label={longDate(date)}
                aria-current={isToday ? "date" : undefined}
                className={`rounded-2xl border p-4 ${isToday ? "border-olive/50 bg-cream shadow-card ring-1 ring-olive/30" : "border-line/70 bg-cream/70"}`}
              >
                <div className="flex items-center gap-3">
                  <Link
                    to="/today"
                    search={{ date }}
                    className="flex min-w-0 flex-1 items-center gap-2.5"
                  >
                    <span
                      className={`grid size-9 shrink-0 place-items-center rounded-full font-display text-title font-extrabold tnum ${isToday ? "bg-olive text-cream" : "bg-ink/[0.06]"}`}
                    >
                      {parseISODate(date).getDate()}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-lead font-bold leading-tight">
                        {dayName(date)}
                        {isToday && <span className="ml-1.5 text-meta text-olive">Today</span>}
                      </span>
                      <span className="block text-caption text-inksoft tnum">
                        {busy ? `${fmtDuration(freeMinutes)} free` : "Nothing planned"}
                      </span>
                    </span>
                  </Link>
                  <DFButton
                    variant="ghost"
                    size="icon"
                    aria-label={`Add to ${longDate(date)}`}
                    onClick={() => setDraft(emptyDraft(date))}
                  >
                    <Plus size={18} aria-hidden />
                  </DFButton>
                </div>

                {(allDay.length > 0 || holidaysOn(holidays.holidays, date).length > 0) && (
                  <div className="mt-2">
                    <DayChips holidays={holidaysOn(holidays.holidays, date)} allDay={allDay} />
                  </div>
                )}
                {(timed.length > 0 || anyTime.length > 0) && (
                  <ul className="mt-3 space-y-1">
                    {anyTime.map((t) => (
                      <li
                        key={t.id}
                        data-drag-task={t.id}
                        data-colour={categories.find(t.category_key ?? t.category)?.colour}
                        className={`category-chip flex items-center gap-3 rounded-md py-1.5 pl-2.5 pr-1 ${t.status === "done" ? "settled" : ""}`}
                      >
                        <span className="w-11 shrink-0 text-caption text-inksoft">Any</span>
                        <button
                          onClick={() => setDraft(draftFromTask(t))}
                          className={`min-w-0 flex-1 truncate text-left text-body-sm font-semibold ${t.status === "done" ? "line-through" : ""}`}
                        >
                          {t.title}
                        </button>
                      </li>
                    ))}
                    {[...timed]
                      .sort((a, b) => a.start - b.start)
                      .map((it) => (
                        <li
                          key={it.key}
                          data-colour={it.colour}
                          data-drag-task={it.task?.id}
                          className={`flex items-center gap-3 rounded-md border-l-[3px] py-1.5 pl-2.5 pr-1 ${LOOK[it.kind]} ${it.done ? "settled" : ""}`}
                        >
                          <span className="w-11 shrink-0 text-caption font-semibold text-inksoft tnum">
                            {fromMinutes(it.start)}
                          </span>
                          {it.task ? (
                            <button
                              onClick={() => setDraft(draftFromTask(it.task!))}
                              className={`min-w-0 flex-1 truncate text-left text-body-sm font-semibold ${it.done ? "line-through" : ""}`}
                            >
                              {it.title}
                            </button>
                          ) : (
                            <span className="min-w-0 flex-1 truncate text-body-sm font-semibold">
                              {it.title}
                            </span>
                          )}
                          {(it.block || (it.task && !it.done)) && (
                            <AlertBell block={it.block} task={it.task} />
                          )}
                        </li>
                      ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </div>

      <TaskDialog
        draft={draft}
        onClose={() => setDraft(null)}
        onSave={saveDraft}
        onDelete={(id) => {
          taskM.trash.mutate(id, { onSuccess: trashed });
          setDraft(null);
        }}
      />
    </AppShell>
  );
}

/** What the colours mean, once, above the week. */
function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-inksoft" aria-label="Key">
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-1 rounded-full bg-ink/55" />
        Timetable
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-1 rounded-full bg-sky" />
        Calendar
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="flex gap-0.5">
          <span className="h-3 w-1 rounded-full bg-olive" />
          <span className="h-3 w-1 rounded-full bg-amber" />
          <span className="h-3 w-1 rounded-full bg-rose" />
        </span>
        Tasks, in their category colour
      </li>
    </ul>
  );
}

const trashed = () => toast("Deleted. It stays in Settings, Recently deleted, for 30 days.");

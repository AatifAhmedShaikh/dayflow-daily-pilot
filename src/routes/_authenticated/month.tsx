import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { toastUndo } from "@/lib/undo";
import { allSeries, seriesOn } from "@/lib/repeat";
import { useTouchDrag } from "@/lib/touch-drag";
import { zoneShift } from "@/lib/modes";
import { dateLabel, nextOccurrence } from "@/lib/life";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { Sheet } from "@/components/dayflow/Sheet";
import { ExamPlanner } from "@/components/dayflow/ExamPlanner";
import { asBlocks, eventsOn, isCalendarBlock } from "@/lib/calendar";
import { holidaysOn } from "@/lib/holidays";
import {
  typeLabel,
  useAllDeadlines,
  useBlocks,
  useUi,
  useCalendarEvents,
  useHolidays,
  usePlanTasks,
  useOwn,
  useTaskMutations,
  useTasks,
  type Deadline,
  type Task,
} from "@/lib/api";
import {
  TaskDialog,
  draftFromTask,
  draftPayload,
  emptyDraft,
  type TaskDraft,
} from "@/components/dayflow/TaskDialog";
import { CategoryLabel } from "@/components/dayflow/Categories";
import { useCategories } from "@/lib/categories";
import { blocksForDate } from "@/lib/scheduler";
import { addDays, fmtTime, isoDate, longDate, parseISODate, toMinutes } from "@/lib/time";
import { useClock, useFollowing } from "@/hooks/useClock";

export const Route = createFileRoute("/_authenticated/month")({
  validateSearch: (search: Record<string, unknown>): { plan?: string } =>
    typeof search["plan"] === "string" ? { plan: search["plan"] } : {},
  head: () => ({
    meta: [
      { title: "Month | DayFlow" },
      { name: "description", content: "Exams, deadlines and the revision they need." },
      { property: "og:title", content: "Month | DayFlow" },
      { property: "og:description", content: "Exams, deadlines and the revision they need." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MonthPage,
});

function monthGrid(anchor: string) {
  const d = parseISODate(anchor);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  // Monday-first, to match the week view
  const startPad = (first.getDay() + 6) % 7;
  const days: (string | null)[] = Array.from({ length: startPad }, () => null);
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  for (let i = 1; i <= daysInMonth; i++) {
    days.push(isoDate(new Date(d.getFullYear(), d.getMonth(), i)));
  }
  return days;
}

type Chip = {
  id: string;
  title: string;
  colour: string | undefined;
  done: boolean;
  task?: boolean;
};

function MonthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { today } = useClock();
  // the first of the month on show; follows the real month until you move away
  const [anchor, setAnchor] = useFollowing(today.slice(0, 8) + "01");
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [planning, setPlanning] = useState<Deadline | "new" | null>(null);
  const categories = useCategories();
  const monthDate = parseISODate(anchor);
  const monthFirst = isoDate(new Date(monthDate.getFullYear(), monthDate.getMonth(), 1));
  const monthLast = isoDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0));
  const monthTasks = useTasks(monthFirst, monthLast);
  const holidays = useHolidays(monthFirst, addDays(monthLast, 1));
  const calendar = useCalendarEvents(monthFirst, addDays(monthLast, 1));
  const blocks = useBlocks();
  const { ui } = useUi();
  const deadlines = useAllDeadlines();
  const planTasks = usePlanTasks();
  const taskM = useTaskMutations();
  const specialDates = useOwn("special_dates");
  // repeating tasks further ahead than their copies reach, shown from the series itself
  const series = useQuery({
    queryKey: ["tasks", "series"],
    queryFn: allSeries,
    staleTime: 5 * 60_000,
  });

  const grid = useMemo(() => monthGrid(anchor), [anchor]);
  const monthLabel = monthDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const deadlinesByDate = useMemo(() => {
    const map: Record<string, Deadline[]> = {};
    for (const d of deadlines.data ?? []) (map[d.date] ??= []).push(d);
    return map;
  }, [deadlines.data]);

  const tasksByDate = useMemo(() => {
    const map: Record<string, Task[]> = {};
    for (const t of monthTasks.data ?? []) (map[t.date] ??= []).push(t);
    for (const list of Object.values(map))
      list.sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time));
    return map;
  }, [monthTasks.data]);

  const fromSearch = search.plan
    ? ((deadlines.data ?? []).find((d) => d.id === search.plan) ?? null)
    : null;
  const openPlanner = planning ?? fromSearch;
  const closePlanner = () => {
    setPlanning(null);
    if (search.plan) void navigate({ to: "/month", search: {}, replace: true });
  };

  function saveDraft(d: TaskDraft) {
    const payload = draftPayload(d);
    const done = { onSuccess: () => setDraft(null), onError: (e: Error) => toast.error(e.message) };
    if (d.id) taskM.update.mutate({ id: d.id, ...payload }, done);
    else taskM.create.mutate({ ...payload, status: "planned", source: "manual" }, done);
  }

  const chipsFor = (date: string): Chip[] => [
    ...(specialDates.data ?? [])
      .filter((d) => nextOccurrence(d.month, d.day, date) === date)
      .map((d) => ({ id: `date:${d.id}`, title: dateLabel(d, date), colour: "rose", done: false })),
    ...holidaysOn(holidays.holidays, date).map((h) => ({
      id: h.id,
      title: h.title,
      colour: h.kind === "public" ? "amber" : "sky",
      done: false,
    })),
    ...eventsOn(calendar.events, date).map((e) => ({
      id: e.id,
      title: e.title,
      colour: "inksoft",
      done: false,
    })),
    ...(deadlinesByDate[date] ?? []).map((d) => ({
      id: d.id,
      title: d.title,
      colour: "rose",
      done: false,
    })),
    ...(tasksByDate[date] ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      colour: categories.find(t.category_key ?? t.category).colour,
      done: t.status === "done",
      task: true,
    })),
    ...(series.data ?? [])
      .filter(
        (s) =>
          date >= today &&
          date > (s.materialized_until ?? addDays(s.starts_on, -1)) &&
          seriesOn(s, date),
      )
      .map((s) => ({
        id: `series-${s.id}-${date}`,
        title: `↻ ${s.title}`,
        colour: categories.find(s.category_key ?? s.category).colour,
        done: false,
      })),
  ];

  /**
   * A task let go on a day moves there, keeping its time, unless that time is taken by a
   * class, shift or calendar event on the new day.
   */
  function moveTo(id: string, date: string) {
    const t = (monthTasks.data ?? []).find((x) => x.id === id);
    if (!t || t.date === date) return;
    const was = t.date;
    if (t.start_time) {
      const start = toMinutes(t.start_time);
      const end = t.end_time ? toMinutes(t.end_time) : start + 30;
      const fixed = [
        ...blocksForDate(blocks.data ?? [], date, zoneShift(ui, date)),
        ...asBlocks(eventsOn(calendar.events, date), date),
      ].find((b) => start < toMinutes(b.end_time) && toMinutes(b.start_time) < end);
      if (fixed) {
        toast.error(
          `${t.title} is at ${fmtTime(t.start_time)}, during ${fixed.title} on ${longDate(date)}. Open the task to pick another time.`,
        );
        return;
      }
    }
    taskM.update.mutate(
      { id: t.id, date },
      {
        onSuccess: () =>
          toastUndo(`Moved ${t.title} to ${longDate(date)}.`, () =>
            taskM.update.mutate({ id: t.id, date: was }),
          ),
        onError: (err) => toast.error(err.message),
      },
    );
  }
  function dropOn(e: React.DragEvent, date: string) {
    e.preventDefault();
    moveTo(e.dataTransfer.getData("text/dayflow-task"), date);
  }
  // tablets: press and hold a task, then drag it to another day
  useTouchDrag((id, place) => moveTo(id, place.dataset["dropDate"]!));
  const dragTask = (id: string) => (e: React.DragEvent) => {
    e.stopPropagation();
    e.dataTransfer.setData("text/dayflow-task", id);
    e.dataTransfer.effectAllowed = "move";
  };

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="The bigger picture"
          title={monthLabel}
          action={<DFButton onClick={() => setPlanning("new")}>Plan a syllabus</DFButton>}
        />

        <div className="flex flex-wrap items-center gap-2">
          <DFButton
            variant="quiet"
            size="sm"
            onClick={() =>
              setAnchor(isoDate(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1)))
            }
          >
            ← Previous
          </DFButton>
          <DFButton variant="quiet" size="sm" onClick={() => setAnchor(today.slice(0, 8) + "01")}>
            This month
          </DFButton>
          <DFButton
            variant="quiet"
            size="sm"
            onClick={() =>
              setAnchor(isoDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1)))
            }
          >
            Next →
          </DFButton>
        </div>

        <section aria-label="Calendar">
          <div className="grid grid-cols-7 gap-1 text-center caps text-inksoft">
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {grid.map((date, i) => {
              if (date === null) return <span key={`pad-${i}`} />;
              const chips = chipsFor(date);
              const holiday = holidaysOn(holidays.holidays, date)[0];
              const isToday = date === today;
              return (
                // not a <button>, so the task chips inside can be dragged in every browser
                <div
                  key={date}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelected(date);
                    }
                  }}
                  aria-label={`${longDate(date)}${chips.length ? `, ${chips.length} item${chips.length === 1 ? "" : "s"}` : ""}`}
                  onClick={() => setSelected(date)}
                  data-drop-date={date}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => dropOn(e, date)}
                  className={`flex min-h-[64px] min-w-0 cursor-pointer flex-col items-stretch overflow-hidden rounded-lg border p-1 text-left sm:h-[112px] sm:p-1.5 ${
                    isToday
                      ? "border border-olive/30 bg-olive/8"
                      : "border-line bg-cream hover:bg-ink/5"
                  }`}
                >
                  <span className="text-caption font-semibold tnum">
                    {parseISODate(date).getDate()}
                  </span>
                  {holiday && (
                    <span
                      className={`mt-0.5 line-clamp-2 break-words rounded px-0.5 text-[9px] font-semibold leading-[1.1] text-ink sm:hidden ${holiday.kind === "public" ? "bg-amber/30" : "bg-sky/20"}`}
                    >
                      {holiday.title}
                    </span>
                  )}
                  {/* phones: a dot per item; wider screens: the titles */}
                  <span className="mt-1 flex flex-wrap gap-0.5 sm:hidden" aria-hidden>
                    {chips.slice(0, 6).map((c) => (
                      <span
                        key={c.id}
                        data-colour={c.colour}
                        className={`category-dot ${c.done ? "opacity-40" : ""}`}
                      />
                    ))}
                  </span>
                  <span className="hidden sm:block">
                    {chips.slice(0, 3).map((c) => (
                      <span
                        key={c.id}
                        data-colour={c.colour}
                        title={c.title}
                        draggable={!!c.task}
                        data-drag-task={c.task ? c.id : undefined}
                        onDragStart={c.task ? dragTask(c.id) : undefined}
                        className={`category-chip mt-1 block w-full truncate rounded px-1 text-[10px] ${c.done ? "settled line-through" : ""} ${c.task ? "cursor-grab" : ""}`}
                      >
                        {c.title}
                      </span>
                    ))}
                    {chips.length > 3 && (
                      <span className="mt-1 block text-[10px] text-inksoft">
                        +{chips.length - 3} more
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-inksoft">
            <span className="sm:hidden">Dots are your tasks, coloured by kind.</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-4 rounded-sm bg-amber/30" /> Public holiday
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-4 rounded-sm bg-sky/20" /> Festival
            </span>
            <span>
              Tap a day to see or add to it. Drag a task onto another day, or press and hold it
              first on a touch screen.
            </span>
          </p>
        </section>

        <p className="text-body-sm text-inksoft">
          Exams, bills and other due dates live on{" "}
          <Link to="/deadlines" className="font-semibold text-ink underline">
            Deadlines
          </Link>
          . From an exam there, you can plan revision across your free time.
        </p>
      </div>

      <Sheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? longDate(selected) : ""}
      >
        {selected && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/today"
                search={{ date: selected }}
                className="inline-flex h-9 items-center rounded-full border border-ink/25 px-3.5 text-meta font-semibold hover:bg-ink/5"
              >
                Go to day
              </Link>
              {selected >= today && (
                <DFButton size="sm" onClick={() => setDraft(emptyDraft(selected))}>
                  Add task
                </DFButton>
              )}
            </div>
            <ul className="mt-4 divide-y divide-line">
              {holidaysOn(holidays.holidays, selected).map((h) => (
                <li key={h.id} className="py-3">
                  <p className="font-semibold">{h.title}</p>
                  <p className="text-meta text-inksoft">
                    {h.kind === "public" ? "Public holiday" : "Festival or observance"}
                  </p>
                </li>
              ))}
              {eventsOn(calendar.events, selected)
                .filter((e) => e.start === null)
                .map((e) => (
                  <li key={e.id} className="py-3 font-semibold">
                    {e.title} · Google, all day
                  </li>
                ))}
              {(deadlinesByDate[selected] ?? []).map((d) => (
                <li key={d.id} className="py-3 font-semibold text-rose">
                  {d.title} · {typeLabel(d.type)}
                </li>
              ))}
              {[
                ...[
                  ...blocksForDate(blocks.data ?? [], selected, zoneShift(ui, selected)),
                  ...asBlocks(eventsOn(calendar.events, selected), selected),
                ].map((b) => ({
                  at: toMinutes(b.start_time),
                  block: b,
                  task: null,
                })),
                ...(tasksByDate[selected] ?? []).map((t) => ({
                  at: t.start_time ? toMinutes(t.start_time) : -1,
                  block: null,
                  task: t,
                })),
              ]
                .sort((a, b) => a.at - b.at)
                .map(({ block: b, task: t }) =>
                  b ? (
                    <li key={b.id} className="py-3">
                      <p className="text-meta font-semibold text-inksoft tnum">
                        {fmtTime(b.start_time)} - {fmtTime(b.end_time)}
                      </p>
                      <p className="font-semibold">
                        {b.title} · {isCalendarBlock(b) ? "Google" : "Fixed"}
                      </p>
                    </li>
                  ) : t ? (
                    <li key={t.id} className={`py-3 ${t.status === "done" ? "settled" : ""}`}>
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[oklch(0.5343_0.0946_154.63)]"
                          aria-label={`Complete ${t.title}`}
                          checked={t.status === "done"}
                          disabled={!!t.started_at}
                          onChange={(e) =>
                            taskM.update.mutate({
                              id: t.id,
                              status: e.target.checked ? "done" : "planned",
                            })
                          }
                        />
                        <DFButton
                          variant="ghost"
                          className="h-auto min-w-0 whitespace-normal px-0 text-left"
                          onClick={() => setDraft(draftFromTask(t))}
                        >
                          {t.title}
                        </DFButton>
                        <DFButton
                          className="ml-auto"
                          size="sm"
                          variant="danger"
                          onClick={() => taskM.trash.mutate(t.id, { onSuccess: trashed })}
                        >
                          Delete
                        </DFButton>
                      </div>
                      <p className="mt-1 flex flex-wrap gap-2 text-meta text-inksoft tnum">
                        <span>
                          {fmtTime(t.start_time) || "Anytime"}
                          {t.end_time
                            ? ` - ${fmtTime(t.end_time)}`
                            : t.start_time
                              ? " · open-ended"
                              : ""}
                        </span>
                        <CategoryLabel categoryKey={t.category_key ?? t.category} />
                      </p>
                    </li>
                  ) : null,
                )}
              {!blocksForDate(blocks.data ?? [], selected, zoneShift(ui, selected)).length &&
                !(tasksByDate[selected] ?? []).length &&
                !(deadlinesByDate[selected] ?? []).length && (
                  <li className="py-3 text-body-sm text-inksoft">Nothing planned yet.</li>
                )}
            </ul>
          </>
        )}
      </Sheet>
      <TaskDialog
        draft={draft}
        onClose={() => setDraft(null)}
        onSave={saveDraft}
        onDelete={(id) => {
          taskM.trash.mutate(id, { onSuccess: trashed });
          setDraft(null);
        }}
      />
      {openPlanner && (
        <ExamPlanner
          key={openPlanner === "new" ? "new" : openPlanner.id}
          deadline={openPlanner === "new" ? null : openPlanner}
          onClose={closePlanner}
        />
      )}
    </AppShell>
  );
}

const input = "field-sm";

const trashed = () => toast("Deleted. It stays in Settings, Recently deleted, for 30 days.");

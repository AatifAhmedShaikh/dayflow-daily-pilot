import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { ExamPlanner } from "@/components/dayflow/ExamPlanner";
import { asBlocks, eventsOn, isCalendarBlock } from "@/lib/calendar";
import { holidaysOn } from "@/lib/holidays";
import {
  DEADLINE_TYPES,
  typeLabel,
  useAllDeadlines,
  useBlocks,
  useCalendarEvents,
  useDeadlineMutations,
  useHolidays,
  usePlanTasks,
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
import {
  addDays,
  daysUntil,
  fmtTime,
  isoDate,
  longDate,
  parseISODate,
  toMinutes,
} from "@/lib/time";
import { useClock, useFollowing } from "@/hooks/useClock";

export const Route = createFileRoute("/_authenticated/month")({
  validateSearch: (search: Record<string, unknown>): { plan?: string } =>
    typeof search["plan"] === "string" ? { plan: search["plan"] } : {},
  head: () => ({
    meta: [
      { title: "Month & exams | DayFlow" },
      { name: "description", content: "Exams, deadlines and the revision they need." },
      { property: "og:title", content: "Month & exams | DayFlow" },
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

type Chip = { id: string; title: string; colour: string | undefined; done: boolean };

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
  const deadlines = useAllDeadlines();
  const deadlineM = useDeadlineMutations();
  const planTasks = usePlanTasks();
  const taskM = useTaskMutations();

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

  const upcoming = (deadlines.data ?? []).filter((d) => daysUntil(d.date) >= 0);
  const progress = (id: string) => {
    const sessions = (planTasks.data ?? []).filter((t) => t.deadline_id === id);
    return { total: sessions.length, done: sessions.filter((t) => t.status === "done").length };
  };

  const fromSearch = search.plan
    ? ((deadlines.data ?? []).find((d) => d.id === search.plan) ?? null)
    : null;
  const openPlanner = planning ?? fromSearch;
  const closePlanner = () => {
    setPlanning(null);
    if (search.plan) void navigate({ to: "/month", search: {}, replace: true });
  };

  function saveDraft(d: TaskDraft) {
    if (d.start_time >= d.end_time) {
      toast.error("The end time needs to be after the start time.");
      return;
    }
    const payload = draftPayload(d);
    const done = { onSuccess: () => setDraft(null), onError: (e: Error) => toast.error(e.message) };
    if (d.id) taskM.update.mutate({ id: d.id, ...payload }, done);
    else taskM.create.mutate({ ...payload, status: "planned", source: "manual" }, done);
  }

  const chipsFor = (date: string): Chip[] => [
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
    })),
  ];

  return (
    <AppShell>
      <div className="space-y-7">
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
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-wider text-inksoft">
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
                <button
                  key={date}
                  aria-label={`${longDate(date)}${chips.length ? `, ${chips.length} item${chips.length === 1 ? "" : "s"}` : ""}`}
                  onClick={() => setSelected(date)}
                  className={`flex h-[64px] min-w-0 flex-col items-stretch overflow-hidden rounded-lg border p-1 text-left sm:h-[112px] sm:p-1.5 ${
                    isToday
                      ? "border-2 border-ink bg-olive/8"
                      : "border-line bg-cream hover:bg-ink/5"
                  }`}
                >
                  <span className="text-[12px] font-semibold tnum">
                    {parseISODate(date).getDate()}
                  </span>
                  {holiday && (
                    <span
                      className={`mt-0.5 truncate rounded px-0.5 text-[9px] font-semibold leading-tight text-ink sm:hidden ${holiday.kind === "public" ? "bg-amber/30" : "bg-sky/20"}`}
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
                        className={`category-chip mt-1 block w-full truncate rounded px-1 text-[10px] ${c.done ? "line-through opacity-50" : ""}`}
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
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[12px] text-inksoft">
            Everything you plan on Today and Week shows up here. Tap a day to see or change it.
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-cream p-5">
          <h2 className="text-[16px] font-extrabold">Add an exam or deadline</h2>
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const title = String(data.get("title") ?? "").trim();
              const date = String(data.get("date") ?? "");
              if (!title || !date) {
                toast.error("It needs a name and a date.");
                return;
              }
              deadlineM.create.mutate(
                { title, date, type: String(data.get("type")) as Deadline["type"], priority: 1 },
                {
                  onSuccess: (row) => {
                    form.reset();
                    toast.success("Added. Want a revision plan for it?", {
                      action: { label: "Plan it", onClick: () => setPlanning(row) },
                    });
                  },
                  onError: (err) => toast.error(err.message),
                },
              );
            }}
          >
            <input
              name="title"
              placeholder="Databases final"
              aria-label="Name"
              className={`${input} min-w-[180px] flex-1`}
            />
            <input name="date" type="date" min={today} aria-label="Date" className={input} />
            <select name="type" aria-label="Type" className={input}>
              {DEADLINE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </select>
            <DFButton type="submit" size="sm">
              Add
            </DFButton>
          </form>
        </section>

        <section>
          <h2 className="mb-2 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
            Coming up
          </h2>
          {!upcoming.length && (
            <p className="text-[15px] text-inksoft">
              Nothing on the horizon. Add an exam above, or plan a syllabus over a few weeks.
            </p>
          )}
          <ul className="divide-y divide-line">
            {upcoming.map((d) => {
              const away = daysUntil(d.date);
              const p = progress(d.id);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-semibold">{d.title}</p>
                    <p className="text-[13px] text-inksoft">
                      {longDate(d.date)} ·{" "}
                      {away === 0 ? "today" : away === 1 ? "tomorrow" : `in ${away} days`} ·{" "}
                      {typeLabel(d.type)}
                      {p.total > 0 && ` · ${p.done} of ${p.total} sessions done`}
                    </p>
                    {p.total > 0 && (
                      <div className="mt-1.5 h-1.5 max-w-xs overflow-hidden rounded-full bg-line">
                        <div
                          className="h-full rounded-full bg-olive"
                          style={{ width: `${Math.round((p.done / p.total) * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>
                  {d.type !== "event" && away > 0 && (
                    <DFButton variant="outline" size="sm" onClick={() => setPlanning(d)}>
                      {p.total ? "Re-plan" : "Build a revision plan"}
                    </DFButton>
                  )}
                  <button
                    onClick={() => {
                      if (
                        window.confirm(
                          `Remove ${d.title}?${p.total - p.done > 0 ? " Its unfinished study sessions go too." : ""}`,
                        )
                      ) {
                        deadlineM.remove.mutate(d.id, {
                          onError: (err) => toast.error(err.message),
                        });
                      }
                    }}
                    className="text-[13px] text-rose underline"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {selected && (
        <div
          className="fixed inset-0 z-30 flex items-end justify-center bg-ink/30 sm:items-center sm:p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Day details"
          onClick={(e) => e.target === e.currentTarget && setSelected(null)}
        >
          <section className="max-h-[85vh] w-full max-w-xl overflow-auto rounded-t-3xl border-t-[3px] border-ink bg-cream p-5 sm:rounded-2xl sm:border-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-[22px] font-extrabold">{longDate(selected)}</h2>
              <Link
                to="/today"
                search={{ date: selected }}
                className="inline-flex h-9 items-center rounded-full border-2 border-ink px-3.5 text-[13px] font-semibold hover:bg-ink/5"
              >
                Open day
              </Link>
              <DFButton size="sm" onClick={() => setDraft(emptyDraft(selected))}>
                Add task
              </DFButton>
              <DFButton size="sm" variant="quiet" onClick={() => setSelected(null)}>
                Close
              </DFButton>
            </div>
            <ul className="mt-4 divide-y divide-line">
              {holidaysOn(holidays.holidays, selected).map((h) => (
                <li key={h.id} className="py-3">
                  <p className="font-semibold">{h.title}</p>
                  <p className="text-[13px] text-inksoft">
                    {h.note
                      ? `${h.note} · your year calendar`
                      : h.kind === "public"
                        ? "Public holiday"
                        : "Festival or observance"}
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
                  ...blocksForDate(blocks.data ?? [], selected),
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
                      <p className="text-[13px] font-semibold text-inksoft tnum">
                        {fmtTime(b.start_time)} - {fmtTime(b.end_time)}
                      </p>
                      <p className="font-semibold">
                        {b.title} · {isCalendarBlock(b) ? "Google" : "Fixed"}
                      </p>
                    </li>
                  ) : t ? (
                    <li key={t.id} className={`py-3 ${t.status === "done" ? "opacity-60" : ""}`}>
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
                          onClick={() => taskM.remove.mutate(t.id)}
                        >
                          Delete
                        </DFButton>
                      </div>
                      <p className="mt-1 flex flex-wrap gap-2 text-[13px] text-inksoft tnum">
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
              {!blocksForDate(blocks.data ?? [], selected).length &&
                !(tasksByDate[selected] ?? []).length &&
                !(deadlinesByDate[selected] ?? []).length && (
                  <li className="py-3 text-[14px] text-inksoft">
                    This day is open. Want to plan something?
                  </li>
                )}
            </ul>
          </section>
        </div>
      )}
      <TaskDialog
        draft={draft}
        onClose={() => setDraft(null)}
        onSave={saveDraft}
        onDelete={(id) => {
          taskM.remove.mutate(id);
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

const input =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";

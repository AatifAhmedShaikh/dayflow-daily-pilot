import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  TaskDialog,
  draftFromTask,
  draftPayload,
  emptyDraft,
  type TaskDraft,
} from "@/components/dayflow/TaskDialog";
import { CategoryLabel } from "@/components/dayflow/Categories";
import { useCategories } from "@/lib/categories";
import {
  useBlocks,
  useCalendarEvents,
  useHolidays,
  useProfile,
  useTaskMutations,
  useTasks,
} from "@/lib/api";
import { AlertBell } from "@/components/dayflow/AlertBell";
import { DayChips } from "@/components/dayflow/DayChips";
import { holidaysOn } from "@/lib/holidays";
import { asBlocks, eventsOn, isCalendarBlock } from "@/lib/calendar";
import { blocksForDate, freeGaps } from "@/lib/scheduler";
import {
  WEEKDAY_LABELS,
  addDays,
  fmtDuration,
  fmtTime,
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

function WeekPage() {
  const { today } = useClock();
  const [start, setStart] = useFollowing(weekStart(today));
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const days = useMemo(() => weekDates(start), [start]);

  const categories = useCategories();
  const profile = useProfile();
  const blocks = useBlocks();
  const tasks = useTasks(start, addDays(start, 6));
  const calendar = useCalendarEvents(start, addDays(start, 7));
  const holidays = useHolidays(start, addDays(start, 7));
  const taskM = useTaskMutations();

  const wake = fmtTime(profile.data?.wake_time) || "07:00";
  const sleep = fmtTime(profile.data?.sleep_time) || "23:00";

  const columns = days.map((date) => {
    const events = eventsOn(calendar.events, date);
    const allDay = events.filter((e) => e.start === null);
    const dayBlocks = [...blocksForDate(blocks.data ?? [], date), ...asBlocks(events, date)];
    const dayTasks = (tasks.data ?? []).filter((t) => t.date === date);
    const gaps = freeGaps(dayBlocks, dayTasks, wake, sleep, 40);
    const freeMinutes = gaps.reduce((s, g) => s + (g.end - g.start), 0);
    return { date, dayBlocks, dayTasks, freeMinutes, allDay };
  });

  const busiest = [...columns].sort((a, b) => a.freeMinutes - b.freeMinutes)[0];

  function saveDraft(d: TaskDraft) {
    const payload = draftPayload(d);
    const done = { onError: (e: Error) => toast.error(e.message) };
    if (d.id) taskM.update.mutate({ id: d.id, ...payload }, done);
    else taskM.create.mutate({ ...payload, source: "manual", status: "planned" }, done);
    setDraft(null);
  }

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader eyebrow="This week" title={weekRange(start)} />

        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, -7))}>
            ← Last week
          </DFButton>
          <DFButton variant="quiet" size="sm" onClick={() => setStart(weekStart(today))}>
            This week
          </DFButton>
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, 7))}>
            Next week →
          </DFButton>
        </div>

        {busiest && busiest.freeMinutes < 120 && (
          <p className="card p-4 text-body">
            <span className="font-semibold">
              {WEEKDAY_LABELS[parseISODate(busiest.date).getDay()]}
            </span>{" "}
            is your tightest day, with only {fmtDuration(busiest.freeMinutes)} free. Worth keeping
            it light.
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {columns.map(({ date, dayBlocks, dayTasks, freeMinutes, allDay }) => (
            <section
              key={date}
              className={`rounded-2xl border p-4 ${
                date === today ? "border border-olive/30 bg-olive/8" : "border-line bg-cream"
              }`}
            >
              <div className="flex items-baseline justify-between">
                <h2 className="text-lead font-bold">
                  <Link to="/today" search={{ date }} className="hover:underline">
                    {WEEKDAY_LABELS[parseISODate(date).getDay()]}{" "}
                    <span className="text-inksoft">{parseISODate(date).getDate()}</span>
                    <span className="ml-1 text-meta font-semibold text-olive">View day →</span>
                  </Link>
                </h2>
                {/* a free day is obvious; the hours only help once something is planned */}
                {(dayBlocks.length > 0 || dayTasks.length > 0) && (
                  <span className="text-caption text-inksoft tnum">
                    {fmtDuration(freeMinutes)} free
                  </span>
                )}
              </div>

              <div className="mt-2">
                <DayChips holidays={holidaysOn(holidays.holidays, date)} allDay={allDay} />
              </div>
              <ul className="mt-3 space-y-2">
                {[
                  ...dayBlocks.map((b) => ({ at: toMinutes(b.start_time), block: b, task: null })),
                  ...dayTasks.map((t) => ({
                    at: t.start_time ? toMinutes(t.start_time) : -1,
                    block: null,
                    task: t,
                  })),
                ]
                  .sort((a, b) => a.at - b.at)
                  .map(({ block: b, task: t }) =>
                    b ? (
                      <li
                        key={b.id}
                        className={`flex items-center gap-2 border-l-2 pl-2.5 ${isCalendarBlock(b) ? "border-sky" : "border-ink"}`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-caption font-semibold text-inksoft tnum">
                            {fmtTime(b.start_time)} - {fmtTime(b.end_time)}
                            {isCalendarBlock(b) ? " · Google" : ""}
                          </p>
                          <p className="text-body-sm font-semibold leading-snug">{b.title}</p>
                        </div>
                        <AlertBell block={b} />
                      </li>
                    ) : t ? (
                      <li
                        key={t.id}
                        data-colour={categories.find(t.category_key ?? t.category)?.colour}
                        className={`category-chip flex items-center gap-2 rounded pl-2.5 ${t.status === "done" ? "settled border-line" : "border-olive"}`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-caption font-semibold text-inksoft tnum">
                            {t.start_time
                              ? `${fmtTime(t.start_time)} - ${fmtTime(t.end_time)}`
                              : "Any time"}
                            {t.status === "done" ? " · done" : ""}
                          </p>
                          <button
                            onClick={() => setDraft(draftFromTask(t))}
                            className="text-left text-body-sm font-semibold leading-snug underline decoration-transparent hover:decoration-inherit"
                          >
                            {t.title}
                          </button>
                          <div className="text-caption text-inksoft">
                            <CategoryLabel categoryKey={t.category_key ?? t.category} />
                          </div>
                        </div>
                        {t.start_time && t.status === "planned" && <AlertBell task={t} />}
                      </li>
                    ) : null,
                  )}
                {!dayBlocks.length && !dayTasks.length && (
                  <li className="text-meta text-inksoft">Nothing planned yet.</li>
                )}
              </ul>

              <button
                onClick={() => setDraft(emptyDraft(date))}
                className="mt-3 text-meta font-semibold text-olive underline"
              >
                Add to this day
              </button>
            </section>
          ))}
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

const trashed = () => toast("Deleted. It stays in Settings, Recently deleted, for 30 days.");

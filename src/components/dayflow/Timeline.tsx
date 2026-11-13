import { Check, Ellipsis, Play } from "lucide-react";
import { useState } from "react";
import { AlertBell } from "./AlertBell";
import { CategoryLabel } from "./Categories";
import { useCategories } from "@/lib/categories";
import { DFButton } from "@/components/dayflow/Button";
import type { Suggestion, Task } from "@/lib/api";
import { isCalendarBlock } from "@/lib/calendar";
import { readSteps } from "@/lib/steps";
import type { TimelineEntry } from "@/lib/scheduler";
import { fmtDuration, fmtTime, fromMinutes } from "@/lib/time";
import { haptic } from "@/lib/haptics";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { addDays, isoDate } from "@/lib/time";

type Props = {
  entries: TimelineEntry[];
  now: number | null;
  onToggleDone: (task: Task) => void;
  onEditTask: (task: Task) => void;
  onNudgeTask: (task: Task, minutes: number) => void;
  onResizeTask: (task: Task, minutes: number) => void;
  onAccept: (s: Suggestion) => void;
  onSnooze: (s: Suggestion) => void;
  onDismiss: (s: Suggestion) => void;
  onPlanGap: (startMinutes: number, endMinutes: number) => void;
  onStartTask?: ((task: Task) => void) | undefined;
  onRestoreTask?: ((task: Task) => void) | undefined;
  onMoveTask?: ((task: Task, date: string) => void) | undefined;
  onDeleteTask?: ((task: Task) => void) | undefined;
  /** set while choosing several tasks at once */
  selected?: Set<string> | undefined;
  onSelect?: ((task: Task) => void) | undefined;
};

function badge(e: TimelineEntry): string {
  if (e.kind === "fixed")
    return e.block && isCalendarBlock(e.block)
      ? "Google"
      : e.block?.id.startsWith("travel:")
        ? ""
        : "Fixed";
  if (e.status === "done") return "Done";
  if (e.status === "skipped") return "Dropped";
  if (e.status === "in_progress") return "Running";
  if (e.status === "paused") return "Paused";
  if (e.task?.series_id) return "Repeats";
  return e.task?.source === "exam_plan" ? "Revision" : "";
}

export function Timeline({
  entries,
  now,
  onToggleDone,
  onEditTask,
  onNudgeTask,
  onResizeTask,
  onAccept,
  onSnooze,
  onDismiss,
  onPlanGap,
  onStartTask,
  onRestoreTask,
  onMoveTask,
  onDeleteTask,
  selected,
  onSelect,
}: Props) {
  const categories = useCategories();
  if (!entries.length) {
    return (
      <div className="rounded-2xl border border-dashed border-ink/25 px-5 py-8 text-center">
        <p className="text-lead font-semibold">This day is completely open.</p>
        <p className="mt-1 text-body-sm text-inksoft">
          Add your first thing, or set your timetable so DayFlow can plan around it.
        </p>
        <DFButton variant="outline" className="mt-4" onClick={() => onPlanGap(9 * 60, 10 * 60)}>
          Add something
        </DFButton>
      </div>
    );
  }

  return (
    <ol className="relative">
      {entries.map((e, i) => {
        // free time that's already gone isn't worth planning
        const freeFrom = e.kind === "free" && now !== null ? Math.max(e.start, now) : e.start;
        if (e.kind === "free" && e.end - freeFrom < 20) return null;
        const past = now !== null && !e.anytime && e.end <= now;
        const isNow =
          now !== null &&
          !e.anytime &&
          e.kind !== "free" &&
          e.status !== "done" &&
          e.start <= now &&
          now < e.end;
        const showNow =
          now !== null &&
          !e.anytime &&
          e.start <= now &&
          (i === entries.length - 1 ? now < e.end : now < (entries[i + 1]?.start ?? e.end));
        return (
          <li
            key={e.id}
            aria-current={isNow ? "time" : undefined}
            className={`border-b border-line last:border-b-0 ${past ? "settled" : ""}`}
          >
            <div className={`flex gap-3 py-3 ${isNow ? "-mx-2 rounded-xl bg-olive/8 px-2" : ""}`}>
              <span className="w-[46px] shrink-0 pt-0.5 text-right text-caption leading-tight tnum">
                {e.anytime ? (
                  <span className="block font-semibold text-inksoft">Any time</span>
                ) : (
                  <>
                    <span className="block font-semibold text-ink">{fromMinutes(freeFrom)}</span>
                    {e.kind !== "free" && (
                      <span className="block text-inksoft">{fromMinutes(e.end)}</span>
                    )}
                  </>
                )}
              </span>

              {e.kind === "free" ? (
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-ink/20 px-3 py-1.5">
                  <span className="text-meta text-inksoft">
                    {fmtDuration(e.end - freeFrom)} free
                  </span>
                  <button
                    onClick={() => onPlanGap(freeFrom, e.end)}
                    className="text-meta font-semibold text-olive underline"
                  >
                    Plan this time
                  </button>
                </div>
              ) : e.kind === "suggestion" && e.suggestion ? (
                <div className="min-w-0 flex-1 rounded-2xl border border-amber/60 bg-cream shadow-sm p-4">
                  <p className="caps text-inksoft">Suggestion</p>
                  <p className="mt-1.5 text-lead font-semibold leading-snug">{e.title}</p>
                  <CategoryLabel categoryKey={e.suggestion.category_key ?? e.category} />
                  {e.reason && (
                    <p className="mt-1.5 text-body-sm leading-snug text-inksoft">
                      <span className="font-semibold text-ink">Why? </span>
                      {e.reason}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <DFButton
                      variant="accent"
                      size="sm"
                      onClick={() => e.suggestion && onAccept(e.suggestion)}
                    >
                      Accept
                    </DFButton>
                    <DFButton
                      variant="outline"
                      size="sm"
                      onClick={() => e.suggestion && onSnooze(e.suggestion)}
                    >
                      Snooze
                    </DFButton>
                    <DFButton
                      variant="quiet"
                      size="sm"
                      onClick={() => e.suggestion && onDismiss(e.suggestion)}
                    >
                      Dismiss
                    </DFButton>
                  </div>
                </div>
              ) : (
                <>
                  {selected && e.kind === "task" && e.task && (
                    <input
                      type="checkbox"
                      checked={selected.has(e.task.id)}
                      onChange={() => e.task && onSelect?.(e.task)}
                      aria-label={`Select ${e.title}`}
                      className="mt-1.5 size-5 shrink-0 accent-[var(--olive)]"
                    />
                  )}
                  <div
                    data-colour={categories.find(e.task?.category_key ?? e.category)?.colour}
                    className={`min-w-0 flex-1 border-l-2 pl-3 ${e.kind === "task" ? "category-chip" : ""} ${
                      e.kind === "fixed"
                        ? "border-ink"
                        : e.status === "done"
                          ? "border-line"
                          : "border-olive"
                    } ${e.status === "done" || e.status === "skipped" ? "settled" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p
                          className={`text-lead font-semibold leading-snug ${
                            e.status === "done" ? "line-through decoration-inksoft/60" : ""
                          }`}
                        >
                          {e.title}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-meta text-inksoft">
                          {e.location && <span>{e.location}</span>}
                          {e.kind === "task" && (
                            <CategoryLabel categoryKey={e.task?.category_key ?? e.category} />
                          )}
                          {e.task && <StepCount task={e.task} />}
                          {e.task?.estimate_minutes && !e.task.start_time && (
                            <span className="tnum">
                              about {fmtDuration(e.task.estimate_minutes)}
                            </span>
                          )}
                          {e.task?.depends_on &&
                            (() => {
                              const before = entries.find((x) => x.task?.id === e.task!.depends_on);
                              return before && before.status !== "done" ? (
                                <span className="font-semibold text-amber-700 dark:text-amber">
                                  After {before.title}
                                </span>
                              ) : null;
                            })()}
                          {e.task?.tags?.map((t) => (
                            <span key={t} className="text-inksoft">
                              #{t}
                            </span>
                          ))}
                          {isNow && (
                            <span className="font-semibold text-olive">
                              {fmtDuration(e.end - (now ?? e.end))} left
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {badge(e) && (
                          <span
                            className={`badge ${
                              e.kind === "fixed"
                                ? "bg-ink/10 text-ink"
                                : e.status === "done"
                                  ? "text-inksoft"
                                  : "bg-olive/8 text-olive"
                            }`}
                          >
                            {badge(e)}
                          </span>
                        )}
                        {e.kind === "fixed" && e.block && <AlertBell block={e.block} />}
                        {e.kind === "task" && e.task?.start_time && e.status === "planned" && (
                          <AlertBell task={e.task} />
                        )}
                      </div>
                    </div>

                    {e.status === "skipped" && e.task && onRestoreTask && (
                      <button
                        onClick={() => e.task && onRestoreTask(e.task)}
                        className="mt-2 text-meta font-semibold text-olive underline"
                      >
                        Bring back
                      </button>
                    )}
                    {e.kind === "task" &&
                      e.task &&
                      !e.task.started_at &&
                      e.status !== "skipped" && (
                        <div className="mt-2 flex items-center gap-1.5">
                          <button
                            onClick={() => e.task && onToggleDone(e.task)}
                            aria-label={e.status === "done" ? "Not done" : "Mark done"}
                            className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-meta font-semibold ${
                              e.status === "done"
                                ? "border-line text-inksoft"
                                : "border-olive/40 text-olive"
                            }`}
                          >
                            <Check size={14} aria-hidden />
                            {e.status === "done" ? "Undo" : "Done"}
                          </button>
                          {onStartTask && e.status === "planned" && (
                            <button
                              onClick={() => {
                                haptic();
                                if (e.task) onStartTask(e.task);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-full border border-line px-3 text-meta font-semibold"
                            >
                              <Play size={12} aria-hidden />
                              Start
                            </button>
                          )}
                          {e.task && (
                            <TaskMenu
                              task={e.task}
                              onEdit={onEditTask}
                              onNudge={onNudgeTask}
                              onResize={onResizeTask}
                              onMove={onMoveTask}
                              onDelete={onDeleteTask}
                            />
                          )}
                        </div>
                      )}
                    {e.kind === "task" && e.task?.started_at && (
                      <button
                        onClick={() => e.task && onEditTask(e.task)}
                        className="mt-2 text-meta text-inksoft underline"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {showNow && now !== null && !isNow && (
              <div className="flex items-center gap-2 pb-3 pl-[46px]">
                <span className="h-2 w-2 rounded-full bg-olive" />
                <span className="h-px flex-1 bg-olive/50" />
                <span className="text-label font-bold text-olive tnum">
                  {fmtTime(fromMinutes(now))}
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const menuItem =
  "block w-full rounded-lg px-2 py-2 text-left text-body-sm font-semibold hover:bg-ink/5";

/** One menu at a time; it closes on a tap outside, on Escape and after any choice. */
function TaskMenu({
  task,
  onEdit,
  onNudge,
  onResize,
  onMove,
  onDelete,
}: {
  task: Task;
  onEdit: (t: Task) => void;
  onNudge: (t: Task, minutes: number) => void;
  onResize: (t: Task, minutes: number) => void;
  onMove?: ((t: Task, date: string) => void) | undefined;
  onDelete?: ((t: Task) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const tomorrow = addDays(isoDate(), 1);
  const timed = !!task.start_time && !!task.end_time;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`More for ${task.title}`}
        className="ml-auto grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
      >
        <Ellipsis size={16} aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 rounded-xl border-line bg-cream p-2">
        <button className={menuItem} onClick={run(() => onEdit(task))}>
          Edit
        </button>
        {onMove && task.date !== tomorrow && (
          <button className={menuItem} onClick={run(() => onMove(task, tomorrow))}>
            Move to tomorrow
          </button>
        )}
        {onMove && task.date < isoDate() && (
          <button className={menuItem} onClick={run(() => onMove(task, isoDate()))}>
            Move to today
          </button>
        )}
        {timed && (
          <>
            <p className="mt-1.5 px-2 caps text-inksoft">Move or resize</p>
            <div className="mt-1 grid grid-cols-2 gap-1">
              {(
                [
                  ["30 min earlier", "30 minutes earlier", onNudge, -30],
                  ["30 min later", "30 minutes later", onNudge, 30],
                  ["Shorter", "15 minutes shorter", onResize, -15],
                  ["Longer", "15 minutes longer", onResize, 15],
                ] as const
              ).map(([text, label, change, minutes]) => (
                <button
                  key={text}
                  aria-label={`Make ${task.title} ${label}`}
                  onClick={() => change(task, minutes)}
                  className="rounded-lg border border-line px-2 py-1.5 text-caption"
                >
                  {text}
                </button>
              ))}
            </div>
          </>
        )}
        {onDelete && (
          <button className={`${menuItem} mt-1 text-rose`} onClick={run(() => onDelete(task))}>
            Delete
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function StepCount({ task }: { task: Task }) {
  const steps = readSteps(task.steps);
  if (!steps.length) return null;
  const done = steps.filter((s) => s.done).length;
  return (
    <span className="tnum">
      {done}/{steps.length} steps
    </span>
  );
}

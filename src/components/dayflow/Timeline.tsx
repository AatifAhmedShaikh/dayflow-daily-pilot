import { CategoryLabel } from "./Categories";
import { useCategories } from "@/lib/categories";
import { DFButton } from "@/components/dayflow/Button";
import type { Suggestion, Task } from "@/lib/api";
import type { TimelineEntry } from "@/lib/scheduler";
import { fmtDuration, fmtTime, fromMinutes } from "@/lib/time";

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
  onStartTask?: (task: Task) => void;
};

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
}: Props) {
  const categories = useCategories();
  if (!entries.length) {
    return (
      <div className="rounded-2xl border border-dashed border-ink/25 px-5 py-8 text-center">
        <p className="text-[17px] font-semibold">This day is completely open.</p>
        <p className="mt-1 text-[14px] text-inksoft">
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
        const showNow =
          now !== null &&
          e.start <= now &&
          (i === entries.length - 1 ? now < e.end : now < (entries[i + 1]?.start ?? e.end));
        return (
          <li key={e.id} className="border-b border-line last:border-b-0">
            <div className="flex gap-3 py-3.5">
              <span className="w-[46px] shrink-0 pt-0.5 text-right text-[12px] font-medium text-inksoft tnum">
                {fromMinutes(e.start)}
              </span>

              {e.kind === "free" ? (
                <div className="min-w-0 flex-1">
                  <div className="rounded-xl border border-dashed border-ink/25 px-4 py-3.5">
                    <p className="text-[15px] font-semibold">{fmtDuration(e.end - e.start)} free</p>
                    <p className="mt-0.5 text-[13px] text-inksoft">
                      Nothing scheduled here. Want to plan it?
                    </p>
                    <button
                      onClick={() => onPlanGap(e.start, e.end)}
                      className="mt-2 text-[13px] font-semibold text-olive underline"
                    >
                      Plan this time
                    </button>
                  </div>
                </div>
              ) : e.kind === "suggestion" && e.suggestion ? (
                <div className="min-w-0 flex-1 rounded-2xl border-2 border-ink bg-cream p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-inksoft">
                      Suggestion
                    </p>
                    <p className="text-[12px] font-medium text-inksoft tnum">
                      {fromMinutes(e.start)} – {fromMinutes(e.end)}
                    </p>
                  </div>
                  <p className="mt-2 text-[16px] font-semibold leading-snug">{e.title}</p>
                  <CategoryLabel categoryKey={e.suggestion.category_key ?? e.category} />
                  {e.reason && (
                    <p className="mt-1.5 text-[14px] leading-snug text-inksoft">
                      <span className="font-semibold text-ink">Why? </span>
                      {e.reason}
                    </p>
                  )}
                  <div className="mt-3.5 flex flex-wrap gap-2">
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
                <div
                  data-colour={categories.find(e.task?.category_key ?? e.category)?.colour}
                  className={`min-w-0 flex-1 border-l-2 pl-3 ${e.kind === "task" ? "category-chip" : ""} ${
                    e.kind === "fixed"
                      ? "border-ink"
                      : e.status === "done"
                        ? "border-line"
                        : "border-olive"
                  } ${e.status === "done" ? "opacity-60" : ""}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        className={`text-[16px] font-semibold leading-snug ${
                          e.status === "done" ? "line-through decoration-inksoft/60" : ""
                        }`}
                      >
                        {e.title}
                      </p>
                      <p className="mt-0.5 text-[13px] text-inksoft tnum">
                        {fromMinutes(e.start)} – {fromMinutes(e.end)}
                        {e.location ? ` · ${e.location}` : ""}
                        {e.kind === "task" && (
                          <span className="ml-2 inline-flex">
                            <CategoryLabel categoryKey={e.task?.category_key ?? e.category} />
                          </span>
                        )}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        e.kind === "fixed"
                          ? "bg-ink/10 text-ink"
                          : e.status === "done"
                            ? "text-inksoft"
                            : "bg-olive/12 text-olive"
                      }`}
                    >
                      {e.kind === "fixed"
                        ? "Fixed"
                        : e.status === "done"
                          ? "Done"
                          : e.status === "in_progress"
                            ? "Running"
                            : e.status === "paused"
                              ? "Paused"
                              : e.task?.source === "exam_plan"
                                ? "Revision"
                                : "Flexible"}
                    </span>
                  </div>

                  {e.kind === "task" && e.task && !e.task.started_at && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
                      {onStartTask && e.status === "planned" && (
                        <button
                          onClick={() => e.task && onStartTask(e.task)}
                          className="font-semibold text-ink underline"
                        >
                          Start now
                        </button>
                      )}
                      <button
                        onClick={() => e.task && onToggleDone(e.task)}
                        className="font-semibold text-olive underline"
                      >
                        {e.status === "done" ? "Mark as not done" : "Mark complete"}
                      </button>
                      <button
                        onClick={() => e.task && onEditTask(e.task)}
                        className="text-inksoft underline"
                      >
                        Edit
                      </button>
                      <span className="flex items-center gap-1 text-inksoft">
                        <button
                          aria-label={`Move ${e.title} 30 minutes earlier`}
                          onClick={() => e.task && onNudgeTask(e.task, -30)}
                          className="rounded-md border border-line px-1.5"
                        >
                          −30m
                        </button>
                        <button
                          aria-label={`Move ${e.title} 30 minutes later`}
                          onClick={() => e.task && onNudgeTask(e.task, 30)}
                          className="rounded-md border border-line px-1.5"
                        >
                          +30m
                        </button>
                        <button
                          aria-label={`Make ${e.title} 15 minutes shorter`}
                          onClick={() => e.task && onResizeTask(e.task, -15)}
                          className="rounded-md border border-line px-1.5"
                        >
                          shorter
                        </button>
                        <button
                          aria-label={`Make ${e.title} 15 minutes longer`}
                          onClick={() => e.task && onResizeTask(e.task, 15)}
                          className="rounded-md border border-line px-1.5"
                        >
                          longer
                        </button>
                      </span>
                    </div>
                  )}
                  {e.kind === "task" && e.task?.started_at && (
                    <button
                      onClick={() => e.task && onEditTask(e.task)}
                      className="mt-2 text-[13px] text-inksoft underline"
                    >
                      Edit
                    </button>
                  )}
                  {e.kind === "fixed" && (
                    <p className="mt-1.5 text-[12px] text-inksoft">
                      Locked — DayFlow plans around this.
                    </p>
                  )}
                </div>
              )}
            </div>

            {showNow && now !== null && (
              <div className="flex items-center gap-2 pb-3 pl-[46px]">
                <span className="h-2 w-2 rounded-full bg-olive" />
                <span className="h-px flex-1 bg-olive/50" />
                <span className="text-[11px] font-bold text-olive tnum">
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

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { useTaskMutations, type Task } from "@/lib/api";
import type { Briefing, Mission } from "@/lib/briefing";
import { addDays, fromMinutes, longDate } from "@/lib/time";
import { haptic } from "@/lib/haptics";

const KIND_LABEL = { fixed: "fixed", task: "planned", proposed: "suggested" } as const;
const heading = "caps";

/**
 * Today's top three, always in view. The rest of the briefing (what to watch, move or
 * drop, and a suggested schedule) folds away and remembers if you open it for the day.
 */
export function Launchpad({
  briefing,
  date,
  name,
  onStart,
  onToggleDone,
  onPlanMission,
}: {
  briefing: Briefing;
  date: string;
  name: string;
  onStart?: ((t: Task) => void) | undefined;
  onToggleDone: (t: Task) => void;
  onPlanMission: (m: Mission) => void;
}) {
  const key = `dayflow:launchpad:${date}`;
  const [open, setOpen] = useState(false);
  const [allAttention, setAllAttention] = useState(false);
  const taskM = useTaskMutations();

  useEffect(() => {
    let opened = false;
    try {
      opened = localStorage.getItem(key) === "open";
    } catch {
      /* private mode */
    }
    setOpen(opened);
  }, [key]);

  function toggle() {
    setOpen(!open);
    try {
      if (open) localStorage.removeItem(key);
      else localStorage.setItem(key, "open");
    } catch {
      /* private mode */
    }
  }

  const move = (t: Task, to: string, message: string) =>
    taskM.update.mutate(
      { id: t.id, date: to },
      { onSuccess: () => toast(message), onError: (e) => toast.error(e.message) },
    );
  const drop = (t: Task) =>
    taskM.update.mutate(
      { id: t.id, status: "skipped" },
      { onSuccess: () => toast(`Let go of ${t.title}.`), onError: (e) => toast.error(e.message) },
    );

  const proposed = briefing.plan.filter((b) => b.kind === "proposed" && b.task);
  async function applyPlan() {
    try {
      await Promise.all(
        proposed.map((b) => {
          const t = b.task!;
          const times = { date, start_time: fromMinutes(b.start), end_time: fromMinutes(b.end) };
          // a split task keeps its first part; each later part becomes a task of its own
          return b.part && b.part.n > 1
            ? taskM.create.mutateAsync({
                ...times,
                title: `${t.title} (part ${b.part.n} of ${b.part.of})`,
                category: t.category,
                category_key: t.category_key,
                priority: t.priority,
                deadline_id: t.deadline_id,
                source: "manual",
                status: "planned",
              })
            : taskM.update.mutateAsync({ id: t.id, ...times });
        }),
      );
      toast.success(
        `Done. ${proposed.length} ${proposed.length === 1 ? "block is" : "blocks are"} on your timeline${name ? `, ${name}` : ""}.`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const missionIds = new Set(briefing.missions.map((m) => m.task?.id));
  const leftovers = briefing.carryOver.filter((t) => !missionIds.has(t.id));
  const moving = briefing.postpone.length + briefing.drop.length;
  const more = [
    briefing.attention.length && `${briefing.attention.length} to watch`,
    moving && `${moving} to move`,
    leftovers.length && `${leftovers.length} left over`,
    briefing.plan.length && "a suggested schedule",
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <section aria-label="Today's priorities" className="card p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-heading font-bold">Today's priorities</h2>
        {more && (
          <button
            onClick={toggle}
            aria-expanded={open}
            className="more-link shrink-0 text-meta font-semibold text-inksoft hover:text-ink"
          >
            {open ? "Show less" : "Show more"}
          </button>
        )}
      </div>
      {briefing.missions.length ? (
        <ol className="mt-3 space-y-3">
          {briefing.missions.map((m, i) => (
            <li key={m.key} className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-meta font-bold text-cream">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-lead font-semibold leading-snug">{m.title}</span>
                <span className="block text-caption text-inksoft">{m.why}</span>
              </span>
              {!m.task ? (
                <DFButton size="sm" variant="outline" onClick={() => onPlanMission(m)}>
                  Plan it
                </DFButton>
              ) : m.task.date < date ? (
                <DFButton
                  size="sm"
                  variant="outline"
                  onClick={() => move(m.task!, date, "Brought into today.")}
                >
                  Today
                </DFButton>
              ) : (
                onStart &&
                m.task.status === "planned" && (
                  <DFButton
                    size="sm"
                    variant="olive"
                    onClick={() => {
                      haptic();
                      onStart(m.task!);
                    }}
                  >
                    Start
                  </DFButton>
                )
              )}
              {m.task && (
                <DFButton
                  size="icon"
                  variant="quiet"
                  aria-label={`Mark ${m.title} done`}
                  title="Done"
                  onClick={() => onToggleDone(m.task!)}
                >
                  <Check size={16} aria-hidden />
                </DFButton>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-1.5 text-body-sm text-inksoft">
          Nothing pressing. Add a task, or enjoy the room.
        </p>
      )}
      {more && !open && <p className="mt-3 text-caption text-inksoft">Also: {more}.</p>}

      {open && (
        <div className="mt-5 space-y-6 border-t border-line pt-4">
          {briefing.attention.length > 0 && (
            <div>
              <p className={`${heading} text-rose`}>What deserves attention</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-body-sm">
                {(allAttention ? briefing.attention : briefing.attention.slice(0, 3)).map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
              {briefing.attention.length > 3 && (
                <button
                  onClick={() => setAllAttention(!allAttention)}
                  className="mt-1 text-meta font-semibold text-inksoft underline"
                >
                  {allAttention ? "Show less" : `${briefing.attention.length - 3} more`}
                </button>
              )}
            </div>
          )}

          {(briefing.postpone.length > 0 || briefing.drop.length > 0) && (
            <div>
              <p className={`${heading} text-inksoft`}>Postpone or let go</p>
              <ul className="mt-1 divide-y divide-line">
                {briefing.postpone.map(({ task, reason }) => (
                  <li key={task.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-body-sm font-semibold">{task.title}</span>
                      <span className="block text-caption text-inksoft">{reason}</span>
                    </span>
                    <DFButton
                      size="sm"
                      variant="quiet"
                      onClick={() =>
                        move(task, addDays(date, 1), `${task.title} moved to tomorrow.`)
                      }
                    >
                      Move to tomorrow
                    </DFButton>
                  </li>
                ))}
                {briefing.drop.map(({ task, reason }) => (
                  <li key={task.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-body-sm font-semibold">{task.title}</span>
                      <span className="block text-caption text-inksoft">{reason}</span>
                    </span>
                    <DFButton size="sm" variant="danger" onClick={() => drop(task)}>
                      Drop it
                    </DFButton>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {leftovers.length > 0 && (
            <div>
              <p className={`${heading} text-inksoft`}>Left over from earlier</p>
              <ul className="mt-1 divide-y divide-line">
                {leftovers.slice(0, 5).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-body-sm font-semibold">{t.title}</span>
                      <span className="block text-caption text-inksoft">{longDate(t.date)}</span>
                    </span>
                    <DFButton
                      size="sm"
                      variant="outline"
                      onClick={() => move(t, date, "Brought into today.")}
                    >
                      Bring to today
                    </DFButton>
                    <DFButton size="sm" variant="ghost" onClick={() => drop(t)}>
                      Drop
                    </DFButton>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {briefing.plan.length > 0 && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className={`${heading} text-olive`}>Suggested schedule</p>
                {proposed.length > 0 && (
                  <DFButton size="sm" disabled={taskM.update.isPending} onClick={applyPlan}>
                    Use this schedule
                  </DFButton>
                )}
              </div>
              <ol className="mt-1.5 space-y-1">
                {briefing.plan.map((b) => (
                  <li
                    key={b.key}
                    className={`flex items-baseline gap-3 rounded-lg px-2 py-1.5 text-body-sm ${
                      b.kind === "proposed" ? "bg-amber/15" : b.kind === "fixed" ? "bg-olive/8" : ""
                    }`}
                  >
                    <span className="w-[92px] shrink-0 font-semibold tnum">
                      {fromMinutes(b.start)}-{fromMinutes(b.end)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{b.title}</span>
                    <span className="shrink-0 text-label text-inksoft">
                      {b.key.startsWith("block-gcal:") ? "Google" : KIND_LABEL[b.kind]}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

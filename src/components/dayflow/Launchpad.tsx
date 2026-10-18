import { Sunrise } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { useTaskMutations, type Task } from "@/lib/api";
import type { Briefing, Mission } from "@/lib/briefing";
import { addDays, fromMinutes, longDate } from "@/lib/time";

const KIND_LABEL = { fixed: "fixed", task: "planned", proposed: "suggested" } as const;
const heading = "text-[11px] font-bold uppercase tracking-[0.16em]";

/**
 * The morning briefing. Open by default before noon, and it remembers if you
 * put it away for the day.
 */
export function Launchpad({
  briefing,
  date,
  now,
  name,
  onStart,
  onToggleDone,
  onPlanMission,
}: {
  briefing: Briefing;
  date: string;
  now: number;
  name: string;
  onStart?: ((t: Task) => void) | undefined;
  onToggleDone: (t: Task) => void;
  onPlanMission: (m: Mission) => void;
}) {
  const key = `dayflow:launchpad:${date}`;
  const [open, setOpen] = useState(false);
  const taskM = useTaskMutations();

  useEffect(() => {
    let hidden = false;
    try {
      hidden = localStorage.getItem(key) === "hidden";
    } catch {
      /* private mode */
    }
    setOpen(!hidden && now < 12 * 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  function toggle() {
    setOpen(!open);
    try {
      if (open) localStorage.setItem(key, "hidden");
      else localStorage.removeItem(key);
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
        proposed.map((b) =>
          taskM.update.mutateAsync({
            id: b.task!.id,
            date,
            start_time: fromMinutes(b.start),
            end_time: fromMinutes(b.end),
          }),
        ),
      );
      toast.success(
        `Done. ${proposed.length} task${proposed.length === 1 ? " is" : "s are"} on your timeline${name ? `, ${name}` : ""}.`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const missionIds = new Set(briefing.missions.map((m) => m.task?.id));
  const leftovers = briefing.carryOver.filter((t) => !missionIds.has(t.id));
  const summary = [
    briefing.missions.length &&
      `${briefing.missions.length} mission${briefing.missions.length === 1 ? "" : "s"}`,
    briefing.attention.length && `${briefing.attention.length} to watch`,
    leftovers.length && `${leftovers.length} left over`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section aria-label="Morning launchpad" className="rounded-2xl border-2 border-ink bg-cream">
      <button
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-5 text-left"
      >
        <Sunrise size={22} className="shrink-0 text-amber" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-extrabold">Morning launchpad</span>
          <span className="block text-[13px] text-inksoft">
            {summary || "A clear day. Nothing needs you yet."}
          </span>
        </span>
        <span className="text-[13px] font-semibold text-inksoft">{open ? "Hide" : "Show"}</span>
      </button>

      {open && (
        <div className="space-y-6 border-t border-line px-5 pb-5 pt-4">
          <div>
            <p className={`${heading} text-olive`}>Your three missions</p>
            {briefing.missions.length ? (
              <ol className="mt-2 space-y-2.5">
                {briefing.missions.map((m, i) => (
                  <li key={m.key} className="flex flex-wrap items-start gap-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-[13px] font-bold text-cream">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-[15px] font-semibold ${m.task?.status === "done" ? "text-inksoft line-through" : ""}`}
                      >
                        {m.title}
                      </span>
                      <span className="block text-[13px] text-inksoft">{m.why}</span>
                    </span>
                    <span className="flex w-full gap-1.5 pl-10 sm:w-auto sm:pl-0">
                      {m.task ? (
                        <>
                          {onStart && m.task.date === date && m.task.status === "planned" && (
                            <DFButton size="sm" variant="olive" onClick={() => onStart(m.task!)}>
                              Start
                            </DFButton>
                          )}
                          {m.task.date < date && (
                            <DFButton
                              size="sm"
                              variant="outline"
                              onClick={() => move(m.task!, date, "Brought into today.")}
                            >
                              Bring to today
                            </DFButton>
                          )}
                          <DFButton size="sm" variant="quiet" onClick={() => onToggleDone(m.task!)}>
                            Done
                          </DFButton>
                        </>
                      ) : (
                        <DFButton size="sm" variant="outline" onClick={() => onPlanMission(m)}>
                          Plan it
                        </DFButton>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-[14px] text-inksoft">
                Nothing pressing. Add a task, or enjoy the room.
              </p>
            )}
          </div>

          {briefing.attention.length > 0 && (
            <div>
              <p className={`${heading} text-rose`}>What deserves attention</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[14px]">
                {briefing.attention.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          {(briefing.postpone.length > 0 || briefing.drop.length > 0) && (
            <div>
              <p className={`${heading} text-inksoft`}>Postpone or let go</p>
              <ul className="mt-1 divide-y divide-line">
                {briefing.postpone.map(({ task, reason }) => (
                  <li key={task.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold">{task.title}</span>
                      <span className="block text-[12px] text-inksoft">{reason}</span>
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
                      <span className="block text-[14px] font-semibold">{task.title}</span>
                      <span className="block text-[12px] text-inksoft">{reason}</span>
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
                      <span className="block text-[14px] font-semibold">{t.title}</span>
                      <span className="block text-[12px] text-inksoft">{longDate(t.date)}</span>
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
                    className={`flex items-baseline gap-3 rounded-lg px-2 py-1.5 text-[14px] ${
                      b.kind === "proposed" ? "bg-amber/15" : b.kind === "fixed" ? "bg-olive/8" : ""
                    }`}
                  >
                    <span className="w-[92px] shrink-0 font-semibold tnum">
                      {fromMinutes(b.start)}-{fromMinutes(b.end)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{b.title}</span>
                    <span className="shrink-0 text-[11px] text-inksoft">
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

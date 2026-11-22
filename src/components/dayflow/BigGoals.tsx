import { useQuery } from "@tanstack/react-query";
import { Mountain, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { supabase } from "@/integrations/supabase/client";
import { useOwn, useOwnMutations, useTaskMutations, type Row } from "@/lib/api";
import { dbError } from "@/lib/errors";
import { AREAS, areaName, readMilestones, stalled, type Area, type Milestone } from "@/lib/life";
import { addDays, daysUntil, isoDate, longDate, shortDate } from "@/lib/time";

type Goal = Row<"life_goals">;

/** Big goals with milestones: the long-range half of the Goals page. */
export function BigGoals() {
  const goals = useOwn("life_goals");
  const m = useOwnMutations("life_goals");
  const [area, setArea] = useState<Area | "all">("all");
  const list = [...(goals.data ?? [])].sort(
    (a, b) => Number(!!a.done_at) - Number(!!b.done_at) || a.created_at.localeCompare(b.created_at),
  );
  const shown = list.filter((g) => area === "all" || g.area === area);
  return (
    <section id="big-goals" aria-labelledby="big-goals-title" className="scroll-mt-24 space-y-5">
      <div>
        <h2 id="big-goals-title" className="text-heading font-extrabold">
          Big goals
        </h2>
        <p className="mt-1 text-body-sm text-inksoft">
          Goals for each part of your life, broken into milestones you can actually plan.
        </p>
      </div>
      <AddGoal
        onAdd={(row) => m.save.mutate(row, { onSuccess: () => toast.success("Goal added.") })}
      />
      {list.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Life areas">
          {[["all", "All"] as const, ...AREAS].map(([k, label]) => {
            const n = k === "all" ? list.length : list.filter((g) => g.area === k).length;
            return (
              <button
                key={k}
                aria-pressed={area === k}
                onClick={() => setArea(k)}
                className={`h-8 rounded-full px-3 text-meta font-semibold ${
                  area === k ? "bg-ink text-cream" : "border border-line text-inksoft"
                }`}
              >
                {label} {n > 0 && <span className="tnum">· {n}</span>}
              </button>
            );
          })}
        </div>
      )}
      {goals.isLoading ? (
        <LoadingRows label="Loading your goals" rows={2} />
      ) : !shown.length ? (
        <EmptyState
          icon={Mountain}
          title={list.length ? "No goals in this area yet" : "No big goals yet"}
        >
          Add something you want to get to, then break it into a few milestones.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {shown.map((g) => (
            <GoalCard key={g.id} goal={g} />
          ))}
        </div>
      )}
    </section>
  );
}

function AddGoal({
  onAdd,
}: {
  onAdd: (row: { title: string; area: Area; due: string | null }) => void;
}) {
  const [title, setTitle] = useState("");
  const [area, setArea] = useState<Area>("education");
  const [due, setDue] = useState("");
  return (
    <form
      className="card flex flex-wrap items-end gap-2 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        onAdd({ title: title.trim(), area, due: due || null });
        setTitle("");
        setDue("");
      }}
    >
      <label className="min-w-[12rem] flex-1">
        <span className="field-label">A big goal</span>
        <input
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Get an internship by summer"
          className="field w-full"
        />
      </label>
      <label>
        <span className="field-label">Area</span>
        <select value={area} onChange={(e) => setArea(e.target.value as Area)} className="field">
          {AREAS.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="field-label">By (optional)</span>
        <input
          type="date"
          value={due}
          min={isoDate()}
          onChange={(e) => setDue(e.target.value)}
          className="field"
        />
      </label>
      <DFButton type="submit" disabled={!title.trim()}>
        Add goal
      </DFButton>
    </form>
  );
}

function GoalCard({ goal }: { goal: Goal }) {
  const m = useOwnMutations("life_goals");
  const taskM = useTaskMutations();
  const [step, setStep] = useState("");
  const steps = readMilestones(goal.milestones);
  const done = steps.filter((s) => s.done).length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
  const today = isoDate();
  const put = (next: Milestone[], extra: Partial<Goal> = {}) =>
    m.save.mutate({
      id: goal.id,
      title: goal.title,
      area: goal.area,
      due: goal.due,
      done_at: goal.done_at,
      milestones: next,
      ...extra,
    });

  // milestones planned as tasks: where each task is now, and ticked once it's done
  const [planning, setPlanning] = useState<{ id: string; date: string } | null>(null);
  const linked = steps.flatMap((s) => (s.task && !s.done ? [s.task] : []));
  const planned = useQuery({
    queryKey: ["tasks", "milestones", linked],
    enabled: linked.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id,date,status")
        .in("id", linked);
      if (error) throw dbError(error);
      return data;
    },
  });
  const finished = (planned.data ?? []).filter((t) => t.status === "done").map((t) => t.id);
  useEffect(() => {
    if (!finished.length) return;
    const at = new Date().toISOString();
    put(
      steps.map((x) =>
        x.task && finished.includes(x.task) && !x.done ? { ...x, done: true, doneAt: at } : x,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when a planned task is done
  }, [finished.join()]);
  const planAs = (s: Milestone, date: string) => {
    const id = crypto.randomUUID();
    taskM.create.mutate(
      {
        id,
        title: s.title,
        date,
        category: "personal",
        category_key: "personal",
        priority: 1,
        source: "manual",
        status: "planned",
      },
      {
        onSuccess: () => {
          put(steps.map((x) => (x.id === s.id ? { ...x, task: id } : x)));
          toast.success(`${s.title} is planned for ${longDate(date)}.`);
        },
      },
    );
    setPlanning(null);
  };

  return (
    <section aria-label={goal.title} className={`card p-5 ${goal.done_at ? "settled" : ""}`}>
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="caps block text-olive">{areaName(goal.area)}</span>
          <span className="block text-lead font-bold">{goal.title}</span>
          <span className="block text-meta text-inksoft tnum">
            {goal.done_at
              ? `Reached ${longDate(goal.done_at.slice(0, 10))}`
              : `${done} of ${steps.length} milestones · ${pct}%`}
            {!goal.done_at &&
              goal.due &&
              ` · by ${longDate(goal.due)}, ${Math.max(0, daysUntil(goal.due, today))} days left`}
          </span>
        </span>
        <button
          type="button"
          aria-label={`Delete ${goal.title}`}
          onClick={() => m.remove.mutate(goal.id, { onSuccess: () => toast("Goal deleted.") })}
          className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/8">
        <div className="h-full rounded-full bg-olive" style={{ width: `${pct}%` }} />
      </div>
      {stalled(goal, today) && (
        <p className="mt-2 text-meta font-semibold text-amber">
          This one hasn't moved in three weeks. One small milestone could restart it.
        </p>
      )}
      <ul className="mt-3 space-y-1">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={s.done}
              aria-label={`Done: ${s.title}`}
              onChange={(e) =>
                put(
                  steps.map((x) =>
                    x.id === s.id
                      ? {
                          ...x,
                          done: e.target.checked,
                          doneAt: e.target.checked ? new Date().toISOString() : null,
                        }
                      : x,
                  ),
                )
              }
              className="size-4 shrink-0 accent-[var(--olive)]"
            />
            <span className={`min-w-0 flex-1 ${s.done ? "text-inksoft line-through" : ""}`}>
              {s.title}
            </span>
            {!s.done &&
              !goal.done_at &&
              (() => {
                const task = (planned.data ?? []).find((t) => t.id === s.task);
                if (task)
                  return (
                    <span className="text-meta text-inksoft">
                      Planned for {shortDate(task.date)}
                    </span>
                  );
                if (planning?.id === s.id)
                  return (
                    <form
                      className="flex items-center gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        planAs(s, planning.date);
                      }}
                    >
                      <input
                        type="date"
                        value={planning.date}
                        min={today}
                        onChange={(e) => setPlanning({ id: s.id, date: e.target.value || today })}
                        aria-label={`Day for ${s.title}`}
                        className="field-sm"
                      />
                      <DFButton size="sm" type="submit" aria-label={`Plan ${s.title} on that day`}>
                        Add
                      </DFButton>
                    </form>
                  );
                return (
                  <button
                    type="button"
                    className="text-meta font-semibold text-olive underline"
                    onClick={() =>
                      setPlanning({
                        id: s.id,
                        date: s.due && s.due >= today ? s.due : addDays(today, 1),
                      })
                    }
                  >
                    Plan it
                  </button>
                );
              })()}
            <button
              type="button"
              aria-label={`Remove ${s.title}`}
              onClick={() => put(steps.filter((x) => x.id !== s.id))}
              className="text-inksoft hover:text-ink"
            >
              <X size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {!goal.done_at && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!step.trim()) return;
            put([
              ...steps,
              {
                id: crypto.randomUUID(),
                title: step.trim(),
                done: false,
                due: null,
                doneAt: null,
                task: null,
              },
            ]);
            setStep("");
          }}
        >
          <input
            value={step}
            maxLength={120}
            onChange={(e) => setStep(e.target.value)}
            placeholder="Add a milestone"
            aria-label={`New milestone for ${goal.title}`}
            className="field-sm min-w-0 flex-1"
          />
          <DFButton size="sm" variant="outline" type="submit" disabled={!step.trim()}>
            Add
          </DFButton>
        </form>
      )}
      <div className="mt-3">
        {goal.done_at ? (
          <button
            className="text-meta font-semibold underline"
            onClick={() => put(steps, { done_at: null })}
          >
            Reopen
          </button>
        ) : (
          steps.length > 0 &&
          done === steps.length && (
            <DFButton size="sm" onClick={() => put(steps, { done_at: new Date().toISOString() })}>
              Mark goal reached
            </DFButton>
          )
        )}
      </div>
    </section>
  );
}

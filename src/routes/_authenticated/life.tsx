import { createFileRoute } from "@tanstack/react-router";
import { Mountain, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { useOwn, useOwnMutations, useTaskMutations, type Row } from "@/lib/api";
import { AREAS, areaName, readMilestones, stalled, type Area, type Milestone } from "@/lib/life";
import { addDays, daysUntil, isoDate, longDate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/life")({
  head: () => ({
    meta: [
      { title: "Big goals | DayFlow" },
      {
        name: "description",
        content: "Big goals broken into milestones you can plan into your week.",
      },
    ],
  }),
  component: BigGoalsPage,
});

type Goal = Row<"life_goals">;

function BigGoalsPage() {
  const goals = useOwn("life_goals");
  const m = useOwnMutations("life_goals");
  const [area, setArea] = useState<Area | "all">("all");
  const list = [...(goals.data ?? [])].sort(
    (a, b) => Number(!!a.done_at) - Number(!!b.done_at) || a.created_at.localeCompare(b.created_at),
  );
  const shown = list.filter((g) => area === "all" || g.area === area);
  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Progress"
          title="Big goals"
          subtitle="Goals for each part of your life, broken into milestones you can actually plan."
        />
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
      </div>
    </AppShell>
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
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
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
            {!s.done && !goal.done_at && (
              <button
                type="button"
                className="text-meta font-semibold text-olive underline"
                onClick={() =>
                  taskM.create.mutate(
                    {
                      title: s.title,
                      date: addDays(today, 1),
                      category: "personal",
                      category_key: "personal",
                      priority: 1,
                      source: "manual",
                      status: "planned",
                    },
                    { onSuccess: () => toast.success(`${s.title} is on tomorrow's list.`) },
                  )
                }
              >
                Plan it
              </button>
            )}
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
              { id: crypto.randomUUID(), title: step.trim(), done: false, due: null, doneAt: null },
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

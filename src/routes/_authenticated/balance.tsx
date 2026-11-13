import { createFileRoute } from "@tanstack/react-router";
import { Scale } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { BigGoals } from "@/components/dayflow/BigGoals";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState } from "@/components/dayflow/States";
import {
  useBlocks,
  useFocusRange,
  useGoalMutations,
  useGoals,
  useHabits,
  useMoods,
  useTasks,
} from "@/lib/api";
import { Stepper } from "@/components/dayflow/Stepper";
import { CategoryLabel, CategoryPicker } from "@/components/dayflow/Categories";
import { useCategories, categoryPayload } from "@/lib/categories";
import { balanceInsights, computeBalance, type BalanceStatus } from "@/lib/balance";
import { analyzeMood } from "@/lib/mood";
import { blocksForDate, taskSpan } from "@/lib/scheduler";
import { addDays, longDate, toMinutes, weekRange, weekStart } from "@/lib/time";
import { useClock, useFollowing } from "@/hooks/useClock";

export const Route = createFileRoute("/_authenticated/balance")({
  head: () => ({
    meta: [
      { title: "Goals | DayFlow" },
      { name: "description", content: "Where your week actually went, against what you wanted." },
      { property: "og:title", content: "Goals | DayFlow" },
      {
        property: "og:description",
        content: "Where your week actually went, against what you wanted.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BalancePage,
});

const STATUS: Record<BalanceStatus, { label: string; className: string }> = {
  done: { label: "Done", className: "bg-olive/8 text-olive" },
  "on-track": { label: "On track", className: "bg-olive/8 text-olive" },
  planned: { label: "Planned", className: "bg-sky/20 text-ink" },
  behind: { label: "Behind", className: "bg-rose/8 text-rose" },
};

function BalancePage() {
  const { today } = useClock();
  const [start, setStart] = useFollowing(weekStart(today));
  const end = addDays(start, 6);
  const historyStart = addDays(start, -14);
  const goals = useGoals(start);
  const tasks = useTasks(historyStart, end);
  const habits = useHabits(historyStart, end);
  const focus = useFocusRange(historyStart, end);
  const moods = useMoods(addDays(start, -7), end);
  const blocks = useBlocks();
  const goalM = useGoalMutations(start);
  const categories = useCategories();
  const [newCategory, setNewCategory] = useState("personal");

  const rows = useMemo(
    () =>
      computeBalance(goals.data ?? [], tasks.data ?? [], habits.data ?? [], {
        week: start,
        today,
        focus: focus.data ?? [],
      }),
    [goals.data, tasks.data, habits.data, focus.data, start, today],
  );

  const notes = useMemo(() => {
    // the two previous weeks, for intentions that already existed back then
    const history = [7, 14].map((back) =>
      computeBalance(
        (goals.data ?? []).filter((g) => g.week_start <= addDays(start, -back)),
        tasks.data ?? [],
        habits.data ?? [],
        { week: addDays(start, -back), today: addDays(start, -back + 7), focus: focus.data ?? [] },
      ),
    );
    const remaining = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter(
      (d) => d >= today,
    );
    const booked = (d: string) =>
      blocksForDate(blocks.data ?? [], d).reduce(
        (s, b) => s + toMinutes(b.end_time) - toMinutes(b.start_time),
        0,
      ) +
      (tasks.data ?? [])
        .filter((t) => t.date === d)
        .reduce((s, t) => s + ((taskSpan(t)?.end ?? 0) - (taskSpan(t)?.start ?? 0)), 0);
    const lightestDay = remaining.length
      ? remaining.reduce((a, b) => (booked(b) < booked(a) ? b : a))
      : null;
    return balanceInsights(rows, { name: (k) => categories.find(k).name, history, lightestDay });
  }, [
    rows,
    goals.data,
    tasks.data,
    habits.data,
    focus.data,
    blocks.data,
    start,
    today,
    categories,
  ]);

  const mood = useMemo(
    () => analyzeMood({ moods: moods.data ?? [], today: end < today ? end : today }),
    [moods.data, end, today],
  );
  const unused = categories.items.filter((c) => !rows.some((r) => r.categoryKey === c.key));
  const pickedNew = unused.some((c) => c.key === newCategory)
    ? newCategory
    : (unused[0]?.key ?? "personal");

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Progress"
          title="Goals"
          subtitle="What you're aiming for this week, and the bigger things you're working towards."
          action={
            <a
              href="#big-goals"
              className="mt-1 inline-flex h-9 shrink-0 items-center rounded-full border border-line bg-cream px-3.5 text-meta font-semibold text-inksoft hover:text-ink"
            >
              Big goals ↓
            </a>
          }
        />
        <h2 className="-mb-2 text-heading font-extrabold sm:-mb-4">{weekRange(start)}</h2>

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

        {notes.length > 0 && (
          <section className="space-y-2 rounded-2xl border border-amber/50 bg-amber/15 p-4">
            {notes.map((n) => (
              <p key={n} className="text-body leading-snug">
                {n}
              </p>
            ))}
          </section>
        )}

        <section>
          <h2 className="mb-3 caps text-inksoft">Weekly goals</h2>
          {!rows.length && (
            <EmptyState icon={Scale} title="No weekly goals yet">
              Add one below and DayFlow will track it and nudge you when it slips.
            </EmptyState>
          )}
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.categoryKey} className="py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <p className="flex items-center gap-2 text-lead font-semibold">
                    <CategoryLabel categoryKey={r.categoryKey} />
                    <span className={`badge ${STATUS[r.status].className}`}>
                      {STATUS[r.status].label}
                    </span>
                  </p>
                  <p className="text-meta text-inksoft tnum">
                    {r.actual} / {r.target} {r.unit}
                    {r.planned > 0 && ` · ${r.planned} planned`}
                  </p>
                </div>
                <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-ink/8" aria-hidden>
                  <div
                    className={`h-full ${r.status === "behind" ? "bg-rose" : "bg-olive"}`}
                    style={{ width: `${r.pct}%` }}
                  />
                  <div className="h-full bg-olive/35" style={{ width: `${r.plannedPct}%` }} />
                </div>
                {r.status === "behind" && r.daysLeft > 0 && (
                  <p className="mt-1.5 text-meta text-inksoft">
                    About {r.perDay}{" "}
                    {r.unit === "sessions"
                      ? r.perDay === 1
                        ? "session"
                        : "sessions"
                      : r.perDay === 1
                        ? "hour"
                        : "hours"}{" "}
                    a day for the next {r.daysLeft} day{r.daysLeft === 1 ? "" : "s"} gets you there.
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Stepper
                    label={`Target for ${categories.find(r.categoryKey).name}`}
                    hideLabel
                    value={r.target}
                    step={r.unit === "sessions" ? 1 : 0.5}
                    min={r.unit === "sessions" ? 1 : 0.5}
                    max={80}
                    unit={r.unit === "sessions" ? "sessions" : "h"}
                    onChange={(value) =>
                      goalM.upsert.mutate({
                        ...categoryPayload(r.categoryKey),
                        target_value: value,
                        target_unit: r.unit,
                      })
                    }
                  />
                  <span className="text-meta text-inksoft">per week</span>
                  {r.goalId && (
                    <button
                      onClick={() => r.goalId && goalM.remove.mutate(r.goalId)}
                      className="ml-auto text-meta text-rose underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {rows.length > 0 && (
            <p className="mt-2 text-caption text-inksoft">
              Counts finished tasks, live-tracked time and focus sessions. The lighter part of each
              bar is what's still planned.
            </p>
          )}
        </section>

        {unused.length > 0 && (
          <section className="card p-5">
            <h2 className="text-lead font-bold">Track something else</h2>
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const value = Number(form.get("value"));
                const unit = String(form.get("unit"));
                if (!value) {
                  toast.error("Pick a weekly amount first.");
                  return;
                }
                goalM.upsert.mutate(
                  { ...categoryPayload(pickedNew), target_value: value, target_unit: unit },
                  { onSuccess: () => toast.success("Added.") },
                );
              }}
            >
              <div className="min-w-[200px] flex-1">
                <CategoryPicker
                  value={pickedNew}
                  onChange={setNewCategory}
                  allowed={unused.map((c) => c.key)}
                />
              </div>
              <input
                name="value"
                type="number"
                min={0.5}
                step={0.5}
                defaultValue={3}
                aria-label="Weekly amount"
                className={`${smallInput} w-20`}
              />
              <select name="unit" aria-label="Unit" className={smallInput}>
                <option value="hours">hours</option>
                <option value="sessions">sessions</option>
              </select>
              <DFButton type="submit" size="sm">
                Add
              </DFButton>
            </form>
          </section>
        )}

        {mood.state !== "none" && (
          <section>
            <h2 className="mb-2 caps text-inksoft">Mood</h2>
            <p className="text-body">
              {mood.headline} <span className="text-inksoft tnum">Average {mood.average} / 5.</span>
            </p>
          </section>
        )}
        <BigGoals />
      </div>
    </AppShell>
  );
}

const smallInput = "field-sm";

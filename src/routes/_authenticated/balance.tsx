import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { CATEGORIES, useGoalMutations, useGoals, useHabits, useMoods, useTasks, type Category } from "@/lib/api";
import { Stepper } from "@/components/dayflow/Stepper";
import { CategoryLabel, CategoryPicker } from "@/components/dayflow/Categories";
import { useCategories, categoryPayload } from "@/lib/categories";
import { computeBalance, neglectedNote } from "@/lib/balance";
import { addDays, isoDate, longDate, weekStart } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/balance")({
  head: () => ({
    meta: [
      { title: "Balance — DayFlow" },
      { name: "description", content: "Where your week actually went, against what you wanted." },
      { property: "og:title", content: "Balance — DayFlow" },
      { property: "og:description", content: "Where your week actually went, against what you wanted." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BalancePage,
});

function BalancePage() {
  const [start, setStart] = useState(weekStart(isoDate()));
  const goals = useGoals(start);
  const tasks = useTasks(start, addDays(start, 6));
  const habits = useHabits(start, addDays(start, 6));
  const moods = useMoods(start, addDays(start, 6));
  const goalM = useGoalMutations(start);

  const rows = useMemo(
    () => computeBalance(goals.data ?? [], tasks.data ?? [], habits.data ?? []),
    [goals.data, tasks.data, habits.data],
  );
  const note = neglectedNote(rows);

  const avgMood = (moods.data ?? []).length
    ? Math.round(
        ((moods.data ?? []).reduce((s, m) => s + m.score, 0) / (moods.data ?? []).length) * 10,
      ) / 10
    : null;

  const categories=useCategories();
  const unused=categories.items.filter(c=>!rows.some(r=>r.categoryKey===c.key));
  const [newCategory,setNewCategory]=useState("personal");

  return (
    <AppShell>
      <div className="space-y-7">
        <PageHeader eyebrow="Week of" title={longDate(start)} />

        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, -7))}>
            ← Last week
          </DFButton>
          <DFButton variant="quiet" size="sm" onClick={() => setStart(weekStart(isoDate()))}>
            This week
          </DFButton>
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, 7))}>
            Next week →
          </DFButton>
        </div>

        {note && (
          <p className="rounded-2xl border-2 border-ink bg-amber/15 p-4 text-[15px] leading-snug">
            {note}
          </p>
        )}

        <section>
          <h2 className="mb-3 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
            Your intentions
          </h2>
          {!rows.length && (
            <p className="text-[15px] text-inksoft">
              No weekly intentions set yet. Add one below and DayFlow will track it.
            </p>
          )}
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.categoryKey} className="py-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[16px] font-semibold"><CategoryLabel categoryKey={r.categoryKey}/></p>
                  <p className="text-[13px] text-inksoft tnum">
                    {r.actual} / {r.target} {r.unit}
                  </p>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
                  <div
                    className={`h-full rounded-full ${
                      r.pct >= 80 ? "bg-olive" : r.pct >= 40 ? "bg-amber" : "bg-rose"
                    }`}
                    style={{ width: `${r.pct}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <Stepper label={`Target for ${categories.find(r.categoryKey)?.name ?? r.categoryKey}`} value={r.target} step={r.unit==="sessions"?1:0.5} min={r.unit==="sessions"?1:0.5} max={80} onChange={value=>goalM.upsert.mutate({...categoryPayload(r.categoryKey),target_value:value,target_unit:r.unit})}/>
                  <span className="text-[13px] text-inksoft">{r.unit} per week</span>
                  {r.goalId && (
                    <button
                      onClick={() => r.goalId && goalM.remove.mutate(r.goalId)}
                      className="ml-auto text-[13px] text-rose underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        {unused.length > 0 && (
          <section className="rounded-2xl border border-line bg-cream p-5">
            <h2 className="text-[16px] font-extrabold">Track something else</h2>
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const categoryKey = unused.some(c=>c.key===newCategory)?newCategory:unused[0]?.key;
                 if(!categoryKey) return;
                const value = Number(form.get("value"));
                const unit = String(form.get("unit"));
                if (!value) {
                  toast.error("Pick a weekly amount first.");
                  return;
                }
                goalM.upsert.mutate(
                  { ...categoryPayload(categoryKey), target_value: value, target_unit: unit },
                  { onSuccess: () => toast.success("Added.") },
                );
              }}
            >
              <CategoryPicker value={unused.some(c=>c.key===newCategory)?newCategory:unused[0]?.key??"personal"} onChange={setNewCategory} allowed={unused.map(c=>c.key)}/>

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

        {avgMood !== null && (
          <p className="text-[15px] text-inksoft">
            Average mood this week: <span className="font-semibold text-ink tnum">{avgMood} / 5</span>
          </p>
        )}
      </div>
    </AppShell>
  );
}

const smallInput =
  "h-9 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";
const stepperBtn =
  "h-9 w-9 text-[18px] font-bold leading-none text-ink disabled:opacity-35";

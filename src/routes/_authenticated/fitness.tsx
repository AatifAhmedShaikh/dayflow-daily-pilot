import { createFileRoute } from "@tanstack/react-router";
import { Dumbbell, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState } from "@/components/dayflow/States";
import { useHabits, useLogHabit, useOwn, useOwnMutations, useUi, useUpdateUi } from "@/lib/api";
import { recoveryNote } from "@/lib/life";
import { DAY_SHORT } from "@/lib/repeat";
import { WEEKDAY_FULL, addDays, isoDate, longDate, weekStart, weekdayOf } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/fitness")({
  head: () => ({ meta: [{ title: "Fitness | DayFlow" }] }),
  component: FitnessPage,
});

const KINDS = ["Upper body", "Lower body", "Full body", "Cardio", "Yoga", "Sport", "Walk"];
const EFFORT = ["", "Easy", "Moderate", "Hard"];

function FitnessPage() {
  const today = isoDate();
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const workouts = useOwn("workouts", { column: "date", from: addDays(today, -27), to: today });
  const m = useOwnMutations("workouts");
  const habits = useHabits(today, today);
  const logHabit = useLogHabit();
  const planned = ui.fitnessPlan[String(weekdayOf(today))];
  const [kind, setKind] = useState(planned && planned !== "rest" ? planned : KINDS[0]!);
  const [minutes, setMinutes] = useState(45);
  const [effort, setEffort] = useState(2);
  const [note, setNote] = useState("");
  const list = [...(workouts.data ?? [])].sort(
    (a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at),
  );
  const thisWeek = list.filter((w) => w.date >= weekStart(today)).length;
  const note2 = recoveryNote(list, today);

  const log = () => {
    m.save.mutate(
      { date: today, kind, minutes, effort, note: note.trim() || null },
      {
        onSuccess: () => {
          // it counts as an exercise session on Today and towards weekly goals too
          const was = Number((habits.data ?? []).find((h) => h.type === "exercise")?.value ?? 0);
          logHabit.mutate({ date: today, type: "exercise", value: was + 1 });
          toast.success(`${kind} logged. Nice work.`);
          setNote("");
        },
      },
    );
  };

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Life"
          title="Fitness"
          subtitle="A weekly plan with rest days, a log of what you did, and a word when it's time to recover."
        />
        <section className="card rounded-3xl p-6" aria-label="Today">
          <p className="caps text-olive">Today</p>
          <p className="mt-1 text-heading font-bold">
            {planned === "rest" ? "Rest day" : planned ? planned : "Nothing planned"}
          </p>
          <p className="text-body-sm text-inksoft tnum">
            {planned === "rest"
              ? "Recovery counts too. Stretch, walk, sleep well."
              : `${thisWeek} ${thisWeek === 1 ? "workout" : "workouts"} so far this week.`}
          </p>
          {note2 && <p className="mt-2 text-body-sm font-semibold text-amber">{note2}</p>}
        </section>

        <section className="card p-5" aria-label="Your week">
          <h2 className="text-lead font-bold">Your week</h2>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
              <label key={wd} className="flex items-center gap-2">
                <span className="w-10 shrink-0 text-meta font-semibold">{DAY_SHORT[wd]}</span>
                <select
                  aria-label={`${WEEKDAY_FULL[wd]} plan`}
                  value={ui.fitnessPlan[String(wd)] ?? ""}
                  onChange={(e) =>
                    updateUi.save((cur) => {
                      const plan = { ...cur.fitnessPlan };
                      if (e.target.value) plan[String(wd)] = e.target.value;
                      else delete plan[String(wd)];
                      return { fitnessPlan: plan };
                    })
                  }
                  className="field-sm min-w-0 flex-1"
                >
                  <option value="">Not set</option>
                  <option value="rest">Rest</option>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="mt-2 text-meta text-inksoft">
            You'll get a note each morning with the day's workout or rest.
          </p>
        </section>

        <form
          className="card flex flex-wrap items-end gap-2 p-4"
          aria-label="Log a workout"
          onSubmit={(e) => {
            e.preventDefault();
            log();
          }}
        >
          <label>
            <span className="field-label">Workout</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="field">
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label">Minutes</span>
            <input
              type="number"
              min={1}
              max={600}
              value={minutes}
              onChange={(e) => setMinutes(Math.max(1, Math.min(600, Number(e.target.value) || 1)))}
              className="field w-24"
            />
          </label>
          <label>
            <span className="field-label">Effort</span>
            <select
              value={effort}
              onChange={(e) => setEffort(Number(e.target.value))}
              className="field"
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {EFFORT[n]}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[10rem] flex-1">
            <span className="field-label">Note (optional)</span>
            <input
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="New best on squats"
              className="field w-full"
            />
          </label>
          <DFButton type="submit">Log workout</DFButton>
        </form>

        {!list.length ? (
          <EmptyState icon={Dumbbell} title="No workouts logged yet">
            Log one above and it counts towards your week, on Today and in your goals.
          </EmptyState>
        ) : (
          <ul className="card divide-y divide-line" aria-label="Last four weeks">
            {list.map((w) => (
              <li key={w.id} className="flex items-center gap-3 px-5 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">
                    {w.kind}, {w.minutes} min{w.effort ? ` · ${EFFORT[w.effort]}` : ""}
                  </span>
                  <span className="block truncate text-meta text-inksoft">
                    {w.date === today ? "Today" : longDate(w.date)}
                    {w.note ? ` · ${w.note}` : ""}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Delete ${w.kind} on ${longDate(w.date)}`}
                  onClick={() => m.remove.mutate(w.id)}
                  className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
                >
                  <X size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}

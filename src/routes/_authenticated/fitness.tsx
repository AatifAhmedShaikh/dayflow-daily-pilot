import { createFileRoute } from "@tanstack/react-router";
import { Dumbbell, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { PhotoButton } from "@/components/dayflow/PhotoButton";
import { EmptyState } from "@/components/dayflow/States";
import { useHabits, useLogHabit, useOwn, useOwnMutations, useUi, useUpdateUi } from "@/lib/api";
import { exercisePlan, recoveryNote } from "@/lib/life";
import { readWorkout } from "@/lib/life-ocr.functions";
import { WORKOUT_KINDS } from "@/lib/life";
import type { FitnessGoal } from "@/lib/modes";
import { DAY_SHORT } from "@/lib/repeat";
import { WEEKDAY_FULL, addDays, isoDate, longDate, weekStart, weekdayOf } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/fitness")({
  head: () => ({
    meta: [
      { title: "Fitness | DayFlow" },
      {
        name: "description",
        content:
          "A weekly workout plan with rest days, a log of what you did, and a goal to train towards.",
      },
    ],
  }),
  component: FitnessPage,
});

const KINDS = WORKOUT_KINDS;
const EFFORT = ["", "Easy", "Moderate", "Hard"];
const GOALS: [FitnessGoal["kind"], string][] = [
  ["lose", "Lose weight"],
  ["muscle", "Build muscle"],
  ["fitter", "Get fitter"],
  ["maintain", "Stay where I am"],
];

function FitnessPage() {
  const today = isoDate();
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  // four weeks to start with, more on asking
  const [weeks, setWeeks] = useState(4);
  const workouts = useOwn("workouts", {
    column: "date",
    from: addDays(today, -7 * weeks + 1),
    to: today,
  });
  const m = useOwnMutations("workouts");
  // a workout can be logged for an earlier day too
  const [day, setDay] = useState(today);
  const habits = useHabits(day, day);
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
  // workouts people typed themselves, so they can pick them again
  const mine = [...Object.values(ui.fitnessPlan), ...list.map((w) => w.kind)];

  const log = () => {
    m.save.mutate(
      { date: day, kind, minutes, effort, note: note.trim() || null },
      {
        onSuccess: () => {
          // it counts as an exercise session on Today and towards weekly goals too
          const was = Number((habits.data ?? []).find((h) => h.type === "exercise")?.value ?? 0);
          logHabit.mutate({ date: day, type: "exercise", value: was + 1 });
          toast.success(
            day === today ? `${kind} logged. Nice work.` : `${kind} logged for ${longDate(day)}.`,
          );
          setNote("");
        },
      },
    );
  };

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Track"
          title="Fitness"
          subtitle="A weekly plan with rest days, a log of what you did, and a word when it's time to recover."
        />
        <section className="hero p-6 sm:p-7" aria-label="Today">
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
                <WorkoutSelect
                  rest
                  label={`${WEEKDAY_FULL[wd]} plan`}
                  value={ui.fitnessPlan[String(wd)] ?? ""}
                  mine={mine}
                  onChange={(v) =>
                    updateUi.save((cur) => {
                      const plan = { ...cur.fitnessPlan };
                      if (v) plan[String(wd)] = v;
                      else delete plan[String(wd)];
                      return { fitnessPlan: plan };
                    })
                  }
                  className="field-sm min-w-0 flex-1"
                />
              </label>
            ))}
          </div>
          <p className="mt-2 text-meta text-inksoft">
            You'll get a note each morning with the day's workout or rest.
          </p>
        </section>

        <GoalCard />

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
            <WorkoutSelect value={kind} onChange={setKind} mine={mine} className="field" />
          </label>
          <label>
            <span className="field-label">Day</span>
            <input
              type="date"
              value={day}
              max={today}
              onChange={(e) =>
                setDay(e.target.value && e.target.value <= today ? e.target.value : today)
              }
              className="field"
            />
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
          <PhotoButton
            label="Read a workout screenshot"
            onRead={async (images) => {
              const w = await readWorkout({ data: { images } });
              setKind(w.kind);
              if (w.minutes) setMinutes(w.minutes);
              if (w.effort) setEffort(w.effort);
              setNote(w.note ?? "");
              toast(
                w.minutes
                  ? "Read it. Check the details, then Log workout."
                  : "Couldn't find how long it was, so check the minutes.",
              );
            }}
          />
        </form>

        {!list.length ? (
          <EmptyState icon={Dumbbell} title="No workouts logged yet">
            Log one above and it counts towards your week, on Today and in your goals.
          </EmptyState>
        ) : (
          <ul className="card divide-y divide-line" aria-label={`Last ${weeks} weeks`}>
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
        {list.length > 0 && (
          <div className="flex justify-center">
            <DFButton
              variant="quiet"
              size="sm"
              disabled={workouts.isFetching}
              onClick={() => setWeeks(weeks + 8)}
            >
              {workouts.isFetching ? "Looking…" : "Show older workouts"}
            </DFButton>
          </div>
        )}
      </div>
    </AppShell>
  );
}

const CUSTOM = "__custom__";

/** The usual workouts, ones typed before, and Custom… to type a new one. */
function WorkoutSelect({
  value,
  onChange,
  mine,
  label,
  rest,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  mine: string[];
  label?: string;
  /** the weekly plan also offers Not set and Rest */
  rest?: boolean;
  className: string;
}) {
  const [typing, setTyping] = useState(false);
  if (typing)
    return (
      <input
        autoFocus
        maxLength={40}
        placeholder="Type your own, like Swimming"
        aria-label={label}
        className={className}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v) onChange(v);
          setTyping(false);
        }}
        onKeyDown={(e) => {
          // Enter keeps it, Escape goes back to the list without changing anything
          if (e.key === "Escape") e.currentTarget.value = "";
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    );
  const own = [...new Set([...mine, value])].filter((k) => k && k !== "rest" && !KINDS.includes(k));
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => (e.target.value === CUSTOM ? setTyping(true) : onChange(e.target.value))}
      className={className}
    >
      {rest && (
        <>
          <option value="">Not set</option>
          <option value="rest">Rest</option>
        </>
      )}
      {[...KINDS, ...own].map((k) => (
        <option key={k} value={k}>
          {k}
        </option>
      ))}
      <option value={CUSTOM}>Custom…</option>
    </select>
  );
}

/** A goal, and a suggested week, exercises and food targets to get there. */
function GoalCard() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const goal = ui.fitnessGoal;
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<FitnessGoal["kind"]>(goal?.kind ?? "lose");
  const plan = goal && !editing ? exercisePlan(goal) : null;
  const byWeight = kind === "lose" || kind === "muscle";

  if (editing || !goal)
    return (
      <form
        className="card space-y-3 p-5"
        aria-label="Your goal"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const kg = (k: string) => {
            const v = Number(f.get(k));
            return v >= 25 && v <= 300 ? Math.round(v * 10) / 10 : null;
          };
          const weight = kg("weight");
          const target = byWeight ? kg("target") : null;
          if (kind === "lose" && weight !== null && target !== null && target >= weight)
            return void toast.error("Your goal weight should be below your weight now.");
          updateUi.save({ fitnessGoal: { kind, weight, target } });
          setEditing(false);
        }}
      >
        <h2 className="text-lead font-bold">Your goal</h2>
        <p className="text-meta text-inksoft">
          Pick what you're working towards for a suggested week and exercises.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label>
            <span className="field-label">Goal</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as FitnessGoal["kind"])}
              className="field"
            >
              {GOALS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label">Weight now (kg, optional)</span>
            <input
              name="weight"
              type="number"
              min={25}
              max={300}
              step={0.1}
              defaultValue={goal?.weight ?? ""}
              className="field w-28"
            />
          </label>
          {byWeight && (
            <label>
              <span className="field-label">Goal weight (kg, optional)</span>
              <input
                name="target"
                type="number"
                min={25}
                max={300}
                step={0.1}
                defaultValue={goal?.target ?? ""}
                className="field w-28"
              />
            </label>
          )}
          <DFButton type="submit">Show my plan</DFButton>
          {goal && (
            <DFButton type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </DFButton>
          )}
        </div>
      </form>
    );

  const p = plan!;
  const usePlan = () => {
    updateUi.save((cur) => ({
      fitnessPlan: p.week,
      // fill in food targets only where none are set yet
      nutrition: {
        calories: cur.nutrition.calories ?? p.calories,
        protein: cur.nutrition.protein ?? p.protein,
      },
    }));
    toast.success("Your week is set. Change any day below.");
  };
  return (
    <section className="card p-5" aria-label="Your goal">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lead font-bold">
          {GOALS.find(([k]) => k === goal.kind)![1]}
          {goal.weight !== null && goal.target !== null
            ? `, ${goal.weight} to ${goal.target} kg`
            : ""}
        </h2>
        <button
          type="button"
          onClick={() => {
            setKind(goal.kind);
            setEditing(true);
          }}
          className="text-meta font-semibold text-olive hover:underline"
        >
          Change goal
        </button>
      </div>
      {p.weeks !== null && (
        <p className="text-body-sm text-inksoft tnum">
          About {p.weeks} {p.weeks === 1 ? "week" : "weeks"} at a steady, healthy pace.
        </p>
      )}
      <p className="mt-2 text-body-sm">{p.focus}</p>
      <ul className="mt-3 divide-y divide-line" aria-label="Suggested exercises">
        {p.exercises.map(([name, how]) => (
          <li key={name} className="flex flex-wrap justify-between gap-x-3 py-2 text-body-sm">
            <span className="font-semibold">{name}</span>
            <span className="text-inksoft">{how}</span>
          </li>
        ))}
      </ul>
      {p.calories !== null && p.protein !== null && (
        <p className="mt-2 text-body-sm tnum">
          A starting point for food: about {p.calories.toLocaleString()} kcal and {p.protein} g
          protein a day.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <DFButton size="sm" onClick={usePlan}>
          Use this week
        </DFButton>
        <p className="text-meta text-inksoft">
          General guidance, not medical advice. Start easy and adjust to how you feel.
        </p>
      </div>
    </section>
  );
}

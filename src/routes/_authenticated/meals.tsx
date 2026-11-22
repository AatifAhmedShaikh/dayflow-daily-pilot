import { createFileRoute } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { LoadingRows } from "@/components/dayflow/States";
import { PhotoButton } from "@/components/dayflow/PhotoButton";
import { useOwn, useOwnMutations, useUi, useUpdateUi, type Row } from "@/lib/api";
import { exercisePlan } from "@/lib/life";
import { readFood } from "@/lib/life-ocr.functions";
import {
  WEEKDAY_FULL,
  addDays,
  isoDate,
  longDate,
  weekDates,
  weekRange,
  weekStart,
  weekdayOf,
} from "@/lib/time";

export const Route = createFileRoute("/_authenticated/meals")({
  head: () => ({
    meta: [
      { title: "Meals | DayFlow" },
      {
        name: "description",
        content: "Plan the week's meals and track calories and protein against your targets.",
      },
    ],
  }),
  component: MealsPage,
});

// the usual meals by name; any other is one the person added, shown as they typed it
const NAMES: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  snack: "Snack",
  dinner: "Dinner",
};
const slotLabel = (k: string) => NAMES[k] ?? k.charAt(0).toUpperCase() + k.slice(1);

function MealsPage() {
  const today = isoDate();
  const [start, setStart] = useState(weekStart(today));
  const end = addDays(start, 6);
  const meals = useOwn("meals", { column: "date", from: addDays(start, -7), to: end });
  const m = useOwnMutations("meals", "user_id,date,slot");
  const { ui } = useUi();
  // their meals, plus any a day already has that's since been taken off the list
  const slotsOn = (date: string) => [
    ...ui.mealSlots,
    ...(meals.data ?? [])
      .filter((x) => x.date === date && !ui.mealSlots.includes(x.slot))
      .map((x) => x.slot),
  ];
  const find = (date: string, slot: string) =>
    (meals.data ?? []).find((x) => x.date === date && x.slot === slot);
  const save = (date: string, slot: Row<"meals">["slot"], value: string) => {
    const was = find(date, slot);
    const title = value.trim();
    if ((was?.title ?? "") === title) return;
    if (!title) {
      if (was) m.remove.mutate(was.id);
      return;
    }
    m.save.mutate({ date, slot, title });
  };
  const lastWeek = (meals.data ?? []).filter((x) => x.date < start);
  const copyLastWeek = () =>
    Promise.all(
      lastWeek
        .filter((x) => !find(addDays(x.date, 7), x.slot))
        .map((x) => m.save.mutateAsync({ date: addDays(x.date, 7), slot: x.slot, title: x.title })),
    ).then((done) =>
      toast.success(
        done.length ? `Copied ${done.length} meals from last week.` : "Nothing new to copy.",
      ),
    );
  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Track"
          title="Meals"
          subtitle="Track calories and protein, and plan the week's meals so what to eat is already answered."
        />
        <NutritionTracker />
        <h2 className="caps text-inksoft">Meal plan</h2>
        <MealSlots />
        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, -7))}>
            ← Earlier
          </DFButton>
          <span className="text-lead font-bold">{weekRange(start)}</span>
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, 7))}>
            Later →
          </DFButton>
          {lastWeek.length > 0 && (
            <DFButton variant="outline" size="sm" className="ml-auto" onClick={copyLastWeek}>
              Same as last week
            </DFButton>
          )}
        </div>
        {meals.isLoading ? (
          <LoadingRows label="Loading your meals" rows={4} />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {weekDates(start).map((date) => (
              <section
                key={date}
                aria-label={WEEKDAY_FULL[weekdayOf(date)]}
                className={`card p-4 ${date === today ? "border-olive/50" : ""}`}
              >
                <h2 className="text-body font-bold">
                  {WEEKDAY_FULL[weekdayOf(date)]}
                  {date === today && (
                    <span className="ml-2 text-meta font-semibold text-olive">Today</span>
                  )}
                </h2>
                <div className="mt-2 space-y-2">
                  {slotsOn(date)
                    .map((slot) => [slot, slotLabel(slot)] as const)
                    .map(([slot, label]) => (
                      <label
                        key={`${date}-${slot}-${find(date, slot)?.title ?? ""}`}
                        className="flex items-center gap-2"
                      >
                        <span className="w-20 shrink-0 text-meta text-inksoft">{label}</span>
                        <input
                          defaultValue={find(date, slot)?.title ?? ""}
                          maxLength={120}
                          onBlur={(e) => save(date, slot, e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          placeholder="Nothing planned"
                          aria-label={`${label}, ${WEEKDAY_FULL[weekdayOf(date)]}`}
                          className="field-sm min-w-0 flex-1"
                        />
                      </label>
                    ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

type Food = { title: string; calories: number; protein: number };

/** Today's calories and protein against the targets, with quick adds and photo reading. */
function NutritionTracker() {
  const today = isoDate();
  const [day, setDay] = useState(today);
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const logs = useOwn("food_logs", { column: "date", from: addDays(today, -14), to: today });
  const m = useOwnMutations("food_logs");
  const [title, setTitle] = useState("");
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [read, setRead] = useState<Food[]>([]);
  const [changing, setChanging] = useState(false);
  const items = (logs.data ?? []).filter((l) => l.date === day);
  const kcal = items.reduce((s, l) => s + l.calories, 0);
  const prot = Math.round(items.reduce((s, l) => s + Number(l.protein), 0));
  const target = ui.nutrition;
  const askTargets = changing || !target.calories || !target.protein;
  const suggested = ui.fitnessGoal ? exercisePlan(ui.fitnessGoal) : null;
  // the foods logged most lately, for one-tap adding
  const recent = useMemo(() => {
    const seen = new Map<string, Food>();
    for (const l of [...(logs.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)))
      if (!seen.has(l.title.toLowerCase()))
        seen.set(l.title.toLowerCase(), {
          title: l.title,
          calories: l.calories,
          protein: Number(l.protein),
        });
    return [...seen.values()].slice(0, 8);
  }, [logs.data]);
  const add = (f: Food) =>
    m.save.mutateAsync({ date: day, title: f.title, calories: f.calories, protein: f.protein });

  const bar = (label: string, have: number, goal: number | null, unit: string) => (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-body-sm font-semibold">{label}</span>
        <span className="text-meta text-inksoft tnum">
          {have.toLocaleString()}
          {goal ? ` / ${goal.toLocaleString()}` : ""} {unit}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink/8">
        <div
          className={`h-full rounded-full ${goal && have > goal * 1.1 ? "bg-amber" : "bg-olive"}`}
          style={{ width: `${goal ? Math.min(100, (have / goal) * 100) : have ? 100 : 0}%` }}
        />
      </div>
    </div>
  );

  return (
    <section className="card space-y-4 p-5" aria-label="Calories and protein">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lead font-bold">
          {day === today ? "Today" : day === addDays(today, -1) ? "Yesterday" : longDate(day)} ·
          food
        </h2>
        {day > addDays(today, -14) && (
          <DFButton variant="quiet" size="sm" onClick={() => setDay(addDays(day, -1))}>
            ← Day before
          </DFButton>
        )}
        {day < today && (
          <DFButton variant="quiet" size="sm" onClick={() => setDay(addDays(day, 1))}>
            Day after →
          </DFButton>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {bar("Calories", kcal, target.calories, "kcal")}
        {bar("Protein", prot, target.protein, "g")}
      </div>
      {askTargets && (
        <p className="text-body-sm text-inksoft">
          {suggested?.calories
            ? `Your fitness goal suggests about ${suggested.calories.toLocaleString()} kcal and ${suggested.protein} g of protein a day. `
            : "Set daily targets to see how you're doing. "}
          {suggested?.calories ? (
            <button
              type="button"
              className="font-semibold text-olive underline"
              onClick={() => {
                updateUi.save({
                  nutrition: { calories: suggested.calories, protein: suggested.protein },
                });
                setChanging(false);
              }}
            >
              Use these
            </button>
          ) : null}
        </p>
      )}
      {askTargets && (
        <form
          className="flex flex-wrap items-end gap-2"
          aria-label="Daily targets"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const c = Number(f.get("kcal"));
            const p = Number(f.get("protein"));
            updateUi.save({
              nutrition: {
                calories: c > 0 ? Math.round(c) : null,
                protein: p > 0 ? Math.round(p) : null,
              },
            });
            setChanging(false);
          }}
        >
          <label>
            <span className="field-label">Daily kcal</span>
            <input
              name="kcal"
              type="number"
              min={500}
              max={6000}
              defaultValue={target.calories ?? ""}
              className="field-sm w-28"
            />
          </label>
          <label>
            <span className="field-label">Daily protein (g)</span>
            <input
              name="protein"
              type="number"
              min={10}
              max={400}
              defaultValue={target.protein ?? ""}
              className="field-sm w-28"
            />
          </label>
          <DFButton size="sm" variant="outline" type="submit">
            Set targets
          </DFButton>
        </form>
      )}

      <form
        className="flex flex-wrap items-end gap-2"
        aria-label="Log food"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          void add({
            title: title.trim(),
            calories: Math.max(0, Math.min(5000, Math.round(Number(calories) || 0))),
            protein: Math.max(0, Math.min(500, Number(protein) || 0)),
          }).then(() => {
            setTitle("");
            setCalories("");
            setProtein("");
          });
        }}
      >
        <label className="min-w-[10rem] flex-1">
          <span className="field-label">What you ate</span>
          <input
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="2 rotis and dal"
            className="field w-full"
          />
        </label>
        <label>
          <span className="field-label">kcal</span>
          <input
            type="number"
            min={0}
            max={5000}
            value={calories}
            onChange={(e) => setCalories(e.target.value)}
            className="field w-24"
          />
        </label>
        <label>
          <span className="field-label">Protein (g)</span>
          <input
            type="number"
            min={0}
            max={500}
            step="0.5"
            value={protein}
            onChange={(e) => setProtein(e.target.value)}
            className="field w-24"
          />
        </label>
        <DFButton type="submit" disabled={!title.trim()}>
          Log
        </DFButton>
        <PhotoButton
          label="Read a food photo or label"
          onRead={async (images) => {
            const r = await readFood({ data: { images } });
            if (!r.items.length) toast("No food found in that photo.");
            setRead(r.items);
          }}
        />
      </form>

      {read.length > 0 && (
        <div className="rounded-2xl bg-olive/8 p-3" aria-label="From the photo">
          <p className="text-meta font-semibold">From the photo (estimates, so check them):</p>
          <ul className="mt-2 space-y-1.5">
            {read.map((f, i) => (
              <li key={`${f.title}-${i}`} className="flex items-center gap-2 text-body-sm">
                <span className="min-w-0 flex-1">
                  {f.title} ·{" "}
                  <span className="tnum">
                    {f.calories} kcal · {f.protein} g
                  </span>
                </span>
                <DFButton
                  size="sm"
                  variant="outline"
                  onClick={() => void add(f).then(() => setRead(read.filter((_, j) => j !== i)))}
                >
                  Log
                </DFButton>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <DFButton
              size="sm"
              onClick={() =>
                void Promise.all(read.map(add)).then(() => {
                  toast.success(`Logged ${read.length} ${read.length === 1 ? "item" : "items"}.`);
                  setRead([]);
                })
              }
            >
              Log all
            </DFButton>
            <DFButton size="sm" variant="quiet" onClick={() => setRead([])}>
              Not now
            </DFButton>
          </div>
        </div>
      )}

      {recent.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Log again">
          {recent.map((f) => (
            <button
              key={f.title}
              type="button"
              onClick={() => void add(f).then(() => toast.success(`${f.title} logged.`))}
              className="rounded-full border border-line px-3 py-1.5 text-meta font-semibold hover:bg-ink/5"
            >
              + {f.title} <span className="font-normal text-inksoft">{f.calories} kcal</span>
            </button>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <ul className="divide-y divide-line">
          {items.map((l) => (
            <li key={l.id} className="flex items-center gap-2 py-2 text-body-sm">
              <span className="min-w-0 flex-1 truncate font-semibold">{l.title}</span>
              <span className="shrink-0 text-meta text-inksoft tnum">
                {l.calories} kcal · {Number(l.protein)} g
              </span>
              <button
                type="button"
                aria-label={`Remove ${l.title}`}
                onClick={() => m.remove.mutate(l.id)}
                className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
              >
                <X size={15} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!askTargets && (
        <button
          type="button"
          className="text-meta text-inksoft underline"
          onClick={() => setChanging(true)}
        >
          Change targets
        </button>
      )}
    </section>
  );
}

/** Which meals the plan has each day: the usual four to start, changed to suit. */
function MealSlots() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const [name, setName] = useState("");
  const slots = ui.mealSlots;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Your meals">
      {slots.map((k) => (
        <span
          key={k}
          className="inline-flex items-center gap-1 rounded-full bg-ink/5 py-1 pl-3 pr-1 text-meta font-semibold"
        >
          {slotLabel(k)}
          {slots.length > 1 && (
            <button
              type="button"
              aria-label={`Take ${slotLabel(k)} off the plan`}
              onClick={() => updateUi.save({ mealSlots: slots.filter((x) => x !== k) })}
              className="grid size-6 place-items-center rounded-full text-inksoft hover:bg-ink/10"
            >
              <X size={12} aria-hidden />
            </button>
          )}
        </span>
      ))}
      {slots.length < 8 && (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const k = name
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9 '-]/g, "")
              .slice(0, 30)
              .trim();
            if (!k) return;
            if (!slots.includes(k)) updateUi.save({ mealSlots: [...slots, k] });
            setName("");
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={30}
            placeholder="Add a meal, like Pre-workout"
            aria-label="Add a meal to the plan"
            className="field-sm w-56"
          />
          <DFButton size="sm" variant="quiet" type="submit">
            Add
          </DFButton>
        </form>
      )}
    </div>
  );
}

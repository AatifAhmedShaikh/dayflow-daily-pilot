import { ArrowUp, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  useHabits,
  useLogHabit,
  useOwnMutations,
  useTaskMutations,
  useUi,
  useUpdateUi,
} from "@/lib/api";
import { categoryPayload, useCategories } from "@/lib/categories";
import { parseQuickAdd } from "@/lib/quick-add";
import { codeOf, converted, fxRate } from "@/lib/fx";
import { parseQuickLog, type QuickLog } from "@/lib/quick-log";
import { repeatLabel } from "@/lib/repeat";
import { addDays, longDate } from "@/lib/time";
import { toastUndo } from "@/lib/undo";

const when = (date: string | null, start: string | null, end: string | null, today: string) => {
  if (date === null) return "Someday list";
  const day = date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : longDate(date);
  return start ? `${day}, ${start} to ${end}` : `${day}, any time`;
};

/** Where a logged line goes, in a few words. */
function logLabel(log: QuickLog, money: (n: number) => string, home: string) {
  if (log.type === "expense") {
    // another currency is shown as typed; it's converted to yours when saved
    const amount =
      log.currency && log.currency !== home
        ? `${log.currency} ${log.amount.toLocaleString("en")} (converted to ${home})`
        : money(log.amount);
    return `Money: ${amount} on ${log.category}${log.note ? `, ${log.note}` : ""}`;
  }
  if (log.type === "workout") return `Fitness: ${log.kind}, ${log.minutes} min`;
  return `Meals: ${log.title}${log.calories !== null ? `, ${log.calories} kcal` : ", add calories on Meals"}`;
}

/**
 * One line to add a task ("Gym 6pm", "Call mum tomorrow at 7", "Learn Docker someday"), or
 * to log what already happened: "spent 250 on lunch", "ran 30 min", "ate oats 300 kcal".
 */
export function QuickCapture({ date, today }: { date: string; today: string }) {
  const [text, setText] = useState("");
  const taskM = useTaskMutations();
  const ui = useUpdateUi();
  const { ui: prefs } = useUi();
  const expenses = useOwnMutations("expenses");
  const workouts = useOwnMutations("workouts");
  const food = useOwnMutations("food_logs");
  // something that happened is logged on the day you're looking at, never in the future
  const logDay = date > today ? today : date;
  const habits = useHabits(logDay, logDay);
  const logHabit = useLogHabit();
  const log = text.trim() ? parseQuickLog(text) : null;
  const categories = useCategories();
  const parsed =
    text.trim() && !log
      ? parseQuickAdd(
          text,
          date,
          categories.items.map((c) => ({ key: c.key, name: c.name })),
        )
      : null;
  const money = (n: number) => `${prefs.money.currency}${n.toLocaleString("en-IN")}`;

  function record(entry: QuickLog) {
    const said = logLabel(entry, money, codeOf(prefs.money.currency));
    setText("");
    const done = (remove: () => void) => toastUndo(`Logged. ${said}.`, remove);
    const fail = (e: Error) => {
      setText(text);
      toast.error(e.message);
    };
    if (entry.type === "expense") {
      const home = codeOf(prefs.money.currency);
      const save = (amount: number, note: string | null) =>
        expenses.save.mutate(
          { date: logDay, amount, category: entry.category, note },
          { onSuccess: (row) => done(() => expenses.remove.mutate(row.id)), onError: fail },
        );
      // "$12" when your money is in rupees is turned into rupees, and the $12 kept in the note
      if (entry.currency && entry.currency !== home)
        fxRate(entry.currency, home).then((rate) => {
          const c = converted(entry.amount, entry.currency!, rate, entry.note);
          save(c.amount, c.note);
        }, fail);
      else save(entry.amount, entry.note);
    } else if (entry.type === "workout")
      workouts.save.mutate(
        { date: logDay, kind: entry.kind, minutes: entry.minutes, effort: null, note: entry.note },
        {
          onSuccess: (row) => {
            // it counts as an exercise session on Today and towards weekly goals, like on Fitness
            const was = Number((habits.data ?? []).find((h) => h.type === "exercise")?.value ?? 0);
            logHabit.mutate({ date: logDay, type: "exercise", value: was + 1 });
            done(() => {
              workouts.remove.mutate(row.id);
              logHabit.mutate({ date: logDay, type: "exercise", value: was });
            });
          },
          onError: fail,
        },
      );
    else
      food.save.mutate(
        {
          date: logDay,
          title: entry.title,
          calories: entry.calories ?? 0,
          protein: entry.protein ?? 0,
        },
        { onSuccess: (row) => done(() => food.remove.mutate(row.id)), onError: fail },
      );
  }

  function add() {
    if (log) return record(log);
    if (!parsed?.title) return;
    const {
      title,
      date: day,
      start,
      end,
      repeat,
      everyWeeks,
      nth,
      tags,
      priority,
      category,
    } = parsed;
    setText("");
    if (day === null) {
      const id = crypto.randomUUID();
      ui.save((cur) => ({ someday: [...cur.someday, { id, title }] }));
      toastUndo(`${title} is on your Someday list.`, () =>
        ui.save((cur) => ({ someday: cur.someday.filter((x) => x.id !== id) })),
      );
      return;
    }
    taskM.create.mutate(
      {
        title,
        date: day,
        start_time: start,
        end_time: end,
        category: categoryPayload(category ?? "personal").category,
        category_key: category ?? "personal",
        priority: priority ?? 2,
        source: "manual",
        status: "planned",
        tags,
        estimate_minutes: parsed.estimate,
        repeat,
        rule: { everyWeeks, nth },
      },
      {
        onSuccess: (row) =>
          repeat.length
            ? toast.success(
                `${title}: ${repeatLabel(repeat, everyWeeks, nth).toLowerCase()}. Edit a copy to stop it.`,
              )
            : toastUndo(`Added: ${when(day, start, end, today).toLowerCase()}.`, () =>
                taskM.remove.mutate(row.id),
              ),
        onError: (e) => {
          setText(text);
          toast.error(e.message);
        },
      },
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <div className="flex items-center gap-2 card py-1.5 pl-4 pr-1.5 focus-within:border-ink/40">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={160}
          aria-label="Add a task"
          placeholder='Add a task, or log "spent 250 on lunch"'
          className="h-9 min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-inksoft"
        />
        <button
          type="submit"
          aria-label="Add"
          disabled={(!parsed?.title && !log) || taskM.create.isPending}
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink text-cream disabled:opacity-30"
        >
          <ArrowUp size={18} aria-hidden />
        </button>
      </div>
      <p className="mt-1 min-h-[18px] px-1 text-caption text-inksoft" aria-live="polite">
        {log
          ? `→ ${logLabel(log, money, codeOf(prefs.money.currency))}`
          : parsed?.title
            ? `${parsed.title} → ${
                parsed.repeat.length
                  ? `${repeatLabel(parsed.repeat, parsed.everyWeeks, parsed.nth)}${parsed.start ? `, ${parsed.start} to ${parsed.end}` : ""}`
                  : when(parsed.date, parsed.start, parsed.end, today)
              }`
            : ""}
      </p>
    </form>
  );
}

/** Things to do one day: park them here, pull one into today when there's room. */
export function SomedayList({ date }: { date: string }) {
  const { ui } = useUi();
  const save = useUpdateUi().save;
  const taskM = useTaskMutations();
  const [open, setOpen] = useState(false);
  if (!ui.someday.length) return null;

  const drop = (id: string) => save((cur) => ({ someday: cur.someday.filter((x) => x.id !== id) }));

  return (
    <section className="card">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left"
      >
        <span className="text-body font-bold">Someday · {ui.someday.length}</span>
        <span className="text-meta font-semibold text-inksoft">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line px-5">
          {ui.someday.map((x) => (
            <li key={x.id} className="flex items-center gap-2 py-2.5">
              <span className="min-w-0 flex-1 text-body-sm">{x.title}</span>
              <button
                onClick={() =>
                  taskM.create.mutate(
                    {
                      title: x.title,
                      date,
                      start_time: null,
                      end_time: null,
                      category: "personal",
                      category_key: "personal",
                      priority: 2,
                      source: "manual",
                      status: "planned",
                    },
                    {
                      onSuccess: () => {
                        drop(x.id);
                        toast.success(`${x.title} is on ${longDate(date)}.`);
                      },
                      onError: (e) => toast.error(e.message),
                    },
                  )
                }
                className="h-8 rounded-full border border-line px-3 text-caption font-semibold"
              >
                Do it on this day
              </button>
              <button
                onClick={() => {
                  drop(x.id);
                  toastUndo(`Removed ${x.title}.`, () =>
                    save((cur) => ({ someday: [...cur.someday, x] })),
                  );
                }}
                aria-label={`Remove ${x.title}`}
                className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
              >
                <X size={15} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

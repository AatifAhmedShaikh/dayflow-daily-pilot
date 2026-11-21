import type { Json } from "@/integrations/supabase/types";
import { daysUntil, isoDate } from "@/lib/time";

/** What an expense can be filed under. The receipt reader picks from these too. */
export const EXPENSE_CATEGORIES = [
  "Food",
  "Groceries",
  "Travel",
  "Rent",
  "Bills",
  "Shopping",
  "Health",
  "Study",
  "Fun",
  "Other",
];

/** The built-in workout types; the workout reader picks from these. */
export const WORKOUT_KINDS = [
  "Upper body",
  "Lower body",
  "Full body",
  "Cardio",
  "Yoga",
  "Sport",
  "Walk",
];

export const AREAS = [
  ["career", "Career"],
  ["education", "Education"],
  ["health", "Health"],
  ["relationships", "Relationships"],
  ["finances", "Finances"],
  ["personal", "Personal growth"],
] as const;
export type Area = (typeof AREAS)[number][0];
export const areaName = (a: string) => AREAS.find(([k]) => k === a)?.[1] ?? "Personal growth";

/** A step towards a big goal, kept in life_goals.milestones. */
export type Milestone = {
  id: string;
  title: string;
  done: boolean;
  due: string | null;
  /** when it was ticked, to notice goals that have stopped moving */
  doneAt: string | null;
  /** the task it was planned as; finishing that task ticks it */
  task: string | null;
};

export function readMilestones(raw: Json | undefined): Milestone[] {
  return Array.isArray(raw)
    ? raw.flatMap((m) =>
        m && typeof m === "object" && !Array.isArray(m) && typeof m["title"] === "string"
          ? [
              {
                id: String(m["id"] ?? m["title"]),
                title: m["title"],
                done: m["done"] === true,
                due: typeof m["due"] === "string" ? m["due"] : null,
                doneAt: typeof m["doneAt"] === "string" ? m["doneAt"] : null,
                task: typeof m["task"] === "string" ? m["task"] : null,
              },
            ]
          : [],
      )
    : [];
}

/**
 * A goal still open that hasn't moved in three weeks: nothing ticked lately, and it's
 * been around at least that long.
 */
export function stalled(
  goal: { created_at: string; done_at: string | null; milestones: Json },
  today = isoDate(),
): boolean {
  if (goal.done_at) return false;
  const last = [
    goal.created_at.slice(0, 10),
    ...readMilestones(goal.milestones).flatMap((m) => (m.doneAt ? [m.doneAt.slice(0, 10)] : [])),
  ]
    .sort()
    .at(-1)!;
  return daysUntil(today, last) >= 21;
}

/* ---------------- birthdays and other dates ---------------- */

const pad = (n: number) => String(n).padStart(2, "0");
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The next time a yearly date comes round, on or after today. 29 February falls on the 28th in other years. */
export function nextOccurrence(month: number, day: number, today: string): string {
  const year = Number(today.slice(0, 4));
  const on = (y: number) =>
    `${y}-${pad(month)}-${pad(month === 2 && day === 29 && !isLeap(y) ? 28 : day)}`;
  return on(year) >= today ? on(year) : on(year + 1);
}

/** "Mum's birthday" turns into "Mum's 50th birthday" when the year is known. */
export function dateLabel(
  d: { title: string; kind: string; year: number | null },
  on: string,
): string {
  if (d.kind !== "birthday" && d.kind !== "anniversary") return d.title;
  if (!d.year) return d.title;
  const n = Number(on.slice(0, 4)) - d.year;
  if (n <= 0) return d.title;
  const th = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${d.title} (${n}${th})`;
}

/* ---------------- money ---------------- */

/** Bills that fall due in the next `days` days. A bill on the 31st is due on the last day of shorter months. */
export function billsDue(
  bills: { id: string; name: string; amount: number; day: number; active: boolean }[],
  today: string,
  days: number,
) {
  return Array.from({ length: days + 1 }, (_, i) => addDaysIso(today, i)).flatMap((date) => {
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    const last = new Date(y, m, 0).getDate();
    return bills
      .filter((b) => b.active && Math.min(b.day, last) === d)
      .map((b) => ({ bill: b, date }));
  });
}

const addDaysIso = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
};

/** A month of spending: the total, each category against its limit, and the budget left. */
export function monthSpending(
  expenses: { date: string; amount: number; category: string }[],
  month: string,
  money: { budget: number | null; limits: Record<string, number> },
  /** the day after the budget month ends; the next calendar month when left out */
  until?: string,
) {
  const inMonth = until
    ? expenses.filter((e) => e.date >= month && e.date < until)
    : expenses.filter((e) => e.date.slice(0, 7) === month.slice(0, 7));
  const total = inMonth.reduce((s, e) => s + Number(e.amount), 0);
  const by = new Map<string, number>();
  for (const e of inMonth) by.set(e.category, (by.get(e.category) ?? 0) + Number(e.amount));
  const categories = [...new Set([...by.keys(), ...Object.keys(money.limits)])]
    .map((name) => ({ name, spent: by.get(name) ?? 0, limit: money.limits[name] ?? null }))
    .sort((a, b) => b.spent - a.spent);
  return {
    total,
    categories,
    left: money.budget === null ? null : money.budget - total,
    over: categories.filter((c) => c.limit !== null && c.spent > c.limit).map((c) => c.name),
  };
}

/* ---------------- fitness ---------------- */

/**
 * A word about recovery when it's due: two hard days running, or a workout on five of the
 * last six days. Never a nag about missing workouts.
 */
export function recoveryNote(
  workouts: { date: string; effort: number | null }[],
  today: string,
): string | null {
  const day = (n: number) => addDaysIso(today, -n);
  const hard = (d: string) => workouts.some((w) => w.date === d && w.effort === 3);
  if (hard(day(1)) && (hard(day(2)) || hard(today)))
    return "Two hard days in a row. An easy day or a rest helps you come back stronger.";
  const active = new Set(
    workouts.filter((w) => w.date > day(6) && w.date <= today).map((w) => w.date),
  );
  if (active.size >= 5)
    return "You've trained on five of the last six days. A rest day is part of the plan.";
  return null;
}

/* ---------------- saving suggestions ---------------- */

/** A budget month: its first day and the first day of the next. Payday months start mid-month. */
export type BudgetMonth = { start: string; next: string };

/** How long the budget month is, how far into it today is and how many days are left, today
 * counting in both. Without a budget month, the calendar month. */
function monthDays(today: string, period?: BudgetMonth) {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const start = period?.start ?? `${today.slice(0, 8)}01`;
  const next = period?.next ?? isoDate(new Date(y, m, 1));
  return {
    length: daysUntil(next, start),
    sofar: daysUntil(today, start) + 1,
    left: daysUntil(next, today),
  };
}

/**
 * For each savings goal with a date: what to put aside a day and a week to get there.
 * With a monthly budget, also what's left to spend a day this month after saving.
 */
export function savingsPlan(
  money: {
    budget: number | null;
    savings: { id: string; title: string; target: number; saved: number; by?: string }[];
  },
  spentThisMonth: number,
  today: string,
  period?: BudgetMonth,
) {
  const goals = money.savings.flatMap((s) => {
    const left = Math.max(0, s.target - s.saved);
    if (!s.by || left === 0) return [];
    const days = daysUntil(s.by, today);
    return [{ id: s.id, title: s.title, left, days, perDay: days > 0 ? left / days : left }];
  });
  const saving = goals.reduce((sum, g) => sum + (g.days > 0 ? g.perDay : 0), 0);
  const daysLeft = monthDays(today, period).left;
  const allowance =
    money.budget === null ? null : (money.budget - spentThisMonth - saving * daysLeft) / daysLeft;
  return { goals, saving, daysLeft, allowance };
}

/** How spending compares with a daily target, and what keeping to it would save. */
export function dailyPace(
  target: number,
  spentThisMonth: number,
  spentToday: number,
  today: string,
  budget: number | null,
  period?: BudgetMonth,
) {
  const days = monthDays(today, period);
  const rest = days.left - 1; // days after today
  // a week in before averaging, so one big day early on doesn't read as a habit
  const avg = days.sofar >= 7 ? spentThisMonth / days.sofar : null;
  const over = spentToday - target;
  const projected = spentThisMonth + Math.max(0, target - spentToday) + target * rest;
  return {
    left: target - spentToday,
    // a day with nothing spent makes up a small overspend, not a big one
    oneDayFix: over > 0 && over <= target,
    avg,
    // over a 30 day month, at the target instead of the current average
    monthly: avg === null ? 0 : Math.max(0, Math.round((avg - target) * 30)),
    // once the budget is gone there's nothing left to plan with, and that's said already
    spare: budget === null || spentThisMonth >= budget ? null : budget - projected,
  };
}

/** A tip when one kind of spending takes a big share: what trimming it by a fifth would free. */
export function spendingTip(
  categories: { name: string; spent: number }[],
  today: string,
  period?: BudgetMonth,
): string | null {
  const days = monthDays(today, period);
  const total = categories.reduce((s, c) => s + c.spent, 0);
  const top = [...categories].sort((a, b) => b.spent - a.spent)[0];
  // one kind of spending, or the first few days, isn't a pattern yet
  const kinds = categories.filter((c) => c.spent > 0).length;
  if (!top || total <= 0 || kinds < 2 || days.sofar < 7 || top.spent / total < 0.35) return null;
  // the month so far, carried on to the whole month
  const month = (top.spent / days.sofar) * days.length;
  return `${top.name} is ${Math.round((top.spent / total) * 100)}% of what you spend. Trimming it by a fifth would free about ${Math.round(month * 0.2)} a month.`;
}

/* ---------------- exercise and nutrition suggestions ---------------- */

type GoalKind = "lose" | "muscle" | "fitter" | "maintain";

const PLANS: Record<
  GoalKind,
  { week: Record<string, string>; focus: string; exercises: [string, string][] }
> = {
  lose: {
    week: {
      "1": "Full body",
      "2": "Cardio",
      "3": "Full body",
      "4": "Walk",
      "5": "Full body",
      "6": "Cardio",
      "0": "rest",
    },
    focus:
      "Three strength days keep your muscle while you lose fat, with cardio and plenty of walking on the others.",
    exercises: [
      ["Squats", "3 sets of 10 to 12"],
      ["Push-ups (on your knees is fine)", "3 sets of 8 to 12"],
      ["Bent-over rows", "3 sets of 10 to 12"],
      ["Lunges", "3 sets of 10 each leg"],
      ["Plank", "3 holds of 30 to 45 seconds"],
      ["Brisk walk or cycle", "30 to 45 minutes, and 8,000 to 10,000 steps a day"],
    ],
  },
  muscle: {
    week: {
      "1": "Upper body",
      "2": "Lower body",
      "3": "rest",
      "4": "Upper body",
      "5": "Lower body",
      "6": "Cardio",
      "0": "rest",
    },
    focus:
      "Train each muscle twice a week and add a little weight or a rep each week. Rest days are when you grow.",
    exercises: [
      ["Bench press or push-ups", "4 sets of 6 to 10"],
      ["Rows or pull-ups", "4 sets of 6 to 10"],
      ["Overhead press", "3 sets of 8 to 10"],
      ["Squats", "4 sets of 6 to 10"],
      ["Romanian deadlifts", "3 sets of 8 to 10"],
      ["Lunges", "3 sets of 10 each leg"],
    ],
  },
  fitter: {
    week: {
      "1": "Cardio",
      "2": "Full body",
      "3": "Cardio",
      "4": "rest",
      "5": "Full body",
      "6": "Cardio",
      "0": "Walk",
    },
    focus:
      "Mix short hard efforts with longer easy ones, plus two strength circuits to stay strong.",
    exercises: [
      ["Intervals", "8 rounds of 1 minute hard, 1 minute easy"],
      ["Long easy run, cycle or swim", "35 to 45 minutes at a talking pace"],
      ["Circuit: squats, push-ups, rows, step-ups", "3 rounds of 12 each"],
      ["Mobility and stretching", "10 minutes after each session"],
    ],
  },
  maintain: {
    week: { "1": "Full body", "3": "Cardio", "5": "Full body", "6": "Walk", "0": "rest" },
    focus: "Three or four sessions a week keeps you where you are, with room to rest.",
    exercises: [
      ["Squats, push-ups and rows", "3 sets of 10 each"],
      ["Cardio you enjoy", "30 minutes"],
      ["Walk", "A daily walk of 20 minutes or more"],
    ],
  },
};

/**
 * A suggested week, exercises and starting points for food, from a goal. Rough general
 * guidance that people adjust to how they feel, not medical advice.
 */
export function exercisePlan(goal: {
  kind: GoalKind;
  weight: number | null;
  target: number | null;
}) {
  const plan = PLANS[goal.kind];
  const w = goal.weight;
  // about 0.5 kg a week down or 0.25 kg a week up is a pace most people can keep
  const gap = w !== null && goal.target !== null ? goal.target - w : null;
  const weeks =
    gap === null || gap === 0 ? null : Math.ceil(Math.abs(gap) / (gap < 0 ? 0.5 : 0.25));
  return {
    ...plan,
    weeks,
    protein:
      w === null
        ? null
        : Math.round(w * (goal.kind === "muscle" || goal.kind === "lose" ? 1.6 : 1.2)),
    calories:
      w === null
        ? null
        : Math.round(
            (w * 30 + (goal.kind === "lose" ? -400 : goal.kind === "muscle" ? 250 : 0)) / 50,
          ) * 50,
  };
}

/**
 * Birthdays and anniversaries from a contacts file (.vcf), as exported by Google Contacts,
 * iPhone and most phones. Contacts with neither are skipped; a year is kept when given.
 */
export function readContacts(vcf: string): {
  title: string;
  kind: "birthday" | "anniversary";
  month: number;
  day: number;
  year: number | null;
}[] {
  const out: ReturnType<typeof readContacts> = [];
  // folded lines continue with a space or tab
  const text = vcf.replace(/\r?\n[ \t]/g, "");
  for (const card of text.split(/BEGIN:VCARD/i).slice(1)) {
    const field = (re: RegExp) => card.match(re)?.[1]?.trim();
    const name = (field(/^FN[^:\n]*:(.+)$/im) ?? "")
      .replace(/\\,/g, ",")
      .replace(/\\;/g, ";")
      .slice(0, 80);
    if (!name) continue;
    const add = (raw: string | undefined, kind: "birthday" | "anniversary") => {
      // 1998-04-12, 19980412, --04-12 or --0412, with any time after it ignored
      const m = raw?.match(/^(?:(\d{4})|--)-?(\d{2})-?(\d{2})/);
      if (!m) return;
      const year = m[1] ? Number(m[1]) : null;
      const month = Number(m[2]);
      const day = Number(m[3]);
      if (month < 1 || month > 12 || day < 1 || day > 31) return;
      out.push({
        title: name,
        kind,
        month,
        day,
        year: year && year > 1900 && year < 2100 ? year : null,
      });
    };
    add(field(/^BDAY[^:\n]*:(.+)$/im), "birthday");
    add(field(/^(?:X-)?ANNIVERSARY[^:\n]*:(.+)$/im), "anniversary");
  }
  return out;
}

import type { Block, Habit, Mood, Task } from "@/lib/api";
import { categoryGroup } from "@/lib/planner-rules";
import { blocksForDate, taskSpan } from "@/lib/scheduler";
import { addDays, isoDate, toMinutes } from "@/lib/time";

export type MoodState = "none" | "good" | "steady" | "improving" | "dipping" | "low";
export type MoodAction = {
  title: string;
  description: string;
  minutes: number;
  category_key: string;
};
/** Energy from a check-in (1 to 5), as low, medium or high; null when not given. */
export function energyLevel(energy: number | null | undefined): "low" | "medium" | "high" | null {
  if (energy === null || energy === undefined) return null;
  return energy <= 2 ? "low" : energy >= 4 ? "high" : "medium";
}

export type MoodReport = {
  state: MoodState;
  headline: string;
  /** average of the last 7 days' check-ins */
  average: number | null;
  /** last 3 check-ins vs the 4 before them */
  trend: number;
  lowStreak: number;
  days: { date: string; score: number | null }[];
  insights: string[];
  actions: MoodAction[];
  /** suggestions should get fewer and gentler */
  lighten: boolean;
};

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (n: number) => Math.round(n * 10) / 10;

const HEADLINES: Record<MoodState, string> = {
  none: "No check-ins yet. One tap a day is enough.",
  good: "You've been feeling good lately.",
  steady: "A steady stretch so far.",
  improving: "Things look a little brighter than earlier in the week.",
  dipping: "The last few days have been harder. Suggestions will stay lighter for now.",
  low: "It's been a tough stretch. Go easy on yourself. Today's suggestions are trimmed back.",
};

const ACTIONS: Record<string, MoodAction> = {
  walk: {
    title: "A 20-minute walk outside",
    description: "No destination needed. Daylight helps.",
    minutes: 20,
    category_key: "rest",
  },
  people: {
    title: "Message or see someone you like",
    description: "A call, a coffee, or just a voice note.",
    minutes: 30,
    category_key: "friends",
  },
  journal: {
    title: "Ten minutes of journalling",
    description: "Write down what's taking up space in your head.",
    minutes: 15,
    category_key: "self-care",
  },
  break: {
    title: "A proper break",
    description: "Away from the desk and the phone.",
    minutes: 15,
    category_key: "rest",
  },
  rest: {
    title: "Lie down or nap",
    description: "Rest counts as something you did today.",
    minutes: 25,
    category_key: "rest",
  },
};

/** Mood difference between days that match `test` and days that don't, when both have enough data. */
function contrast(pairs: { score: number; flag: boolean }[]): number | null {
  const yes = pairs.filter((p) => p.flag).map((p) => p.score);
  const no = pairs.filter((p) => !p.flag).map((p) => p.score);
  if (yes.length < 2 || no.length < 2) return null;
  return avg(yes)! - avg(no)!;
}

/**
 * Reads the last two weeks of check-ins next to sleep, exercise and how booked
 * each day was. It notices patterns and offers small, practical things to try.
 * It never diagnoses anything.
 */
export function analyzeMood(input: {
  moods: Mood[];
  habits?: Habit[];
  tasks?: Task[];
  blocks?: Block[];
  today?: string;
}): MoodReport {
  const today = input.today ?? isoDate();
  const habits = input.habits ?? [];
  const tasks = input.tasks ?? [];
  const byDate = new Map(input.moods.map((m) => [m.date, m.score]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((date) => ({
    date,
    score: byDate.get(date) ?? null,
  }));
  const recent = input.moods
    .filter((m) => m.date <= today && m.date > addDays(today, -14))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (!recent.length) {
    return {
      state: "none",
      headline: HEADLINES.none,
      average: null,
      trend: 0,
      lowStreak: 0,
      days,
      insights: [],
      actions: [],
      lighten: false,
    };
  }

  const scores = recent.map((m) => m.score);
  const week = recent.filter((m) => m.date > addDays(today, -7)).map((m) => m.score);
  const average = round1(avg(week.length ? week : scores)!);
  let lowStreak = 0;
  for (let i = recent.length - 1; i >= 0 && recent[i]!.score <= 2; i--) lowStreak++;
  const last3 = avg(scores.slice(-3));
  const before = avg(scores.slice(-7, -3));
  const trend =
    scores.length >= 5 && last3 !== null && before !== null ? round1(last3 - before) : 0;

  const state: MoodState =
    lowStreak >= 3 || (average <= 2 && week.length >= 3)
      ? "low"
      : trend <= -1 || lowStreak === 2
        ? "dipping"
        : trend >= 1 && (before ?? 3) < 3.5
          ? "improving"
          : average >= 4
            ? "good"
            : "steady";

  const insights: string[] = [];
  const sleepOf = (d: string) => habits.find((h) => h.date === d && h.type === "sleep");
  const sleepGap = contrast(
    recent
      .filter((m) => Number(sleepOf(m.date)?.value ?? 0) > 0)
      .map((m) => ({ score: m.score, flag: Number(sleepOf(m.date)!.value) >= 6.5 })),
  );
  if (sleepGap !== null && sleepGap >= 0.8)
    insights.push("Your check-ins tend to be lower after nights under 6½ hours.");

  const moved = (d: string) =>
    habits.some((h) => h.date === d && h.type === "exercise" && Number(h.value) > 0) ||
    tasks.some(
      (t) =>
        t.date === d &&
        t.status === "done" &&
        categoryGroup(t.category_key ?? t.category) === "body",
    );
  const moveGap = contrast(recent.map((m) => ({ score: m.score, flag: moved(m.date) })));
  if (moveGap !== null && moveGap >= 0.8) insights.push("Days you moved were noticeably brighter.");

  const booked = (d: string) =>
    blocksForDate(input.blocks ?? [], d).reduce(
      (s, b) => s + toMinutes(b.end_time) - toMinutes(b.start_time),
      0,
    ) +
    tasks
      .filter((t) => t.date === d)
      .reduce((s, t) => {
        const span = taskSpan(t);
        return s + (span ? span.end - span.start : 0);
      }, 0);
  const loadGap = contrast(recent.map((m) => ({ score: m.score, flag: booked(m.date) < 7 * 60 })));
  if (loadGap !== null && loadGap >= 0.8)
    insights.push("Heavier days (7+ hours booked) line up with your lower check-ins.");

  const lighten = state === "low" || state === "dipping";
  const order = !lighten
    ? []
    : moveGap !== null && moveGap >= 0.8
      ? ["walk", "people", "journal", "break"]
      : sleepGap !== null && sleepGap >= 0.8
        ? ["rest", "walk", "journal", "people"]
        : ["walk", "people", "journal", "break"];

  return {
    state,
    headline: HEADLINES[state],
    average,
    trend,
    lowStreak,
    days,
    insights,
    actions: order.map((k) => ACTIONS[k]!),
    lighten,
  };
}

import type { Checklist, Deadline, FocusSession, Goal, Habit, Mood, Row, Task } from "@/lib/api";
import { readMilestones } from "@/lib/life";
import { taskSpan } from "@/lib/scheduler";
import { goalTrend } from "@/lib/analytics";
import { readSteps } from "@/lib/steps";
import { addDays, daysUntil, isoDate, weekStart } from "@/lib/time";

/**
 * Achievements and XP. Everything is worked out from someone's own history, so nothing
 * needs logging twice. They reward real progress and coming back after a break; nothing
 * is lost for resting, and no achievement counts app opens, late nights or overwork.
 */

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export type Group =
  | "Getting things done"
  | "Planning"
  | "Focus"
  | "Wellbeing"
  | "Routines"
  | "Goals"
  | "Bouncing back"
  | "Milestones";

export type Stats = ReturnType<typeof computeStats>;
type Def = {
  key: string;
  title: string;
  how: string;
  group: Group;
  rarity: Rarity;
  xp: number;
  goal: number;
  value: (s: Stats & { xp: number }) => number;
  secret?: boolean;
};

const d = (
  key: string,
  title: string,
  how: string,
  group: Group,
  rarity: Rarity,
  xp: number,
  goal: number,
  value: Def["value"],
  secret = false,
): Def => ({ key, title, how, group, rarity, xp, goal, value, secret });

export const ACHIEVEMENTS: Def[] = [
  d(
    "first-step",
    "First step",
    "Finish your first task",
    "Getting things done",
    "common",
    10,
    1,
    (s) => s.done,
  ),
  d(
    "getting-going",
    "Getting going",
    "Finish 10 tasks",
    "Getting things done",
    "common",
    20,
    10,
    (s) => s.done,
  ),
  d(
    "steady-hands",
    "Steady hands",
    "Finish 50 tasks",
    "Getting things done",
    "uncommon",
    40,
    50,
    (s) => s.done,
  ),
  d(
    "reliable",
    "Reliable",
    "Finish 200 tasks",
    "Getting things done",
    "rare",
    80,
    200,
    (s) => s.done,
  ),
  d(
    "quick-wins",
    "Quick wins",
    "Finish 5 tasks in one day",
    "Getting things done",
    "uncommon",
    25,
    5,
    (s) => s.bestDay,
  ),
  d(
    "clean-sweep",
    "Clean sweep",
    "Finish everything on a day with 3 or more things planned",
    "Getting things done",
    "uncommon",
    35,
    1,
    (s) => s.cleanSweeps,
  ),
  d(
    "one-step-forward",
    "One step forward",
    "Finish a task you broke into steps",
    "Getting things done",
    "common",
    20,
    1,
    (s) => s.stepTasksDone,
  ),

  d(
    "time-blocker",
    "Time blocker",
    "Give 10 tasks a set time",
    "Planning",
    "common",
    30,
    10,
    (s) => s.timed,
  ),
  d(
    "early-planner",
    "Early planner",
    "Plan the next day before 8 PM, on 5 days",
    "Planning",
    "uncommon",
    35,
    5,
    (s) => s.earlyPlans,
  ),
  d(
    "week-designer",
    "Week designer",
    "Have something planned on all 7 days of a week",
    "Planning",
    "uncommon",
    40,
    1,
    (s) => s.fullWeeks,
  ),
  d(
    "future-focused",
    "Future focused",
    "Plan something at least 30 days ahead",
    "Planning",
    "common",
    25,
    1,
    (s) => s.farAhead,
  ),
  d(
    "on-repeat",
    "On repeat",
    "Set up a repeating task",
    "Planning",
    "common",
    15,
    1,
    (s) => s.series,
  ),
  d(
    "deadline-guardian",
    "Deadline guardian",
    "Finish the work for 5 deadlines on time",
    "Planning",
    "rare",
    60,
    5,
    (s) => s.deadlinesMet,
  ),
  d(
    "exam-ready",
    "Exam ready",
    "Finish every revision session for an exam before the day",
    "Planning",
    "rare",
    75,
    1,
    (s) => s.examsReady,
  ),

  d(
    "in-the-zone",
    "In the zone",
    "Finish a focus session",
    "Focus",
    "common",
    10,
    1,
    (s) => s.focusSessions,
  ),
  d(
    "deep-worker",
    "Deep worker",
    "Finish 10 focus sessions of 25 minutes or more",
    "Focus",
    "uncommon",
    40,
    10,
    (s) => s.deepSessions,
  ),
  d(
    "ten-deep-hours",
    "Ten deep hours",
    "Focus for 10 hours in total",
    "Focus",
    "rare",
    60,
    10,
    (s) => Math.floor(s.focusMinutes / 60),
  ),
  d(
    "quiet-professional",
    "The quiet professional",
    "Finish 50 focus sessions",
    "Focus",
    "epic",
    150,
    50,
    (s) => s.focusSessions,
  ),

  d(
    "checking-in",
    "Checking in",
    "Check in with your mood on 7 days",
    "Wellbeing",
    "common",
    20,
    7,
    (s) => s.moodDays,
  ),
  d(
    "dear-diary",
    "Dear diary",
    "Add a note to a mood check-in",
    "Wellbeing",
    "common",
    10,
    1,
    (s) => s.moodNotes,
  ),
  d(
    "hydrated",
    "Hydrated",
    "Reach your water goal on 7 days",
    "Wellbeing",
    "uncommon",
    30,
    7,
    (s) => s.waterDays,
  ),
  d(
    "on-the-move",
    "On the move",
    "Log 10 workouts",
    "Wellbeing",
    "uncommon",
    35,
    10,
    (s) => s.workouts,
  ),
  d(
    "well-rested",
    "Well rested",
    "Log 7 hours of sleep or more on 7 nights",
    "Wellbeing",
    "uncommon",
    35,
    7,
    (s) => s.restedNights,
  ),

  d(
    "routine-starter",
    "Routine starter",
    "Finish a checklist from top to bottom",
    "Routines",
    "common",
    15,
    1,
    (s) => s.routinesDone,
  ),
  d(
    "smooth-operator",
    "Smooth operator",
    "Finish checklists 10 times",
    "Routines",
    "rare",
    50,
    10,
    (s) => s.routinesDone,
  ),
  d(
    "ritual-builder",
    "Ritual builder",
    "Make 3 checklists",
    "Routines",
    "uncommon",
    30,
    3,
    (s) => s.checklists,
  ),

  d(
    "goal-getter",
    "Goal getter",
    "Meet a weekly goal",
    "Goals",
    "uncommon",
    30,
    1,
    (s) => s.goalsMet,
  ),
  d(
    "balanced-week",
    "Balanced week",
    "Meet every weekly goal in one week, with 2 or more set",
    "Goals",
    "rare",
    75,
    1,
    (s) => s.balancedWeeks,
  ),
  d(
    "consistent",
    "Consistent",
    "Meet a weekly goal in 4 different weeks",
    "Goals",
    "epic",
    120,
    4,
    (s) => s.goalWeeks,
  ),

  d(
    "second-wind",
    "Second wind",
    "Finish a task you had postponed",
    "Bouncing back",
    "common",
    15,
    1,
    (s) => s.postponedDone,
  ),
  d(
    "no-more-delays",
    "No more delays",
    "Finish a task postponed 3 times or more",
    "Bouncing back",
    "uncommon",
    35,
    1,
    (s) => s.stubbornDone,
  ),
  d(
    "resilience",
    "Resilience",
    "Finish 10 tasks you had postponed",
    "Bouncing back",
    "rare",
    60,
    10,
    (s) => s.postponedDone,
  ),
  d(
    "fresh-start",
    "Fresh start",
    "Get something done after 3 or more quiet days",
    "Bouncing back",
    "common",
    15,
    1,
    (s) => s.freshStarts,
  ),
  d(
    "comeback-season",
    "Comeback season",
    "Come back after two weeks away and finish something",
    "Bouncing back",
    "uncommon",
    40,
    1,
    (s) => s.comebacks14,
  ),

  d("first-hundred", "First hundred", "Earn 100 XP", "Milestones", "common", 20, 100, (s) => s.xp),
  d("rising-star", "Rising star", "Earn 1,000 XP", "Milestones", "rare", 60, 1000, (s) => s.xp),
  d(
    "productivity-elite",
    "Productivity elite",
    "Earn 5,000 XP",
    "Milestones",
    "epic",
    100,
    5000,
    (s) => s.xp,
  ),
  d(
    "legendary-progress",
    "Legendary progress",
    "Earn 10,000 XP",
    "Milestones",
    "legendary",
    250,
    10000,
    (s) => s.xp,
  ),

  d(
    "lucky-seven",
    "Lucky seven",
    "Finish exactly 7 tasks in one day",
    "Getting things done",
    "uncommon",
    25,
    1,
    (s) => s.luckySevens,
    true,
  ),
  d(
    "triple-threat",
    "Triple threat",
    "Finish a task, log a habit and finish a focus session on the same day",
    "Wellbeing",
    "uncommon",
    30,
    1,
    (s) => s.tripleDays,
    true,
  ),
  d(
    "perfect-alignment",
    "Perfect alignment",
    "Finish 3 top-priority tasks in one day",
    "Planning",
    "rare",
    40,
    1,
    (s) => s.alignedDays,
    true,
  ),
  d(
    "the-comeback",
    "The comeback",
    "Come back after 30 days away and finish something",
    "Bouncing back",
    "rare",
    50,
    1,
    (s) => s.comebacks30,
    true,
  ),

  // big goals, journal, reviews, timing and the Life section
  d(
    "dream-starter",
    "Dream starter",
    "Set your first big goal",
    "Goals",
    "common",
    20,
    1,
    (s) => s.bigGoals,
  ),
  d(
    "milestone-maker",
    "Milestone maker",
    "Tick off a milestone on a big goal",
    "Goals",
    "common",
    30,
    1,
    (s) => s.milestonesDone,
  ),
  d(
    "big-picture",
    "Big picture",
    "Break a big goal into 5 milestones",
    "Goals",
    "uncommon",
    35,
    5,
    (s) => s.maxMilestones,
  ),
  d(
    "dream-delivered",
    "Dream delivered",
    "Reach a big goal",
    "Goals",
    "rare",
    60,
    1,
    (s) => s.goalsReached,
  ),
  d(
    "constellation",
    "Constellation of goals",
    "Reach 10 big goals across 3 areas of life",
    "Goals",
    "epic",
    200,
    10,
    (s) => (s.reachedAreas >= 3 ? s.goalsReached : Math.min(s.goalsReached, 9)),
  ),
  d(
    "journal-starter",
    "First page",
    "Write your first journal entry",
    "Wellbeing",
    "common",
    10,
    1,
    (s) => s.journalEntries,
  ),
  d(
    "thought-collector",
    "Thought collector",
    "Write 25 journal entries",
    "Wellbeing",
    "uncommon",
    40,
    25,
    (s) => s.journalEntries,
  ),
  d(
    "gratitude-practice",
    "Gratitude practice",
    "Answer the gratitude question on 7 days",
    "Wellbeing",
    "uncommon",
    30,
    7,
    (s) => s.gratitudeEntries,
  ),
  d(
    "monthly-mirror",
    "Monthly mirror",
    "Answer a monthly review",
    "Planning",
    "uncommon",
    40,
    1,
    (s) => s.monthReviews,
  ),
  d(
    "chapter-complete",
    "Chapter complete",
    "Answer a quarterly review",
    "Planning",
    "rare",
    75,
    1,
    (s) => s.quarterReviews,
  ),
  d(
    "time-detective",
    "Time detective",
    "Time 20 tasks with Start",
    "Focus",
    "uncommon",
    35,
    20,
    (s) => s.timedTasks,
  ),
  d(
    "estimation-expert",
    "Estimation expert",
    "Finish 10 timed tasks within 20% of the time you planned",
    "Focus",
    "rare",
    60,
    10,
    (s) => s.wellEstimated,
  ),
  d(
    "personal-best",
    "Personal best",
    "Beat your best week, with 5 or more done",
    "Getting things done",
    "uncommon",
    50,
    1,
    (s) => s.personalBests,
  ),
  d(
    "budget-keeper",
    "Budget keeper",
    "Finish a month within your budget",
    "Wellbeing",
    "uncommon",
    40,
    1,
    (s) => s.monthsInBudget,
  ),
  d("saver", "Saver", "Reach a savings goal", "Wellbeing", "rare", 60, 1, (s) => s.savingsReached),
  d(
    "never-forget",
    "Never forget",
    "Save 5 birthdays or special dates",
    "Planning",
    "common",
    20,
    5,
    (s) => s.specialDates,
  ),
  d(
    "meal-prepper",
    "Meal prepper",
    "Plan dinner for every day of a week",
    "Planning",
    "uncommon",
    30,
    1,
    (s) => s.mealWeeks,
  ),
  d("level-ten", "Level 10", "Reach level 10", "Milestones", "rare", 75, 4500, (s) => s.xp),
  d(
    "architect",
    "Architect of your days",
    "Finish 500 tasks, 100 focus sessions and 25 weekly goals",
    "Milestones",
    "legendary",
    500,
    100,
    (s) => Math.floor(100 * Math.min(1, s.done / 500, s.focusSessions / 100, s.goalsMet / 25)),
  ),
  d(
    "phoenix",
    "Phoenix",
    "Come back after a month away and get something done on 7 days",
    "Bouncing back",
    "legendary",
    300,
    1,
    (s) => s.phoenix,
    true,
  ),
];

export type AchievementData = {
  tasks: Task[];
  focus: FocusSession[];
  habits: Habit[];
  moods: Mood[];
  runs: { checklist_id: string; date: string; done: unknown }[];
  checklists: Pick<Checklist, "id" | "title" | "items">[];
  deadlines: Deadline[];
  goals: Goal[];
  waterTarget: number;
  lifeGoals?: Pick<Row<"life_goals">, "area" | "milestones" | "done_at">[];
  journal?: Pick<Row<"journal_entries">, "date" | "body" | "gratitude" | "photos">[];
  reviews?: Pick<Row<"reviews">, "period" | "answers">[];
  specialDates?: number;
  meals?: Pick<Row<"meals">, "date" | "slot">[];
  expenses?: Pick<Row<"expenses">, "date" | "amount">[];
  budget?: number | null;
  savings?: { target: number; saved: number }[];
};

const count = <T>(list: T[], keep: (x: T) => boolean) => list.filter(keep).length;
const local = (iso: string) => isoDate(new Date(iso));

export function computeStats(a: AchievementData, today = isoDate()) {
  const done = a.tasks.filter((t) => t.status === "done");
  const live = a.tasks.filter((t) => t.status !== "skipped");
  const perDay = new Map<string, Task[]>();
  for (const t of live) perDay.set(t.date, [...(perDay.get(t.date) ?? []), t]);
  const doneOn = (date: string) => (perDay.get(date) ?? []).filter((t) => t.status === "done");

  const doneDays = [...new Set(done.map((t) => t.date))].sort();
  let freshStarts = 0;
  let comebacks14 = 0;
  let comebacks30 = 0;
  for (let i = 1; i < doneDays.length; i++) {
    const quiet = daysUntil(doneDays[i]!, doneDays[i - 1]!) - 1;
    if (quiet >= 3) freshStarts++;
    if (quiet >= 14) comebacks14++;
    if (quiet >= 30) comebacks30++;
  }

  const weeks = new Map<string, Set<string>>();
  const doneByWeek = new Map<string, number>();
  for (const t of live) {
    const w = weekStart(t.date);
    weeks.set(w, (weeks.get(w) ?? new Set()).add(t.date));
    if (t.status === "done") doneByWeek.set(w, (doneByWeek.get(w) ?? 0) + 1);
  }

  const earlyPlans = new Set(
    live
      .filter((t) => {
        const made = new Date(t.created_at);
        return local(t.created_at) === addDays(t.date, -1) && made.getHours() < 20;
      })
      .map((t) => t.date),
  ).size;

  const linked = (id: string) => live.filter((t) => t.deadline_id === id);
  const finishedFor = (dl: Deadline, min: number) => {
    const work = linked(dl.id);
    return work.length >= min && work.every((t) => t.status === "done" && t.date <= dl.date);
  };

  const focus = a.focus.filter((f) => f.duration_seconds >= 60);
  const focusDays = new Set(focus.map((f) => local(f.started_at)));
  const habitDays = new Set(a.habits.filter((h) => Number(h.value) > 0).map((h) => h.date));
  const water = new Map<string, number>();
  for (const h of a.habits)
    if (h.type === "water") water.set(h.date, (water.get(h.date) ?? 0) + Number(h.value));

  const items = new Map(
    a.checklists.map((c) => [c.id, Array.isArray(c.items) ? c.items.length : 0]),
  );
  const routinesDone = count(a.runs, (r) => {
    const n = items.get(r.checklist_id) ?? 0;
    return n > 0 && Array.isArray(r.done) && r.done.length >= n;
  });

  const trend = goalTrend(
    a.goals,
    a.tasks,
    a.habits,
    a.focus,
    Array.from({ length: 12 }, (_, i) => addDays(weekStart(today), -7 * i)),
    today,
  );
  const met = trend.map((w) => w.rows.filter((r) => r.status === "done").length);

  return {
    done: done.length,
    bestDay: Math.max(0, ...[...perDay.keys()].map((date) => doneOn(date).length)),
    bestWeek: Math.max(0, ...doneByWeek.values()),
    cleanSweeps: count(
      [...perDay.values()],
      (ts) => ts.length >= 3 && ts.every((t) => t.status === "done"),
    ),
    stepTasksDone: count(done, (t) => readSteps(t.steps).length >= 2),
    timed: count(live, (t) => !!t.start_time),
    earlyPlans,
    fullWeeks: count([...weeks.values()], (days) => days.size === 7),
    farAhead: count(live, (t) => daysUntil(t.date, local(t.created_at)) >= 30),
    series: new Set(a.tasks.flatMap((t) => (t.series_id ? [t.series_id] : []))).size,
    deadlinesMet: count(a.deadlines, (dl) => finishedFor(dl, 1)),
    examsReady: count(a.deadlines, (dl) => dl.type === "exam" && finishedFor(dl, 3)),
    focusSessions: focus.length,
    deepSessions: count(focus, (f) => f.duration_seconds >= 25 * 60),
    focusMinutes: Math.floor(focus.reduce((s, f) => s + f.duration_seconds, 0) / 60),
    moodDays: new Set(a.moods.map((m) => m.date)).size,
    moodNotes: count(a.moods, (m) => !!m.note?.trim()),
    waterDays: count([...water.values()], (ml) => ml >= a.waterTarget),
    workouts: a.habits
      .filter((h) => h.type === "exercise")
      .reduce((s, h) => s + Math.max(0, Number(h.value)), 0),
    restedNights: count(a.habits, (h) => h.type === "sleep" && Number(h.value) >= 7),
    routinesDone,
    checklists: new Set(a.checklists.map((c) => c.title)).size,
    goalsMet: met.reduce((s, n) => s + n, 0),
    balancedWeeks: count(
      trend,
      (w) => w.rows.length >= 2 && w.rows.every((r) => r.status === "done"),
    ),
    goalWeeks: count(met, (n) => n > 0),
    postponedDone: count(done, (t) => t.postpone_count >= 1),
    stubbornDone: count(done, (t) => t.postpone_count >= 3),
    freshStarts,
    comebacks14,
    comebacks30,
    luckySevens: count([...perDay.keys()], (date) => doneOn(date).length === 7),
    tripleDays: count(doneDays, (date) => habitDays.has(date) && focusDays.has(date)),
    alignedDays: count(
      [...perDay.keys()],
      (date) => count(doneOn(date), (t) => t.priority === 1) >= 3,
    ),
    ...lifeStats(a, done, doneDays, doneByWeek, today),
  };
}

const isMilestone = (a: Def) => a.group === "Milestones";

/**
 * Where someone stands: every achievement with its progress, total XP and level.
 * `kept` are achievements already unlocked; they stay earned whatever the data says now.
 */
export function standing(stats: Stats, kept: Set<string>, challengeXp = 0) {
  // 5 XP a finished task, 1 for every 10 focused minutes, plus achievements
  const base = stats.done * 5 + Math.floor(stats.focusMinutes / 10);
  const reached = (a: Def, xp: number) => kept.has(a.key) || a.value({ ...stats, xp }) >= a.goal;
  const earnedXp = ACHIEVEMENTS.filter((a) => !isMilestone(a) && reached(a, 0)).reduce(
    (s, a) => s + a.xp,
    0,
  );
  const before = base + earnedXp;
  const list = ACHIEVEMENTS.map((a) => ({
    ...a,
    progress: Math.min(a.goal, Math.floor(a.value({ ...stats, xp: before }))),
    earned: reached(a, before),
  }));
  // finished weekly challenges add their XP on top
  const xp = base + challengeXp + list.filter((a) => a.earned).reduce((s, a) => s + a.xp, 0);
  return { list, xp, ...levelFor(xp) };
}

/**
 * Where someone stands, from their data and what's already stored. The app shows this and
 * the server stores unlocks from it, so both agree on what's earned and what it's worth.
 */
export function evaluate(
  all: AchievementData,
  unlocked: { key: string; xp: number; unlocked_at: string }[],
  today = isoDate(),
) {
  const unlockedAt = new Map(unlocked.map((u) => [u.key, u.unlocked_at]));
  const stats = computeStats(all, today);
  // finished weekly challenges are stored like achievements, under wk- keys
  const challengeXp = unlocked.filter((u) => u.key.startsWith("wk-")).reduce((s, u) => s + u.xp, 0);
  return {
    stats,
    unlockedAt,
    challenges: weeklyChallenges(all, today),
    ...standing(stats, new Set(unlockedAt.keys()), challengeXp),
  };
}

/** Level n starts at 50·n·(n−1) XP: 100 for level 2, 300 for 3, 600 for 4, 4,500 for 10. */
export function levelFor(xp: number) {
  const level = Math.floor((1 + Math.sqrt(1 + (2 * Math.max(0, xp)) / 25)) / 2);
  const from = 50 * level * (level - 1);
  const to = 50 * (level + 1) * level;
  return { level, into: xp - from, span: to - from };
}

/** The numbers behind the big goal, journal, review, timing and Life achievements. */
function lifeStats(
  a: AchievementData,
  done: Task[],
  doneDays: string[],
  doneByWeek: Map<string, number>,
  today: string,
) {
  const goals = a.lifeGoals ?? [];
  const steps = goals.map((g) => readMilestones(g.milestones));
  const reached = goals.filter((g) => g.done_at);
  const journal = a.journal ?? [];
  const answered = (period: string) =>
    count(
      a.reviews ?? [],
      (r) =>
        r.period === period &&
        Object.values((r.answers ?? {}) as Record<string, unknown>).some(
          (v) => typeof v === "string" && v.trim(),
        ),
    );
  const timed = done.flatMap((t) => {
    const span = taskSpan(t);
    return span && t.elapsed_seconds > 0
      ? [{ planned: span.end - span.start, actual: t.elapsed_seconds / 60 }]
      : [];
  });
  // a week that beat every week before it, with at least five done
  const weeks = [...doneByWeek].sort((x, y) => x[0].localeCompare(y[0]));
  let best = 0;
  let personalBests = 0;
  for (const [i, [, n]] of weeks.entries()) {
    if (i > 0 && n > best && n >= 5) personalBests++;
    best = Math.max(best, n);
  }
  // back after a month away, then something done on seven days
  let phoenix = 0;
  for (let i = 1; i < doneDays.length; i++)
    if (daysUntil(doneDays[i]!, doneDays[i - 1]!) > 30 && doneDays.length - i >= 7) phoenix = 1;
  // months that are over, with spending logged and the total within the budget
  const spent = new Map<string, number>();
  for (const e of a.expenses ?? [])
    spent.set(e.date.slice(0, 7), (spent.get(e.date.slice(0, 7)) ?? 0) + Number(e.amount));
  const monthsInBudget = a.budget
    ? count([...spent], ([m, total]) => m < today.slice(0, 7) && total <= a.budget!)
    : 0;
  const dinners = new Map<string, number>();
  for (const m of a.meals ?? [])
    if (m.slot === "dinner")
      dinners.set(weekStart(m.date), (dinners.get(weekStart(m.date)) ?? 0) + 1);
  return {
    bigGoals: goals.length,
    milestonesDone: steps.reduce((s, list) => s + count(list, (m) => m.done), 0),
    maxMilestones: Math.max(0, ...steps.map((l) => l.length)),
    goalsReached: reached.length,
    reachedAreas: new Set(reached.map((g) => g.area)).size,
    journalEntries: count(
      journal,
      (j) => !!(j.body.trim() || j.gratitude.trim() || j.photos.length),
    ),
    gratitudeEntries: count(journal, (j) => !!j.gratitude.trim()),
    monthReviews: answered("month"),
    quarterReviews: answered("quarter"),
    timedTasks: timed.length,
    wellEstimated: count(timed, (t) => Math.abs(t.actual - t.planned) <= t.planned * 0.2),
    personalBests,
    phoenix,
    monthsInBudget,
    savingsReached: count(a.savings ?? [], (x) => x.saved >= x.target),
    specialDates: a.specialDates ?? 0,
    mealWeeks: count([...dinners.values()], (n) => n >= 7),
  };
}

/* ---------------- weekly challenges ---------------- */

export const CHALLENGE_XP = 40;
type Week = { from: string; to: string; a: AchievementData };
const inWeek = (w: Week, date: string) => date >= w.from && date <= w.to;
const POOL: { id: string; title: string; goal: number; value: (w: Week) => number }[] = [
  {
    id: "focus3",
    title: "Finish 3 focus sessions",
    goal: 3,
    value: (w) =>
      count(w.a.focus, (f) => f.duration_seconds >= 60 && inWeek(w, local(f.started_at))),
  },
  {
    id: "tasks15",
    title: "Finish 15 tasks",
    goal: 15,
    value: (w) => count(w.a.tasks, (t) => t.status === "done" && inWeek(w, t.date)),
  },
  {
    id: "mood5",
    title: "Check in with your mood on 5 days",
    goal: 5,
    value: (w) => new Set(w.a.moods.filter((m) => inWeek(w, m.date)).map((m) => m.date)).size,
  },
  {
    id: "water4",
    title: "Reach your water goal on 4 days",
    goal: 4,
    value: (w) => {
      const by = new Map<string, number>();
      for (const h of w.a.habits)
        if (h.type === "water" && inWeek(w, h.date))
          by.set(h.date, (by.get(h.date) ?? 0) + Number(h.value));
      return count([...by.values()], (ml) => ml >= w.a.waterTarget);
    },
  },
  {
    id: "move3",
    title: "Get 3 workouts in",
    goal: 3,
    value: (w) =>
      w.a.habits
        .filter((h) => h.type === "exercise" && inWeek(w, h.date))
        .reduce((s, h) => s + Number(h.value), 0),
  },
  {
    id: "routine3",
    title: "Finish a routine 3 times",
    goal: 3,
    value: (w) => {
      const n = new Map(
        w.a.checklists.map((c) => [c.id, Array.isArray(c.items) ? c.items.length : 0]),
      );
      return count(
        w.a.runs,
        (r) =>
          inWeek(w, r.date) &&
          (n.get(r.checklist_id) ?? 0) > 0 &&
          Array.isArray(r.done) &&
          r.done.length >= n.get(r.checklist_id)!,
      );
    },
  },
  {
    id: "journal3",
    title: "Write in your journal on 3 days",
    goal: 3,
    value: (w) =>
      count(w.a.journal ?? [], (j) => inWeek(w, j.date) && !!(j.body.trim() || j.gratitude.trim())),
  },
  {
    id: "putoff2",
    title: "Finish 2 tasks you'd put off",
    goal: 2,
    value: (w) =>
      count(w.a.tasks, (t) => t.status === "done" && t.postpone_count >= 1 && inWeek(w, t.date)),
  },
  {
    id: "early3",
    title: "Plan the next day before 8 PM, 3 times",
    goal: 3,
    value: (w) =>
      new Set(
        w.a.tasks
          .filter(
            (t) =>
              inWeek(w, t.date) &&
              local(t.created_at) === addDays(t.date, -1) &&
              new Date(t.created_at).getHours() < 20,
          )
          .map((t) => t.date),
      ).size,
  },
];

/** A stable shuffle per week, so everyone's challenges change on Monday and stay put all week. */
const rank = (week: string, id: string) => {
  let h = 2166136261;
  for (const ch of week + id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
};

/** This week's three challenges, with how far along each one is. */
export function weeklyChallenges(a: AchievementData, today = isoDate()) {
  const from = weekStart(today);
  const w = { from, to: addDays(from, 6), a };
  return [...POOL]
    .sort((x, y) => rank(from, x.id) - rank(from, y.id))
    .slice(0, 3)
    .map((c) => {
      const value = Math.min(c.goal, c.value(w));
      return {
        key: `wk-${from.replaceAll("-", "")}-${c.id}`,
        title: c.title,
        goal: c.goal,
        value,
        done: value >= c.goal,
        xp: CHALLENGE_XP,
      };
    });
}

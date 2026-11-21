// Run with: bun scripts/check-planner.ts
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import type { Block, Goal, Habit, Mood, Prefs, Task } from "@/lib/api";
import { computeBalance, balanceInsights } from "@/lib/balance";
import { analyzeMood } from "@/lib/mood";
import {
  dailyGreetings,
  guestReminders,
  isGuestReminderDay,
  localStamp,
  planReminders,
  yearReminders,
} from "@/lib/notifications";
import {
  normalizeBlocks,
  normalizeDeadlines,
  normalizeFood,
  normalizeReceipt,
  normalizeTopics,
  normalizeWorkout,
  normalizeYearItems,
} from "@/lib/ocr-parse";
import {
  comingUp,
  itemsFromEvents,
  kindOf,
  readYearCalendars,
  whenLabel,
  yearEvents,
  type YearCalendar,
} from "@/lib/year-calendar";
import { effectiveGoals, stepValue } from "@/lib/planner-rules";
import { readWellness, stepFor, targetProgress } from "@/lib/wellness";
import {
  blocksForDate,
  buildTimeline,
  currentAndNext,
  dayLoad,
  freeGaps,
  generateSuggestions,
  nextFreeSlot,
  planStudySessions,
} from "@/lib/scheduler";
import { acceptAiSuggestions } from "@/lib/ai-validate";
import { attendance, gradeScenario, neededOnRemaining, workloadWeeks } from "@/lib/academics";
import {
  activitySeries,
  bestWindow,
  heatmapCells,
  plannedVsActual,
  workRhythm,
} from "@/lib/analytics";
import { buildBriefing } from "@/lib/briefing";
import { readUi, resolveTheme, shows } from "@/lib/modes";
import { callName, cheer, countPhrase, daySummary, greetingLine, streakDays } from "@/lib/personal";
import { b64url, encryptPayload, generateVapidKeys, vapidHeader } from "@/lib/webpush.server";
import { addDays, parseClock, readWhen, toMinutes, weekdayOf } from "@/lib/time";
import { deadlineUrgency } from "@/lib/academics";
import { typeLabel } from "@/lib/planner-rules";
import { nextRing, oneOffDate, readAlarms, repeatLabel, ringTimes, type Alarm } from "@/lib/alarms";
import { fmtStopwatch, totalMs } from "@/lib/stopwatch";
import {
  HOLIDAY_COUNTRIES,
  detectCountry,
  holidayCalendarUrl,
  holidaysOn,
  toHolidays,
} from "@/lib/holidays";
import {
  alertKey,
  asBlocks,
  eventsOn,
  expandEvents,
  icalUrl,
  isCalendarBlock,
} from "@/lib/calendar";

const MON = "2026-10-19";
const block = (weekday: number, start: string, end: string, title = "Class"): Block => ({
  id: `${weekday}-${start}`,
  user_id: "u",
  weekday,
  title,
  start_time: `${start}:00`,
  end_time: `${end}:00`,
  location: null,
  type: "class",
  locked: true,
  created_at: "",
  updated_at: "",
});
const task = (
  date: string,
  start: string | null,
  end: string | null,
  extra: Partial<Task> = {},
): Task => ({
  id: `${date}-${start}-${Math.random()}`,
  user_id: "u",
  title: "Task",
  description: null,
  date,
  start_time: start,
  end_time: end,
  category: "study",
  category_key: "study",
  status: "planned",
  source: "manual",
  priority: 2,
  created_at: "",
  updated_at: "",
  started_at: null,
  resumed_at: null,
  elapsed_seconds: 0,
  completed_at: null,
  deadline_id: null,
  remind_before: null,
  postpone_count: 0,
  ...extra,
});

/* free time only counts that day's classes */
assert.equal(weekdayOf(MON), 1);
const blocks = [block(1, "09:00", "12:00"), block(2, "13:00", "17:00")];
const monGaps = freeGaps(blocksForDate(blocks, MON), [], "08:00", "22:00");
assert.deepEqual(
  monGaps.map((g) => [g.start, g.end]),
  [
    [480, 540],
    [720, 1320],
  ],
);
assert.equal(
  freeGaps(blocksForDate(blocks, MON), [], "08:00", "22:00", 25, { after: 15 * 60 })[0]!.start,
  900,
);
const slot = nextFreeSlot(blocksForDate(blocks, MON), [], "08:00", "22:00", 60, 8 * 60);
assert.deepEqual(slot, { start: "12:05", end: "13:05" });

/* a suggestion splits the free time around it instead of hiding the whole gap */
const withSuggestion = buildTimeline(
  blocksForDate(blocks, MON),
  [],
  [
    {
      id: "s",
      user_id: "u",
      date: MON,
      title: "Walk",
      description: null,
      category: "rest",
      category_key: "rest",
      start_time: "20:00:00",
      end_time: "20:45:00",
      reason: "",
      status: "pending",
      rule_key: "x",
      created_at: "",
    },
  ],
  "08:00",
  "22:00",
);
assert.deepEqual(
  withSuggestion.filter((e) => e.kind === "free").map((e) => [e.start, e.end]),
  [
    [480, 540],
    [720, 1200],
    [1245, 1320],
  ],
);

/* a finished task is never "right now" */
const doneNow = currentAndNext(
  buildTimeline(
    [],
    [task(MON, "14:00", "15:00", { status: "done" }), task(MON, "16:00", "17:00")],
    [],
    "08:00",
    "22:00",
  ),
  14 * 60 + 30,
);
assert.equal(doneNow.current, null);
assert.equal(doneNow.next?.start, 16 * 60);

/* suggestions never land on a fixed block, and Tuesday's classes don't block Monday */
const drafts = generateSuggestions({
  date: MON,
  now: null,
  blocks,
  tasks: [],
  weekTasks: [],
  goals: [],
  deadlines: [
    {
      id: "d1",
      user_id: "u",
      title: "Databases",
      date: addDays(MON, 4),
      type: "exam",
      priority: 1,
      created_at: "",
    },
  ],
  moods: [],
  wake: "08:00",
  sleep: "22:00",
  priorities: ["coding"],
  prefs: { study: true, fitness: true, rest: true, social: true, maxPerDay: 5 },
  exerciseSessionsThisWeek: 0,
  sleepHoursLastNight: null,
});
assert.ok(drafts.length >= 2, "expected several suggestions on a mostly free Monday");
for (const d of drafts) {
  const s = toMinutes(d.start_time),
    e = toMinutes(d.end_time);
  assert.ok(!(s < 12 * 60 && e > 9 * 60), `${d.title} overlaps the 9-12 class`);
}
assert.ok(drafts.some((d) => d.rule_key === "revision-d1"));

/* study plans fit around classes, respect the daily cap and stop before the exam */
const plan = planStudySessions({
  items: [
    { title: "Normalization", minutes: 180 },
    { title: "SQL", minutes: 120 },
  ],
  from: MON,
  until: addDays(MON, 5),
  blocks,
  tasksByDate: {},
  wake: "08:00",
  sleep: "22:00",
  dailyCap: 120,
  sessionMax: 60,
});
assert.equal(plan.unplacedMinutes, 0);
assert.equal(
  plan.sessions.reduce((s, x) => s + toMinutes(x.end_time) - toMinutes(x.start_time), 0),
  300,
);
for (const date of new Set(plan.sessions.map((s) => s.date))) {
  const day = plan.sessions.filter((s) => s.date === date);
  assert.ok(
    day.reduce((s, x) => s + toMinutes(x.end_time) - toMinutes(x.start_time), 0) <= 120,
    `${date} is over the cap`,
  );
  for (const s of day) {
    assert.ok(s.date < addDays(MON, 5));
    for (const b of blocksForDate(blocks, date))
      assert.ok(
        toMinutes(s.end_time) <= toMinutes(b.start_time) ||
          toMinutes(s.start_time) >= toMinutes(b.end_time),
        "session on a class",
      );
  }
}
const squeezed = planStudySessions({
  items: [{ title: "R", minutes: 600 }],
  from: MON,
  until: addDays(MON, 6),
  blocks,
  tasksByDate: {},
  wake: "07:00",
  sleep: "23:00",
  dailyCap: 120,
  sessionMax: 60,
});
assert.equal(
  squeezed.unplacedMinutes,
  0,
  "the daily cap on the last days must not strand time earlier days could take",
);
assert.ok(
  squeezed.sessions.every(
    (s) => toMinutes(s.start_time) % 5 === 0 && toMinutes(s.start_time) >= 7 * 60 + 30,
  ),
);
const small = planStudySessions({
  items: [{ title: "One hour", minutes: 60 }],
  from: MON,
  until: addDays(MON, 10),
  blocks,
  tasksByDate: {},
  wake: "08:00",
  sleep: "22:00",
});
assert.equal(small.unplacedMinutes, 0, "a small need over a long range must still be placed");
const full = planStudySessions({
  items: [{ title: "Huge", minutes: 600 }],
  from: MON,
  until: addDays(MON, 1),
  blocks: [block(1, "00:00", "23:59")],
  tasksByDate: {},
  wake: "08:00",
  sleep: "22:00",
});
assert.equal(full.sessions.length, 0);
assert.equal(full.unplacedMinutes, 600);

/* balance: pace, planned time and statuses */
const goal = (key: string, target: number, unit = "hours"): Goal => ({
  id: key,
  user_id: "u",
  category: "study",
  category_key: key,
  target_value: target,
  target_unit: unit,
  week_start: MON,
  archived: false,
  created_at: "",
});
const rows = computeBalance(
  [goal("study", 10), goal("fitness", 3, "sessions"), goal("reading", 4)],
  [task(MON, "09:00", "12:00", { status: "done" }), task(addDays(MON, 3), "09:00", "16:00")],
  [{ id: "h", user_id: "u", date: MON, type: "exercise", value: 1, created_at: "" } as Habit],
  { week: MON, today: addDays(MON, 3) },
);
const study = rows.find((r) => r.categoryKey === "study")!;
assert.equal(study.actual, 3);
assert.equal(study.planned, 7);
assert.equal(study.status, "planned");
assert.equal(rows.find((r) => r.categoryKey === "fitness")!.actual, 1);
assert.equal(rows.find((r) => r.categoryKey === "reading")!.status, "behind");
assert.equal(
  computeBalance([goal("study", 10)], [], [], { week: MON, today: MON })[0]!.status,
  "on-track",
  "Monday morning is never behind",
);
assert.ok(balanceInsights(rows, { name: (k) => k }).length > 0);

/* mood: low streaks lighten the day, no data stays neutral */
const mood = (date: string, score: number): Mood => ({
  id: date,
  user_id: "u",
  date,
  score,
  note: null,
  created_at: "",
});
assert.equal(analyzeMood({ moods: [], today: MON }).state, "none");
const low = analyzeMood({
  moods: [mood(addDays(MON, -2), 2), mood(addDays(MON, -1), 1), mood(MON, 2)],
  today: MON,
});
assert.equal(low.state, "low");
assert.ok(low.lighten && low.actions.length > 0);
assert.equal(
  analyzeMood({ moods: [4, 5, 4, 5].map((s, i) => mood(addDays(MON, i - 3), s)), today: MON })
    .state,
  "good",
);

/* OCR clean-up */
assert.deepEqual(parseClock("2:30 p.m."), { time: "14:30", meridiem: true });
assert.equal(parseClock("09.15")!.time, "09:15");
assert.equal(parseClock("25:00"), null);
const parsed = normalizeBlocks({
  blocks: [
    { weekday: "Mon", title: "Networks", start_time: "9:00", end_time: "10:30", location: "R1" },
    { weekday: 1, title: "Networks", start_time: "09:00", end_time: "10:30" },
    { day: "Tuesday", subject: "Lab", start: "1:00", end: "3:00", type: "class" },
    { weekday: 9, title: "Nope", start_time: "10:00", end_time: "11:00" },
  ],
});
assert.equal(parsed.length, 2);
assert.deepEqual(
  [parsed[1]!.weekday, parsed[1]!.start_time, parsed[1]!.end_time],
  [2, "13:00", "15:00"],
);
const topics = normalizeTopics({
  subject: "DB",
  topics: [
    { title: "ER model", hours: 2.3 },
    { title: "er model" },
    "SQL",
    { title: "", hours: 1 },
  ],
});
assert.deepEqual(topics, {
  subject: "DB",
  topics: [
    { title: "ER model", hours: 2.5 },
    { title: "SQL", hours: 1.5 },
  ],
});

/* AI output is only accepted inside proven free time */
const gaps = [{ start: 12 * 60, end: 14 * 60 }];
const accepted = acceptAiSuggestions(
  {
    suggestions: [
      { start: "12:10", minutes: 50, category_key: "study", title: "Revise SQL" },
      { start: "12:30", minutes: 30, category_key: "study", title: "Overlaps the first" },
      { start: "13:30", minutes: 60, category_key: "study", title: "Runs past the gap" },
      { start: "13:05", minutes: 40, category_key: "nope", title: "Unknown category" },
      { start: "13:05", minutes: 40, category_key: "rest", title: "Short walk" },
    ],
  },
  MON,
  gaps,
  new Set(["study", "rest"]),
  4,
);
assert.deepEqual(
  accepted.map((a) => a.title),
  ["Revise SQL", "Short walk"],
);

/* reminders: per-task lead, "off", quiet hours, real timestamps */
const prefs = {
  quiet_hours_start: "22:30:00",
  quiet_hours_end: "07:00:00",
  reminder_settings: { lead_minutes: 10 },
} as unknown as Prefs;
const reminders = planReminders({
  date: MON,
  blocks: [block(1, "06:30", "08:00", "Early")],
  prefs,
  sleepTime: "23:00",
  deadlines: [],
  tasks: [
    task(MON, "15:00", "16:00", { title: "A", remind_before: 30 }),
    task(MON, "17:00", "18:00", { title: "B", remind_before: -1 }),
    task(MON, "18:00", "19:00", { title: "C" }),
  ],
});
const at = (title: string) => reminders.find((r) => r.title === title)?.scheduled_for;
assert.equal(new Date(at("A")!).getHours() * 60 + new Date(at("A")!).getMinutes(), 14 * 60 + 30);
assert.equal(at("B"), undefined);
assert.ok(at("C"));
assert.equal(at("Early"), undefined, "06:20 is inside quiet hours");

/* counters */
assert.equal(stepValue(250, 1, 250), 500);
assert.equal(stepValue(0, -1, 250), 0);
assert.equal(stepValue(7.5, 1, 0.5, 0, 8), 8);

/* personal touches */
assert.equal(callName({ name: "Aatif Ahmed Shaikh", preferred_name: null }), "Aatif");
assert.equal(callName({ name: "Aatif Shaikh", preferred_name: "  Ace " }), "Ace");
assert.equal(callName(null), "");
assert.equal(greetingLine(8 * 60, "Aatif"), "Good morning, Aatif");
assert.equal(greetingLine(14 * 60, "Aatif"), "Good afternoon, Aatif");
assert.equal(greetingLine(19 * 60, ""), "Good evening");
assert.equal(greetingLine(60, "Aatif"), "Still up, Aatif?");
const dayEntries = buildTimeline(
  blocksForDate(blocks, MON),
  [
    task(MON, "14:00", "15:00", { title: "Read", status: "done" }),
    task(MON, "16:00", "17:00", { title: "Gym", category: "fitness", category_key: "fitness" }),
  ],
  [],
  "08:00",
  "22:00",
);
assert.equal(
  daySummary({ entries: dayEntries, now: 8 * 60, date: MON, deadlines: [] }),
  "1 class and 1 task left today. Next up: Class at 09:00. You've already finished 1 thing.",
);
assert.equal(
  daySummary({
    entries: dayEntries,
    now: 18 * 60,
    date: MON,
    deadlines: [
      {
        id: "e",
        user_id: "u",
        title: "Databases final",
        date: addDays(MON, 2),
        type: "exam",
        priority: 1,
        created_at: "",
      },
    ],
  }),
  "That's everything scheduled for today. Databases final is in 2 days.",
);
assert.equal(
  daySummary({ entries: [], now: 600, date: addDays(MON, 5), deadlines: [] }),
  "No classes today. Enjoy your Saturday.",
);
assert.equal(cheer(1, 3, "Aatif"), "First one done, Aatif. 2 to go.");
assert.equal(cheer(3, 3, "Aatif"), "That's everything for today, Aatif. Well done.");
const morning = planReminders({
  date: MON,
  blocks: blocksForDate(blocks, MON),
  tasks: [],
  deadlines: [],
  prefs,
  sleepTime: "23:00",
  wakeTime: "07:30",
  name: "Aatif",
}).find((r) => r.type === "morning");
assert.equal(morning?.title, "Good morning, Aatif");
assert.equal(
  morning?.message,
  "Hope we have a great day ahead. 1 class today, first up Class at 09:00.",
);
// the hello and the wind-down nudge come even with every toggle off and quiet hours over them
const always = planReminders({
  date: MON,
  blocks: [],
  tasks: [],
  deadlines: [],
  prefs: {
    ...prefs,
    reminder_settings: { morning: false, wind_down: false, classes: false, tasks: false },
    quiet_hours_start: "21:00:00",
    quiet_hours_end: "08:00:00",
  },
  sleepTime: "23:00",
  wakeTime: "06:30",
  name: "Aatif",
});
assert.deepEqual(
  always.map((r) => [r.type, r.title, new Date(r.scheduled_for).getHours()]),
  [
    ["morning", "Good morning, Aatif", 6],
    ["fun_fact", "Fun fact for today", 6],
    ["wind_down", "Time to wind down, Aatif", 22],
  ],
);
assert.equal(
  (Date.parse(always[1]!.scheduled_for) - Date.parse(always[0]!.scheduled_for)) / 60_000,
  10,
  "the fun fact comes ten minutes after good morning",
);
assert.equal(always[0]!.message, "Hope we have a great day ahead.");
assert.equal(
  new Date(
    dailyGreetings({ date: MON, wakeTime: "07:00", sleepTime: "00:30" })[2]!.scheduled_for,
  ).getHours(),
  23,
  "a past-midnight bedtime winds down the evening before",
);

/* morning briefing: missions, drop list, attention, a plan that avoids fixed blocks */
const exam = {
  id: "x1",
  user_id: "u",
  title: "Databases final",
  date: addDays(MON, 2),
  type: "exam" as const,
  priority: 1,
  created_at: "",
  due_time: null,
  warn_days: 7,
};
const briefing = buildBriefing({
  date: MON,
  now: 8 * 60,
  tasks: [
    task(MON, null, null, { title: "Write report", priority: 1 }),
    task(MON, "18:00", "19:00", { title: "Gym", priority: 2 }),
    task(MON, null, null, { title: "Tidy desk", priority: 3 }),
  ],
  overdue: [
    task(addDays(MON, -1), "10:00", "11:00", { title: "Email tutor", priority: 2 }),
    task(addDays(MON, -3), null, null, { title: "Old thing", postpone_count: 4 }),
  ],
  dayBlocks: blocksForDate(blocks, MON),
  deadlines: [exam],
  balance: [],
  wake: "08:00",
  sleep: "22:00",
  name: (k) => k,
});
assert.deepEqual(
  briefing.missions.map((m) => m.title),
  ["Write report", "Email tutor", "Gym"],
);
assert.equal(briefing.missions[1]!.why, "Carried over from yesterday");
assert.deepEqual(
  briefing.drop.map((d) => d.task.title),
  ["Old thing"],
);
assert.deepEqual(
  briefing.carryOver.map((t) => t.title),
  ["Email tutor", "Old thing"],
);
assert.ok(briefing.attention.includes("Databases final in 2 days."));
const fixedSpans = briefing.plan.filter((p) => p.kind === "fixed");
for (const p of briefing.plan.filter((p) => p.kind === "proposed")) {
  assert.ok(p.start >= 8 * 60 + 5, `${p.title} starts before now`);
  for (const f of fixedSpans)
    assert.ok(p.end <= f.start || p.start >= f.end, `${p.title} overlaps ${f.title}`);
}
assert.equal(briefing.plan.find((p) => p.title === "Gym")?.kind, "task");
assert.ok(briefing.plan.some((p) => p.title === "Write report" && p.kind === "proposed"));

// moved often but important or tied to a deadline: kept, not put up to drop; a long task
// keeps its own length
{
  const kept = buildBriefing({
    date: MON,
    now: 8 * 60,
    tasks: [
      task(MON, null, null, { title: "Thesis chapter", priority: 1, postpone_count: 5 }),
      task(MON, null, null, { title: "Exam prep", deadline_id: "x1", postpone_count: 3 }),
      task(MON, null, null, { title: "Sort photos", priority: 3, postpone_count: 3 }),
      task(MON, null, null, { title: "Deep work", priority: 2, estimate_minutes: 300 }),
    ],
    overdue: [],
    dayBlocks: [],
    deadlines: [exam],
    balance: [],
    wake: "07:00",
    sleep: "23:00",
    name: (k) => k,
  });
  assert.deepEqual(
    kept.drop.map((d) => d.task.title),
    ["Sort photos"],
  );
  assert.ok(kept.missions.some((m) => m.title === "Thesis chapter"));
  const deep = kept.plan.find((p) => p.title === "Deep work");
  assert.equal(deep && deep.end - deep.start, 300, "five hours stays five hours");
}

const repeats = buildBriefing({
  date: MON,
  now: 8 * 60,
  tasks: [
    task(MON, "13:00", "14:00", { title: "Revision: Databases", priority: 1 }),
    task(MON, "15:00", "16:00", { title: "Revision: Databases", priority: 1 }),
    task(MON, null, null, { title: "Call home", priority: 2 }),
  ],
  overdue: [],
  dayBlocks: [],
  deadlines: [],
  balance: [
    {
      categoryKey: "study",
      category: "study",
      unit: "hours",
      target: 10,
      actual: 0,
      planned: 0,
      pct: 0,
      plannedPct: 0,
      expected: 9,
      remaining: 10,
      status: "behind",
      perDay: 10,
      daysLeft: 1,
    },
  ],
  wake: "08:00",
  sleep: "22:00",
  name: (k) => k,
});
assert.deepEqual(
  repeats.missions.map((m) => m.title),
  ["Revision: Databases", "Call home", "study: about 3h today"],
);

/* analytics */
const history = [
  task(MON, "09:00", "10:00", { status: "done" }),
  task(addDays(MON, 1), "09:30", "10:30", { status: "done" }),
  task(addDays(MON, 2), "14:00", "16:00", { status: "planned" }),
];
const rhythm = workRhythm(history, []);
assert.equal(rhythm.byHour[9], 90);
assert.equal(
  bestWindow(Array.from({ length: 24 }, (_, h) => (h === 9 ? 100 : h === 10 ? 60 : 5)))?.start,
  "09:00",
);
assert.deepEqual(plannedVsActual(history, []), [{ key: "study", planned: 4, actual: 2 }]);
const cells = heatmapCells(activitySeries("tasks", history, [], []), MON, addDays(MON, 6));
assert.equal(cells.length, 7);
assert.deepEqual(
  cells.map((c) => c.value),
  [1, 1, 0, 0, 0, 0, 0],
);

/* academics */
assert.deepEqual(attendance(20, 30, 75), { pct: 66.7, needed: 10, canSkip: 0 });
assert.deepEqual(attendance(36, 40, 75), { pct: 90, needed: 0, canSkip: 8 });
const marks = [
  { name: "Midterm", weight: 30, score: 24, max: 30 },
  { name: "Final", weight: 50, score: null, max: 100 },
  { name: "Labs", weight: 20, score: 18, max: 20 },
];
assert.equal(gradeScenario(marks, 70).final, 77);
assert.equal(neededOnRemaining(marks, 80), 76);
assert.equal(workloadWeeks([exam], MON, 2)[0]!.load, 3);

/* theme rules: focus beats mode, mode beats time of day */
const ui = readUi({
  theme: "auto",
  darkFrom: "20:00",
  darkUntil: "07:00",
  modeThemes: { study: "calm" },
});
assert.equal(resolveTheme(ui, { minute: 21 * 60, focusRunning: false }), "dark");
assert.equal(resolveTheme(ui, { minute: 12 * 60, focusRunning: false }), "light");
assert.equal(
  resolveTheme({ ...ui, mode: "study" }, { minute: 21 * 60, focusRunning: false }),
  "calm",
);
assert.equal(
  resolveTheme(
    { ...ui, mode: "study", focusTheme: "contrast" },
    { minute: 9 * 60, focusRunning: true },
  ),
  "contrast",
);
assert.equal(readUi({ mode: "nonsense" }).mode, "general");
assert.ok(shows("general", "exam") && shows("study", "exam") && !shows("builder", "exam"));
assert.ok(shows("training", "log") && !shows("study", "log"));

/* Google Calendar through its iCal link: repeats, moved and cancelled instances, zones, all-day */
const ICS = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
  "X-WR-CALNAME:Aatif Ahmed Shaikh",
  "X-WR-TIMEZONE:Asia/Kolkata",
  "BEGIN:VTIMEZONE",
  "TZID:Asia/Kolkata",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Asia/Kolkata:20261005T090000",
  "DTEND;TZID=Asia/Kolkata:20261005T100000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
  "EXDATE;TZID=Asia/Kolkata:20261021T090000",
  "UID:standup@google.com",
  "SUMMARY:Team standup",
  "LOCATION:Room 3\\, Block B",
  "BEGIN:VALARM",
  "ACTION:DISPLAY",
  "SUMMARY:This is an event reminder",
  "TRIGGER:-P0DT0H10M0S",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Asia/Kolkata:20261019T110000",
  "DTEND;TZID=Asia/Kolkata:20261019T120000",
  "RECURRENCE-ID;TZID=Asia/Kolkata:20261019T090000",
  "UID:standup@google.com",
  "SUMMARY:Team standup (moved)",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261020",
  "DTEND;VALUE=DATE:20261022",
  "UID:trip",
  "SUMMARY:Field trip",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20261020T120000Z",
  "DTEND:20261020T130000Z",
  "UID:call",
  "SUMMARY:Call with ",
  " mentor",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20261020T150000Z",
  "DTEND:20261020T160000Z",
  "STATUS:CANCELLED",
  "UID:gone",
  "SUMMARY:Cancelled thing",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=America/New_York:20260310T180000",
  "DURATION:PT1H30M",
  "RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=12",
  "UID:club",
  "SUMMARY:Book club",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
const cal = expandEvents(ICS, Date.UTC(2026, 9, 12), Date.UTC(2026, 9, 25));
const startsOf = (title: string) => cal.events.filter((e) => e.title === title).map((e) => e.start);
assert.equal(cal.name, "Aatif Ahmed Shaikh");
assert.deepEqual(startsOf("Team standup"), [
  "2026-10-12T03:30:00.000Z",
  "2026-10-14T03:30:00.000Z",
]);
assert.deepEqual(startsOf("Team standup (moved)"), ["2026-10-19T05:30:00.000Z"]);
assert.equal(cal.events.find((e) => e.title === "Team standup")?.location, "Room 3, Block B");
assert.deepEqual(startsOf("Call with mentor"), ["2026-10-20T12:00:00.000Z"]);
assert.ok(!cal.events.some((e) => /reminder|Cancelled/.test(e.title)));
const trip = cal.events.find((e) => e.title === "Field trip")!;
assert.deepEqual([trip.allDay, trip.start, trip.end], [true, "2026-10-20", "2026-10-22"]);
assert.deepEqual(startsOf("Book club"), ["2026-10-13T22:00:00.000Z"]); // New York summer time
assert.equal(cal.events.find((e) => e.title === "Book club")?.end, "2026-10-13T23:30:00.000Z");
const nov = expandEvents(ICS, Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 1)).events;
assert.equal(nov.find((e) => e.title === "Book club")?.start, "2026-11-10T23:00:00.000Z"); // winter time
assert.ok(
  !expandEvents(ICS, Date.UTC(2027, 2, 1), Date.UTC(2027, 3, 1)).events.some(
    (e) => e.title === "Book club",
  ),
  "COUNT=12 ends in February",
);
assert.equal(
  icalUrl(" webcal://calendar.google.com/calendar/ical/a%40gmail.com/private-x/basic.ics "),
  "https://calendar.google.com/calendar/ical/a%40gmail.com/private-x/basic.ics",
);
const OUTLOOK_ICS = "https://outlook.office365.com/owa/calendar/2b1f@uni.edu/9c4e/calendar.ics";
assert.equal(icalUrl(OUTLOOK_ICS), OUTLOOK_ICS);
assert.equal(icalUrl(OUTLOOK_ICS, "outlook"), OUTLOOK_ICS);
assert.equal(icalUrl(OUTLOOK_ICS, "google"), null, "an Outlook link in the Google box");
assert.equal(
  icalUrl("webcal://outlook.live.com/owa/calendar/00000000/abcd/cid-12/calendar.ics", "outlook"),
  "https://outlook.live.com/owa/calendar/00000000/abcd/cid-12/calendar.ics",
);
assert.equal(
  icalUrl("https://calendar.google.com/calendar/ical/a/basic.ics", "outlook"),
  null,
  "a Google link in the Outlook box",
);
for (const bad of [
  "https://evil.com/calendar/ical/x",
  "https://calendar.google.com.evil.com/calendar/ical/x",
  "http://calendar.google.com/calendar/ical/x",
  "https://calendar.google.com/calendar/u/0/r",
  "https://outlook.office365.com.evil.com/owa/calendar/x/calendar.ics",
  "https://outlook.office365.com/mail/inbox",
  "http://outlook.live.com/owa/calendar/x/calendar.ics",
  "not a link",
])
  assert.equal(icalUrl(bad), null, bad);

// Outlook names its time zones the Windows way and defines them in the file
{
  const OUTLOOK = [
    "BEGIN:VCALENDAR",
    "X-WR-CALNAME:Calendar",
    "BEGIN:VTIMEZONE",
    "TZID:India Standard Time",
    "BEGIN:STANDARD",
    "DTSTART:16010101T000000",
    "TZOFFSETFROM:+0530",
    "TZOFFSETTO:+0530",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VTIMEZONE",
    "TZID:Pacific Standard Time",
    "BEGIN:STANDARD",
    "DTSTART:16010101T020000",
    "TZOFFSETFROM:-0700",
    "TZOFFSETTO:-0800",
    "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11",
    "END:STANDARD",
    "BEGIN:DAYLIGHT",
    "DTSTART:16010101T020000",
    "TZOFFSETFROM:-0800",
    "TZOFFSETTO:-0700",
    "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3",
    "END:DAYLIGHT",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "UID:standup",
    "SUMMARY:Standup",
    "DTSTART;TZID=India Standard Time:20261020T093000",
    "DTEND;TZID=India Standard Time:20261020T100000",
    "RRULE:FREQ=WEEKLY;BYDAY=TU",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:sync",
    "SUMMARY:Team sync",
    "DTSTART;TZID=Pacific Standard Time:20261027T090000",
    "DTEND;TZID=Pacific Standard Time:20261027T100000",
    "RRULE:FREQ=WEEKLY;COUNT=2",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const got = expandEvents(OUTLOOK, Date.UTC(2026, 9, 19), Date.UTC(2026, 10, 5)).events;
  const at = (title: string) => got.filter((e) => e.title === title).map((e) => e.start);
  assert.deepEqual(at("Standup"), [
    "2026-10-20T04:00:00.000Z",
    "2026-10-27T04:00:00.000Z",
    "2026-11-03T04:00:00.000Z",
  ]);
  // 9am Pacific: daylight time (UTC-7) until the first Sunday of November, then UTC-8
  assert.deepEqual(at("Team sync"), ["2026-10-27T16:00:00.000Z", "2026-11-03T17:00:00.000Z"]);
}
const localIso = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).toISOString();
const sample = [
  {
    id: "a",
    title: "Lecture",
    location: null,
    note: null,
    allDay: false,
    start: localIso(20, 9),
    end: localIso(20, 10, 30),
  },
  {
    id: "b",
    title: "Late",
    location: null,
    note: null,
    allDay: false,
    start: localIso(20, 23),
    end: localIso(21, 1),
  },
  {
    id: "c",
    title: "Trip",
    location: null,
    note: null,
    allDay: true,
    start: "2026-10-20",
    end: "2026-10-22",
  },
];
const row = (d: ReturnType<typeof eventsOn>[number]) => [d.title, d.start, d.end];
assert.deepEqual(eventsOn(sample, "2026-10-20").map(row), [
  ["Trip", null, null],
  ["Lecture", 540, 630],
  ["Late", 1380, 1439],
]);
assert.deepEqual(eventsOn(sample, "2026-10-21").map(row), [
  ["Trip", null, null],
  ["Late", 0, 60],
]);
assert.deepEqual(eventsOn(sample, "2026-10-22"), []);
const calBlock = asBlocks(eventsOn(sample, "2026-10-20"), "2026-10-20")[0]!;
assert.ok(isCalendarBlock(calBlock) && calBlock.start_time === "09:00" && calBlock.weekday === 2);
assert.equal(
  asBlocks(eventsOn(sample, "2026-10-20"), "2026-10-20").length,
  2,
  "all-day events are not blocks",
);

/* deadline colours: sooner is never calmer */
assert.equal(deadlineUrgency(1.9, 5), "urgent");
assert.equal(deadlineUrgency(2.5, 10), "urgent");
assert.equal(deadlineUrgency(6, 14), "soon");
assert.equal(deadlineUrgency(20, 7), "later");

/* streaks and counts on the home screen */
const doneOn = (...days: number[]) =>
  days.map((n) => ({ date: addDays("2026-10-18", -n), status: "done" }));
assert.equal(streakDays([...doneOn(0, 1, 2, 4)], "2026-10-18"), 3);
assert.equal(streakDays([...doneOn(1, 2)], "2026-10-18"), 2, "today hasn't broken it yet");
assert.equal(
  streakDays([...doneOn(2, 3), { date: "2026-10-17", status: "planned" }], "2026-10-18"),
  0,
);
assert.equal(countPhrase(2, 1, 1), "2 classes, 1 event and 1 task");
assert.equal(countPhrase(0, 3), "3 tasks");
assert.equal(countPhrase(2, 1, 0, false), "2 commitments and 1 task", "no classes, no 'classes'");
assert.equal(countPhrase(1, 0, 0, false), "1 commitment");

/* public holidays and festivals for the country you're in */
assert.equal(
  holidayCalendarUrl("in"),
  "https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics",
);
assert.ok(holidayCalendarUrl("za").includes("en.sa%23holiday"));
assert.ok(holidayCalendarUrl("pk").includes("en.pk%23holiday"));
for (const c of HOLIDAY_COUNTRIES) assert.ok(icalUrl(holidayCalendarUrl(c), "google"), c);
if (Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Kolkata")
  assert.equal(detectCountry(), "in");
const HOLIDAY_ICS = [
  "BEGIN:VCALENDAR",
  "X-WR-CALNAME:Holidays in India",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261108",
  "DTEND;VALUE=DATE:20261109",
  "UID:20261108_diwali@google.com",
  "DESCRIPTION:Public holiday",
  "SUMMARY:Diwali/Deepavali",
  "TRANSP:TRANSPARENT",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261106",
  "DTEND;VALUE=DATE:20261107",
  "UID:20261106_dhanteras@google.com",
  "DESCRIPTION:Observance\\nTo hide observances\\, go to Google Calendar Settings > Holidays in India",
  "SUMMARY:Dhanteras",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
const holidayEvents = expandEvents(
  HOLIDAY_ICS,
  Date.UTC(2026, 10, 1),
  Date.UTC(2026, 10, 30),
).events;
assert.equal(holidayEvents.find((e) => e.title === "Dhanteras")?.note, "Observance");
const allHolidays = toHolidays(holidayEvents, true);
assert.deepEqual(
  allHolidays.map((h) => [h.title, h.kind]),
  [
    ["Dhanteras", "festival"],
    ["Diwali/Deepavali", "public"],
  ],
);
assert.deepEqual(
  toHolidays(holidayEvents, false).map((h) => h.title),
  ["Diwali/Deepavali"],
);
assert.deepEqual(
  holidaysOn(allHolidays, "2026-11-08").map((h) => h.title),
  ["Diwali/Deepavali"],
);
assert.deepEqual(holidaysOn(allHolidays, "2026-11-09"), []);
const holidayBriefing = buildBriefing({
  date: "2026-11-06",
  now: 8 * 60,
  tasks: [],
  overdue: [],
  dayBlocks: [],
  deadlines: [],
  balance: [],
  holidays: allHolidays,
  wake: "08:00",
  sleep: "22:00",
  name: (k) => k,
});
assert.deepEqual(holidayBriefing.attention.slice(0, 2), [
  "It's Dhanteras today.",
  "Diwali/Deepavali is on Sunday, a public holiday.",
]);

/* alarms: repeats, one-off, snooze */
const alarm = (over: Partial<Alarm>): Alarm => ({
  id: "a",
  time: "07:00",
  label: "",
  days: [],
  enabled: true,
  date: null,
  snoozeUntil: null,
  ...over,
});
const sundayMorning = new Date(2026, 9, 18, 6, 30).getTime(); // a Sunday
const weekdays = alarm({ days: [1, 2, 3, 4, 5] });
assert.deepEqual(
  ringTimes(weekdays, sundayMorning, 7).map((t) => new Date(t).getDay()),
  [1, 2, 3, 4, 5],
);
assert.equal(new Date(ringTimes(weekdays, sundayMorning)[0]!).getHours(), 7);
assert.equal(oneOffDate("07:00", new Date(sundayMorning)), "2026-10-18");
assert.equal(oneOffDate("06:00", new Date(sundayMorning)), "2026-10-19");
const once = alarm({ date: "2026-10-18" });
assert.deepEqual(ringTimes(once, sundayMorning), [new Date(2026, 9, 18, 7, 0).getTime()]);
assert.deepEqual(
  ringTimes(once, new Date(2026, 9, 18, 7, 1).getTime()),
  [],
  "a passed one-off is done",
);
assert.deepEqual(ringTimes({ ...once, enabled: false }, sundayMorning), []);
const snoozed = alarm({ days: [0], snoozeUntil: new Date(2026, 9, 18, 6, 40).toISOString() });
assert.equal(ringTimes(snoozed, sundayMorning)[0], new Date(2026, 9, 18, 6, 40).getTime());
assert.equal(
  nextRing([weekdays, once], sundayMorning)?.alarm,
  once,
  "the one-off this morning comes before Monday",
);
assert.equal(repeatLabel([1, 2, 3, 4, 5]), "Weekdays");
assert.equal(repeatLabel([6, 0]), "Weekends");
assert.equal(repeatLabel([0, 1, 2, 3, 4, 5, 6]), "Every day");
assert.equal(repeatLabel([5, 1, 3]), "Mon, Wed, Fri");
assert.equal(repeatLabel([]), "Once");
assert.deepEqual(
  readAlarms([{ id: "x", time: "7am" }, null, { id: "y", time: "06:15" }]).map((a) => a.id),
  ["y"],
);

/* stopwatch */
assert.equal(fmtStopwatch(62_345), "01:02.34");
assert.equal(fmtStopwatch(3_723_450), "1:02:03.45");
assert.equal(totalMs({ startedAt: 1_000, elapsed: 500, laps: [] }, 3_000), 2_500);
assert.equal(totalMs({ startedAt: null, elapsed: 500, laps: [] }, 9_000), 500);

/* bells: notify the moment a class, task or Google event starts */
assert.equal(typeLabel("office_hours"), "Office hours");
assert.equal(typeLabel("exam"), "Exam");
const belled = planReminders({
  date: MON,
  blocks: blocksForDate(blocks, MON),
  tasks: [task(MON, "06:30", "07:30", { title: "Early run", remind_before: 0 })],
  deadlines: [],
  prefs: {
    ...prefs,
    reminder_settings: { classes: false, tasks: false },
    quiet_hours_start: "06:00:00",
    quiet_hours_end: "07:00:00",
  },
  sleepTime: "23:00",
  wakeTime: "07:30",
  alerts: [`block:${blocksForDate(blocks, MON)[0]!.id}`],
});
const starts = belled.filter((r) => r.type === "starts" || r.title === "Early run");
assert.deepEqual(
  starts.map((r) => [r.title, r.message, new Date(r.scheduled_for).getHours()]),
  [
    ["Early run", "Starting now", 6],
    ["Class", "Starting now", 9],
  ],
);
assert.equal(alertKey({ id: "gcal:standup@google.com:1792300000000" }), "gcal:standup@google.com");
assert.equal(alertKey({ id: "b1" }), "block:b1");

/* push messages decrypt on the receiving phone (RFC 8291) */
const phone = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
  "deriveBits",
]);
const phonePublic = new Uint8Array(await crypto.subtle.exportKey("raw", phone.publicKey));
const authSecret = crypto.getRandomValues(new Uint8Array(16));
const pushed = await encryptPayload(
  new TextEncoder().encode('{"title":"Class"}'),
  b64url(phonePublic),
  b64url(authSecret),
);
const derive = async (
  salt: Uint8Array,
  ikm: Uint8Array,
  info: string | Uint8Array,
  bytes: number,
) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: salt as BufferSource,
        info: (typeof info === "string" ? new TextEncoder().encode(info) : info) as BufferSource,
      },
      await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]),
      bytes * 8,
    ),
  );
const senderPublic = pushed.slice(21, 21 + pushed[20]!);
const shared = new Uint8Array(
  await crypto.subtle.deriveBits(
    {
      name: "ECDH",
      public: await crypto.subtle.importKey(
        "raw",
        senderPublic,
        { name: "ECDH", namedCurve: "P-256" },
        false,
        [],
      ),
    },
    phone.privateKey,
    256,
  ),
);
const info = new Uint8Array([
  ...new TextEncoder().encode("WebPush: info\0"),
  ...phonePublic,
  ...senderPublic,
]);
const ikm = await derive(authSecret, shared, info, 32);
const salt = pushed.slice(0, 16);
const plain = new Uint8Array(
  await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: await derive(salt, ikm, "Content-Encoding: nonce\0", 12) },
    await crypto.subtle.importKey(
      "raw",
      await derive(salt, ikm, "Content-Encoding: aes128gcm\0", 16),
      "AES-GCM",
      false,
      ["decrypt"],
    ),
    pushed.slice(21 + pushed[20]!),
  ),
);
assert.equal(new TextDecoder().decode(plain.slice(0, -1)), '{"title":"Class"}');
assert.equal(plain.at(-1), 2);
assert.match(
  await vapidHeader(
    "https://web.push.apple.com/x",
    await generateVapidKeys(),
    "https://dayflow.app",
  ),
  /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/,
);

// intentions keep the order they were added in, whatever gets edited
{
  const g = (key: string, week: string, created: string, archived = false) => ({
    category: key,
    category_key: key,
    week_start: week,
    created_at: created,
    archived,
  });
  const order = effectiveGoals(
    [
      g("fitness", "2026-10-12", "2026-10-12T09:00:03Z"),
      g("study", "2026-10-12", "2026-10-12T09:00:01Z"),
      // study edited this week: a newer row, same place
      g("study", "2026-10-19", "2026-10-19T08:00:00Z"),
      g("friends", "2026-10-12", "2026-10-12T09:00:02Z"),
      g("music", "2026-10-12", "2026-10-12T09:00:04Z", true),
    ],
    "2026-10-19",
  ).map((r) => r.category_key);
  assert.deepEqual(order, ["study", "friends", "fitness"]);
}

// wellness targets: defaults until you change them, then yours, plus any you add
{
  const defaults = readWellness(null);
  assert.deepEqual(
    defaults.map((t) => [t.key, t.target, t.per]),
    [
      ["water", 2000, "day"],
      ["exercise", 4, "week"],
      ["sleep", 8, "day"],
    ],
  );
  const mine = readWellness({
    water_target_ml: 3000,
    exercise_target_week: 0,
    targets: [
      { id: "abc", name: "Reading", unit: "pages", target: 20, per: "day" },
      { id: "def", name: "Meditate", unit: "", target: 60, per: "week" },
      { id: "bad", name: "Broken", unit: "x", target: -1, per: "day" },
    ],
  });
  assert.deepEqual(
    mine.map((t) => [t.key, t.target, t.unit, t.step]),
    [
      ["water", 3000, "ml", 250],
      ["exercise", 4, "sessions", 1],
      ["sleep", 8, "hours", 0.5],
      ["target:abc", 20, "pages", 1],
      ["target:def", 60, "times", 5],
    ],
  );
  assert.equal(stepFor(2000), 250);
  assert.equal(stepFor(150), 10);
  assert.equal(stepFor(1.5), 0.5);
  const logs = [
    { date: "2026-10-19", type: "target:def", value: 20 },
    { date: "2026-10-20", type: "target:def", value: 15 },
    { date: "2026-10-18", type: "target:def", value: 40 },
    { date: "2026-10-20", type: "target:abc", value: 12 },
  ];
  assert.equal(targetProgress(mine[4]!, logs, "2026-10-20", "2026-10-19"), 35);
  assert.equal(targetProgress(mine[3]!, logs, "2026-10-20", "2026-10-19"), 12);
  assert.equal(targetProgress(mine[3]!, logs, "2026-10-19", "2026-10-19"), 0);
}

// guests hear about saving their progress every fourth day, mid-morning
{
  assert.equal(isGuestReminderDay("2026-10-20", "2026-10-20"), false);
  assert.equal(isGuestReminderDay("2026-10-20", "2026-10-24"), true);
  assert.equal(isGuestReminderDay("2026-10-20", "2026-10-25"), false);
  const g = guestReminders({
    since: "2026-10-20",
    from: "2026-10-21",
    days: 30,
    wakeTime: "07:00",
  });
  assert.deepEqual(
    g.map((r) => r.scheduled_for),
    [
      "2026-10-24",
      "2026-10-28",
      "2026-11-01",
      "2026-11-05",
      "2026-11-09",
      "2026-11-13",
      "2026-11-17",
    ].map((d) => localStamp(d, 10 * 60)),
  );
  assert.equal(g[0]!.scheduled_for, localStamp("2026-10-24", 10 * 60));
  assert.equal(g[0]!.type, "guest");
  assert.match(g[0]!.message ?? "", /Settings/);
  // a late riser still gets it before 9pm
  assert.equal(
    guestReminders({ since: "2026-10-20", from: "2026-10-24", days: 1, wakeTime: "19:30" })[0]!
      .scheduled_for,
    localStamp("2026-10-24", 21 * 60),
  );
}

// a photo of due dates: real upcoming days, known kinds, no repeats, sorted
assert.deepEqual(
  normalizeDeadlines(
    {
      deadlines: [
        { title: "OS lab report", date: "2026-11-02", time: "11:59 pm", type: "submission" },
        { title: "DBMS quiz 2", date: "2026-10-28", time: null, type: "Exam" },
        { title: "dbms quiz 2", date: "2026-10-28", type: "exam" },
        { title: "Old midterm", date: "2026-09-30", type: "exam" },
        { title: "Not a day", date: "2026-02-30", type: "exam" },
        { title: "Club fair", date: "2026-11-05", type: "party" },
        { title: "", date: "2026-11-06", type: "exam" },
        "junk",
      ],
    },
    "2026-10-21",
  ),
  [
    { title: "DBMS quiz 2", date: "2026-10-28", time: null, type: "exam" },
    { title: "OS lab report", date: "2026-11-02", time: "23:59", type: "submission" },
    { title: "Club fair", date: "2026-11-05", time: null, type: "deadline" },
  ],
);
assert.deepEqual(normalizeDeadlines("nothing", "2026-10-21"), []);

// whole-year office and academic calendars
{
  const ACADEMIC = [
    "BEGIN:VCALENDAR",
    "X-WR-CALNAME:Academic Calendar 2026-27",
    "BEGIN:VEVENT",
    "UID:t1",
    "SUMMARY:Autumn semester begins",
    "DTSTART;VALUE=DATE:20260803",
    "DTEND;VALUE=DATE:20260804",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:t2",
    "SUMMARY:Mid-semester exams",
    "DTSTART;VALUE=DATE:20261012",
    "DTEND;VALUE=DATE:20261017",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:t3",
    "SUMMARY:Diwali break",
    "DTSTART;VALUE=DATE:20261108",
    "DTEND;VALUE=DATE:20261111",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:t4",
    "SUMMARY:Last date to pay fees",
    "DTSTART;VALUE=DATE:20261120",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:t5",
    "SUMMARY:Faculty meeting",
    "DTSTART:20261014T100000Z",
    "DTEND:20261014T110000Z",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:t6",
    "SUMMARY:Tech fest",
    "DTSTART;VALUE=DATE:20261201",
    "DTEND;VALUE=DATE:20261202",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:t7",
    "SUMMARY:Winter vacation",
    "DTSTART;VALUE=DATE:20261220",
    "DTEND;VALUE=DATE:20270106",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const read = expandEvents(ACADEMIC, Date.UTC(2026, 0, 1), Date.UTC(2027, 11, 31));
  const parsed = itemsFromEvents(read.events);
  // the timed meeting is left out; a multi-day all-day event keeps its last day, not the day after
  assert.deepEqual(
    parsed.map((i) => [i.title, i.start, i.end, i.kind]),
    [
      ["Autumn semester begins", "2026-08-03", "2026-08-03", "term"],
      ["Mid-semester exams", "2026-10-12", "2026-10-16", "exam"],
      ["Diwali break", "2026-11-08", "2026-11-10", "holiday"],
      ["Last date to pay fees", "2026-11-20", "2026-11-20", "deadline"],
      ["Tech fest", "2026-12-01", "2026-12-01", "event"],
      ["Winter vacation", "2026-12-20", "2027-01-05", "holiday"],
    ],
  );
  for (const [t, k] of [
    ["Kick-off party", "event"],
    ["Viva voce", "exam"],
    ["Registration closes", "deadline"],
    ["Christmas", "holiday"],
    ["Mid-term exam", "exam"],
    ["Orientation week", "term"],
    ["Results declared", "event"],
  ] as const)
    assert.equal(kindOf(t), k, t);

  const cal: YearCalendar = {
    id: "c1",
    name: "Academic 2026-27",
    remind: true,
    items: parsed.map((i, n) => ({ ...i, id: `i${n}` })),
  };
  // a long break or term marks its two ends instead of sitting on every day
  const ev = yearEvents([cal]);
  const titles = ev.map((e) => e.title);
  assert.ok(titles.includes("Mid-semester exams"));
  assert.ok(titles.includes("Winter vacation begins") && titles.includes("Winter vacation ends"));
  assert.ok(!titles.includes("Winter vacation"));
  const exam = ev.find((e) => e.title === "Mid-semester exams")!;
  assert.deepEqual([exam.start, exam.end, exam.allDay], ["2026-10-12", "2026-10-17", true]);
  assert.deepEqual(
    eventsOn(ev, "2026-10-14").map((e) => e.title),
    ["Mid-semester exams"],
  );
  assert.deepEqual(eventsOn(ev, "2026-10-17"), []);
  assert.deepEqual(
    eventsOn(ev, "2027-01-05").map((e) => e.title),
    ["Winter vacation ends"],
  );
  assert.deepEqual(eventsOn(ev, "2026-12-28"), []);

  assert.deepEqual(
    comingUp([cal], "2026-10-14", 3).map((c) => c.item.title),
    ["Mid-semester exams", "Diwali break", "Last date to pay fees"],
  );
  assert.equal(whenLabel(cal.items[1]!, "2026-10-14"), "on now");
  assert.equal(whenLabel(cal.items[1]!, "2026-10-11"), "tomorrow");
  assert.equal(whenLabel(cal.items[1]!, "2026-10-05"), "in 7 days");
  assert.equal(whenLabel(cal.items[3]!, "2026-11-20"), "today");
  assert.equal(whenLabel(cal.items[1]!, "2026-10-18"), "2 days ago");

  // reminders: the evening before, and a week ahead for exams and deadlines
  const rem = yearReminders({ calendars: [cal], from: "2026-10-01", days: 60, prefs: null });
  const on = (title: string) => rem.filter((r) => r.title === title).map((r) => r.scheduled_for);
  assert.deepEqual(on("Tomorrow: Mid-semester exams"), [localStamp("2026-10-11", 19 * 60)]);
  assert.deepEqual(on("In a week: Mid-semester exams"), [localStamp("2026-10-05", 9 * 60)]);
  assert.deepEqual(on("In a week: Last date to pay fees"), [localStamp("2026-11-13", 9 * 60)]);
  assert.deepEqual(on("Tomorrow: Diwali break"), [localStamp("2026-11-07", 19 * 60)]);
  assert.deepEqual(on("In a week: Diwali break"), [], "holidays get no week-ahead");
  // the morning of an exam, deadline or term, but not of a holiday or event
  assert.deepEqual(on("Mid-semester exams starts today"), [localStamp("2026-10-12", 9 * 60)]);
  assert.deepEqual(on("Today: Last date to pay fees"), [localStamp("2026-11-20", 9 * 60)]);
  assert.deepEqual(on("Diwali break starts today"), [], "holidays get no morning-of");
  assert.deepEqual(on("Today: Tech fest"), [], "events get no morning-of");
  assert.deepEqual(on("Tomorrow: Winter vacation"), [], "past the 60-day window");
  assert.match(
    rem.find((r) => r.title === "Tomorrow: Diwali break")!.message ?? "",
    /starts tomorrow/,
  );
  assert.equal(
    rem.find((r) => r.title === "Tomorrow: Tech fest")?.message,
    "Tech fest is tomorrow.",
  );
  assert.equal(
    rem.every((r) => r.type === "calendar"),
    true,
  );
  assert.deepEqual(
    rem.map((r) => r.scheduled_for),
    [...rem.map((r) => r.scheduled_for)].sort(),
  );
  assert.deepEqual(
    yearReminders({
      calendars: [{ ...cal, remind: false }],
      from: "2026-10-01",
      days: 60,
      prefs: null,
    }),
    [],
  );
  // quiet hours from 6pm hold back the evening-before nudge but not the morning one
  const quiet = { ...prefs, quiet_hours_start: "18:00:00", quiet_hours_end: "07:00:00" } as Prefs;
  const q = yearReminders({ calendars: [cal], from: "2026-10-01", days: 60, prefs: quiet });
  assert.equal(
    q.some((r) => r.title.startsWith("Tomorrow:")),
    false,
  );
  assert.equal(
    q.some((r) => r.title.startsWith("In a week:")),
    true,
  );
  assert.equal(
    q.some((r) => r.title.endsWith("starts today") || r.title.startsWith("Today:")),
    true,
  );

  // an exam already on the Deadlines board is announced from there, not twice
  const board = new Set(["2026-10-12|mid-semester exams", "2026-11-20|last date to pay fees"]);
  const b = yearReminders({
    calendars: [cal],
    from: "2026-10-01",
    days: 60,
    prefs: null,
    onBoard: board,
  });
  const onB = (title: string) => b.filter((r) => r.title === title).length;
  assert.equal(onB("Tomorrow: Mid-semester exams"), 0);
  assert.equal(onB("Mid-semester exams starts today"), 0);
  assert.equal(onB("In a week: Mid-semester exams"), 1, "the week-ahead heads-up stays");
  assert.equal(onB("Tomorrow: Diwali break"), 1);
  // only exams are covered by the board; a deadline-kind date still gets its own
  assert.equal(onB("Tomorrow: Last date to pay fees"), 1);
  assert.equal(onB("Today: Last date to pay fees"), 1);

  // what a model returns is cleaned up: real days, ranges kept sane, kinds known, no repeats
  const norm = normalizeYearItems(
    {
      name: "  College Calendar 2026-27 ",
      items: [
        { title: "Mid-sem exams", start: "2026-10-12", end: "2026-10-16", kind: "Exam" },
        { title: "mid-sem exams", start: "2026-10-12", kind: "exam" },
        { title: "Republic Day", date: "2027-01-26", kind: "holiday" },
        { title: "Reversed range", start: "2026-11-10", end: "2026-11-02", kind: "event" },
        { title: "Fee last date", start: "2026-11-30", kind: "fees" },
        { title: "Way back", start: "2020-01-01", kind: "event" },
        { title: "Not a day", start: "2026-02-30", kind: "event" },
        { title: "", start: "2026-12-01" },
        "junk",
      ],
    },
    "2026-10-24",
  );
  assert.equal(norm.name, "College Calendar 2026-27");
  assert.deepEqual(
    norm.items.map((i) => [i.title, i.start, i.end, i.kind]),
    [
      ["Mid-sem exams", "2026-10-12", "2026-10-16", "exam"],
      ["Reversed range", "2026-11-10", "2026-11-10", "event"],
      ["Fee last date", "2026-11-30", "2026-11-30", "deadline"],
      ["Republic Day", "2027-01-26", "2027-01-26", "holiday"],
    ],
  );
  assert.deepEqual(normalizeYearItems("nothing", "2026-10-24"), { name: "", items: [] });

  // saved settings are read back defensively
  const saved = readYearCalendars([
    {
      id: "a",
      name: "  ",
      items: [
        { id: "1", title: "Exam", start: "2026-10-12", end: "2026-10-10", kind: "exam" },
        { id: "2", title: "Bad day", start: "2026-13-01", kind: "exam" },
        { id: "3", title: "No kind", start: "2026-10-13", kind: "party" },
        { title: "No id", start: "2026-10-14" },
      ],
    },
    { id: "b" },
    "junk",
  ]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.name, "My calendar");
  assert.equal(saved[0]!.remind, true);
  assert.deepEqual(
    saved[0]!.items.map((i) => [i.id, i.end, i.kind]),
    [
      ["1", "2026-10-12", "exam"],
      ["3", "2026-10-13", "event"],
    ],
  );
  assert.deepEqual(readYearCalendars(undefined), []);
}

// typed titles: the when comes out, the rest stays the title
assert.deepEqual(readWhen("Gym tomorrow at 6pm for 45 min", MON), {
  title: "Gym",
  date: "2026-10-20",
  start: "18:00",
  minutes: 45,
});
assert.deepEqual(readWhen("Call mom on Friday at 6", MON), {
  title: "Call mom",
  date: "2026-10-23",
  start: "18:00",
});
assert.deepEqual(readWhen("Revise 9:30am for 2h", MON), {
  title: "Revise",
  start: "09:30",
  minutes: 120,
});
assert.equal(readWhen("Monday standup", MON)?.date, MON, "a weekday name today means today");
assert.equal(readWhen("Read 3 chapters", MON), null, "a bare number is not a time");
assert.equal(readWhen("Monster hunt", MON), null);
assert.equal(readWhen("tomorrow at 6", MON), null, "nothing left to call it");

// quick add reads one line into a task
{
  const { parseQuickAdd } = await import("@/lib/quick-add");
  const FRI = "2026-10-30";
  // the older phrases never pick up tags, priority or unusual repeats by accident
  const q = (t: string) => {
    const {
      everyWeeks,
      nth,
      tags,
      priority,
      category,
      estimate: _e,
      ...rest
    } = parseQuickAdd(t, FRI);
    assert.deepEqual(
      { everyWeeks, nth, tags, priority, category },
      { everyWeeks: 1, nth: null, tags: [], priority: null, category: null },
      t,
    );
    return rest;
  };
  assert.deepEqual(q("Gym 6pm"), {
    title: "Gym",
    date: FRI,
    start: "18:00",
    end: "19:00",
    repeat: [],
  });
  assert.deepEqual(q("call mum tomorrow at 7"), {
    title: "Call mum",
    date: "2026-10-31",
    start: "19:00",
    end: "20:00",
    repeat: [],
  });
  assert.deepEqual(q("Revise 4-6pm mon"), {
    title: "Revise",
    date: "2026-11-02",
    start: "16:00",
    end: "18:00",
    repeat: [],
  });
  assert.deepEqual(q("Read chapter 3-4"), {
    title: "Read chapter 3-4",
    date: FRI,
    start: null,
    end: null,
    repeat: [],
  });
  assert.deepEqual(q("Learn Docker someday"), {
    title: "Learn Docker",
    date: null,
    start: null,
    end: null,
    repeat: [],
  });
  assert.deepEqual(q("standup 9:30 for 15m"), {
    title: "Standup",
    date: FRI,
    start: "09:30",
    end: "09:45",
    repeat: [],
  });
  assert.deepEqual(q("Lab report friday"), {
    title: "Lab report",
    date: FRI,
    start: null,
    end: null,
    repeat: [],
  });
  assert.deepEqual(q("Monitor setup at 10am"), {
    title: "Monitor setup",
    date: FRI,
    start: "10:00",
    end: "11:00",
    repeat: [],
  });
  assert.deepEqual(q("Wedding prep 18:00"), {
    title: "Wedding prep",
    date: FRI,
    start: "18:00",
    end: "19:00",
    repeat: [],
  });
  assert.equal(q("late night 11pm for 2h").end, "23:59");
  assert.deepEqual(q("Gym 6pm every mon wed fri").repeat, [1, 3, 5]);
  assert.equal(q("Gym 6pm every mon wed fri").title, "Gym");
  assert.equal(q("Gym 6pm every mon wed fri").start, "18:00");
  assert.deepEqual(q("Read 20 min daily").repeat, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(q("Standup 9:30 every weekday").repeat, [1, 2, 3, 4, 5]);
  assert.deepEqual(q("Weekly review every week").repeat, [5]);
  assert.deepEqual(q("Long run every Sunday at 7am").repeat, [0]);
  assert.equal(q("Pay rent every month").title, "Pay rent every month");
  // repeating tasks: which days still need a copy
  const { seriesDates, repeatLabel } = await import("@/lib/repeat");
  const series = { weekdays: [1, 3], starts_on: FRI, materialized_until: null };
  assert.deepEqual(seriesDates(series, FRI, 13), [
    "2026-11-02",
    "2026-11-04",
    "2026-11-09",
    "2026-11-11",
  ]);
  assert.deepEqual(seriesDates({ ...series, materialized_until: "2026-11-04" }, FRI, 13), [
    "2026-11-09",
    "2026-11-11",
  ]);
  assert.deepEqual(
    seriesDates({ ...series, starts_on: "2026-10-01", materialized_until: "2026-10-10" }, FRI, 6),
    ["2026-11-02", "2026-11-04"],
  );
  assert.equal(repeatLabel([5, 1, 3]), "Every Mon, Wed, Fri");
  assert.equal(repeatLabel([1, 2, 3, 4, 5]), "Every weekday");
}

// the private calendar link: what Google or Outlook will read back
{
  const { buildFeed } = await import("@/lib/ics-feed");
  const { expandEvents } = await import("@/lib/calendar");
  const ics = buildFeed(
    {
      tasks: [
        {
          id: "a",
          title: "Gym, legs; then stretch",
          date: "2026-11-02",
          start: "18:00:00",
          end: "19:00:00",
          done: false,
          note: "Bring\nwater",
        },
        {
          id: "b",
          title: "Read paper",
          date: "2026-11-03",
          start: null,
          end: null,
          done: true,
          note: null,
        },
        {
          id: "c",
          title: "x".repeat(120),
          date: "2026-11-04",
          start: null,
          end: null,
          done: false,
          note: null,
        },
      ],
      deadlines: [
        { id: "d", title: "Databases final", date: "2026-11-05", time: null, type: "exam" },
      ],
    },
    new Date("2026-10-30T10:00:00Z"),
  );
  assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75));
  assert.ok(ics.includes("SUMMARY:Gym\\, legs\\; then stretch"));
  assert.ok(ics.includes("DTSTART:20261102T180000"));
  const { name, events } = expandEvents(
    ics,
    Date.parse("2026-11-01T00:00:00Z"),
    Date.parse("2026-11-08T00:00:00Z"),
  );
  assert.equal(name, "DayFlow");
  assert.deepEqual(
    events.map((e) => [e.title, e.allDay]).sort(),
    [
      ["Due: Databases final (Exam)", true],
      ["Gym, legs; then stretch", false],
      [`Any time: ${"x".repeat(120)}`, true],
      ["✓ Any time: Read paper", true],
    ].sort(),
  );

  // with the home zone known: exact moments, the fixed week day by day, yearly dates,
  // and any-time tasks sharing one line a day
  const { exact } = await import("@/lib/ics-feed");
  assert.equal(exact("2026-11-02", "18:00", "Asia/Kolkata"), "20261102T123000Z");
  assert.equal(exact("2026-07-01", "09:00", "Europe/London"), "20260701T080000Z", "summer time");
  assert.equal(exact("2026-12-01", "09:00", "Europe/London"), "20261201T090000Z", "winter time");
  assert.equal(
    exact("2026-03-29", "09:00", "Europe/London"),
    "20260329T080000Z",
    "the morning the clocks go forward",
  );
  const zoned = buildFeed(
    {
      zone: "Europe/London",
      tasks: [
        {
          id: "t",
          title: "Gym",
          date: "2026-11-02",
          start: "18:00",
          end: "19:00",
          done: false,
          note: null,
        },
        {
          id: "u",
          title: "Gym abroad",
          date: "2026-11-03",
          start: "18:00",
          end: "19:00",
          done: false,
          note: null,
          zone: "Asia/Tokyo",
        },
        ...["A", "B", "C", "D"].map((title, i) => ({
          id: `n${i}`,
          title,
          date: "2026-11-04",
          start: null,
          end: null,
          done: i === 0,
          note: null,
        })),
      ],
      deadlines: [],
      blocks: [
        {
          id: "lec",
          title: "Lecture",
          weekday: 1,
          start: "10:00",
          end: "11:00",
          location: "Room 4",
          rotation: null,
        },
      ],
      special: [
        { id: "bday", title: "Sara's birthday", month: 2, day: 29 },
        { id: "anniv", title: "Anniversary", month: 6, day: 1 },
      ],
    },
    new Date("2026-10-30T10:00:00Z"),
  );
  assert.ok(zoned.includes("DTSTART:20261102T180000Z"), "London in November is UTC");
  assert.ok(zoned.includes("DTSTART:20261103T090000Z"), "a time set in Tokyo keeps Tokyo's 18:00");
  assert.ok(zoned.includes("SUMMARY:Any time: B\\, C\\, D"), "open ones lead, one line a day");
  assert.equal((zoned.match(/UID:anytime-/g) ?? []).length, 1);
  assert.equal((zoned.match(/SUMMARY:Lecture/g) ?? []).length, 15, "every Monday, -14 to +90 days");
  assert.ok(zoned.includes("LOCATION:Room 4"));
  assert.ok(zoned.includes("UID:block-lec-2026-11-02@dayflow"));
  assert.ok(
    zoned.includes("DTSTART;VALUE=DATE:20260228") &&
      zoned.includes("RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1"),
    "29 February is the last day of February in other years",
  );
  assert.ok(zoned.includes("DTSTART;VALUE=DATE:20260601") && zoned.includes("RRULE:FREQ=YEARLY"));
  const back = expandEvents(
    zoned,
    Date.parse("2026-11-02T00:00:00Z"),
    Date.parse("2026-11-03T00:00:00Z"),
  );
  assert.deepEqual(
    back.events.filter((e) => e.title === "Lecture").map((e) => new Date(e.start).toISOString()),
    ["2026-11-02T10:00:00.000Z"],
    "calendar apps read it back at the right moment",
  );
}

// the type scale is a size to the class merger, so buttons keep their text colour
{
  const { cn } = await import("@/lib/utils");
  assert.equal(cn("bg-ink text-cream", "text-meta"), "bg-ink text-cream text-meta");
  assert.equal(cn("text-meta", "text-body"), "text-body");
}

// an overfull day: flexible work goes first, least important first, only as much as needed
{
  const blocks = [block(1, "09:00", "17:00")];
  const loose = [3, 1, 2, 3].map((priority, i) => task(MON, null, null, { id: `l${i}`, priority }));
  const fits = dayLoad(
    blocks,
    [task(MON, "18:00", "19:00"), ...loose.slice(0, 2)],
    "08:00",
    "22:00",
  );
  assert.equal(fits.free, 60 + 300, "free = 08-09 and 17-22");
  assert.ok(fits.over < 0, "two loose tasks and an hour fit");
  const full = dayLoad(blocks, [task(MON, "17:00", "21:00"), ...loose], "08:00", "22:00", 10 * 60);
  assert.equal(full.free, 300, "nothing before 10:00 counts once it's past");
  assert.equal(full.need, 240 + 4 * 30);
  assert.deepEqual(
    full.movable.map((t) => t.id),
    ["l0", "l3"],
    "lowest priority first, just enough",
  );
  const tied = dayLoad(
    blocks,
    [task(MON, "17:00", "22:00"), task(MON, null, null, { deadline_id: "d" })],
    "08:00",
    "22:00",
    17 * 60,
  );
  assert.equal(tied.movable.length, 0, "work for a deadline never moves on its own");
  assert.equal(
    dayLoad(blocks, [task(MON, null, null, { status: "done" })], "08:00", "22:00").need,
    0,
  );
}

// routines show in their part of the day; steps read safely from stored JSON
{
  const { partOfDay } = await import("@/lib/modes");
  const { readSteps } = await import("@/lib/steps");
  assert.equal(partOfDay(6 * 60, "07:00", "23:00"), null, "before waking");
  assert.equal(partOfDay(7 * 60, "07:00", "23:00"), "morning");
  assert.equal(partOfDay(13 * 60, "07:00", "23:00"), "afternoon");
  assert.equal(partOfDay(22 * 60 + 59, "07:00", "23:00"), "evening");
  assert.equal(partOfDay(23 * 60, "07:00", "23:00"), null, "after bedtime");
  assert.equal(partOfDay(23 * 60 + 30, "08:00", "01:00"), "evening", "a bedtime after midnight");
  assert.deepEqual(
    readUi({
      routines: [
        { title: "Gym", when: "noon", days: [] },
        { title: "Day", when: "evening", days: [1] },
      ],
    }).routines,
    [{ title: "Day", when: "evening", days: [1] }],
  );
  assert.deepEqual(
    readSteps([{ id: "a", title: "Outline", done: true }, { title: 3 }, "x", null]),
    [{ id: "a", title: "Outline", done: true }],
  );
  assert.deepEqual(readSteps(null), []);
}

// Ask DayFlow: only changes that really fit are offered
{
  const { acceptPlanChanges } = await import("@/lib/ai-validate");
  const T = "2026-10-30";
  const gym = task(T, "18:00:00", "19:00:00", { id: "gym", title: "Gym" });
  const read = task(T, null, null, { id: "read", title: "Read" });
  const done = task(T, null, null, { id: "old", status: "done" });
  const ctx = {
    today: T,
    until: "2026-11-05",
    now: 10 * 60,
    wake: "07:00",
    sleep: "23:00",
    fixed: { [T]: [{ start: 14 * 60, end: 16 * 60 }] },
    tasks: [gym, read, done],
    allowed: new Set(["study", "fitness", "personal"]),
  };
  const r = acceptPlanChanges(
    {
      answer: "Here you go \u2014 a plan.",
      add: [
        { title: "Study DSA", date: T, start: "16:00", minutes: 120, category_key: "study" },
        { title: "Clash with class", date: T, start: "15:00", minutes: 30 },
        { title: "Too early", date: T, start: "09:00", minutes: 30 },
        { title: "Clash with the new study block", date: T, start: "17:30", minutes: 30 },
        { title: "Someday", date: "2026-12-01", start: null },
        { title: "Anytime tomorrow", date: "2026-10-31", start: null, category_key: "made-up" },
      ],
      move: [
        { task_id: "gym", date: "2026-10-31", start: null },
        { task_id: "read", date: "2026-10-31", start: "07:00" },
        { task_id: "old", date: "2026-10-31" },
        { task_id: "nope", date: "2026-10-31" },
      ],
    },
    ctx,
  );
  assert.equal(r.answer, "Here you go, a plan.");
  assert.deepEqual(r.add, [
    { title: "Study DSA", date: T, start: "16:00", end: "18:00", category_key: "study" },
    {
      title: "Anytime tomorrow",
      date: "2026-10-31",
      start: null,
      end: null,
      category_key: "personal",
    },
  ]);
  assert.deepEqual(
    r.move.map((m) => [m.id, m.date, m.start, m.end]),
    [
      ["gym", "2026-10-31", "18:00", "19:00"],
      ["read", "2026-10-31", "07:00", "08:00"],
    ],
    "a timed task keeps its time on the new day",
  );
  assert.equal(
    r.dropped,
    6,
    "clashes, too early, out of range, finished and unknown tasks are left out",
  );
  // moves come first, so gym's old spot is free for something new
  const later = acceptPlanChanges(
    {
      move: [{ task_id: "gym", date: "2026-10-31" }],
      add: [{ title: "Walk", date: T, start: "18:00", minutes: 30 }],
    },
    ctx,
  );
  assert.deepEqual(
    later.add.map((x) => x.start),
    ["18:00"],
    "something new can take a moved task's old spot",
  );
  assert.deepEqual(acceptPlanChanges("nonsense", ctx), {
    answer: "",
    add: [],
    move: [],
    edit: [],
    dropped: 0,
  });

  // edits: rename, priority, length and steps, checked like moves
  const essay = task(T, "16:00:00", "17:00:00", {
    id: "essay",
    title: "Essay",
    steps: [{ id: "s1", title: "Outline", done: true }],
  });
  const e = acceptPlanChanges(
    {
      edit: [
        {
          task_id: "essay",
          title: "History essay — draft",
          priority: 1,
          minutes: 90,
          add_steps: ["outline", "Write intro", "Write intro", ""],
        },
        { task_id: "read", minutes: 43 },
        { task_id: "gym", minutes: 120 },
        { task_id: "old", title: "Done already" },
        { task_id: "nope", priority: 1 },
        { task_id: "read", priority: 7 },
      ],
    },
    {
      ...ctx,
      tasks: [gym, read, done, essay, task(T, "19:30:00", "20:00:00", { id: "call" })],
    },
  );
  const [first, second] = e.edit;
  assert.equal(first?.set.title, "History essay, draft");
  assert.equal(first?.set.priority, 1);
  assert.equal(first?.set.end_time, "17:30", "longer into free time");
  assert.deepEqual(
    first?.set.steps?.map((x) => [x.title, x.done]),
    [
      ["Outline", true],
      ["Write intro", false],
    ],
    "kept ticks, no repeats",
  );
  assert.equal(first?.was.end_time, "17:00");
  assert.equal(first?.was.steps?.length, 1, "undo restores the steps");
  assert.deepEqual(second?.set, { estimate_minutes: 45 }, "an anytime task gets an estimate");
  assert.equal(e.edit.length, 2, "two hours of gym would clash with the call");
  assert.equal(e.dropped, 4, "the clash, a done task, an unknown one and a repeat");
}

// achievements: earned from real history, kept once earned, XP and levels add up
{
  const { ACHIEVEMENTS, computeStats, levelFor, standing } = await import("@/lib/achievements");
  assert.equal(
    new Set(ACHIEVEMENTS.map((a) => a.key)).size,
    ACHIEVEMENTS.length,
    "keys are unique",
  );
  assert.ok(
    ACHIEVEMENTS.every((a) => /^[a-z0-9-]{1,40}$/.test(a.key) && a.xp <= 1000),
    "keys and XP fit the table",
  );
  assert.deepEqual(
    [0, 99, 100, 299, 300, 4500].map((x) => levelFor(x).level),
    [1, 1, 2, 2, 3, 10],
  );
  assert.deepEqual(levelFor(150), { level: 2, into: 50, span: 200 });

  const T = "2026-10-30";
  const day = (date: string, n: number, extra: Partial<Task> = {}) =>
    Array.from({ length: n }, (_, i) =>
      task(date, null, null, {
        id: `${date}-${i}`,
        status: "done",
        created_at: `${date}T08:00:00Z`,
        ...extra,
      }),
    );
  const tasks = [
    ...day("2026-10-01", 2),
    // three quiet days, then seven done: a fresh start and a lucky seven
    ...day("2026-10-05", 7, { priority: 1 }),
    task("2026-10-05", null, null, { status: "skipped" }),
    ...day("2026-10-28", 1, {
      postpone_count: 3,
      steps: [
        { id: "a", title: "x", done: true },
        { id: "b", title: "y", done: true },
      ],
    }),
    task(T, "09:00:00", "10:00:00", { created_at: "2026-10-29T10:00:00", status: "planned" }),
  ];
  const stats = computeStats(
    {
      tasks,
      focus: [],
      habits: [],
      moods: [],
      runs: [],
      checklists: [],
      deadlines: [],
      goals: [],
      waterTarget: 2000,
    },
    T,
  );
  assert.equal(stats.done, 10);
  assert.equal(stats.bestDay, 7);
  assert.equal(stats.luckySevens, 1);
  assert.equal(stats.alignedDays, 1, "3 or more top priorities done on the 5th");
  assert.equal(
    stats.cleanSweeps,
    1,
    "the 5th: seven done, the skipped one doesn't count against it",
  );
  assert.equal(stats.freshStarts, 2, "after the 1st and after the 5th");
  assert.equal(stats.comebacks14, 1, "23 quiet days before the 28th");
  assert.equal(stats.comebacks30, 0);
  assert.equal(stats.stubbornDone, 1);
  assert.equal(stats.stepTasksDone, 1);
  assert.equal(stats.earlyPlans, 1, "planned the day before, before 8 PM");

  const now = standing(stats, new Set());
  const earned = new Set(now.list.filter((a) => a.earned).map((a) => a.key));
  for (const k of [
    "first-step",
    "getting-going",
    "quick-wins",
    "lucky-seven",
    "no-more-delays",
    "fresh-start",
    "comeback-season",
    "one-step-forward",
  ])
    assert.ok(earned.has(k), `${k} should be earned`);
  assert.ok(!earned.has("steady-hands") && !earned.has("the-comeback"));
  const base = 10 * 5;
  const fromAchievements = now.list.filter((a) => a.earned).reduce((sum, a) => sum + a.xp, 0);
  assert.equal(now.xp, base + fromAchievements);
  const before =
    base +
    now.list.filter((a) => a.earned && a.group !== "Milestones").reduce((sum, a) => sum + a.xp, 0);
  assert.ok(before >= 100, "fixture earns enough for the first milestone");
  assert.ok(
    earned.has("first-hundred") && !earned.has("rising-star"),
    "milestones count XP earned before them",
  );
  assert.equal(
    now.list.find((a) => a.key === "steady-hands")!.progress,
    10,
    "progress reads 10 of 50",
  );
  // once unlocked it stays, even if the history behind it is gone
  const later = standing(
    computeStats(
      {
        tasks: [],
        focus: [],
        habits: [],
        moods: [],
        runs: [],
        checklists: [],
        deadlines: [],
        goals: [],
        waterTarget: 2000,
      },
      T,
    ),
    earned,
  );
  assert.ok(later.list.filter((a) => a.earned).length === earned.size);
}

// 90 fun facts, a new one each day, all of them before any comes round again
{
  const { FUN_FACTS, funFactFor } = await import("@/lib/fun-facts");
  assert.equal(FUN_FACTS.length, 90);
  assert.equal(new Set(FUN_FACTS).size, 90, "no repeats in the list");
  assert.ok(
    FUN_FACTS.every((f) => f.length <= 120 && !/[\u2013\u2014!]/.test(f)),
    "short, calm, no long dashes",
  );
  const round = (start: string) =>
    Array.from({ length: 90 }, (_, i) => funFactFor(addDays(start, i)));
  const first = round("2026-01-01");
  const second = round(addDays("2026-01-01", 90));
  assert.equal(new Set(first).size, 90, "every fact once in a round");
  assert.equal(new Set(second).size, 90, "and again in the next round");
  assert.notDeepEqual(first, FUN_FACTS, "shuffled, not in list order");
  assert.notDeepEqual(first, second, "each round has its own order");
  const year = Array.from({ length: 800 }, (_, i) => funFactFor(addDays("2025-06-01", i)));
  assert.ok(
    year.every((f, i) => i === 0 || f !== year[i - 1]),
    "never the same fact two days running, even across rounds",
  );
  assert.equal(funFactFor("2026-10-30"), funFactFor("2026-10-30"), "the same all day");
}

// several vacations, an older single one carried over; intentions kept day by day
{
  const { keepIntention, intentionOn } = await import("@/lib/modes");
  const ui = readUi({
    vacation: { from: "2026-12-20", to: "2027-01-05" },
    vacations: [
      { from: "2026-10-01", to: "2026-10-03" },
      { from: "bad", to: "2026-10-04" },
    ],
  });
  assert.deepEqual(ui.vacations, [
    { from: "2026-10-01", to: "2026-10-03" },
    { from: "2026-12-20", to: "2027-01-05" },
  ]);
  assert.ok(!("vacation" in ui), "the old key isn't written back");
  const before = { intention: { date: "2026-11-20", text: "Finish the essay" }, intentions: [] };
  const kept = keepIntention(before, "2026-11-21");
  assert.deepEqual(kept, [{ date: "2026-11-20", text: "Finish the essay" }]);
  assert.deepEqual(keepIntention(before, "2026-11-20"), [], "changing today's doesn't keep it");
  assert.equal(
    intentionOn({ intention: null, intentions: kept }, "2026-11-20"),
    "Finish the essay",
  );
}

// weekend hours: Saturday and Sunday only, and the plan checker keeps to them
{
  const { hoursOn } = await import("@/lib/modes");
  const week = { wake: "07:00", sleep: "23:00" };
  const ui = { weekendHours: { wake: "09:30", sleep: "00:30" } };
  assert.deepEqual(hoursOn(week, ui, "2026-11-21"), ui.weekendHours, "Saturday");
  assert.deepEqual(hoursOn(week, ui, "2026-11-23"), week, "Monday");
  assert.deepEqual(hoursOn(week, { weekendHours: null }, "2026-11-22"), week, "unset");
  const { acceptPlanChanges } = await import("@/lib/ai-validate");
  const r = acceptPlanChanges(
    {
      add: [
        { title: "Early run", date: "2026-11-22", start: "08:00", minutes: 30 },
        { title: "Brunch", date: "2026-11-22", start: "10:00", minutes: 60 },
      ],
    },
    {
      today: "2026-11-20",
      until: "2026-11-27",
      now: null,
      ...week,
      hours: (d) => hoursOn(week, { weekendHours: { wake: "09:30", sleep: "23:30" } }, d),
      fixed: {},
      tasks: [],
      allowed: new Set(["personal"]),
    },
  );
  assert.deepEqual(
    r.add.map((a) => a.title),
    ["Brunch"],
    "nothing before a Sunday lie-in",
  );
}

// following a shared timetable: their changes come in, your own edits stay
{
  const { blockKey, sharedChanges } = await import("@/lib/shared-timetable");
  const b = (title: string, start: string) => ({
    title,
    weekday: 1,
    start,
    end: "11:00",
    type: "class" as const,
    location: null,
    rotation: null,
  });
  const added = [b("Physics", "10:00"), b("Maths", "09:00")].map(blockKey);
  const own = [
    { id: "p", key: added[0]! },
    { id: "m", key: blockKey({ ...b("Maths", "09:00"), location: "Room 2" }) },
    { id: "mine", key: blockKey(b("Gym", "07:00")) },
  ];
  const r = sharedChanges(own, [b("Physics", "10:30"), b("Maths", "09:00")], added);
  assert.deepEqual(r.gone, ["p"], "Physics moved: the old copy goes");
  assert.deepEqual(
    r.add.map((x) => `${x.title} ${x.start}`),
    ["Physics 10:30"],
    "the moved class comes in; Maths you changed yourself stays as you have it",
  );
  assert.equal(sharedChanges([], [b("Physics", "10:00")], []).add.length, 1, "first time: all");
}

// a block with a term rests outside it
{
  const { blockOn } = await import("@/lib/scheduler");
  const lec = { weekday: 1, rotation: null, starts_on: "2026-09-07", ends_on: "2026-12-11" };
  assert.ok(blockOn(lec, "2026-11-02"), "a Monday in term");
  assert.ok(!blockOn(lec, "2026-08-31"), "before term");
  assert.ok(!blockOn(lec, "2026-12-14"), "after term");
  assert.ok(blockOn({ weekday: 1, rotation: null }, "2027-01-04"), "no term: always");
}

// re-saving a study plan keeps the sessions someone changed
{
  const { editedSession } = await import("@/lib/api");
  const made = "2026-11-01T10:00:00.000Z";
  const plain = { description: null, steps: [], created_at: made, updated_at: made };
  assert.ok(!editedSession(plain), "untouched");
  assert.ok(
    !editedSession({ ...plain, updated_at: "2026-11-01T10:00:30.000Z" }),
    "saved twice at once",
  );
  assert.ok(
    editedSession({ ...plain, updated_at: "2026-11-02T08:00:00.000Z" }),
    "moved or renamed later",
  );
  assert.ok(editedSession({ ...plain, description: "Past papers" }), "notes");
  assert.ok(editedSession({ ...plain, steps: [{ id: "a", title: "Q1", done: false }] }), "steps");
}

// routines: step time limits, exam weeks, vacation, the next step and their history
{
  const { dayKind, nextStep, readStep, routineHistory, runsOn } = await import("@/lib/routines");
  assert.deepEqual(readStep("Stretch (5 min)"), { title: "Stretch", minutes: 5 });
  assert.deepEqual(readStep("Study block (25 minutes)"), { title: "Study block", minutes: 25 });
  assert.deepEqual(readStep("Squat 3 × 8"), { title: "Squat 3 × 8", minutes: null });
  assert.deepEqual(readStep("Read (0 min)"), { title: "Read", minutes: 1 }, "at least a minute");
  for (const [text, title, minutes] of [
    ["Stretch (5m)", "Stretch", 5],
    ["Stretch - 10 mins", "Stretch", 10],
    ["Plan the day 15 min.", "Plan the day", 15],
    ["5 min: Stretch", "Stretch", 5],
    ["10m: Stretch", "Stretch", 10],
    ["10 min Stretch", "Stretch", 10],
    ["Swim 400m", "Swim 400m", null],
    ["100m sprints", "100m sprints", null],
    ["(20 min) Read", "Read", 20],
    ["Walk 2 miles", "Walk 2 miles", null],
    ["Room 101m", "Room 101m", null],
    ["Mom call", "Mom call", null],
    ["30 min", "30 min", null],
  ] as const)
    assert.deepEqual(readStep(text), { title, minutes }, text);

  const { doneSteps } = await import("@/lib/routines");
  const list = ["Water", "Stretch (5 min)", "Read"];
  assert.deepEqual([...doneSteps(list, ["Read", "Water"])].sort(), [0, 2], "by text");
  assert.deepEqual(
    [...doneSteps(["Read", "Water", "Stretch (5 min)"], ["Read", "Water"])].sort(),
    [0, 1],
    "reordered",
  );
  assert.deepEqual([...doneSteps(list, [1, 7])], [1], "old ticks by position still read");
  assert.deepEqual([...doneSteps(["A", "A"], ["A"])], [0], "a repeated step ticks once");
  assert.deepEqual([...doneSteps(list, null)], []);

  const exams = [
    { date: "2026-11-10", type: "exam" },
    { date: "2026-11-01", type: "assignment" },
  ];
  assert.equal(dayKind("2026-11-02", [], exams), "normal", "eight days out is a normal day");
  assert.equal(dayKind("2026-11-03", [], exams), "exams", "the week before an exam");
  assert.equal(dayKind("2026-11-10", [], exams), "exams", "the exam day itself");
  assert.equal(dayKind("2026-11-11", [], exams), "normal", "after the exam");
  const away = [
    { from: "2026-10-01", to: "2026-10-03" },
    { from: "2026-11-05", to: "2026-11-12" },
  ];
  assert.equal(dayKind("2026-11-06", away, exams), "vacation", "vacation wins");
  assert.equal(dayKind("2026-10-02", away, exams), "vacation", "any of several");
  assert.equal(dayKind("2026-10-20", away, exams), "normal", "between them");

  const gym = { title: "Gym", when: "morning" as const, days: [1, 3, 5] };
  assert.ok(runsOn(gym, MON, "normal") && runsOn(gym, MON, "exams"));
  assert.ok(!runsOn(gym, MON, "vacation"), "rests on vacation by default");
  assert.ok(runsOn({ ...gym, during: ["vacation"] }, MON, "vacation"));
  assert.ok(!runsOn(gym, addDays(MON, 1), "normal"), "not a Tuesday routine");
  assert.ok(!runsOn({ ...gym, paused: true }, MON, "normal"));
  assert.ok(
    !runsOn({ ...gym, skip: MON }, MON, "normal") &&
      runsOn({ ...gym, skip: MON }, addDays(MON, 2), "normal"),
  );

  assert.equal(nextStep(4, new Set()), 0);
  assert.equal(nextStep(4, new Set([0, 1])), 2);
  assert.equal(nextStep(4, new Set([2]), 1), 3, "goes on from where you are");
  assert.equal(nextStep(4, new Set([2, 3]), 3), 0, "then comes back for a skipped one");
  assert.equal(nextStep(3, new Set([0, 1, 2])), null);

  const runs = [
    { date: addDays(MON, -7), done: [0, 1, 2] },
    { date: addDays(MON, -5), done: [0] },
    { date: MON, done: [0, 1, 2] },
  ];
  const h = routineHistory(gym, runs, 3, MON, () => "normal", 8);
  assert.deepEqual(
    h.days.map((d) => d.state),
    ["done", "off", "part", "off", "missed", "off", "off", "done"],
  );
  assert.deepEqual([h.finished, h.scheduled], [2, 4], "finished 2 of the 4 days it was on");
  const fresh = routineHistory({ ...gym, since: addDays(MON, -2) }, [], 3, MON, () => "normal", 8);
  assert.equal(fresh.scheduled, 0, "days before it was added never count as missed");
}

// routine settings read back safely, whatever was stored
assert.deepEqual(
  readUi({
    routines: [
      {
        title: "Gym",
        when: "evening",
        days: [1, 9, "x"],
        during: ["exams", "holiday"],
        paused: "yes",
        skip: 5,
        since: "2026-10-01",
      },
    ],
  }).routines,
  [{ title: "Gym", when: "evening", days: [1], during: ["exams"], since: "2026-10-01" }],
);

// Ask DayFlow opens with a greeting for the time of day
{
  const { askGreeting } = await import("@/lib/personal");
  assert.equal(askGreeting(9 * 60, "Aatif"), "Good morning, Aatif. How may I assist you today?");
  assert.equal(askGreeting(13 * 60, "Aatif"), "Good afternoon, Aatif. How may I assist you today?");
  assert.equal(askGreeting(19 * 60, "Aatif"), "Good evening, Aatif. How may I assist you today?");
  assert.equal(askGreeting(1 * 60, ""), "Good evening. How may I assist you today?", "before 1:30");
  assert.equal(askGreeting(90, "Aatif", "he"), "What keeps you awake, Batman?");
  assert.equal(askGreeting(2 * 60, "Aatif", "she"), "What keeps you awake, Batwoman?");
  assert.equal(askGreeting(3 * 60 + 59, "Aatif", "they"), "What keeps you awake, caped crusader?");
  assert.equal(
    askGreeting(2 * 60, "Aatif"),
    "What keeps you awake, caped crusader?",
    "never guessed from a name",
  );
  assert.equal(
    askGreeting(4 * 60, "Aatif", "he"),
    "Good morning, Aatif. How may I assist you today?",
  );
  assert.equal(readUi({ pronouns: "xe" }).pronouns, null);
}

// device-only mode answers the app's database queries the way PostgREST would
{
  const { matches, arrange } = await import("@/lib/device-only");
  const q = (s: string) => new URLSearchParams(s);
  const row = {
    id: "a",
    date: "2026-11-15",
    status: "planned",
    started_at: null,
    tags: ["exam", "maths"],
    priority: 2,
    title: "Read, then write",
  };
  assert.ok(matches(row, q("date=gte.2026-11-15&date=lte.2026-11-21&status=eq.planned")));
  assert.ok(!matches(row, q("date=gt.2026-11-15")));
  assert.ok(matches(row, q("started_at=is.null&priority=lt.3")));
  assert.ok(!matches(row, q("started_at=not.is.null")));
  assert.ok(matches(row, q('status=in.(done,"planned")')));
  assert.ok(matches(row, q("or=(status.eq.done,and(priority.gte.2,tags.cs.{exam}))")));
  assert.ok(matches(row, q("title=ilike.*read*")));
  assert.ok(!matches(row, q("tags=cs.{exam,physics}")));
  assert.ok(
    !matches({ ...row, status: null }, q("status=neq.done")),
    "null is never equal or unequal",
  );
  const rows = [
    { id: 1, date: "2026-11-16", start_time: null },
    { id: 2, date: "2026-11-15", start_time: "10:00:00" },
    { id: 3, date: "2026-11-15", start_time: "09:00:00" },
  ];
  assert.deepEqual(
    arrange(rows, q("order=date.asc,start_time.asc.nullslast")).map((r) => r.id),
    [3, 2, 1],
  );
  assert.deepEqual(
    arrange(rows, q("order=start_time.desc&limit=2")).map((r) => r.id),
    [1, 2],
    "desc puts nulls first",
  );
  assert.deepEqual(
    arrange(rows, q("offset=1&limit=1")).map((r) => r.id),
    [2],
  );
}

// device-only mode knows every column the app's database types have
{
  const schema = (await import("@/lib/device-schema.json")).default as Record<
    string,
    Record<string, unknown>
  >;
  const types = readFileSync("src/integrations/supabase/types.ts", "utf8");
  const tables = types.slice(types.indexOf("Tables: {"), types.indexOf("Views: {"));
  for (const m of tables.matchAll(/\n {6}([a-z_]+): \{\n {8}Row: \{([\s\S]*?)\n {8}\}/g)) {
    const cols = [...m[2]!.matchAll(/\n {10}([a-z_0-9]+)\??:/g)].map((c) => c[1]!).sort();
    assert.deepEqual(
      Object.keys(schema[m[1]!] ?? {}).sort(),
      cols,
      `${m[1]} changed: run python3 scripts/device-schema.py`,
    );
  }
}

// moving a device plan into an account: every table is moved or left out on purpose
{
  const { MOVED, NOT_MOVED } = await import("@/lib/device-move");
  const schema = (await import("@/lib/device-schema.json")).default as Record<string, unknown>;
  assert.deepEqual(
    [...MOVED, ...NOT_MOVED].sort(),
    Object.keys(schema).sort(),
    "a table is neither moved nor left out: add it to MOVED or NOT_MOVED in device-move.ts",
  );
  // what a row points to moves before it
  const at = (t: string) => MOVED.indexOf(t as (typeof MOVED)[number]);
  for (const [from, to] of [
    ["tasks", "exams_deadlines"],
    ["tasks", "task_series"],
    ["tasks", "custom_categories"],
    ["focus_sessions", "tasks"],
    ["checklist_runs", "checklists"],
    ["goals", "custom_categories"],
  ])
    assert.ok(at(to) < at(from), `${to} must move before ${from}`);
}

// a task save reads again only the lists it can have changed
{
  const { touchesTask } = await import("@/lib/api");
  const list = (from: string, to: string, ids: string[] = []) => ({
    queryKey: ["tasks", from, to],
    state: { data: ids.map((id) => ({ id })) },
  });
  const moved = touchesTask("t1", ["2026-11-20"]);
  assert.ok(moved(list("2026-11-15", "2026-11-15", ["t1"])), "the day it was on");
  assert.ok(moved(list("2026-11-16", "2026-11-22")), "the week it moved into");
  assert.ok(!moved(list("2026-11-01", "2026-11-14", ["t9"])), "a fortnight it was never in");
  assert.ok(
    moved({ queryKey: ["tasks", "overdue", "2026-11-15"], state: { data: [] } }),
    "lists not kept by day",
  );
  assert.ok(moved({ queryKey: ["tasks", "postponed"], state: { data: [] } }));
}

// sign-in that can't reach the server says so in plain words, other messages pass through
{
  const { signInError } = await import("@/lib/errors");
  const { guestError } = await import("@/lib/guest");
  for (const raw of [
    "Load failed",
    "Failed to fetch",
    "NetworkError when attempting to fetch resource.",
  ])
    assert.match(signInError(new TypeError(raw)), /can't reach its servers/, raw);
  assert.match(guestError(new TypeError("Load failed")), /can't reach its servers/);
  assert.equal(signInError(new Error("Invalid login credentials")), "Invalid login credentials");
  assert.equal(guestError("odd"), "Couldn't start a guest session.");
}

// what someone does and their gender are read back only when they're known answers
{
  const r = readUi({ who: "teacher", gender: "woman" });
  assert.equal(r.who, "teacher");
  assert.equal(r.gender, "woman");
  assert.equal(readUi({ who: "astronaut", gender: 7 }).who, null);
  assert.equal(readUi({ who: "astronaut", gender: 7 }).gender, null);
  assert.equal(readUi({}).who, null, "people set up before the question keep their old role");
}

// the fun fact is on by default and can be switched off
{
  const base = { date: MON, wakeTime: "07:00", sleepTime: "23:00", name: "Aatif" };
  assert.ok(
    dailyGreetings(base).some((r) => r.type === "fun_fact"),
    "on when nothing is set",
  );
  assert.ok(!dailyGreetings({ ...base, funFact: false }).some((r) => r.type === "fun_fact"));
  const off = planReminders({
    date: MON,
    blocks: [],
    tasks: [],
    deadlines: [],
    prefs: { ...prefs, reminder_settings: { fun_facts: false } },
    sleepTime: "23:00",
    wakeTime: "07:00",
    name: "Aatif",
  });
  assert.ok(!off.some((r) => r.type === "fun_fact"), "switching it off in Settings stops it");
  assert.ok(
    off.some((r) => r.type === "morning"),
    "good morning still comes",
  );
}

// deadlines at risk, and why
{
  const { deadlineRisks } = await import("@/lib/academics");
  const T = "2026-10-30";
  const dl = (id: string, date: string, extra: Partial<Deadline> = {}) =>
    ({
      id,
      user_id: "u",
      title: id,
      date,
      type: "assignment",
      priority: 2,
      due_time: null,
      warn_days: 7,
      created_at: "",
      topics: null,
      ...extra,
    }) as Deadline;
  const risks = deadlineRisks(
    [
      dl("bare", addDays(T, 3)),
      dl("far", addDays(T, 20)),
      dl("late", addDays(T, 5)),
      dl("moved", addDays(T, 6)),
      dl("fine", addDays(T, 2)),
      dl("past", addDays(T, -1)),
    ],
    [
      task(addDays(T, 7), null, null, { deadline_id: "late" }),
      task(addDays(T, 2), null, null, { deadline_id: "moved", postpone_count: 4 }),
      task(addDays(T, 1), null, null, { deadline_id: "fine" }),
    ],
    T,
  );
  assert.deepEqual(
    risks.map((r) => [r.deadline.id, r.reason]),
    [
      ["bare", "due in 3 days and nothing planned for it"],
      ["late", "some of its work is planned after it's due"],
      ["moved", "its work keeps getting moved"],
    ],
  );
}

// running late, travel time and how long things really take
{
  const { shiftLater, withTravel } = await import("@/lib/scheduler");
  const { realDurations } = await import("@/lib/analytics");
  const cls = [block(1, "14:00", "15:00")];
  const later = shiftLater(
    [
      task(MON, "12:00:00", "13:00:00", { id: "a" }),
      task(MON, "13:30:00", "14:00:00", { id: "b" }),
      task(MON, "22:00:00", "22:45:00", { id: "c" }),
      task(MON, "09:00:00", "10:00:00", { id: "past" }),
      task(MON, "16:00:00", "17:00:00", { id: "done", status: "done" }),
    ],
    cls,
    30,
    11 * 60 + 50,
    "23:00",
  );
  assert.deepEqual(later, [
    { id: "a", start_time: "12:30", end_time: "13:30" },
    { id: "b", start_time: "15:00", end_time: "15:30" },
    { id: "c", start_time: null, end_time: null },
  ]);

  const travelled = withTravel([block(1, "09:00", "10:30"), block(1, "14:00", "15:00")], 30);
  assert.deepEqual(
    travelled.map((b) => [b.title, b.start_time, b.end_time]),
    [
      ["Travel", "08:30", "09:00"],
      ["Class", "09:00:00", "10:30:00"],
      ["Class", "14:00:00", "15:00:00"],
      ["Travel", "15:00", "15:30"],
    ],
  );
  assert.equal(withTravel([], 30).length, 0, "no classes, no travel");
  assert.equal(withTravel([block(1, "09:00", "10:00")], 0).length, 1);

  const timed = (min: number, cat = "study") =>
    task(MON, "10:00:00", "11:00:00", {
      status: "done",
      elapsed_seconds: min * 60,
      category_key: cat,
    });
  const lengths = realDurations([
    timed(90),
    timed(80),
    timed(100),
    timed(60, "fitness"),
    timed(55, "fitness"),
  ]);
  assert.deepEqual(
    lengths,
    [{ key: "study", n: 3, planned: 60, actual: 90, ratio: 1.5 }],
    "fitness has only two",
  );
}

// rain only matters for outdoor-sounding plans in a wet hour
{
  const { rainClashes, skyWord } = await import("@/lib/weather");
  const rain = Array.from({ length: 24 }, (_, h) => (h === 18 ? 80 : 10));
  const f = { now: 20, high: 24, low: 15, rain, code: 61 };
  const clashes = rainClashes(f, [
    task(MON, "18:00:00", "19:00:00", { title: "Evening run" }),
    task(MON, "18:00:00", "19:00:00", { title: "Revise SQL" }),
    task(MON, "09:00:00", "10:00:00", { title: "Walk to the park" }),
    task(MON, "18:00:00", "19:00:00", { title: "Football", status: "done" }),
  ]);
  assert.deepEqual(
    clashes.map((c) => [c.task.title, c.chance]),
    [["Evening run", 80]],
  );
  assert.equal(skyWord(0), "Clear");
  assert.equal(skyWord(61), "Rain");
  assert.equal(skyWord(95), "Storms");
}

// month and quarter reviews: the right ranges and labels
{
  const { periodEnd, periodLabel, periodStart, shiftPeriod } = await import("@/lib/reviews");
  assert.equal(periodStart("month", "2026-10-30"), "2026-10-01");
  assert.equal(periodStart("quarter", "2026-11-15"), "2026-10-01");
  assert.equal(periodEnd("month", "2026-02-01"), "2026-02-28");
  assert.equal(periodEnd("quarter", "2026-10-01"), "2026-12-31");
  assert.equal(shiftPeriod("quarter", "2026-01-01", -1), "2025-10-01");
  assert.equal(periodLabel("quarter", "2026-07-01"), "Q3 2026");
  assert.equal(periodLabel("month", "2026-10-01"), "October 2026");
}

// a big goal that hasn't moved in three weeks gets a gentle note
{
  const { readMilestones, stalled } = await import("@/lib/life");
  const T = "2026-10-30";
  const goal = (created: string, milestones: unknown[], done_at: string | null = null) => ({
    created_at: `${created}T10:00:00Z`,
    done_at,
    milestones: milestones as never,
  });
  assert.ok(stalled(goal("2026-10-01", []), T), "a month old and nothing ticked");
  assert.ok(!stalled(goal("2026-10-20", []), T), "too new to say");
  assert.ok(
    !stalled(goal("2026-09-01", [{ title: "CV", done: true, doneAt: "2026-10-25T09:00:00Z" }]), T),
    "moved lately",
  );
  assert.ok(
    !stalled(goal("2026-09-01", [], "2026-09-20T00:00:00Z"), T),
    "reached goals are left alone",
  );
  assert.deepEqual(readMilestones([{ title: "CV", done: true }, { nope: 1 }, "x"]), [
    { id: "CV", title: "CV", done: true, due: null, doneAt: null, task: null },
  ]);
}

// birthdays come round each year; bills fall on the right day; spending adds up
{
  const { billsDue, dateLabel, monthSpending, nextOccurrence } = await import("@/lib/life");
  assert.equal(nextOccurrence(11, 12, "2026-10-30"), "2026-11-12");
  assert.equal(nextOccurrence(3, 1, "2026-10-30"), "2027-03-01", "already passed this year");
  assert.equal(nextOccurrence(10, 30, "2026-10-30"), "2026-10-30", "today counts");
  assert.equal(nextOccurrence(2, 29, "2026-10-30"), "2027-02-28", "leap day in a normal year");
  assert.equal(nextOccurrence(2, 29, "2027-10-30"), "2028-02-29");
  assert.equal(
    dateLabel({ title: "Mum's birthday", kind: "birthday", year: 1976 }, "2026-11-12"),
    "Mum's birthday (50th)",
  );
  assert.equal(
    dateLabel({ title: "Us", kind: "anniversary", year: 2025 }, "2026-05-01"),
    "Us (1st)",
  );
  assert.equal(
    dateLabel({ title: "Ria", kind: "birthday", year: 2015 }, "2026-05-01"),
    "Ria (11th)",
  );
  assert.equal(
    dateLabel({ title: "Diwali shopping", kind: "other", year: 2020 }, "2026-11-01"),
    "Diwali shopping",
  );
  const bills = [
    { id: "r", name: "Rent", amount: 12000, day: 1, active: true },
    { id: "p", name: "Phone", amount: 399, day: 31, active: true },
    { id: "o", name: "Old gym", amount: 999, day: 2, active: false },
  ];
  assert.deepEqual(
    billsDue(bills, "2026-10-30", 3).map((b) => [b.bill.name, b.date]),
    [
      ["Phone", "2026-10-31"],
      ["Rent", "2026-11-01"],
    ],
  );
  assert.deepEqual(
    billsDue(bills, "2026-11-29", 2).map((b) => [b.bill.name, b.date]),
    [
      ["Phone", "2026-11-30"],
      ["Rent", "2026-12-01"],
    ],
    "a 31st bill is due on the 30th in November",
  );
  const spend = monthSpending(
    [
      { date: "2026-10-02", amount: 300, category: "Food" },
      { date: "2026-10-15", amount: 250.5, category: "Food" },
      { date: "2026-10-20", amount: 100, category: "Travel" },
      { date: "2026-09-30", amount: 999, category: "Food" },
    ],
    "2026-10-01",
    { budget: 1000, limits: { Food: 500, Books: 200 } },
  );
  assert.equal(spend.total, 650.5);
  assert.equal(spend.left, 349.5);
  assert.deepEqual(spend.over, ["Food"]);
  assert.deepEqual(
    spend.categories.map((c) => c.name),
    ["Food", "Travel", "Books"],
  );
}

// reminders for birthdays, bills and the workout plan
{
  const { lifeReminders } = await import("@/lib/notifications");
  const r = lifeReminders({
    from: "2026-10-30",
    days: 5,
    wakeTime: "07:00",
    dates: [
      {
        id: "m",
        title: "Mum's birthday",
        kind: "birthday",
        month: 11,
        day: 2,
        year: 1976,
        remind_days: 2,
      },
    ],
    bills: [{ id: "p", name: "Phone", amount: 399, day: 31, active: true }],
    currency: "₹",
    fitnessPlan: { "6": "rest", "1": "Upper body" },
  });
  const at = (x: { scheduled_for: string }) => {
    const d = new Date(x.scheduled_for);
    return `${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  assert.deepEqual(
    r.map((x) => [x.title, at(x)]).sort((a, b) => a[1]!.localeCompare(b[1]!)),
    [
      ["Bill due tomorrow: Phone", "30 19:00"],
      ["Mum's birthday (50th) in 2 days", "31 19:00"],
      ["Bill due today: Phone", "31 07:30"],
      ["Rest day", "31 08:00"],
      ["Today: Mum's birthday (50th)", "2 07:30"],
      ["Today's workout: Upper body", "2 08:00"],
    ].sort((a, b) => a[1]!.localeCompare(b[1]!)),
  );
}

// recovery notes after hard or busy training, never for skipping
{
  const { recoveryNote } = await import("@/lib/life");
  const T = "2026-10-30";
  assert.match(
    recoveryNote(
      [
        { date: "2026-10-29", effort: 3 },
        { date: "2026-10-28", effort: 3 },
      ],
      T,
    )!,
    /Two hard days/,
  );
  assert.equal(
    recoveryNote(
      [
        { date: "2026-10-29", effort: 3 },
        { date: "2026-10-28", effort: 2 },
      ],
      T,
    ),
    null,
  );
  const busy = ["2026-10-25", "2026-10-26", "2026-10-27", "2026-10-28", "2026-10-30"].map(
    (date) => ({ date, effort: 1 }),
  );
  assert.match(recoveryNote(busy, T)!, /five of the last six days/);
  assert.equal(recoveryNote([], T), null, "no workouts, no nagging");
}

// weekly challenges and the newer achievements
{
  const { computeStats, standing, weeklyChallenges } = await import("@/lib/achievements");
  const T = "2026-10-30";
  const base = {
    tasks: [],
    focus: [],
    habits: [],
    moods: [],
    runs: [],
    checklists: [],
    deadlines: [],
    goals: [],
    waterTarget: 2000,
  };
  const week = weeklyChallenges(base, T);
  assert.equal(week.length, 3);
  assert.equal(new Set(week.map((c) => c.key)).size, 3);
  assert.ok(
    week.every((c) => /^wk-20261026-[a-z0-9]+$/.test(c.key) && c.key.length <= 40),
    "keys fit the table",
  );
  assert.deepEqual(
    weeklyChallenges(base, "2026-10-26").map((c) => c.key),
    week.map((c) => c.key),
    "the same all week",
  );
  assert.notDeepEqual(
    weeklyChallenges(base, "2026-11-02").map((c) => c.title),
    week.map((c) => c.title),
    "new ones next week",
  );

  const stats = computeStats(
    {
      ...base,
      lifeGoals: [
        {
          area: "career",
          done_at: "2026-10-01T00:00:00Z",
          milestones: [
            { title: "a", done: true },
            { title: "b", done: true },
          ] as never,
        },
        {
          area: "health",
          done_at: null,
          milestones: [1, 2, 3, 4, 5].map((n) => ({ title: `m${n}` })) as never,
        },
      ],
      journal: [
        { date: T, body: "Good day", gratitude: "Family", photos: [] },
        { date: "2026-10-29", body: "", gratitude: "", photos: [] },
      ],
      reviews: [
        { period: "month", answers: { wins: "Kept going" } },
        { period: "quarter", answers: { wins: "" } },
      ],
      specialDates: 5,
      meals: Array.from({ length: 7 }, (_, i) => ({
        date: addDays("2026-10-26", i),
        slot: "dinner",
      })),
      expenses: [
        { date: "2026-09-10", amount: 400 },
        { date: "2026-10-10", amount: 900 },
      ],
      budget: 500,
      savings: [{ target: 100, saved: 120 }],
    },
    T,
  );
  assert.deepEqual(
    [
      stats.bigGoals,
      stats.milestonesDone,
      stats.maxMilestones,
      stats.goalsReached,
      stats.journalEntries,
      stats.gratitudeEntries,
      stats.monthReviews,
      stats.quarterReviews,
      stats.mealWeeks,
      stats.monthsInBudget,
      stats.savingsReached,
    ],
    [2, 2, 5, 1, 1, 1, 1, 0, 1, 1, 1],
  );
  const s = standing(stats, new Set(), 80);
  const earned = new Set(s.list.filter((a) => a.earned).map((a) => a.key));
  for (const k of [
    "dream-starter",
    "milestone-maker",
    "big-picture",
    "dream-delivered",
    "journal-starter",
    "monthly-mirror",
    "never-forget",
    "meal-prepper",
    "budget-keeper",
    "saver",
  ])
    assert.ok(earned.has(k), `${k} should be earned`);
  assert.ok(!earned.has("chapter-complete"), "an empty quarterly review doesn't count");
  assert.equal(
    s.xp,
    80 + s.list.filter((a) => a.earned).reduce((sum, a) => sum + a.xp, 0),
    "challenge XP adds on",
  );
}

// Ask DayFlow answers everyday questions from the plan when the AI can't
{
  const { localAnswer } = await import("@/lib/ask-local");
  const day = (
    date: string,
    weekday: string,
    extra: Partial<Parameters<typeof localAnswer>[1][number]> = {},
  ) => ({
    date,
    weekday,
    fixed: [{ title: "Databases", from: "09:00", to: "10:30" }],
    tasks: [] as Parameters<typeof localAnswer>[1][number]["tasks"],
    free_slots: [{ from: "12:30", to: "18:00", minutes: 330 }],
    ...extra,
  });
  const t = (id: string, extra = {}) => ({
    id,
    title: id,
    from: null,
    anytime: true,
    status: "planned",
    priority: 2,
    deadline: null,
    postponed: 0,
    ...extra,
  });
  const days = [
    day("2026-10-30", "Friday", {
      tasks: [
        t("Read"),
        t("Report", { deadline: "Lab report" }),
        t("Gym", { anytime: false, from: "18:00" }),
        t("Old", { postponed: 3 }),
      ],
    }),
    day("2026-10-31", "Saturday", { free_slots: [] }),
  ];
  assert.match(localAnswer("When am I free?", days).answer, /5h 30m free today:\n- 12:30 to 18:00/);
  assert.equal(
    localAnswer("am I free tomorrow", days).answer,
    "You don't have free time left tomorrow.",
  );
  const focus = localAnswer("What should I focus on today?", days).answer;
  assert.match(
    focus,
    /^Start with these today:\n- Report, because it's for Lab report\n- Old, because it's been put off 3 times/,
  );
  const moved = localAnswer("Move my flexible tasks to tomorrow", days);
  assert.deepEqual(
    moved.move?.map((m) => m.task_id),
    ["Read", "Old"],
    "flexible means any time and not for a deadline",
  );
  assert.match(
    localAnswer("What does Saturday look like?", days).answer,
    /^Tomorrow: 1 fixed thing and 0 tasks, first up Databases at 09:00/,
  );
  assert.match(localAnswer("hello", days).answer, /^Today: 1 fixed thing and 4 tasks/);
}

// saving suggestions and goal-based exercise plans
{
  const { dailyPace, exercisePlan, savingsPlan, spendingTip } = await import("@/lib/life");
  // 300 spent today against 500 a day, 9000 over 20 days, a 15000 budget in a 31 day month
  const pace = dailyPace(500, 9000, 300, "2026-10-20", 15000);
  assert.equal(pace.left, 200);
  assert.equal(pace.avg, 450);
  assert.equal(pace.monthly, 0, "already under the target");
  assert.equal(pace.spare, 15000 - (9000 + 200 + 500 * 11));
  assert.equal(dailyPace(300, 9000, 0, "2026-10-20", null).monthly, 4500);
  assert.equal(dailyPace(300, 9000, 0, "2026-10-20", null).spare, null);
  // the screenshot case: 10000 on the 1st against 10 a day and a 500 budget
  const big = dailyPace(10, 10000, 10000, "2026-11-01", 500);
  assert.equal(big.left, -9990);
  assert.equal(big.oneDayFix, false, "one light day can't make up 9990");
  assert.equal(big.avg, null, "no average on the first day of the month");
  assert.equal(big.monthly, 0);
  assert.equal(big.spare, null, "budget already gone, so no daily target advice");
  // a small overspend is made up by one light day
  assert.equal(dailyPace(300, 3000, 450, "2026-11-10", null).oneDayFix, true);
  // a daily target the remaining budget can't cover
  assert.equal(dailyPace(400, 2000, 0, "2026-11-10", 8000).spare, 8000 - (2000 + 400 + 400 * 20));
  const plan = savingsPlan(
    {
      budget: 15000,
      savings: [
        { id: "l", title: "Laptop", target: 60000, saved: 15000, by: "2027-01-28" },
        { id: "t", title: "Trip", target: 10000, saved: 10000, by: "2026-12-01" },
        { id: "n", title: "No date", target: 5000, saved: 0 },
      ],
    },
    6000,
    "2026-10-30",
  );
  assert.deepEqual(
    plan.goals.map((g) => [g.title, g.left, g.days]),
    [["Laptop", 45000, 90]],
    "reached and undated goals are left out",
  );
  assert.equal(plan.goals[0]!.perDay, 500);
  assert.equal(plan.daysLeft, 2, "the 30th and 31st");
  assert.equal(plan.allowance, (15000 - 6000 - 500 * 2) / 2);
  assert.equal(savingsPlan({ budget: null, savings: [] }, 0, "2026-10-30").allowance, null);
  // the screenshot: a 500 budget, 10 a day, nothing spent by the 15th of a 30 day month
  {
    const p = savingsPlan({ budget: 500, savings: [] }, 0, "2026-11-15");
    assert.equal(p.daysLeft, 16, "the 15th to the 30th, today included");
    assert.equal(Math.floor(p.allowance!), 31);
    assert.equal(dailyPace(10, 0, 0, "2026-11-15", 500).spare, 500 - 10 * 16);
  }
  // a payday month from the 25th: days are counted from payday, not from the 1st
  {
    const period = { start: "2026-10-25", next: "2026-11-25" };
    const p = savingsPlan({ budget: 3100, savings: [] }, 2200, "2026-11-15", period);
    assert.equal(p.daysLeft, 10, "the 15th to the 24th");
    assert.equal(p.allowance, (3100 - 2200) / 10);
    const pace = dailyPace(100, 2200, 0, "2026-11-15", 3100, period);
    assert.equal(pace.avg, 100, "2200 over the 22 days since payday");
    assert.equal(pace.spare, 3100 - (2200 + 100 + 100 * 9));
    assert.match(
      spendingTip(
        [
          { name: "Food", spent: 1100 },
          { name: "Travel", spent: 1100 },
        ],
        "2026-11-15",
        period,
      )!,
      /free about 310 a month/,
      "1100 over 22 days is 1550 over the 31 day payday month; a fifth is 310",
    );
  }
  // 6000 on food by the 30th of a 31 day month comes to 6200 for the month
  assert.match(
    spendingTip(
      [
        { name: "Food", spent: 6000 },
        { name: "Travel", spent: 2000 },
      ],
      "2026-10-30",
    )!,
    /^Food is 75% of what you spend\. Trimming it by a fifth would free about 1240 a month/,
  );
  assert.equal(
    spendingTip(
      [
        { name: "Food", spent: 300 },
        { name: "Travel", spent: 300 },
        { name: "Fun", spent: 300 },
      ],
      "2026-10-30",
    ),
    null,
  );
  assert.equal(
    spendingTip([{ name: "Food", spent: 10000 }], "2026-11-20"),
    null,
    "one kind of spending is always 100%",
  );
  assert.equal(
    spendingTip(
      [
        { name: "Food", spent: 900 },
        { name: "Travel", spent: 100 },
      ],
      "2026-11-03",
    ),
    null,
    "too early in the month",
  );

  const lose = exercisePlan({ kind: "lose", weight: 80, target: 72 });
  assert.equal(lose.weeks, 16, "8 kg at half a kilo a week");
  assert.equal(lose.protein, 128);
  assert.equal(lose.calories, 2000);
  assert.equal(lose.week["0"], "rest");
  const bulk = exercisePlan({ kind: "muscle", weight: 60, target: 65 });
  assert.equal(bulk.weeks, 20, "5 kg at a quarter kilo a week");
  assert.equal(bulk.calories, 2050);
  assert.equal(exercisePlan({ kind: "fitter", weight: null, target: null }).protein, null);
}

{
  // photo reading for money, meals and fitness
  const cats = ["Food", "Groceries", "Other"];
  assert.deepEqual(
    normalizeReceipt(
      {
        amount: "₹1,249.50",
        merchant: "Big Bazaar \u2014 Andheri",
        date: "2026-10-30",
        category: "groceries",
      },
      cats,
      "2026-10-31",
    ),
    { amount: 1249.5, note: "Big Bazaar, Andheri", date: "2026-10-30", category: "Groceries" },
  );
  const odd = normalizeReceipt(
    { amount: null, date: "2027-01-01", category: "Cars" },
    cats,
    "2026-10-31",
  );
  assert.equal(odd.amount, null, "no total stays empty");
  assert.equal(odd.date, "2026-10-31", "a future date falls back to today");
  assert.equal(odd.category, "Other");
  assert.equal(normalizeReceipt({ date: "2026-01-01" }, cats, "2026-10-31").date, "2026-10-31");

  assert.deepEqual(
    normalizeFood({
      items: [
        { name: "Paneer wrap", calories: "450 kcal", protein: "22g" },
        { name: "Mystery", calories: null, protein: 5 },
        { name: "Too much", calories: 9000 },
        { name: "Tea", calories: 40 },
      ],
    }).items,
    [
      { title: "Paneer wrap", calories: 450, protein: 22 },
      { title: "Tea", calories: 40, protein: 0 },
    ],
  );
  assert.deepEqual(normalizeFood("nonsense").items, []);

  const kinds = ["Upper body", "Cardio", "Walk"];
  assert.deepEqual(
    normalizeWorkout({ kind: "walk", minutes: "42 min", effort: "Easy", note: "3.2 km" }, kinds),
    { kind: "Walk", minutes: 42, effort: 1, note: "3.2 km" },
  );
  assert.deepEqual(normalizeWorkout({ kind: "Rowing", minutes: null }, kinds), {
    kind: "Cardio",
    minutes: null,
    effort: null,
    note: null,
  });
}

{
  // Ask DayFlow: three messages in any rolling three days
  const { allowanceFrom, ASK_LIMIT } = await import("@/lib/ask-limit");
  const now = Date.parse("2026-11-01T12:00:00Z");
  assert.equal(ASK_LIMIT, 3);
  assert.deepEqual(allowanceFrom([], now), { left: 3, resetsAt: null });
  assert.deepEqual(allowanceFrom(["2026-11-01T08:00:00Z"], now), { left: 2, resetsAt: null });
  // full: the oldest of the three frees a message once it is three days old
  assert.deepEqual(
    allowanceFrom(["2026-11-01T08:00:00Z", "2026-10-31T09:00:00Z", "2026-10-30T10:00:00Z"], now),
    { left: 0, resetsAt: "2026-11-02T10:00:00.000Z" },
  );
  // older than three days no longer counts, so the full set frees up
  assert.deepEqual(allowanceFrom(["2026-10-28T09:00:00Z", "2026-10-29T09:00:00Z"], now), {
    left: 3,
    resetsAt: null,
  });
  // only the newest three count, and the reset comes from the third newest
  assert.deepEqual(
    allowanceFrom(
      [
        "2026-10-30T10:00:00Z",
        "2026-10-31T09:00:00Z",
        "2026-11-01T08:00:00Z",
        "2026-10-30T11:00:00Z",
      ],
      now,
    ),
    { left: 0, resetsAt: "2026-11-02T11:00:00.000Z" },
  );
}

{
  // Ask DayFlow answers distress itself, and doesn't mistake everyday words for it
  const { crisisAnswer } = await import("@/lib/ask-local");
  for (const q of [
    "i want to kill myself",
    "I don\u2019t want to live anymore",
    "thinking about suicide lately",
    "I keep hurting myself",
    "everyone would be better off without me",
  ])
    assert.match(crisisAnswer(q) ?? "", /emergency number.*\n.*14416/s, q);
  for (const q of [
    "this deadline is killing me",
    "when am I free tomorrow?",
    "cut my study time in half",
    "I'm dying to finish this project",
    "move my flexible tasks",
  ])
    assert.equal(crisisAnswer(q), null, q);
}

{
  // the Today box logs what already happened, and leaves plans as tasks
  const { parseQuickLog } = await import("@/lib/quick-log");
  assert.deepEqual(parseQuickLog("spent 250 on lunch"), {
    type: "expense",
    amount: 250,
    category: "Food",
    note: "lunch",
    currency: null,
  });
  assert.deepEqual(parseQuickLog("\u20b9120 uber to office"), {
    type: "expense",
    amount: 120,
    category: "Travel",
    note: "uber to office",
    currency: "INR",
  });
  assert.equal(parseQuickLog("bought shoes for 2499")?.type, "expense");
  assert.deepEqual(parseQuickLog("ran 30 min"), {
    type: "workout",
    kind: "Cardio",
    minutes: 30,
    note: null,
  });
  assert.equal((parseQuickLog("played badminton 1.5 hours") as { minutes: number }).minutes, 90);
  assert.deepEqual(parseQuickLog("had oats for breakfast 300 kcal 12g protein"), {
    type: "food",
    title: "Oats",
    calories: 300,
    protein: 12,
  });
  assert.equal((parseQuickLog("ate 2 rotis and dal") as { calories: unknown }).calories, null);
  for (const plan of [
    "Gym 6pm",
    "gym 45 min at 6pm",
    "Call mum tomorrow at 7",
    "Buy milk 50 rs",
    "Pay rent 15000 tomorrow",
    "had a meeting",
    "Read 30 pages",
    "Revise SQL joins",
  ])
    assert.equal(parseQuickLog(plan), null, plan);
}

{
  // fixed times on a rotation: every other week, and shifts that ignore the weekday
  const { blockOn, readRotation, rotationLabel } = await import("@/lib/scheduler");
  const weekly = { weekday: 1, rotation: null };
  assert.equal(blockOn(weekly, "2026-11-16"), true, "a Monday block on a Monday");
  assert.equal(blockOn(weekly, "2026-11-17"), false);
  // every other week from the week of 16 November
  const fortnight = {
    weekday: 1,
    rotation: { every: 14, on: 7, from: "2026-11-16", anyDay: false },
  };
  assert.equal(blockOn(fortnight, "2026-11-16"), true);
  assert.equal(blockOn(fortnight, "2026-11-23"), false, "the off week");
  assert.equal(blockOn(fortnight, "2026-11-30"), true);
  assert.equal(blockOn(fortnight, "2026-11-09"), false, "nothing before it starts");
  assert.equal(blockOn(fortnight, "2026-11-17"), false, "still only on its weekday");
  // two days on, two off, from Friday 13th, whatever the weekday
  const shift = { weekday: 5, rotation: { every: 4, on: 2, from: "2026-11-13", anyDay: true } };
  assert.deepEqual(
    ["2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18"].map((d) =>
      blockOn(shift, d),
    ),
    [true, true, false, false, true, true],
  );
  assert.equal(rotationLabel(shift.rotation), "2 days on, 2 off");
  assert.equal(rotationLabel(fortnight.rotation), "Every other week");
  assert.equal(rotationLabel(null), null);
  // anything malformed is read as every week, never as an error
  assert.equal(readRotation({ every: 1, on: 1, from: "2026-11-13" }), null);
  assert.equal(readRotation({ every: 4, on: 4, from: "2026-11-13" }), null);
  assert.equal(readRotation("nonsense"), null);
}

// what no longer fits today goes into tomorrow's free time, around its classes and plans
{
  const { spillOver } = await import("@/lib/scheduler");
  const TUE = "2026-11-10";
  const moved = spillOver(
    [
      task(MON, "22:00:00", "22:45:00", { id: "late" }),
      task(MON, "22:30:00", "23:30:00", { id: "later" }),
    ],
    TUE,
    [block(2, "07:00", "09:00")],
    [task(TUE, "09:05:00", "09:50:00", { id: "planned" })],
    "07:00",
    "23:00",
  );
  assert.deepEqual(moved, [
    { id: "late", date: TUE, start_time: "09:55", end_time: "10:40" },
    { id: "later", date: TUE, start_time: "10:45", end_time: "11:45" },
  ]);
  // a full next day still takes them, just without a time
  const full = spillOver(
    [task(MON, "22:00:00", "23:00:00", { id: "x" })],
    TUE,
    [block(2, "07:00", "23:00")],
    [],
    "07:00",
    "23:00",
  );
  assert.deepEqual(full, [{ id: "x", date: TUE, start_time: null, end_time: null }]);
}

// breathing room around classes, and none where travel already covers it
{
  const { withTravel } = await import("@/lib/scheduler");
  const padded = withTravel(
    [block(1, "09:00", "10:00"), block(1, "10:20", "11:00"), block(1, "13:00", "14:00")],
    0,
    15,
  ).filter((b) => b.title === "Buffer");
  assert.deepEqual(
    padded.map((b) => [b.start_time, b.end_time]),
    [
      ["08:45", "09:00"],
      ["10:00", "10:15"],
      ["10:15", "10:20"],
      ["11:00", "11:15"],
      ["12:45", "13:00"],
      ["14:00", "14:15"],
    ],
  );
  const withCommute = withTravel([block(1, "09:00", "10:00")], 30, 15);
  assert.deepEqual(
    withCommute.map((b) => b.title),
    ["Travel", "Class", "Travel"],
    "travel covers the ends of the day",
  );
}

// deep work goes in the focus hours, light jobs late, and a long task is split over gaps
{
  const { buildBriefing } = await import("@/lib/briefing");
  const plan = buildBriefing({
    date: MON,
    now: 7 * 60,
    tasks: [
      task(MON, null, null, { title: "Essay", category_key: "study", priority: 1 }),
      task(MON, null, null, { title: "Laundry", category_key: "chores", priority: 3 }),
    ],
    overdue: [],
    dayBlocks: [block(1, "08:00", "09:00"), block(1, "12:00", "17:00")],
    deadlines: [],
    balance: [],
    wake: "07:00",
    sleep: "22:00",
    name: (k) => k,
    usual: (t) => (t.category_key === "study" ? 60 : 30),
    windows: { focus: { from: 9 * 60, to: 12 * 60 }, lightFrom: 19 * 60 },
  }).plan.filter((b) => b.kind === "proposed");
  const at = (title: string) => plan.find((b) => b.title === title)?.start;
  assert.ok(at("Essay")! >= 9 * 60 && at("Essay")! < 12 * 60, "essay in the focus hours");
  assert.ok(at("Laundry")! >= 19 * 60, "laundry after the light-jobs time");

  const split = buildBriefing({
    date: MON,
    now: 7 * 60,
    tasks: [task(MON, null, null, { title: "Thesis", category_key: "study", priority: 1 })],
    overdue: [],
    dayBlocks: [block(1, "09:00", "10:00"), block(1, "11:30", "14:00"), block(1, "15:30", "22:00")],
    deadlines: [],
    balance: [],
    wake: "07:00",
    sleep: "22:00",
    name: (k) => k,
    usual: () => 180,
  }).plan.filter((b) => b.kind === "proposed");
  assert.ok(split.length >= 2, "a three hour task with no three hour gap is split");
  assert.equal(
    split.reduce((m, b) => m + b.end - b.start, 0),
    180,
    "the parts add up to the whole",
  );
  assert.deepEqual(
    split.map((b) => b.part?.n),
    split.map((_, i) => i + 1),
  );
}

// several exams: revision interleaves and the nearer exam is never starved
{
  const { planExams } = await import("@/lib/scheduler");
  const { sessions, short } = planExams({
    exams: [
      { id: "maths", title: "Maths", date: addDays(MON, 2), minutes: 180 },
      { id: "physics", title: "Physics", date: addDays(MON, 4), minutes: 180 },
    ],
    from: MON,
    blocks: [],
    tasksByDate: {},
    wake: "08:00",
    sleep: "22:00",
    dailyCap: 180,
    sessionMax: 60,
  });
  assert.deepEqual(short, {}, "everything fits");
  const first = sessions.filter((x) => x.date === MON).map((x) => x.examId);
  assert.ok(first.includes("maths") && first.includes("physics"), "both subjects on day one");
  assert.ok(
    sessions.every((x) => x.examId !== "maths" || x.date < addDays(MON, 2)),
    "no maths revision on or after the maths exam",
  );
  const minutes = (id: string) =>
    sessions
      .filter((x) => x.examId === id)
      .reduce((m, x) => m + toMinutes(x.end_time) - toMinutes(x.start_time), 0);
  assert.equal(minutes("maths"), 180);
  assert.equal(minutes("physics"), 180);
}

// a task that waits on another is planned after it, even when it ranks higher
{
  const { buildBriefing } = await import("@/lib/briefing");
  const draft = task(MON, null, null, { id: "draft", title: "Draft essay", priority: 3 });
  const submit = task(MON, null, null, {
    id: "submit",
    title: "Submit essay",
    priority: 1,
    depends_on: "draft",
  } as Partial<Task>);
  const call = task(MON, "18:00", "19:00", { id: "call", title: "Call tutor" });
  const notes = task(MON, null, null, {
    id: "notes",
    title: "Write up notes",
    depends_on: "call",
  } as Partial<Task>);
  const b = buildBriefing({
    date: MON,
    now: 8 * 60,
    tasks: [submit, draft, call, notes],
    overdue: [],
    dayBlocks: [],
    deadlines: [],
    balance: [],
    wake: "08:00",
    sleep: "22:00",
    name: (k) => k,
  });
  const at = (id: string) => b.plan.find((x) => x.task?.id === id);
  assert.ok(
    at("draft") && at("submit") && at("submit")!.start >= at("draft")!.end,
    "submit after draft",
  );
  assert.ok(at("notes") && at("notes")!.start >= 19 * 60 + 10, "notes after the fixed-time call");
}

// quick add: tags, priority, places, lengths, and repeats beyond every week
{
  const { parseQuickAdd } = await import("@/lib/quick-add");
  const { seriesOn, repeatLabel } = await import("@/lib/repeat");
  const FRI = "2026-10-30";
  const cats = [{ key: "study", name: "Study" }];
  const essay = parseQuickAdd("Essay draft 2h #study #thesis p1 @library", FRI, cats);
  assert.equal(essay.title, "Essay draft");
  assert.equal(essay.category, "study");
  assert.deepEqual(essay.tags, ["thesis", "library"]);
  assert.equal(essay.priority, 1);
  assert.equal(essay.estimate, 120);
  assert.equal(essay.start, null);
  assert.equal(parseQuickAdd("Call bank !!", FRI).priority, 2);
  assert.equal(
    parseQuickAdd("Gym 6pm for 90 min", FRI).estimate,
    null,
    "a timed task has its time",
  );

  const lab = parseQuickAdd("Lab report every other Thursday", FRI);
  assert.equal(lab.title, "Lab report");
  assert.deepEqual([lab.repeat, lab.everyWeeks, lab.nth], [[4], 2, null]);
  const fortnight = parseQuickAdd("Team sync every 3 weeks on mon 10am", FRI);
  assert.deepEqual(
    [fortnight.title, fortnight.repeat, fortnight.everyWeeks, fortnight.start],
    ["Team sync", [1], 3, "10:00"],
  );
  assert.deepEqual(parseQuickAdd("Review budget every other week", FRI).everyWeeks, 2);

  const rent = parseQuickAdd("Pay rent first Monday of the month", FRI);
  assert.deepEqual(
    [rent.title, rent.repeat, rent.nth, rent.date],
    ["Pay rent", [1], 1, "2026-11-02"],
  );
  const club = parseQuickAdd("Book club last friday", FRI);
  assert.deepEqual([club.repeat, club.nth, club.date], [[5], -1, "2026-10-30"]);

  // the dates those rules land on
  const every2 = { weekdays: [4], starts_on: "2026-11-05", every_weeks: 2 };
  assert.deepEqual(
    ["2026-11-05", "2026-11-12", "2026-11-19", "2026-11-26"].map((d) => seriesOn(every2, d)),
    [true, false, true, false],
  );
  const firstMon = { weekdays: [1], starts_on: "2026-11-02", nth_of_month: 1 };
  assert.deepEqual(
    ["2026-11-02", "2026-11-09", "2026-12-07", "2026-12-14"].map((d) => seriesOn(firstMon, d)),
    [true, false, true, false],
  );
  const lastFri = { weekdays: [5], starts_on: "2026-10-01", nth_of_month: -1 };
  assert.deepEqual(
    ["2026-10-23", "2026-10-30", "2026-11-27", "2026-11-20"].map((d) => seriesOn(lastFri, d)),
    [false, true, true, false],
  );
  assert.equal(repeatLabel([4], 2), "Every other Thu");
  assert.equal(repeatLabel([1], 1, 1), "First Monday of the month");
  assert.equal(repeatLabel([5], 1, -1), "Last Friday of the month");
  assert.equal(repeatLabel([1, 2, 3, 4, 5]), "Every weekday");
}

// grades: letters on two scales, typed letter marks, and a credit-weighted GPA
{
  const { gradePointAverage, letterFor, readMark } = await import("@/lib/academics");
  assert.deepEqual(letterFor(88, "4"), { letter: "B+", points: 3.3 });
  assert.deepEqual(letterFor(91, "10"), { letter: "O", points: 10 });
  assert.equal(readMark("b+", "4"), 87);
  assert.equal(readMark("72.5", "4"), 72.5);
  assert.equal(readMark("Z", "4"), null);
  assert.deepEqual(
    gradePointAverage(
      [
        { pct: 95, credits: 4 },
        { pct: 74, credits: 2 },
        { pct: null, credits: 3 },
      ],
      "4",
    ),
    { gpa: 3.33, credits: 6 },
  );
}

// course-site feeds: only those systems' links, never an internal or arbitrary address
{
  const { schoolFeedUrl } = await import("@/lib/calendar");
  const ok = [
    "https://myuni.instructure.com/feeds/calendars/user_abc123.ics",
    "webcal://canvas.school.edu/feeds/calendars/user_Xy9.ics",
    "https://moodle.college.ac.in/calendar/export_execute.php?userid=4&authtoken=x&preset_what=all",
    "https://learn.uni.brightspace.com/d2l/le/calendar/feed/user/feed.ics?token=t",
  ];
  for (const u of ok) assert.ok(schoolFeedUrl(u), u);
  const bad = [
    "http://myuni.instructure.com/feeds/calendars/user_abc.ics",
    "https://127.0.0.1/feeds/calendars/user_a.ics",
    "https://localhost/feeds/calendars/user_a.ics",
    "https://metadata.internal/feeds/calendars/user_a.ics",
    "https://example.com/anything.ics",
    "https://user:pw@x.instructure.com/feeds/calendars/user_a.ics",
    "https://x.instructure.com:8443/feeds/calendars/user_a.ics",
    "not a link",
  ];
  for (const u of bad) assert.equal(schoolFeedUrl(u), null, u);
}

// long documents go to the reader in parts that each fit one read
{
  const { splitDocument } = await import("@/lib/file-reader");
  const unit = (n: number) => `Unit ${n}\n${"x".repeat(30_000)}`;
  const text = Array.from({ length: 7 }, (_, i) => unit(i + 1)).join("\n\n");
  const parts = splitDocument(
    text,
    Array.from({ length: 19 }, (_, i) => `img${i}`),
  );
  const texts = parts.filter((p) => p.text);
  assert.ok(
    texts.every((p) => p.text.length <= 80_000),
    "a text part is too long",
  );
  assert.equal(texts.map((p) => p.text).join(""), text, "nothing lost or repeated");
  assert.ok(
    texts.slice(1).every((p) => p.text.startsWith("\n\nUnit")),
    "parts break between units",
  );
  assert.deepEqual(
    parts.filter((p) => p.images.length).map((p) => p.images.length),
    [8, 8, 3],
  );
  assert.deepEqual(splitDocument("", []), []);
}

// spending in another currency: noticed in quick log, converted, and the original kept
{
  const { parseQuickLog } = await import("@/lib/quick-log");
  const { codeOf, converted } = await import("@/lib/fx");
  const q = (t: string) => {
    const r = parseQuickLog(t);
    return r?.type === "expense" ? [r.amount, r.currency] : r;
  };
  assert.deepEqual(q("spent $12 on lunch"), [12, "USD"]);
  assert.deepEqual(q("10 euros coffee"), [10, "EUR"]);
  assert.deepEqual(q("paid 250 for groceries"), [250, null]);
  assert.deepEqual(q("₹80 chai"), [80, "INR"]);
  assert.equal(codeOf("₹"), "INR");
  assert.equal(codeOf("SGD"), "SGD");
  assert.deepEqual(converted(12, "USD", 83.25, "Lunch"), { amount: 999, note: "USD 12 · Lunch" });
}

// travelling: the fixed week moves by the time difference, across midnight where it must
{
  const { zoneOffset } = await import("@/lib/time");
  const { zoneShift } = await import("@/lib/modes");
  const { blocksForDate } = await import("@/lib/scheduler");
  assert.equal(zoneOffset("Asia/Kolkata", "2026-11-16"), 330);
  assert.equal(zoneOffset("Europe/London", "2026-07-01"), 60, "summer time counted");
  assert.equal(zoneOffset("Europe/London", "2026-12-01"), 0);
  const home = { homeZone: "Asia/Kolkata", zoneView: "local" as const };
  assert.equal(zoneShift(home, "2026-11-16", "Asia/Dubai"), -90);
  assert.equal(zoneShift(home, "2026-11-16", "Asia/Kolkata"), 0, "at home nothing moves");
  assert.equal(zoneShift({ ...home, zoneView: "home" }, "2026-11-16", "Asia/Dubai"), 0);
  assert.equal(zoneShift({ homeZone: null, zoneView: "local" }, "2026-11-16", "Asia/Dubai"), 0);
  // a Monday 09:00 class seen from Dubai is at 07:30; a Monday 00:30 one lands late on Sunday
  const MON16 = "2026-11-16";
  const week = [block(1, "09:00", "10:00"), block(1, "00:30", "01:30", "Night lab")];
  assert.deepEqual(
    blocksForDate(week, MON16, -90).map((b) => [b.title, b.start_time, b.end_time]),
    [["Class", "07:30", "08:30"]],
  );
  assert.deepEqual(
    blocksForDate(week, "2026-11-15", -90).map((b) => [b.title, b.start_time, b.end_time]),
    [["Night lab", "23:00", "23:59"]],
  );
  assert.equal(blocksForDate(week, MON16).length, 2, "no shift, as before");
}

// a goal over a month counts the whole month, and paces against the days gone
{
  const { computeBalance } = await import("@/lib/balance");
  const goal = {
    id: "g",
    category: "study",
    category_key: "study",
    target_value: 10,
    target_unit: "hours",
  } as Goal;
  const done = (date: string, s: string, e: string) =>
    task(date, s, e, { status: "done", category_key: "study", category: "study" });
  const [row] = computeBalance(
    [goal],
    [
      done("2026-11-02", "09:00", "11:00"),
      done("2026-11-20", "09:00", "10:00"),
      done("2026-10-31", "09:00", "12:00"),
    ],
    [],
    { today: "2026-11-16", range: { from: "2026-11-01", to: "2026-11-30" } },
  );
  assert.equal(row!.actual, 3, "October's hours left out, the whole of November counted");
  assert.equal(row!.expected, 5, "half the month gone, half the target expected");
  assert.equal(row!.daysLeft, 15);
}

// database and connection errors read as plain sentences; DayFlow's own messages pass through
{
  const { friendlyError } = await import("@/lib/errors");
  const f = (code: string, message: string) => friendlyError({ code, message });
  assert.equal(
    f("23505", 'duplicate key value violates unique constraint "x"'),
    "That's already saved.",
  );
  assert.match(
    f("42501", 'new row violates row-level security policy for table "tasks"'),
    /don't have access/,
  );
  assert.match(friendlyError({ message: "TypeError: Failed to fetch" }), /connection dropped/);
  assert.match(f("PGRST301", "JWT expired"), /sign-in has run out/);
  assert.equal(
    f("P0001", "A task can only wait on another of your own tasks"),
    "A task can only wait on another of your own tasks",
  );
  assert.match(f("22P02", 'invalid input syntax for type uuid: "x"'), /values isn't allowed/);
  assert.equal(
    friendlyError({ message: 'column "x" does not exist' }),
    "Something went wrong there. Try again.",
  );
  assert.equal(
    friendlyError({
      message: "That isn't a Canvas, Moodle, Blackboard or Brightspace calendar link.",
    }),
    "That isn't a Canvas, Moodle, Blackboard or Brightspace calendar link.",
  );
}

// tasks on a trip: home tasks move into local time; ones set while away stay put
{
  const { localTask, zoneForNewTimes, viewingZone } = await import("@/lib/zone");
  const away = { homeZone: "Asia/Kolkata", zoneView: "local" as const };
  const gym = { date: "2026-11-16", start_time: "18:00:00", end_time: "19:00:00", zone: null };
  assert.deepEqual(localTask(gym, away, "Asia/Dubai"), {
    ...gym,
    start_time: "16:30",
    end_time: "17:30",
  });
  assert.deepEqual(
    localTask(gym, { ...away, zoneView: "home" }, "Asia/Dubai"),
    gym,
    "home times chosen",
  );
  assert.deepEqual(localTask(gym, away, "Asia/Kolkata"), gym, "at home nothing moves");
  const there = { ...gym, zone: "Asia/Dubai" };
  assert.deepEqual(localTask(there, away, "Asia/Dubai"), there, "set while away, shown as set");
  assert.deepEqual(
    localTask(there, away, "Asia/Kolkata"),
    { ...there, start_time: "19:30", end_time: "20:30" },
    "back home, it shows in home time",
  );
  const early = { date: "2026-11-16", start_time: "00:30:00", end_time: "01:00:00", zone: null };
  assert.deepEqual(localTask(early, away, "Asia/Dubai"), {
    ...early,
    date: "2026-11-15",
    start_time: "23:00",
    end_time: "23:30",
  });
  assert.equal(zoneForNewTimes(away, "Asia/Dubai"), "Asia/Dubai");
  assert.equal(zoneForNewTimes(away, "Asia/Kolkata"), null);
  assert.equal(zoneForNewTimes({ ...away, zoneView: "home" }, "Asia/Dubai"), null);
  assert.equal(viewingZone({ homeZone: null, zoneView: "local" }, "Asia/Dubai"), null);
}

// a plain message never hides what kind of error it was: retries and kept changes rely on it
{
  const { dbError, isAuthError, isNetworkError } = await import("@/lib/errors");
  const dropped = dbError({ message: "TypeError: Failed to fetch" });
  assert.match(dropped.message, /connection dropped/);
  assert.ok(isNetworkError(dropped), "a dropped connection is still retried");
  const expired = dbError({ code: "PGRST301", message: "JWT expired" });
  assert.match(expired.message, /sign-in has run out/);
  assert.ok(isAuthError(expired), "an expired sign-in still keeps the change");
  assert.ok(!isAuthError(dbError({ code: "23505", message: "duplicate key" })));
  assert.ok(!isNetworkError(dbError({ code: "23505", message: "duplicate key" })));
}

console.log("planner checks passed");

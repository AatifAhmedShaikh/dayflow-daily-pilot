import type { Json } from "@/integrations/supabase/types";
import type { Pronouns } from "@/lib/personal";
import { readAlarms, type Alarm } from "@/lib/alarms";
import type { HeatmapActivity } from "@/lib/analytics";
import { readYearCalendars, type YearCalendar } from "@/lib/year-calendar";
import { deviceZone, weekdayOf, zoneOffset } from "@/lib/time";
import { readStopwatch, type Stopwatch } from "@/lib/stopwatch";

/** An intention over a month, or a stretch of dates such as a term. */
export type LongGoal = {
  id: string;
  categoryKey: string;
  unit: "hours" | "sessions";
  target: number;
  period: "month" | "custom";
  from?: string;
  to?: string;
  /** what the stretch is called, such as "Autumn term" */
  label?: string;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type Mode = "general" | "study" | "builder" | "training" | "planning";
export type ThemeName = "light" | "calm" | "dark" | "contrast" | "sakura";

/** What someone does, asked at setup. Only students see Academics, marks and grades. */
export const WHO = [
  { key: "student", label: "Student" },
  { key: "teacher", label: "Teacher" },
  { key: "professional", label: "Working professional" },
  { key: "business", label: "Own business" },
  { key: "home", label: "Parent or homemaker" },
  { key: "other", label: "Something else" },
] as const;
export type Who = (typeof WHO)[number]["key"];

/** Optional, asked at setup; it also sets how DayFlow refers to them unless they choose. */
export const GENDERS = [
  { key: "woman", label: "Woman", pronouns: "she" },
  { key: "man", label: "Man", pronouns: "he" },
  { key: "nonbinary", label: "Non-binary", pronouns: "they" },
  { key: "unsaid", label: "Rather not say", pronouns: null },
] as const;
export type Gender = (typeof GENDERS)[number]["key"];

/** What a week can be built around. Someone can pick several, or none. */
export const WEEK_FILLS: { key: string; label: string }[] = [
  { key: "classes", label: "Classes" },
  { key: "job", label: "A job" },
  { key: "shifts", label: "Shifts" },
  { key: "home", label: "Running a home" },
  { key: "business", label: "My own business" },
  { key: "own", label: "My own time" },
];

export const MODES: { key: Mode; label: string; blurb: string }[] = [
  // the keys stay as they were saved; only the names people see changed
  { key: "general", label: "Everything", blurb: "The whole day at once." },
  { key: "study", label: "Learning", blurb: "Courses, exams, deadlines and revision." },
  { key: "builder", label: "Deep work", blurb: "Projects, focus sessions and milestones." },
  { key: "training", label: "Health", blurb: "Workouts, recovery and how you feel." },
  { key: "planning", label: "Planning", blurb: "Your week, your goals and the weekly review." },
];

/** Which parts of Today each mode keeps; "Everything" shows all of them. */
const SECTIONS = {
  exam: ["study"],
  mood: ["training", "planning"],
  log: ["training"],
} satisfies Record<string, Mode[]>;

export const shows = (mode: Mode, section: keyof typeof SECTIONS) =>
  mode === "general" || (SECTIONS[section] as Mode[]).includes(mode);

export const THEMES: { key: ThemeName; label: string }[] = [
  { key: "light", label: "Paper (light)" },
  { key: "calm", label: "Calm" },
  { key: "dark", label: "Dark" },
  { key: "contrast", label: "High contrast" },
  { key: "sakura", label: "Sakura (cherry blossom)" },
];

export type HeatmapConfig = {
  id: string;
  activity: HeatmapActivity;
  colour: string;
  weeks: number;
};

export type ConnectedCalendar = { url: string; name: string | null; enabled: boolean };

export type UiPrefs = {
  mode: Mode;
  theme: ThemeName | "auto";
  darkFrom: string;
  darkUntil: string;
  modeThemes: Partial<Record<Mode, ThemeName>>;
  focusTheme: ThemeName | null;
  heatmaps: HeatmapConfig[];
  /** someone's own Google Calendar, read through its private iCal address */
  calendar: ConnectedCalendar | null;
  outlook: ConnectedCalendar | null;
  /** office and academic calendars uploaded for the whole year */
  yearCalendars: YearCalendar[];
  /** whose public holidays and festivals to show; null = detect from the device, "off" = none */
  holidays: { country: string; festivals: boolean } | null;
  alarms: Alarm[];
  /** events to be notified about the moment they start (see alertKey) */
  alerts: string[];
  /** a line they set for the day, shown under the greeting */
  intention: { date: string; text: string } | null;
  /** earlier days' intentions, newest first, the last 365 */
  intentions: { date: string; text: string }[];
  /** things to do one day, with no date yet */
  someday: { id: string; title: string }[];
  /** what fills their week, from setup (keys of WEEK_FILLS) */
  fills: string[];
  /** checklists that show up on Today at a part of the day, by checklist title */
  routines: Routine[];
  /** achievements and XP: shown at all, and whether unlocking one pops up a note */
  rewards: { on: boolean; notify: boolean };
  /** the stopwatch, so it carries on on another device */
  stopwatch: Stopwatch | null;
  /** the meals planned each day, in order: the usual four, or their own */
  mealSlots: string[];
  /** timetables shared with them that they follow: the classes added from each, by key */
  linkedTimetables: { token: string; name: string; keys: string[] }[];
  /** different waking hours on Saturday and Sunday; the same as the week when unset */
  weekendHours: { wake: string; sleep: string } | null;
  /** days off, any number of them: routines rest unless they're set to run on vacation */
  vacations: { from: string; to: string }[];
  /** how they'd like to be referred to, if they've said */
  pronouns: Pronouns | null;
  /** what they do, from setup; null for people who set up before it was asked */
  who: Who | null;
  gender: Gender | null;
  /** minutes of travel before the first class and after the last one */
  commute: number;
  /** when something runs over, move the rest of the day without asking first */
  autoReplan: boolean;
  /** minutes kept free around each class or meeting, for getting from one place to the next */
  buffer: number;
  /** when deep work goes best; plans put study and work here first */
  focusHours: { from: string; to: string } | null;
  /** from this time, only light jobs get planned */
  lightFrom: string | null;
  /** how grades turn into letters and grade points */
  gradeScale: "4" | "10";
  /** the time zone the fixed week is set in; noted once from the device */
  homeZone: string | null;
  /** away from home: show the fixed week in local time, or keep home times */
  zoneView: "local" | "home";
  /** intentions longer than a week: this month, or a stretch such as a term */
  longGoals: LongGoal[];
  /** rough location for the weather on Today, when switched on */
  weather: { lat: number; lon: number } | null;
  money: MoneyPrefs;
  /** what the week's workouts are: a kind per weekday, or "rest" */
  fitnessPlan: Record<string, string>;
  /** daily calories and protein to aim for, if set */
  nutrition: { calories: number | null; protein: number | null };
  /** what they're training towards, for exercise ideas and a protein target */
  fitnessGoal: FitnessGoal | null;
  /** rewards someone set for themselves, claimed with XP */
  rewardsList: { id: string; title: string; xp: number; claimed: string | null }[];
};

export type Routine = {
  title: string;
  when: "morning" | "afternoon" | "evening";
  days: number[];
  /** which kinds of day it runs on; unset = normal days and exam weeks */
  during?: ("normal" | "exams" | "vacation")[];
  /** set aside until resumed */
  paused?: boolean;
  /** a date it's skipped on */
  skip?: string;
  /** moved to another part of one day, just for that day */
  moved?: { date: string; when: "morning" | "afternoon" | "evening" };
  /** a nudge when a step's time is up; on unless switched off */
  remind?: boolean;
  /** the day it was first put on Today, so history starts there */
  since?: string;
  /** the checklist it runs, by group, so renaming it doesn't lose the routine */
  list?: string;
};
const WHEN = ["morning", "afternoon", "evening"];
const KINDS = ["normal", "exams", "vacation"];

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function readUi(raw: Json | undefined | null): UiPrefs {
  const r = (
    raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
  ) as Partial<UiPrefs> & {
    /** before there could be several */
    vacation?: { from: string; to: string } | null;
  };
  return {
    mode: MODES.some((m) => m.key === r.mode) ? (r.mode as Mode) : "general",
    theme: r.theme ?? "light",
    darkFrom: r.darkFrom ?? "20:00",
    darkUntil: r.darkUntil ?? "07:00",
    modeThemes: r.modeThemes ?? {},
    focusTheme: r.focusTheme ?? null,
    heatmaps: Array.isArray(r.heatmaps) ? r.heatmaps : [],
    calendar: typeof r.calendar?.url === "string" ? r.calendar : null,
    outlook: typeof r.outlook?.url === "string" ? r.outlook : null,
    yearCalendars: readYearCalendars(r.yearCalendars),
    intention: typeof r.intention?.text === "string" ? r.intention : null,
    intentions: (Array.isArray(r.intentions) ? r.intentions : [])
      .filter((x) => typeof x?.text === "string" && typeof x?.date === "string" && ISO.test(x.date))
      .slice(0, 365),
    holidays: typeof r.holidays?.country === "string" ? r.holidays : null,
    alarms: readAlarms(r.alarms),
    alerts: Array.isArray(r.alerts) ? r.alerts.filter((k) => typeof k === "string") : [],
    fills: Array.isArray(r.fills) ? r.fills.filter((k) => WEEK_FILLS.some((f) => f.key === k)) : [],
    someday: Array.isArray(r.someday)
      ? r.someday.filter((x) => typeof x?.id === "string" && typeof x?.title === "string")
      : [],
    rewards: { on: r.rewards?.on !== false, notify: r.rewards?.notify !== false },
    money: readMoney(r.money),
    fitnessPlan:
      r.fitnessPlan && typeof r.fitnessPlan === "object" && !Array.isArray(r.fitnessPlan)
        ? Object.fromEntries(
            Object.entries(r.fitnessPlan).filter(
              ([k, v]) => /^[0-6]$/.test(k) && typeof v === "string" && v.length <= 40,
            ),
          )
        : {},
    nutrition: {
      calories:
        typeof r.nutrition?.calories === "number" && r.nutrition.calories > 0
          ? r.nutrition.calories
          : null,
      protein:
        typeof r.nutrition?.protein === "number" && r.nutrition.protein > 0
          ? r.nutrition.protein
          : null,
    },
    fitnessGoal: readFitnessGoal(r.fitnessGoal),
    rewardsList: Array.isArray(r.rewardsList)
      ? r.rewardsList.filter(
          (x) =>
            typeof x?.id === "string" && typeof x?.title === "string" && typeof x?.xp === "number",
        )
      : [],
    weather:
      typeof r.weather?.lat === "number" && typeof r.weather?.lon === "number" ? r.weather : null,
    commute:
      typeof r.commute === "number" && r.commute >= 0 && r.commute <= 180
        ? Math.round(r.commute)
        : 0,
    autoReplan: r.autoReplan === true,
    gradeScale: r.gradeScale === "4" ? "4" : "10",
    homeZone:
      typeof r.homeZone === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(r.homeZone)
        ? r.homeZone
        : null,
    zoneView: r.zoneView === "home" ? "home" : "local",
    longGoals: Array.isArray(r.longGoals)
      ? r.longGoals
          .filter(
            (g) =>
              typeof g?.id === "string" &&
              typeof g?.categoryKey === "string" &&
              (g?.unit === "hours" || g?.unit === "sessions") &&
              typeof g?.target === "number" &&
              g.target > 0 &&
              (g?.period === "month" ||
                (g?.period === "custom" &&
                  DAY.test(g?.from ?? "") &&
                  DAY.test(g?.to ?? "") &&
                  g.from! <= g.to!)),
          )
          .slice(0, 12)
      : [],
    buffer:
      typeof r.buffer === "number" && r.buffer >= 0 && r.buffer <= 60 ? Math.round(r.buffer) : 0,
    focusHours:
      typeof r.focusHours?.from === "string" &&
      typeof r.focusHours?.to === "string" &&
      /^\d{2}:\d{2}$/.test(r.focusHours.from) &&
      /^\d{2}:\d{2}$/.test(r.focusHours.to) &&
      r.focusHours.from < r.focusHours.to
        ? { from: r.focusHours.from, to: r.focusHours.to }
        : null,
    lightFrom:
      typeof r.lightFrom === "string" && /^\d{2}:\d{2}$/.test(r.lightFrom) ? r.lightFrom : null,
    pronouns:
      r.pronouns === "he" || r.pronouns === "she" || r.pronouns === "they" ? r.pronouns : null,
    who: WHO.some((w) => w.key === r.who) ? (r.who as Who) : null,
    gender: GENDERS.some((g) => g.key === r.gender) ? (r.gender as Gender) : null,
    stopwatch: readStopwatch(r.stopwatch),
    mealSlots: (() => {
      const list = (Array.isArray(r.mealSlots) ? r.mealSlots : [])
        .filter((x): x is string => typeof x === "string" && /^[a-z0-9][a-z0-9 '-]{0,29}$/.test(x))
        .filter((x, i, all) => all.indexOf(x) === i)
        .slice(0, 8);
      return list.length ? list : ["breakfast", "lunch", "snack", "dinner"];
    })(),
    linkedTimetables: (Array.isArray(r.linkedTimetables) ? r.linkedTimetables : [])
      .filter(
        (x) =>
          typeof x?.token === "string" &&
          /^[0-9a-f]{64}$/.test(x.token) &&
          typeof x.name === "string" &&
          Array.isArray(x.keys),
      )
      .map((x) => ({
        token: x.token,
        name: x.name.slice(0, 80),
        keys: x.keys.filter((k) => typeof k === "string").slice(0, 300),
      }))
      .slice(0, 10),
    weekendHours:
      typeof r.weekendHours?.wake === "string" &&
      typeof r.weekendHours?.sleep === "string" &&
      /^\d{2}:\d{2}$/.test(r.weekendHours.wake) &&
      /^\d{2}:\d{2}$/.test(r.weekendHours.sleep)
        ? { wake: r.weekendHours.wake, sleep: r.weekendHours.sleep }
        : null,
    // one vacation was kept before there could be several; it joins the list
    vacations: [...(Array.isArray(r.vacations) ? r.vacations : []), r.vacation]
      .filter(
        (v): v is { from: string; to: string } =>
          typeof v?.from === "string" &&
          typeof v?.to === "string" &&
          ISO.test(v.from) &&
          ISO.test(v.to) &&
          v.to >= v.from,
      )
      .map((v) => ({ from: v.from, to: v.to }))
      .filter((v, i, all) => all.findIndex((x) => x.from === v.from && x.to === v.to) === i)
      .sort((x, y) => x.from.localeCompare(y.from)),
    routines: Array.isArray(r.routines)
      ? r.routines
          .filter(
            (x) => typeof x?.title === "string" && WHEN.includes(x?.when) && Array.isArray(x?.days),
          )
          .map((x) => ({
            title: x.title,
            when: x.when,
            days: x.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
            ...(Array.isArray(x.during)
              ? { during: x.during.filter((k) => KINDS.includes(k)) }
              : {}),
            ...(x.paused === true ? { paused: true } : {}),
            ...(typeof x.skip === "string" ? { skip: x.skip } : {}),
            ...(typeof x.moved?.date === "string" && WHEN.includes(x.moved?.when)
              ? { moved: { date: x.moved.date, when: x.moved.when } }
              : {}),
            ...(x.remind === false ? { remind: false } : {}),
            ...(typeof x.since === "string" ? { since: x.since } : {}),
            ...(typeof x.list === "string" && /^[0-9a-f-]{36}$/.test(x.list)
              ? { list: x.list }
              : {}),
          }))
      : [],
  };
}

const minute = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Focus session beats mode, mode beats the time-of-day rule. */
export function resolveTheme(
  ui: UiPrefs,
  at: { minute: number; focusRunning: boolean },
): ThemeName {
  if (at.focusRunning && ui.focusTheme) return ui.focusTheme;
  const forMode = ui.modeThemes[ui.mode];
  if (forMode) return forMode;
  if (ui.theme !== "auto") return ui.theme;
  const from = minute(ui.darkFrom);
  const until = minute(ui.darkUntil);
  const dark =
    from < until ? at.minute >= from && at.minute < until : at.minute >= from || at.minute < until;
  return dark ? "dark" : "light";
}

/** Which part of the day a minute falls in, given when someone wakes and sleeps. */
export function partOfDay(at: number, wake: string, sleep: string): Routine["when"] | null {
  // a bedtime after midnight means the evening runs to the end of the day
  const end = minute(sleep) > minute(wake) ? minute(sleep) : 24 * 60;
  if (at < minute(wake) || at >= end) return null;
  return at < 12 * 60 ? "morning" : at < 17 * 60 ? "afternoon" : "evening";
}

/** Currency, a monthly budget, limits per spending category and savings goals. */
export type MoneyPrefs = {
  currency: string;
  budget: number | null;
  /** what to spend in a day, at most */
  daily: number | null;
  /** the day the budget month starts, such as payday; 1 is the calendar month */
  startDay: number;
  limits: Record<string, number>;
  savings: { id: string; title: string; target: number; saved: number; by?: string }[];
};

function readMoney(raw: unknown): MoneyPrefs {
  const m = (raw && typeof raw === "object" ? raw : {}) as Partial<MoneyPrefs>;
  return {
    currency: typeof m.currency === "string" && m.currency.length <= 4 ? m.currency : "₹",
    budget: typeof m.budget === "number" && m.budget > 0 ? m.budget : null,
    daily: typeof m.daily === "number" && m.daily > 0 ? m.daily : null,
    startDay:
      typeof m.startDay === "number" && m.startDay >= 1 && m.startDay <= 28
        ? Math.round(m.startDay)
        : 1,
    limits:
      m.limits && typeof m.limits === "object"
        ? Object.fromEntries(
            Object.entries(m.limits).filter(([, v]) => typeof v === "number" && v > 0),
          )
        : {},
    savings: Array.isArray(m.savings)
      ? m.savings.filter(
          (x) =>
            typeof x?.id === "string" &&
            typeof x?.title === "string" &&
            typeof x?.target === "number" &&
            typeof x?.saved === "number",
        )
      : [],
  };
}

export type FitnessGoal = {
  kind: "lose" | "muscle" | "fitter" | "maintain";
  /** kilograms now and the goal, when it's about weight */
  weight: number | null;
  target: number | null;
};

function readFitnessGoal(raw: unknown): FitnessGoal | null {
  const g = (raw && typeof raw === "object" ? raw : null) as Partial<FitnessGoal> | null;
  if (!g || !["lose", "muscle", "fitter", "maintain"].includes(g.kind as string)) return null;
  const kg = (v: unknown) => (typeof v === "number" && v >= 25 && v <= 300 ? v : null);
  return { kind: g.kind as FitnessGoal["kind"], weight: kg(g.weight), target: kg(g.target) };
}

/**
 * Minutes to move the fixed week by on a date: the difference between where the device is
 * and the timetable's home zone, unless they're the same or home times were chosen.
 */
export function zoneShift(
  ui: Pick<UiPrefs, "homeZone" | "zoneView">,
  date: string,
  here = deviceZone(),
): number {
  if (!ui.homeZone || ui.zoneView === "home" || ui.homeZone === here) return 0;
  return zoneOffset(here, date) - zoneOffset(ui.homeZone, date);
}

/** Intentions with the one being replaced kept, when it was for an earlier day. */
export function keepIntention(
  ui: Pick<UiPrefs, "intention" | "intentions">,
  date: string,
): UiPrefs["intentions"] {
  const was = ui.intention;
  if (!was || was.date === date) return ui.intentions;
  return [was, ...ui.intentions.filter((x) => x.date !== was.date)].slice(0, 365);
}

/** The intention someone set for a date, if they did. */
export function intentionOn(ui: Pick<UiPrefs, "intention" | "intentions">, date: string) {
  return ui.intention?.date === date
    ? ui.intention.text
    : (ui.intentions.find((x) => x.date === date)?.text ?? null);
}

/** Waking hours on a date: the weekend ones on Saturday and Sunday, when they're set. */
export function hoursOn(
  week: { wake: string; sleep: string },
  ui: Pick<UiPrefs, "weekendHours">,
  date: string,
): { wake: string; sleep: string } {
  const d = weekdayOf(date);
  return ui.weekendHours && (d === 0 || d === 6) ? ui.weekendHours : week;
}

import type { Deadline } from "@/lib/api";
import { isCalendarBlock } from "@/lib/calendar";
import type { TimelineEntry } from "@/lib/scheduler";
import { WEEKDAY_FULL, addDays, daysUntil, fromMinutes, weekdayOf } from "@/lib/time";

/** Remembered on this device so sign-in and loading screens can greet you. */
export const REMEMBERED_NAME = "dayflow:name";

/** What DayFlow calls you: the name you chose, else your first name. */
export function callName(
  profile?: { name?: string | null; preferred_name?: string | null } | null,
): string {
  return (profile?.preferred_name?.trim() || profile?.name?.trim().split(/\s+/)[0] || "").slice(
    0,
    40,
  );
}

export function greetingLine(minute: number, name: string): string {
  const who = name ? `, ${name}` : "";
  if (minute < 4 * 60) return `Still up${who}?`;
  if (minute < 6 * 60) return `Up early${who}`;
  if (minute < 12 * 60) return `Good morning${who}`;
  if (minute < 17 * 60) return `Good afternoon${who}`;
  if (minute < 22 * 60) return `Good evening${who}`;
  return name ? `Winding down, ${name}?` : "Winding down?";
}

/**
 * How Ask DayFlow opens: "Good evening, Aatif. How may I assist you today?". Between half
 * past one and four in the morning it has a quieter question instead.
 */
export function askGreeting(minute: number, name: string, pronouns?: Pronouns | null): string {
  if (minute >= 90 && minute < 4 * 60) {
    const hero = pronouns === "he" ? "Batman" : pronouns === "she" ? "Batwoman" : "caped crusader";
    return `What keeps you awake, ${hero}?`;
  }
  const part =
    minute >= 4 * 60 && minute < 12 * 60
      ? "morning"
      : minute >= 12 * 60 && minute < 17 * 60
        ? "afternoon"
        : "evening";
  return `Good ${part}${name ? `, ${name}` : ""}. How may I assist you today?`;
}

/** How someone likes to be referred to; only ever what they chose, never guessed. */
export type Pronouns = "he" | "she" | "they";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * "2 classes, 1 event and 1 task". Fixed times are "classes" for someone who has classes
 * and "commitments" for everyone else.
 */
export function countPhrase(classes: number, tasks: number, events = 0, student = true): string {
  const parts = [
    classes && (student ? plural(classes, "class", "classes") : plural(classes, "commitment")),
    events && plural(events, "event"),
    tasks && plural(tasks, "task"),
  ].filter(Boolean);
  return parts.length > 1
    ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
    : `${parts[0] ?? ""}`;
}

/** One or two plain sentences about the rest of your day, for the top of Today. */
export function daySummary(args: {
  entries: TimelineEntry[];
  now: number;
  date: string;
  deadlines: Deadline[];
  /** false for someone with no classes, so their fixed times aren't called classes */
  student?: boolean;
}): string {
  const student = args.student ?? true;
  const solid = args.entries.filter((e) => e.kind === "fixed" || e.kind === "task");
  const tasks = solid.filter((e) => e.kind === "task");
  const done = tasks.filter((e) => e.status === "done").length;
  const ahead = solid.filter(
    (e) => e.status !== "done" && e.status !== "skipped" && (e.anytime || e.end > args.now),
  );
  const weekday = weekdayOf(args.date);
  const parts: string[] = [];

  if (!solid.length) {
    parts.push(
      weekday === 0 || weekday === 6
        ? `${student ? "No classes" : "Nothing fixed"} today. Enjoy your ${WEEKDAY_FULL[weekday]}.`
        : "Nothing's fixed today, so the day is yours to shape.",
    );
  } else if (!ahead.length) {
    parts.push(
      tasks.length && done === tasks.length
        ? "Everything on today's list is done. Nice work."
        : "That's everything scheduled for today.",
    );
  } else {
    const events = ahead.filter((e) => e.block && isCalendarBlock(e.block)).length;
    const classes = ahead.filter((e) => e.kind === "fixed").length - events;
    const next = ahead.find((e) => !e.anytime && e.start > args.now);
    parts.push(
      `${countPhrase(classes, ahead.length - classes - events, events, student)} left today.`,
    );
    if (next) parts.push(`Next up: ${next.title} at ${fromMinutes(next.start)}.`);
    if (done) parts.push(`You've already finished ${plural(done, "thing")}.`);
  }

  const exam = args.deadlines
    .filter((d) => d.type === "exam")
    .map((d) => ({ d, away: daysUntil(d.date, args.date) }))
    .filter((x) => x.away >= 0 && x.away <= 7)
    .sort((a, b) => a.away - b.away)[0];
  if (exam) {
    parts.push(
      exam.away === 0
        ? `${exam.d.title} is today. Good luck.`
        : exam.away === 1
          ? `${exam.d.title} is tomorrow.`
          : `${exam.d.title} is in ${exam.away} days.`,
    );
  }
  return parts.join(" ");
}

/** The little line you get when you tick something off. */
export function cheer(done: number, total: number, name: string): string {
  const who = name ? `, ${name}` : "";
  if (total && done >= total) return `That's everything for today${who}. Well done.`;
  if (done === 1) return `First one done${who}. ${total - done} to go.`;
  return `Nice one${who}. ${done} of ${total} done today.`;
}

/** Days in a row with at least one thing finished. Today joins the run once something's done. */
export function streakDays(tasks: { date: string; status: string }[], today: string): number {
  const done = new Set(tasks.filter((t) => t.status === "done").map((t) => t.date));
  let n = 0;
  for (let d = done.has(today) ? today : addDays(today, -1); done.has(d); d = addDays(d, -1)) n++;
  return n;
}

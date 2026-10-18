import type { Deadline } from "@/lib/api";
import type { TimelineEntry } from "@/lib/scheduler";
import { WEEKDAY_FULL, daysUntil, fromMinutes, weekdayOf } from "@/lib/time";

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

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 classes and 1 task" */
export function countPhrase(classes: number, tasks: number): string {
  return [classes && plural(classes, "class", "classes"), tasks && plural(tasks, "task")]
    .filter(Boolean)
    .join(" and ");
}

/** One or two plain sentences about the rest of your day, for the top of Today. */
export function daySummary(args: {
  entries: TimelineEntry[];
  now: number;
  date: string;
  deadlines: Deadline[];
}): string {
  const solid = args.entries.filter((e) => e.kind === "fixed" || e.kind === "task");
  const tasks = solid.filter((e) => e.kind === "task");
  const done = tasks.filter((e) => e.status === "done").length;
  const ahead = solid.filter(
    (e) => e.status !== "done" && e.status !== "skipped" && e.end > args.now,
  );
  const weekday = weekdayOf(args.date);
  const parts: string[] = [];

  if (!solid.length) {
    parts.push(
      weekday === 0 || weekday === 6
        ? `No classes today. Enjoy your ${WEEKDAY_FULL[weekday]}.`
        : "Nothing's fixed today, so the day is yours to shape.",
    );
  } else if (!ahead.length) {
    parts.push(
      tasks.length && done === tasks.length
        ? "Everything on today's list is done. Nice work."
        : "That's everything scheduled for today.",
    );
  } else {
    const classes = ahead.filter((e) => e.kind === "fixed").length;
    const next = ahead.find((e) => e.start > args.now);
    parts.push(
      `${countPhrase(classes, ahead.length - classes)} left today${
        next ? ` — next up: ${next.title} at ${fromMinutes(next.start)}` : ""
      }.`,
    );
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

import { fmtDuration } from "@/lib/time";

/** One day as Ask DayFlow sees it (built in ask.functions.ts). */
export type AskDay = {
  date: string;
  weekday: string | undefined;
  fixed: { title: string; from: string; to: string }[];
  tasks: {
    id: string;
    title: string;
    from: string | null;
    anytime: boolean;
    status: string;
    priority: number;
    deadline: string | null;
    postponed: number;
  }[];
  free_slots: { from: string; to: string; minutes: number }[];
};

const CRISIS =
  /\b(kill(ing)? myself|suicid\w*|end(ing)? my life|take my (own )?life|want(ed)? to die|wanna die|self[- ]?harm\w*|hurt(ing)? myself|cut(ting)? myself|don'?t want to (live|be alive|be here any ?more)|no reason to live|better off dead|better off without me)\b/i;

/**
 * When someone tells a planner they're thinking of harming themselves, the plan can wait.
 * This is answered by DayFlow itself, never left to the AI, and never counts as a message.
 */
export function crisisAnswer(question: string): string | null {
  if (!CRISIS.test(question.replace(/[\u2018\u2019]/g, "'"))) return null;
  return [
    "I'm really sorry you're feeling this way, and I'm glad you said it. I'm only a planner, so I'm not the right help for this, but you don't have to carry it alone.",
    "- If you might act on these thoughts, or you're in danger, call your local emergency number now.",
    "- Talk to someone you trust today, or a crisis line. In India, Tele-MANAS is free at any hour on 14416. Elsewhere, findahelpline.com lists lines near you.",
    "Your plans can wait. I'm here for them whenever you're ready.",
  ].join("\n");
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Answers the everyday questions straight from the plan, for when the AI is slow or down:
 * when am I free, what to focus on, what a day looks like, and moving flexible tasks.
 * Same shape as the AI's reply, so the same checks apply to anything it proposes.
 */
export function localAnswer(question: string, days: AskDay[]) {
  const q = question.toLowerCase();
  const [today, tomorrow] = days;
  if (!today) return { answer: "I couldn't read your plan just now. Try again in a moment." };

  // which day the question is about
  const named = days.find((d) => d.weekday && q.includes(d.weekday.toLowerCase()));
  const day = q.includes("tomorrow") && tomorrow ? tomorrow : (named ?? today);
  const label = day === today ? "today" : day === tomorrow ? "tomorrow" : `on ${day.weekday}`;
  const open = (d: AskDay) => d.tasks.filter((t) => t.status === "planned");

  if (/\b(move|push|shift)\b/.test(q) && /flexib|any ?time|tomorrow/.test(q)) {
    const flexible = open(today).filter((t) => t.anytime && !t.deadline);
    if (!flexible.length || !tomorrow)
      return { answer: "There's nothing flexible left today to move." };
    return {
      answer: `I can move ${plural(flexible.length, "flexible task")} to tomorrow: ${flexible.map((t) => t.title).join(", ")}.`,
      move: flexible.map((t) => ({ task_id: t.id, date: tomorrow.date, start: null })),
    };
  }

  if (/\bfree\b|when am i|available|gap/.test(q)) {
    if (!day.free_slots.length) return { answer: `You don't have free time left ${label}.` };
    const total = day.free_slots.reduce((s, g) => s + g.minutes, 0);
    return {
      answer: [
        `You have ${fmtDuration(total)} free ${label}:`,
        ...day.free_slots.map((g) => `- ${g.from} to ${g.to} (${fmtDuration(g.minutes)})`),
      ].join("\n"),
    };
  }

  if (/focus|priorit|what should i|first|next/.test(q)) {
    const ranked = [...open(day)].sort(
      (a, b) =>
        Number(!!b.deadline) - Number(!!a.deadline) ||
        a.priority - b.priority ||
        b.postponed - a.postponed,
    );
    if (!ranked.length)
      return { answer: `Nothing is left on your list ${label}. Enjoy the space.` };
    const why = (t: (typeof ranked)[number]) =>
      t.deadline
        ? `it's for ${t.deadline}`
        : t.priority === 1
          ? "it's high priority"
          : t.postponed >= 2
            ? `it's been put off ${t.postponed} times`
            : t.from
              ? `it's at ${t.from}`
              : "it's on your list";
    return {
      answer: [
        `Start with these ${label}:`,
        ...ranked.slice(0, 3).map((t) => `- ${t.title}, because ${why(t)}`),
      ].join("\n"),
    };
  }

  // anything else: a plain summary of the day it's about
  const tasks = open(day);
  const first = [
    ...day.fixed.map((f) => ({ title: f.title, at: f.from })),
    ...tasks.flatMap((t) => (t.from ? [{ title: t.title, at: t.from }] : [])),
  ].sort((a, b) => a.at.localeCompare(b.at))[0];
  const free = day.free_slots.reduce((s, g) => s + g.minutes, 0);
  return {
    answer: [
      `${label[0]!.toUpperCase()}${label.slice(1)}: ${plural(day.fixed.length, "fixed thing")} and ${plural(tasks.length, "task")}${first ? `, first up ${first.title} at ${first.at}` : ""}.`,
      free ? `You have ${fmtDuration(free)} free.` : "There's no free time left.",
      "You can ask me what to focus on, when you're free, or to move your flexible tasks.",
    ].join(" "),
  };
}

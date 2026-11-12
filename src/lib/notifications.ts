import type { Block, Deadline, Prefs, Task } from "@/lib/api";
import { funFactFor } from "@/lib/fun-facts";
import { billsDue, dateLabel, nextOccurrence } from "@/lib/life";
import { typeLabel } from "@/lib/planner-rules";
import { countPhrase } from "@/lib/personal";
import {
  addDays,
  daysUntil,
  fmtTime,
  fromMinutes,
  longDate,
  parseISODate,
  shortDate,
  toMinutes,
  weekdayOf,
} from "@/lib/time";
import type { YearCalendar } from "@/lib/year-calendar";

type ReminderSettings = {
  classes?: boolean;
  tasks?: boolean;
  deadlines?: boolean;
  focus?: boolean;
  wind_down?: boolean;
  morning?: boolean;
  /** the fun fact after good morning; on unless switched off */
  fun_facts?: boolean;
  lead_minutes?: number;
};

export function readReminderSettings(prefs?: Prefs | null): Required<ReminderSettings> {
  const r = (prefs?.reminder_settings ?? {}) as ReminderSettings;
  return {
    classes: r.classes ?? true,
    tasks: r.tasks ?? true,
    deadlines: r.deadlines ?? true,
    focus: r.focus ?? true,
    wind_down: r.wind_down ?? true,
    morning: r.morning ?? true,
    fun_facts: r.fun_facts ?? true,
    lead_minutes: r.lead_minutes ?? 10,
  };
}

/** true when the given minute-of-day falls inside quiet hours (may wrap midnight) */
export function inQuietHours(minute: number, prefs?: Prefs | null): boolean {
  if (!prefs) return false;
  const start = toMinutes(prefs.quiet_hours_start);
  const end = toMinutes(prefs.quiet_hours_end);
  if (start === end) return false;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

export type PlannedReminder = {
  type: string;
  title: string;
  message: string | null;
  /** absolute ISO timestamp, built from the person's local clock */
  scheduled_for: string;
};

/** Local date + minute of day -> ISO timestamp with the right offset. */
export function localStamp(date: string, minute: number): string {
  const d = parseISODate(date);
  d.setMinutes(minute);
  return d.toISOString();
}

/** What a task's reminder lead is: its own setting, the default, or none (-1). */
export function taskLead(task: Pick<Task, "remind_before">, fallback: number): number | null {
  if (task.remind_before === -1) return null;
  return task.remind_before ?? fallback;
}

/** Deterministically compute the reminders for one day, honouring quiet hours. */
export function planReminders(args: {
  date: string;
  blocks: Block[];
  tasks: Task[];
  deadlines: Deadline[];
  prefs?: Prefs | null;
  sleepTime: string;
  /** for the good-morning summary */
  wakeTime?: string;
  name?: string;
  /** false for someone with no classes, so the morning note doesn't call their day "classes" */
  student?: boolean;
  /** fixed blocks you asked to be told about the moment they start ("block:<id>") */
  alerts?: string[];
}): PlannedReminder[] {
  const s = readReminderSettings(args.prefs);
  const out: PlannedReminder[] = [];

  // `asked` reminders were switched on for that one thing, so quiet hours don't apply
  const push = (minute: number, r: Omit<PlannedReminder, "scheduled_for">, asked = false) => {
    if (minute < 0 || minute >= 24 * 60) return;
    if (!asked && inQuietHours(minute, args.prefs)) return;
    out.push({ ...r, scheduled_for: localStamp(args.date, minute) });
  };

  if (s.classes) {
    for (const b of args.blocks) {
      push(toMinutes(b.start_time) - s.lead_minutes, {
        type: "class",
        title: b.title,
        message: `Starts at ${fmtTime(b.start_time)}${b.location ? ` · ${b.location}` : ""}`,
      });
    }
  }

  for (const b of args.blocks)
    if (args.alerts?.includes(`block:${b.id}`))
      push(
        toMinutes(b.start_time),
        {
          type: "starts",
          title: b.title,
          message: b.location ? `Starting now · ${b.location}` : "Starting now",
        },
        true,
      );

  for (const t of args.tasks) {
    // a bell on the task itself (notify at start) works even with task reminders off
    const asked = t.remind_before === 0;
    if ((s.tasks || asked) && t.start_time && t.status === "planned") {
      const lead = taskLead(t, s.lead_minutes);
      if (lead !== null) {
        push(
          toMinutes(t.start_time) - lead,
          {
            type:
              t.source === "suggestion"
                ? "accepted_suggestion"
                : t.source === "exam_plan"
                  ? "revision"
                  : "task",
            title: t.title,
            message: lead ? `Starts at ${fmtTime(t.start_time)}, in ${lead} min` : "Starting now",
          },
          asked,
        );
      }
    }
    // a running task with a set length gets a nudge when its time is up
    if (s.focus && t.started_at && !t.completed_at && t.status === "in_progress" && t.end_time) {
      push(toMinutes(t.end_time), {
        type: "focus",
        title: `Time's up: ${t.title}`,
        message: "Finish it, or keep going if you're in the flow.",
      });
    }
  }

  if (s.deadlines) {
    for (const d of args.deadlines) {
      if (d.date === args.date)
        push(9 * 60, { type: "deadline", title: d.title, message: `${typeLabel(d.type)} today` });
      if (d.date === addDays(args.date, 1))
        push(19 * 60, {
          type: "deadline",
          title: `Tomorrow: ${d.title}`,
          message: `Your ${d.type} is tomorrow.`,
        });
    }
  }

  // the good-morning hello and the wind-down nudge always come, whatever the toggles
  // and quiet hours say: they follow your own wake and sleep times
  const wake = toMinutes(args.wakeTime || "07:00");
  const planned = args.tasks.filter((t) => t.start_time && t.status === "planned");
  const first = [
    ...args.blocks.map((b) => ({ title: b.title, at: toMinutes(b.start_time) })),
    ...planned.map((t) => ({ title: t.title, at: toMinutes(t.start_time) })),
  ]
    .filter((x) => x.at >= wake)
    .sort((a, b) => a.at - b.at)[0];
  out.push(
    ...dailyGreetings({
      date: args.date,
      wakeTime: args.wakeTime || "07:00",
      sleepTime: args.sleepTime,
      name: args.name,
      funFact: s.fun_facts,
      firstUp: first
        ? `${countPhrase(args.blocks.length, planned.length, 0, args.student ?? true)} today, first up ${first.title} at ${fromMinutes(first.at)}.`
        : null,
    }),
  );

  return out.sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
}

/**
 * What everyone gets every day: good morning at wake time, a fun fact ten minutes later
 * (on by default, can be switched off), and a wind-down nudge before sleep.
 */
export function dailyGreetings(args: {
  date: string;
  wakeTime: string;
  sleepTime: string;
  name?: string | undefined;
  /** a line about the day, when we know it */
  firstUp?: string | null;
  /** send the fun fact; on unless switched off */
  funFact?: boolean;
}): PlannedReminder[] {
  const who = args.name ? `, ${args.name}` : "";
  const windDown = (toMinutes(args.sleepTime) - 45 + 24 * 60) % (24 * 60);
  return [
    {
      type: "morning",
      title: `Good morning${who}`,
      message: `Hope we have a great day ahead.${args.firstUp ? ` ${args.firstUp}` : ""}`,
      scheduled_for: localStamp(args.date, toMinutes(args.wakeTime)),
    },
    ...(args.funFact === false
      ? []
      : [
          {
            type: "fun_fact",
            title: "Fun fact for today",
            message: funFactFor(args.date),
            scheduled_for: localStamp(
              args.date,
              Math.min(toMinutes(args.wakeTime) + 10, 24 * 60 - 1),
            ),
          },
        ]),
    {
      type: "wind_down",
      title: `Time to wind down${who}`,
      message: "Screens off soon. Tomorrow starts easier.",
      scheduled_for: localStamp(args.date, windDown),
    },
  ];
}

/** Guests hear about saving their progress every fourth day after they start. */
export const isGuestReminderDay = (since: string, date: string) => {
  const n = daysUntil(date, since);
  return n > 0 && n % 4 === 0;
};

export function guestReminders(args: {
  /** the day the guest started */
  since: string;
  from: string;
  days: number;
  wakeTime: string;
}): PlannedReminder[] {
  // mid-morning, well clear of the good-morning hello
  const at = Math.min(toMinutes(args.wakeTime) + 3 * 60, 21 * 60);
  return Array.from({ length: args.days }, (_, i) => addDays(args.from, i))
    .filter((date) => isGuestReminderDay(args.since, date))
    .map((date) => ({
      type: "guest",
      title: "Keep your DayFlow progress",
      message:
        "You're using DayFlow as a guest. Add your email in Settings to save everything to an account.",
      scheduled_for: localStamp(date, at),
    }));
}

/**
 * Reminders for the dates in uploaded office and academic calendars: the evening before
 * each one, the morning of an exam, deadline or start of term, and a week ahead for exams
 * and deadlines. Quiet hours are respected. An exam that's already on the Deadlines board
 * (`onBoard`, as "date|title in lower case") is reminded about from there, so it isn't
 * announced twice, but still gets the week-ahead heads-up.
 */
export function yearReminders(args: {
  calendars: YearCalendar[];
  from: string;
  days: number;
  prefs?: Prefs | null;
  onBoard?: ReadonlySet<string> | undefined;
}): PlannedReminder[] {
  const last = addDays(args.from, args.days);
  const out: PlannedReminder[] = [];
  const add = (date: string, minute: number, title: string, message: string) => {
    if (date < args.from || date > last || inQuietHours(minute, args.prefs)) return;
    out.push({ type: "calendar", title, message, scheduled_for: localStamp(date, minute) });
  };
  for (const c of args.calendars) {
    if (!c.remind) continue;
    for (const i of c.items) {
      const single = i.start === i.end;
      const covered = i.kind === "exam" && args.onBoard?.has(`${i.start}|${i.title.toLowerCase()}`);
      if (!covered) {
        add(
          addDays(i.start, -1),
          19 * 60,
          `Tomorrow: ${i.title}`,
          single
            ? `${i.title} is tomorrow.`
            : `${i.title} starts tomorrow and runs to ${shortDate(i.end)}.`,
        );
        if (i.kind === "exam" || i.kind === "deadline" || i.kind === "term")
          add(
            i.start,
            9 * 60,
            single ? `Today: ${i.title}` : `${i.title} starts today`,
            single ? `${i.title} is today.` : `${i.title} runs to ${shortDate(i.end)}.`,
          );
      }
      if (i.kind === "exam" || i.kind === "deadline")
        add(
          addDays(i.start, -7),
          9 * 60,
          `In a week: ${i.title}`,
          `${i.title} is on ${longDate(i.start)}. A good day to plan for it.`,
        );
    }
  }
  return out.sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
}

/**
 * Birthdays and other dates (on the day, and the chosen number of days before), bills (the
 * evening before and the morning they're due) and the fitness plan (today's workout or a
 * rest day), from `from` for `days` days.
 */
export function lifeReminders(a: {
  from: string;
  days: number;
  wakeTime: string;
  dates: {
    id: string;
    title: string;
    kind: string;
    month: number;
    day: number;
    year: number | null;
    remind_days: number;
  }[];
  bills: { id: string; name: string; amount: number; day: number; active: boolean }[];
  currency: string;
  fitnessPlan: Record<string, string>;
}): PlannedReminder[] {
  const last = addDays(a.from, a.days - 1);
  const morning = Math.min(toMinutes(a.wakeTime) + 30, 22 * 60);
  const out: PlannedReminder[] = [];
  const push = (date: string, minute: number, r: Omit<PlannedReminder, "scheduled_for">) => {
    if (date >= a.from && date <= last) out.push({ ...r, scheduled_for: localStamp(date, minute) });
  };
  for (const d of a.dates) {
    const on = nextOccurrence(d.month, d.day, a.from);
    const label = dateLabel(d, on);
    push(on, morning, {
      type: "date",
      title: `Today: ${label}`,
      message:
        d.kind === "birthday"
          ? "A good day to send a message."
          : d.kind === "anniversary"
            ? "Happy anniversary."
            : null,
    });
    if (d.remind_days > 0)
      push(addDays(on, -d.remind_days), 19 * 60, {
        type: "date",
        title: `${label} in ${d.remind_days} ${d.remind_days === 1 ? "day" : "days"}`,
        message: d.kind === "birthday" ? "Time to sort a gift or a card." : null,
      });
  }
  for (const { bill, date } of billsDue(a.bills, addDays(a.from, -1), a.days + 1)) {
    const amount = `${a.currency}${Number(bill.amount).toLocaleString()}`;
    push(addDays(date, -1), 19 * 60, {
      type: "bill",
      title: `Bill due tomorrow: ${bill.name}`,
      message: amount,
    });
    push(date, morning, { type: "bill", title: `Bill due today: ${bill.name}`, message: amount });
  }
  if (Object.keys(a.fitnessPlan).length)
    for (let i = 0; i < a.days; i++) {
      const date = addDays(a.from, i);
      const plan = a.fitnessPlan[String(weekdayOf(date))];
      if (!plan) continue;
      push(
        date,
        Math.min(toMinutes(a.wakeTime) + 60, 22 * 60),
        plan === "rest"
          ? {
              type: "fitness",
              title: "Rest day",
              message: "Recovery counts too. Stretch, walk, sleep well.",
            }
          : {
              type: "fitness",
              title: `Today's workout: ${plan}`,
              message: "Log it in Fitness when you're done.",
            },
      );
    }
  return out;
}

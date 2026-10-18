import type { Block, Prefs, Task, Deadline } from "@/lib/api";
import { countPhrase, greetingLine } from "@/lib/personal";
import { addDays, fmtTime, fromMinutes, parseISODate, toMinutes } from "@/lib/time";

type ReminderSettings = {
  classes?: boolean;
  tasks?: boolean;
  deadlines?: boolean;
  focus?: boolean;
  wind_down?: boolean;
  morning?: boolean;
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
}): PlannedReminder[] {
  const s = readReminderSettings(args.prefs);
  const out: PlannedReminder[] = [];

  const push = (minute: number, r: Omit<PlannedReminder, "scheduled_for">) => {
    if (minute < 0 || minute >= 24 * 60) return;
    if (inQuietHours(minute, args.prefs)) return;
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

  for (const t of args.tasks) {
    if (s.tasks && t.start_time && t.status === "planned") {
      const lead = taskLead(t, s.lead_minutes);
      if (lead !== null) {
        push(toMinutes(t.start_time) - lead, {
          type:
            t.source === "suggestion"
              ? "accepted_suggestion"
              : t.source === "exam_plan"
                ? "revision"
                : "task",
          title: t.title,
          message: lead ? `Starts at ${fmtTime(t.start_time)} — in ${lead} min` : "Starting now",
        });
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
        push(9 * 60, { type: "deadline", title: d.title, message: `${d.type} today` });
      if (d.date === addDays(args.date, 1))
        push(19 * 60, {
          type: "deadline",
          title: `Tomorrow: ${d.title}`,
          message: `Your ${d.type} is tomorrow.`,
        });
    }
  }

  if (s.morning && args.wakeTime) {
    const wake = toMinutes(args.wakeTime);
    const planned = args.tasks.filter((t) => t.start_time && t.status === "planned");
    const first = [
      ...args.blocks.map((b) => ({ title: b.title, at: toMinutes(b.start_time) })),
      ...planned.map((t) => ({ title: t.title, at: toMinutes(t.start_time) })),
    ]
      .filter((x) => x.at >= wake)
      .sort((a, b) => a.at - b.at)[0];
    push(wake, {
      type: "morning",
      title: greetingLine(wake, args.name ?? ""),
      message: first
        ? `${countPhrase(args.blocks.length, planned.length)} today. First up: ${first.title} at ${fromMinutes(first.at)}.`
        : "Nothing fixed today. The day is yours to shape.",
    });
  }

  if (s.wind_down) {
    push(toMinutes(args.sleepTime) - 45, {
      type: "wind_down",
      title: args.name ? `Time to wind down, ${args.name}` : "Time to wind down",
      message: "Screens off soon — tomorrow starts easier.",
    });
  }

  return out.sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
}

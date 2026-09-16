import type { Block, Prefs, Task, Deadline } from "@/lib/api";
import { fmtTime, fromMinutes, toMinutes } from "@/lib/time";

type ReminderSettings = {
  classes?: boolean;
  tasks?: boolean;
  deadlines?: boolean;
  focus?: boolean;
  wind_down?: boolean;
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
  scheduled_for: string;
};

/** Deterministically compute the reminders for one day, honouring quiet hours. */
export function planReminders(args: {
  date: string;
  blocks: Block[];
  tasks: Task[];
  deadlines: Deadline[];
  prefs?: Prefs | null;
  sleepTime: string;
}): PlannedReminder[] {
  const s = readReminderSettings(args.prefs);
  const out: PlannedReminder[] = [];
  const at = (minute: number) => `${args.date}T${fromMinutes(minute)}:00`;

  const push = (minute: number, r: Omit<PlannedReminder, "scheduled_for">) => {
    if (minute < 0 || minute >= 24 * 60) return;
    if (inQuietHours(minute, args.prefs)) return;
    out.push({ ...r, scheduled_for: at(minute) });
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

  if (s.tasks) {
    for (const t of args.tasks) {
      if (!t.start_time || t.status !== "planned") continue;
      push(toMinutes(t.start_time) - s.lead_minutes, {
        type: t.source === "suggestion" ? "accepted_suggestion" : "task",
        title: t.title,
        message: `Planned for ${fmtTime(t.start_time)}`,
      });
    }
  }

  if (s.deadlines) {
    for (const d of args.deadlines) {
      if (d.date !== args.date) continue;
      push(9 * 60, { type: "deadline", title: d.title, message: `${d.type} today` });
    }
  }

  if (s.wind_down) {
    push(toMinutes(args.sleepTime) - 45, {
      type: "wind_down",
      title: "Time to wind down",
      message: "Screens off soon — tomorrow starts easier.",
    });
  }

  return out.sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
}

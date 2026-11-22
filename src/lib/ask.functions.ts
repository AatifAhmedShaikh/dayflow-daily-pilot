import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { acceptPlanChanges, type PlanAdd, type PlanEdit, type PlanMove } from "@/lib/ai-validate";
import { energyLevel } from "@/lib/mood";
import { callName } from "@/lib/personal";
import { BUILTIN_KEYS, categoryName } from "@/lib/planner-rules";
import { blocksForDate, freeGaps, taskSpan, withTravel, type Gap } from "@/lib/scheduler";
import { readUi, zoneShift, hoursOn } from "@/lib/modes";
import { localTask } from "@/lib/zone";
import { crisisAnswer, localAnswer } from "@/lib/ask-local";
import { ASK_LIMIT, ASK_WINDOW_MS, allowanceFrom } from "@/lib/ask-limit";
import { readSteps } from "@/lib/steps";
import {
  WEEKDAY_FULL,
  addDays,
  daysUntil,
  fmtTime,
  fromMinutes,
  toMinutes,
  weekdayOf,
} from "@/lib/time";
import { dbError } from "@/lib/errors";

/**
 * Ask DayFlow: questions about your own plan in plain words ("when am I free?", "move my
 * flexible tasks to tomorrow", "college until 2, I need two hours of study and a workout").
 * The model sees the coming week and answers; anything it proposes to add or move is
 * checked against the real free time before it's offered, and nothing changes until the
 * person taps Apply.
 */

const DAYS = 7;

const Input = z.object({
  question: z.string().trim().min(1).max(500),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  now: z.number().int().min(0).max(1439).nullable(),
  /** the device's time zone, so a trip moves the fixed week and tasks like on the device */
  zone: z
    .string()
    .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/)
    .max(64)
    .optional(),
  /** the last few turns, so "and tomorrow?" makes sense */
  history: z
    .array(z.object({ q: z.string().max(500), a: z.string().max(1200) }))
    .max(4)
    .default([]),
  /** calendar events in the coming week, local minutes */
  busy: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        title: z.string().max(300),
        start: z.number().int().min(0).max(1439),
        end: z.number().int().min(1).max(1440),
      }),
    )
    .max(200)
    .default([]),
});

const SYSTEM = `You are Ask DayFlow, the planning assistant inside DayFlow, a calm day planner for students and young professionals. You answer questions about the person's own schedule using only the data given, and you can propose changes.
Answering:
- Be brief and specific: at most four short sentences, or a short list with one item per line starting with "- ". Use the 24-hour times from the data.
- When you rank or prioritise, say why in a few words (deadline in 2 days, high priority, postponed 3 times).
- If the question isn't about their time or plans, answer in one line and offer to help plan.
- Never judge, never give medical advice. Never use em dashes or en dashes.
- If they sound overwhelmed or very low, be kind first, suggest a lighter day, and encourage them to talk to someone they trust. Never make light of it.
Proposing changes (only when they ask you to plan, schedule, add, move, reschedule, change or break down tasks, or free up time; otherwise leave add, move and edit empty):
- add: new tasks. "start" must sit inside that date's free_slots and start + minutes must end by that slot's "to". Use null for start when no particular time is needed.
- move: existing tasks by their id, to a date and optionally a start inside that date's free_slots. Only tasks listed with an id can move. Classes and calendar events never move.
- edit: existing open tasks by their id. Give only what changes: "title" to rename, "priority" (1 high, 2 normal, 3 low), "minutes" for how long it takes, "add_steps" for new checklist steps (short, at most 8). A timed task can only get longer into free time.
- "Flexible tasks" means tasks with anytime true and no deadline.
- Respect constraints stated in the question even if the data doesn't show them, such as "college until 2 PM".
- If person.energy_today is low, plan lighter and shorter; if high, demanding work can go first.
- When planning a day, be realistic: keep breaks between blocks, leave time for meals around 13:00 and 19:30, and don't fill every free minute.
- Dates must be between today and the last date in days.
Return JSON only: {"answer":"...","add":[{"title":"...","date":"YYYY-MM-DD","start":"HH:MM" or null,"minutes":60,"category_key":"study"}],"move":[{"task_id":"...","date":"YYYY-MM-DD","start":"HH:MM" or null}],"edit":[{"task_id":"...","title":"..." or null,"priority":1 or null,"minutes":45 or null,"add_steps":["..."] or null}]}`;

export type AskResult = {
  answer: string;
  add: PlanAdd[];
  move: PlanMove[];
  edit: PlanEdit[];
  dropped: number;
  /** answered from the plan without the AI, because it was slow or unavailable */
  offline?: boolean;
};

/** The questions this person asked in the last three days, newest first. */
async function recentAsks(db: SupabaseClient<Database>, userId: string, nowMs: number) {
  const r = await db
    .from("ask_usage")
    .select("asked_at")
    .eq("user_id", userId)
    .gte("asked_at", new Date(nowMs - ASK_WINDOW_MS).toISOString())
    .order("asked_at", { ascending: false })
    .limit(ASK_LIMIT);
  if (r.error) throw dbError(r.error);
  return (r.data ?? []).map((x) => x.asked_at);
}

/** How many questions are left. Enforced here, so the app can't get around it. */
export const askAllowance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const nowMs = Date.now();
    return allowanceFrom(await recentAsks(context.supabase, context.userId, nowMs), nowMs);
  });

export const askPlanner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Input.parse(data))
  .handler(async ({ data, context }): Promise<AskResult> => {
    const db = context.supabase;
    const { today, now } = data;
    // someone in distress gets a caring answer straight away, whatever their allowance
    const care = crisisAnswer(data.question);
    if (care) return { answer: care, add: [], move: [], edit: [], dropped: 0 };
    // counted before the answer is worked out, so a slow one still uses a message. The
    // database holds the limit (migration 0016) and makes two at once wait for each other.
    const inserted = await db.from("ask_usage").insert({ user_id: context.userId });
    if (inserted.error)
      throw new Error(
        inserted.error.message.includes("ask_limit")
          ? `You've used your ${ASK_LIMIT} messages for now. Ask again later.`
          : inserted.error.message,
      );
    const until = addDays(today, DAYS - 1);
    const [profile, blocks, tasks, deadlines, custom, mood, prefs] = await Promise.all([
      db.from("profiles").select("*").eq("id", context.userId).maybeSingle(),
      db.from("timetable_blocks").select("*"),
      db.from("tasks").select("*").gte("date", addDays(today, -7)).lte("date", until),
      db.from("exams_deadlines").select("*").gte("date", today).lte("date", addDays(today, 45)),
      db.from("custom_categories").select("*"),
      db.from("mood_entries").select("energy").eq("date", today).maybeSingle(),
      db.from("user_preferences").select("ui_preferences").maybeSingle(),
    ]);
    for (const r of [profile, blocks, tasks, deadlines, custom, mood, prefs])
      if (r.error) throw dbError(r.error);

    const wake = fmtTime(profile.data?.wake_time) || "07:00";
    const ui = readUi(prefs.data?.ui_preferences);
    const { commute, buffer } = ui;
    const sleep = fmtTime(profile.data?.sleep_time) || "23:00";
    const names = new Map<string, string>([
      ...BUILTIN_KEYS.map((k) => [k, categoryName(k)] as [string, string]),
      ...(custom.data ?? []).map((c) => [`custom:${c.id}`, c.name] as [string, string]),
    ]);
    const nameOf = (k: string) => names.get(k) ?? categoryName(k);
    const deadlineTitle = new Map((deadlines.data ?? []).map((d) => [d.id, d.title]));
    // on a trip: tasks and the fixed week in the time zone the person is in
    const allTasks = (tasks.data ?? []).map((t) => (data.zone ? localTask(t, ui, data.zone) : t));

    const fixed: Record<string, Gap[]> = {};
    const days = Array.from({ length: DAYS }, (_, i) => {
      const date = addDays(today, i);
      const classes = withTravel(
        blocksForDate(blocks.data ?? [], date, data.zone ? zoneShift(ui, date, data.zone) : 0),
        commute,
        buffer,
      );
      const events = data.busy.filter((e) => e.date === date);
      fixed[date] = [
        ...classes.map((b) => ({ start: toMinutes(b.start_time), end: toMinutes(b.end_time) })),
        ...events,
      ];
      const dayTasks = allTasks.filter((t) => t.date === date && t.status !== "skipped");
      const hours = hoursOn({ wake, sleep }, ui, date);
      const gaps = freeGaps(classes, dayTasks, hours.wake, hours.sleep, 15, {
        busy: events,
        after: date === today ? now : null,
      });
      return {
        date,
        weekday: WEEKDAY_FULL[weekdayOf(date)],
        fixed: [
          ...classes.map((b) => ({
            title: b.title,
            from: fmtTime(b.start_time),
            to: fmtTime(b.end_time),
          })),
          ...events.map((e) => ({
            title: e.title,
            from: fromMinutes(e.start),
            to: fromMinutes(e.end),
          })),
        ].sort((a, b) => a.from.localeCompare(b.from)),
        tasks: dayTasks.map((t) => {
          const steps = readSteps(t.steps);
          return {
            id: t.id,
            title: t.title,
            from: t.start_time ? fmtTime(t.start_time) : null,
            to: t.start_time ? fromMinutes(taskSpan(t)!.end) : null,
            anytime: !t.start_time,
            status: t.status,
            priority: t.priority,
            ...(t.estimate_minutes ? { minutes: t.estimate_minutes } : {}),
            category: nameOf(t.category_key ?? t.category),
            deadline: t.deadline_id ? (deadlineTitle.get(t.deadline_id) ?? "yes") : null,
            postponed: t.postpone_count,
            ...(steps.length
              ? {
                  steps: `${steps.filter((s) => s.done).length} of ${steps.length} done: ${steps
                    .map((s) => s.title)
                    .join("; ")
                    .slice(0, 300)}`,
                }
              : {}),
          };
        }),
        free_slots: gaps.map((g) => ({
          from: fromMinutes(g.start),
          to: fromMinutes(g.end),
          minutes: g.end - g.start,
        })),
      };
    });

    const { aiJson } = await import("@/lib/ai.server");
    // the AI gets a short leash; if it's slow or down, the plan answers the common questions
    let offline = false;
    const raw = await aiJson(
      SYSTEM,
      JSON.stringify({
        question: data.question,
        earlier_in_this_chat: data.history,
        today: `${today} (${WEEKDAY_FULL[weekdayOf(today)]})`,
        now: now === null ? null : fromMinutes(now),
        person: {
          name: callName(profile.data) || null,
          role: ui.who ?? profile.data?.role ?? null,
          wake,
          sleep,
          ...(ui.weekendHours
            ? { weekend_wake: ui.weekendHours.wake, weekend_sleep: ui.weekendHours.sleep }
            : {}),
          priorities: (profile.data?.priorities ?? []).map(nameOf),
          energy_today: energyLevel(mood.data?.energy),
        },
        days,
        unfinished_from_last_week: allTasks
          .filter((t) => t.date < today && t.status === "planned")
          .map((t) => ({ id: t.id, title: t.title, was_on: t.date, priority: t.priority })),
        deadlines: (deadlines.data ?? []).map((d) => ({
          title: d.title,
          type: d.type,
          date: d.date,
          in_days: daysUntil(d.date, today),
        })),
        categories: [...names].map(([key, name]) => ({ key, name })),
      }),
      { timeoutMs: 12_000 },
    ).catch(() => {
      offline = true;
      return localAnswer(data.question, days);
    });
    const accepted = acceptPlanChanges(raw, {
      today,
      until,
      now,
      wake,
      sleep,
      hours: (date) => hoursOn({ wake, sleep }, ui, date),
      fixed,
      tasks: allTasks,
      allowed: new Set(names.keys()),
    });
    return { ...accepted, ...(offline ? { offline } : {}) };
  });

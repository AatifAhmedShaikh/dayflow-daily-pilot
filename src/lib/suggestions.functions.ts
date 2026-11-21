import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { spendAi } from "@/lib/ai-limit";
import { computeBalance } from "@/lib/balance";
import { analyzeMood, energyLevel } from "@/lib/mood";
import { callName } from "@/lib/personal";
import { BUILTIN_KEYS, categoryName, effectiveGoals } from "@/lib/planner-rules";
import { acceptAiSuggestions } from "@/lib/ai-validate";
import { asBlocks } from "@/lib/calendar";
import {
  allowedByPrefs,
  blocksForDate,
  freeGaps,
  generateSuggestions,
  withTravel,
  type SuggestionPrefs,
} from "@/lib/scheduler";
import { readUi, zoneShift, hoursOn } from "@/lib/modes";
import { localTask } from "@/lib/zone";
import {
  WEEKDAY_FULL,
  addDays,
  daysUntil,
  fmtTime,
  fromMinutes,
  weekStart,
  weekdayOf,
} from "@/lib/time";
import { dbError } from "@/lib/errors";

/**
 * The suggestion engine.
 *
 * 1. Loads the signed-in person's data on the server (their own RLS-scoped client).
 * 2. The deterministic scheduler works out exactly which minutes are free and what the
 *    balance, mood and exam rules would suggest.
 * 3. The model chooses and words the day's suggestions from those free slots.
 * 4. Every AI suggestion is checked against the free slots again before it is saved,
 *    so fixed commitments can never be double-booked. If the model is unavailable or
 *    returns nothing usable, the rule-based suggestions are saved instead.
 */

const Input = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** local minute of day when planning today, null for other days */
  now: z.number().int().min(0).max(1439).nullable(),
  /** minutes from getTimezoneOffset(), to read timestamps on the person's clock */
  tz: z.number().int().min(-900).max(900).default(0),
  fresh: z.boolean().default(false),
  /** the device's time zone, so a trip moves the fixed week and tasks like on the device */
  zone: z
    .string()
    .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/)
    .max(64)
    .optional(),
  /** Google Calendar events that day (local minutes), so suggestions stay out of their way */
  busy: z
    .array(
      z.object({
        id: z.string().max(400),
        title: z.string().max(300),
        location: z.string().max(300).nullable(),
        start: z.number().int().min(0).max(1439),
        end: z.number().int().min(1).max(1440),
      }),
    )
    .max(80)
    .default([]),
});

const SYSTEM = `You are the planning brain of DayFlow, a calm personal day planner for students and young professionals. You decide how to use the person's FREE time today.
Hard rules:
- Only use the free_slots given. "start" must be inside one slot and start + minutes must finish by that slot's "to". Suggestions must not overlap each other.
- category_key must be one of categories[].key.
- At most max_suggestions items. Fewer is fine, and an empty list is fine if the day is already full.
- minutes between 15 and 120.
How to choose:
- An exam or deadline within a few days comes first, unless has_plan is true (a revision plan already covers it).
- Weekly intentions with status "behind" deserve time; per_day_needed says how much.
- If mood.lighten is true: fewer, shorter, gentler blocks (a walk, rest, time with people). No deep work.
- mood.energy_today is how much energy they said they have. Low: keep it light, as above. High: put the most demanding work in the earliest good free slots.
- If sleep_last_night_hours is under 6.5, avoid late intense work and suggest winding down.
- Do not fill every gap. Protect some downtime and leave room for meals around 13:00 and 19:30 if those times are open.
- rule_based_ideas are a good starting point; keep, improve, replace or drop them.
- Don't repeat anything in recently_dismissed.
Writing:
- title: at most 48 characters, sentence case, specific ("Revise normalization for Databases"), no emoji, no exclamation marks.
- description: one short practical sentence, or null.
- reason: one short, warm, specific clause about their day ("you've got 90 free minutes and Databases is in 5 days"). Never judgmental, never medical.
- Never use em dashes or en dashes. Use a comma or a full stop instead.
Return JSON only: {"suggestions":[{"start":"HH:MM","minutes":45,"category_key":"study","title":"...","description":"... or null","reason":"..."}]}`;

export const planDay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Input.parse(data))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ source: "existing" | "ai" | "rules"; count: number; note: string | null }> => {
      const db = context.supabase;
      const uid = context.userId;
      const { date, now } = data;
      const week = weekStart(date);
      const since = addDays(date, -13) < week ? addDays(date, -13) : week;
      const local = (iso: string) => new Date(Date.parse(iso) - data.tz * 60_000).toISOString();

      const existing = await db.from("ai_suggestions").select("id,status").eq("date", date);
      if (existing.error) throw dbError(existing.error);
      if (!data.fresh && existing.data.length)
        return {
          source: "existing",
          count: existing.data.filter((s) => s.status === "pending").length,
          note: null,
        };
      if (data.fresh) {
        const cleared = await db
          .from("ai_suggestions")
          .delete()
          .eq("date", date)
          .eq("status", "pending");
        if (cleared.error) throw dbError(cleared.error);
      }

      const [
        profile,
        prefsRow,
        blocks,
        tasks,
        goals,
        deadlines,
        moods,
        habits,
        focus,
        custom,
        dismissed,
      ] = await Promise.all([
        db.from("profiles").select("*").eq("id", uid).maybeSingle(),
        db.from("user_preferences").select("*").eq("user_id", uid).maybeSingle(),
        db.from("timetable_blocks").select("*"),
        db.from("tasks").select("*").gte("date", since).lte("date", addDays(week, 6)),
        db.from("goals").select("*").lte("week_start", week),
        db.from("exams_deadlines").select("*").gte("date", date).order("date"),
        db.from("mood_entries").select("*").gte("date", addDays(date, -13)).lte("date", date),
        db.from("habit_logs").select("*").gte("date", addDays(date, -13)).lte("date", date),
        db
          .from("focus_sessions")
          .select("*")
          .gte("started_at", `${addDays(week, -1)}T00:00:00Z`),
        db.from("custom_categories").select("*"),
        db
          .from("ai_suggestions")
          .select("title")
          .eq("status", "dismissed")
          .gte("date", addDays(date, -7)),
      ]);
      for (const r of [
        profile,
        prefsRow,
        blocks,
        tasks,
        goals,
        deadlines,
        moods,
        habits,
        focus,
        custom,
        dismissed,
      ]) {
        if (r.error) throw dbError(r.error);
      }

      const ui = readUi(prefsRow.data?.ui_preferences);
      const { wake, sleep } = hoursOn(
        {
          wake: fmtTime(profile.data?.wake_time) || "07:00",
          sleep: fmtTime(profile.data?.sleep_time) || "23:00",
        },
        ui,
        date,
      );
      const sp = (prefsRow.data?.suggestion_preferences ?? {}) as Record<string, unknown>;
      const prefs: SuggestionPrefs = {
        study: sp["study"] !== false,
        fitness: sp["fitness"] !== false,
        rest: sp["rest"] !== false,
        social: sp["social"] !== false,
        maxPerDay: Math.min(6, Math.max(1, Number(sp["max_per_day"] ?? 4))),
      };
      const names = new Map<string, string>([
        ...BUILTIN_KEYS.map((k) => [k, categoryName(k)] as [string, string]),
        ...(custom.data ?? []).map((c) => [`custom:${c.id}`, c.name] as [string, string]),
      ]);
      const nameOf = (k: string) => names.get(k) ?? categoryName(k);

      // on a trip: tasks and the fixed week in the time zone the person is in
      const allTasks = (tasks.data ?? []).map((t) => (data.zone ? localTask(t, ui, data.zone) : t));
      const shift = data.zone ? zoneShift(ui, date, data.zone) : 0;
      const dayTasks = allTasks.filter((t) => t.date === date);
      const weekTasks = allTasks.filter((t) => t.date >= week && t.date <= addDays(week, 6));
      const calendarBlocks = asBlocks(data.busy, date);
      // travel time around classes counts as busy, like the classes themselves
      const { commute, buffer } = ui;
      const travel = withTravel(
        blocksForDate(blocks.data ?? [], date, shift),
        commute,
        buffer,
      ).filter((b) => b.id.startsWith("travel:"));
      const dayBlocks = [
        ...blocksForDate(blocks.data ?? [], date, shift),
        ...travel,
        ...calendarBlocks,
      ].sort((a, b) => a.start_time.localeCompare(b.start_time));
      const activeGoals = effectiveGoals(goals.data ?? [], week);
      const habitRows = habits.data ?? [];
      const balance = computeBalance(activeGoals, weekTasks, habitRows, {
        week,
        today: date,
        focus: (focus.data ?? []).map((f) => ({ ...f, started_at: local(f.started_at) })),
      });
      const mood = analyzeMood({
        moods: moods.data ?? [],
        habits: habitRows,
        tasks: allTasks,
        blocks: blocks.data ?? [],
        today: date,
      });
      const energy = energyLevel((moods.data ?? []).find((m) => m.date === date)?.energy);
      const lighten = mood.lighten || energy === "low";
      const exercise = habitRows
        .filter((h) => h.type === "exercise" && h.date >= week)
        .reduce((s, h) => s + Number(h.value), 0);
      const lastSleep =
        habitRows.find((h) => h.type === "sleep" && h.date === date) ??
        habitRows.find((h) => h.type === "sleep" && h.date === addDays(date, -1));

      const ruleDrafts = generateSuggestions({
        date,
        now,
        blocks: [...(blocks.data ?? []), ...travel, ...calendarBlocks],
        tasks: dayTasks,
        weekTasks,
        goals: activeGoals,
        deadlines: deadlines.data ?? [],
        moods: moods.data ?? [],
        wake,
        sleep,
        priorities: profile.data?.priorities ?? [],
        prefs,
        exerciseSessionsThisWeek: exercise,
        sleepHoursLastNight: lastSleep ? Number(lastSleep.value) : null,
        balance,
        // a low-energy day gets the same gentler ideas as a low mood
        mood: lighten === mood.lighten ? mood : { ...mood, lighten },
        categoryName: nameOf,
      });

      const gaps = freeGaps(dayBlocks, dayTasks, wake, sleep, 20, {
        after: now === null ? null : now + 5,
      });
      const max = lighten ? Math.min(prefs.maxPerDay, 3) : prefs.maxPerDay;
      const allowed = new Set([...names.keys()].filter((k) => allowedByPrefs(k, prefs)));

      let chosen = ruleDrafts;
      let source: "ai" | "rules" = "rules";
      let note: string | null = null;
      // past the day's AI cap, the plain rules still fill the gaps
      if (gaps.length && (await spendAi(db, uid))) {
        try {
          const { aiJson } = await import("@/lib/ai.server");
          const raw = await aiJson(
            SYSTEM,
            JSON.stringify({
              today: `${date} (${WEEKDAY_FULL[weekdayOf(date)]})`,
              now: now === null ? null : fromMinutes(now),
              person: {
                name: callName(profile.data) || null,
                role: ui.who ?? profile.data?.role,
                wake,
                sleep,
                priorities: (profile.data?.priorities ?? []).map(nameOf),
              },
              free_slots: gaps.map((g) => ({
                from: fromMinutes(g.start),
                to: fromMinutes(g.end),
                minutes: g.end - g.start,
              })),
              fixed_today: dayBlocks.map((b) => ({
                title: b.title,
                from: fmtTime(b.start_time),
                to: fmtTime(b.end_time),
              })),
              planned_today: dayTasks.map((t) => ({
                title: t.title,
                from: fmtTime(t.start_time),
                to: fmtTime(t.end_time),
                category: nameOf(t.category_key ?? t.category),
                status: t.status,
              })),
              weekly_intentions: balance.map((b) => ({
                category_key: b.categoryKey,
                name: nameOf(b.categoryKey),
                unit: b.unit,
                target: b.target,
                done: b.actual,
                planned: b.planned,
                status: b.status,
                per_day_needed: b.perDay,
              })),
              upcoming_deadlines: (deadlines.data ?? []).slice(0, 5).map((d) => ({
                title: d.title,
                type: d.type,
                in_days: daysUntil(d.date, date),
                has_plan: dayTasks.some((t) => t.deadline_id === d.id),
              })),
              mood: {
                state: mood.state,
                average: mood.average,
                lighten,
                energy_today: energy,
                patterns: mood.insights,
              },
              habits: {
                exercise_sessions_this_week: exercise,
                sleep_last_night_hours: lastSleep ? Number(lastSleep.value) : null,
                water_today_ml: Number(
                  habitRows.find((h) => h.type === "water" && h.date === date)?.value ?? 0,
                ),
              },
              categories: [...allowed].map((key) => ({ key, name: nameOf(key) })),
              rule_based_ideas: ruleDrafts.map((d) => ({
                title: d.title,
                category_key: d.category_key,
                from: d.start_time,
                to: d.end_time,
                why: d.reason,
              })),
              recently_dismissed: [...new Set((dismissed.data ?? []).map((d) => d.title))].slice(
                0,
                15,
              ),
              max_suggestions: max,
            }),
            { timeoutMs: 30_000 },
          );
          const ai = acceptAiSuggestions(raw, date, gaps, allowed, max);
          if (ai.length) {
            chosen = ai;
            source = "ai";
          }
        } catch (e) {
          note = `${e instanceof Error ? e.message : "AI is unavailable."} These come from DayFlow's built-in rules.`;
        }
      }

      if (chosen.length) {
        const saved = await db
          .from("ai_suggestions")
          .upsert(
            chosen.map((d) => ({ ...d, user_id: uid })),
            { onConflict: "user_id,date,rule_key", ignoreDuplicates: true },
          )
          .select("id");
        if (saved.error) throw dbError(saved.error);
      }
      return { source, count: chosen.length, note };
    },
  );

import type { Json } from "@/integrations/supabase/types";

/** One you added yourself, kept in wellness_preferences.targets */
export type CustomTarget = { id: string; name: string; unit: string; target: number; per: Per };
type Per = "day" | "week";

export type WellnessTarget = {
  /** what it's logged as: water, exercise, sleep, or target:<id> */
  key: string;
  name: string;
  unit: string;
  target: number;
  per: Per;
  /** how much one tap adds */
  step: number;
  /** the most one day can log */
  max: number;
  custom: boolean;
};

export type WellnessPrefs = {
  water_target_ml?: number;
  exercise_target_week?: number;
  sleep_target_hours?: number;
  targets?: CustomTarget[];
  [key: string]: unknown;
};

export const WELLNESS_DEFAULTS = {
  water_target_ml: 2000,
  exercise_target_week: 4,
  sleep_target_hours: 8,
};

export function wellnessPrefs(raw: Json | undefined | null): WellnessPrefs {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as WellnessPrefs) : {};
}

const positive = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;

/** A tap size that suits the amount: 250 ml of water, 5 of 30 minutes, 1 of 3 sessions. */
export const stepFor = (target: number) =>
  target >= 1000 ? 250 : target >= 100 ? 10 : target >= 30 ? 5 : Number.isInteger(target) ? 1 : 0.5;

/** Water, exercise and sleep (your numbers or the defaults), then the ones you added. */
export function readWellness(raw: Json | undefined | null): WellnessTarget[] {
  const w = wellnessPrefs(raw);
  const d = WELLNESS_DEFAULTS;
  const custom = (Array.isArray(w.targets) ? w.targets : []).filter(
    (t): t is CustomTarget =>
      !!t && typeof t.id === "string" && typeof t.name === "string" && positive(t.target, 0) > 0,
  );
  return [
    {
      key: "water",
      name: "Water",
      unit: "ml",
      target: positive(w.water_target_ml, d.water_target_ml),
      per: "day",
      step: 250,
      max: 9000,
      custom: false,
    },
    {
      key: "exercise",
      name: "Exercise",
      unit: "sessions",
      target: positive(w.exercise_target_week, d.exercise_target_week),
      per: "week",
      step: 1,
      max: 10,
      custom: false,
    },
    {
      key: "sleep",
      name: "Sleep",
      unit: "hours",
      target: positive(w.sleep_target_hours, d.sleep_target_hours),
      per: "day",
      step: 0.5,
      max: 16,
      custom: false,
    },
    ...custom.map((t) => ({
      key: `target:${t.id}`,
      name: t.name,
      unit: t.unit || "times",
      target: t.target,
      per: t.per === "week" ? ("week" as const) : ("day" as const),
      step: stepFor(t.target),
      max: Math.max(10, t.target * 5),
      custom: true,
    })),
  ];
}

/** Where you stand: today's amount for a daily target, the week so far for a weekly one. */
export function targetProgress(
  t: Pick<WellnessTarget, "key" | "per">,
  logs: { date: string; type: string; value: number }[],
  date: string,
  weekStart: string,
): number {
  const mine = logs.filter((h) => h.type === t.key);
  const total = (
    t.per === "week"
      ? mine.filter((h) => h.date >= weekStart && h.date <= date)
      : mine.filter((h) => h.date === date)
  ).reduce((s, h) => s + Number(h.value), 0);
  return Math.round(total * 10) / 10;
}

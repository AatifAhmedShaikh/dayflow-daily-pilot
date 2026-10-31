import type { BlockType } from "@/lib/api";
import { Constants } from "@/integrations/supabase/types";
import { addDays, parseClock, toMinutes } from "@/lib/time";
import { YEAR_KINDS, kindOf, type ParsedYearItem } from "@/lib/year-calendar";

export type ParsedBlock = {
  weekday: number;
  title: string;
  start_time: string;
  end_time: string;
  location: string | null;
  type: BlockType;
};

export type ParsedTopic = { title: string; hours: number };

const DEADLINE_KINDS = Constants.public.Enums.deadline_type;
export type ParsedDeadline = {
  title: string;
  date: string;
  time: string | null;
  type: (typeof DEADLINE_KINDS)[number];
};

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const TYPES: BlockType[] = ["class", "lecture", "meeting", "office_hours", "other"];

function weekdayOf(value: unknown): number | null {
  if (typeof value === "number")
    return Number.isInteger(value) && value >= 0 && value <= 6 ? value : null;
  if (typeof value !== "string") return null;
  const s = value.trim().toLowerCase();
  if (/^[0-6]$/.test(s)) return Number(s);
  const i = DAYS.findIndex((d) => s.startsWith(d));
  return i >= 0 ? i : null;
}

/** Timetables often print afternoon slots as "1:00"; without am/pm, 1 to 5 o'clock means afternoon. */
function clockTime(value: unknown): string | null {
  const parsed = parseClock(value);
  if (!parsed) return null;
  const h = Number(parsed.time.slice(0, 2));
  return !parsed.meridiem && h >= 1 && h <= 5
    ? `${String(h + 12).padStart(2, "0")}${parsed.time.slice(2)}`
    : parsed.time;
}

function list(raw: unknown, key: string): unknown[] {
  if (Array.isArray(raw)) return raw;
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[key] : null;
  return Array.isArray(value) ? value : [];
}

const text = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Cleans whatever the model returned into valid, de-duplicated, sorted weekly blocks. */
export function normalizeBlocks(raw: unknown): ParsedBlock[] {
  const seen = new Set<string>();
  const out: ParsedBlock[] = [];
  for (const item of list(raw, "blocks")) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    const weekday = weekdayOf(b["weekday"] ?? b["day"]);
    const title = text(b["title"] ?? b["subject"], 80);
    const start = clockTime(b["start_time"] ?? b["start"]);
    let end = clockTime(b["end_time"] ?? b["end"]);
    if (weekday === null || !title || !start || !end) continue;
    if (toMinutes(end) <= toMinutes(start) && toMinutes(end) + 12 * 60 < 24 * 60) {
      const shifted = `${String(Number(end.slice(0, 2)) + 12).padStart(2, "0")}${end.slice(2)}`;
      end = toMinutes(shifted) > toMinutes(start) ? shifted : end;
    }
    if (toMinutes(end) <= toMinutes(start)) continue;
    const key = `${weekday}|${start}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const type = text(b["type"], 20).toLowerCase().replace(" ", "_") as BlockType;
    out.push({
      weekday,
      title,
      start_time: start,
      end_time: end,
      location: text(b["location"] ?? b["room"], 60) || null,
      type: TYPES.includes(type) ? type : "class",
    });
  }
  return out.sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
}

/** Cleans a syllabus reading into a study list with sensible hour estimates. */
export function normalizeTopics(raw: unknown): { subject: string; topics: ParsedTopic[] } {
  const seen = new Set<string>();
  const topics: ParsedTopic[] = [];
  for (const item of list(raw, "topics")) {
    const t =
      typeof item === "string"
        ? { title: item }
        : item && typeof item === "object"
          ? (item as Record<string, unknown>)
          : null;
    const title = text(t?.["title"] ?? t?.["name"], 80);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const hours = Number(t?.["hours"]);
    topics.push({
      title,
      hours:
        Number.isFinite(hours) && hours > 0
          ? Math.min(12, Math.max(0.5, Math.round(hours * 2) / 2))
          : 1.5,
    });
  }
  const subject =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? text((raw as Record<string, unknown>)["subject"], 60)
      : "";
  return { subject, topics: topics.slice(0, 40) };
}

/** Cleans a reading of dates into upcoming deadlines: valid days, known kinds, no repeats. */
export function normalizeDeadlines(raw: unknown, today: string): ParsedDeadline[] {
  const seen = new Set<string>();
  const out: ParsedDeadline[] = [];
  const latest = addDays(today, 2 * 366);
  for (const item of list(raw, "deadlines")) {
    if (!item || typeof item !== "object") continue;
    const d = item as Record<string, unknown>;
    const title = text(d["title"] ?? d["name"], 120);
    const date = text(d["date"], 10);
    const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date;
    if (!title || !real || date < today || date > latest) continue;
    const key = `${date}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const type = text(d["type"], 20).toLowerCase() as ParsedDeadline["type"];
    out.push({
      title,
      date,
      time: parseClock(d["time"])?.time ?? null,
      type: DEADLINE_KINDS.includes(type) ? type : "deadline",
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 60);
}

/** Cleans a reading of a whole-year calendar: real days, sane ranges, known kinds, no repeats. */
export function normalizeYearItems(
  raw: unknown,
  today: string,
): { name: string; items: ParsedYearItem[] } {
  const seen = new Set<string>();
  const items: ParsedYearItem[] = [];
  const earliest = addDays(today, -400);
  const latest = addDays(today, 800);
  const day = (v: unknown) => {
    const d = text(v, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, 0) === d ? d : null;
  };
  for (const item of list(raw, "items")) {
    if (!item || typeof item !== "object") continue;
    const d = item as Record<string, unknown>;
    const title = text(d["title"] ?? d["name"], 120);
    const start = day(d["start"] ?? d["date"]);
    if (!title || !start || start < earliest || start > latest) continue;
    const given = day(d["end"]);
    const end = given && given > start ? (given <= addDays(start, 400) ? given : start) : start;
    const key = `${start}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = text(d["kind"] ?? d["type"], 20).toLowerCase() as ParsedYearItem["kind"];
    items.push({ title, start, end, kind: YEAR_KINDS.includes(kind) ? kind : kindOf(title) });
  }
  const name =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? text((raw as Record<string, unknown>)["name"], 60)
      : "";
  return { name, items: items.sort((a, b) => a.start.localeCompare(b.start)).slice(0, 400) };
}

/* ---------------- receipts, food and workouts, read from a photo ---------------- */

// a missing value stays missing rather than turning into 0
const num = (v: unknown) => {
  const n =
    typeof v === "number"
      ? v
      : typeof v === "string" && /\d/.test(v)
        ? Number(v.replace(/[^\d.]/g, ""))
        : NaN;
  return Number.isFinite(n) ? n : null;
};
const short = (v: unknown, max: number) =>
  typeof v === "string" && v.trim()
    ? v
        .trim()
        .replace(/\s*[–—]\s*/g, ", ")
        .slice(0, max)
    : null;

/** A receipt or payment screenshot: the total, where, when and what kind of spending. */
export function normalizeReceipt(raw: unknown, categories: string[], today: string) {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const amount = num(r["amount"]);
  const date =
    typeof r["date"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r["date"]) ? r["date"] : null;
  const category = categories.find(
    (c) => c.toLowerCase() === String(r["category"] ?? "").toLowerCase(),
  );
  return {
    amount:
      amount !== null && amount > 0 && amount < 10_000_000 ? Math.round(amount * 100) / 100 : null,
    note: short(r["merchant"], 200),
    // a date in the future or more than two months back is more likely misread than real
    date: date && date <= today && date >= addDays(today, -62) ? date : today,
    category: category ?? "Other",
  };
}

/** Food from a photo or a nutrition label: each item's name, calories and protein. */
export function normalizeFood(raw: unknown) {
  const items = Array.isArray((raw as { items?: unknown })?.items)
    ? (raw as { items: unknown[] }).items
    : [];
  return {
    items: items
      .flatMap((x) => {
        const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
        const title = short(r["name"], 120);
        const calories = num(r["calories"]);
        const protein = num(r["protein"]);
        if (!title || calories === null || calories < 0 || calories > 5000) return [];
        return [
          {
            title,
            calories: Math.round(calories),
            protein:
              protein !== null && protein >= 0 && protein <= 500
                ? Math.round(protein * 10) / 10
                : 0,
          },
        ];
      })
      .slice(0, 12),
  };
}

/** A workout from a fitness app or watch screenshot. */
export function normalizeWorkout(raw: unknown, kinds: string[]) {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const minutes = num(r["minutes"]);
  const effort = String(r["effort"] ?? "").toLowerCase();
  const kind = kinds.find((k) => k.toLowerCase() === String(r["kind"] ?? "").toLowerCase());
  return {
    kind: kind ?? kinds.find((k) => k === "Cardio") ?? kinds[0]!,
    minutes: minutes !== null && minutes >= 1 && minutes <= 600 ? Math.round(minutes) : null,
    effort: effort === "easy" ? 1 : effort === "moderate" ? 2 : effort === "hard" ? 3 : null,
    note: short(r["note"], 500),
  };
}

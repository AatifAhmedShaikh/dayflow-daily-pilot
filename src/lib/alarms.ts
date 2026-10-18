import { fmtDuration, isoDate } from "@/lib/time";

/** An alarm. No days means it rings once, on `date`. */
export type Alarm = {
  id: string;
  time: string;
  label: string;
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  enabled: boolean;
  date: string | null;
  snoozeUntil: string | null;
};

export const SNOOZE_MINUTES = 10;
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function readAlarms(raw: unknown): Alarm[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    const a = (r ?? {}) as Partial<Alarm>;
    if (typeof a.id !== "string" || typeof a.time !== "string" || !/^\d{2}:\d{2}$/.test(a.time))
      return [];
    return [
      {
        id: a.id,
        time: a.time,
        label: typeof a.label === "string" ? a.label : "",
        days: Array.isArray(a.days) ? a.days.filter((d) => d >= 0 && d <= 6) : [],
        enabled: a.enabled !== false,
        date: typeof a.date === "string" ? a.date : null,
        snoozeUntil: typeof a.snoozeUntil === "string" ? a.snoozeUntil : null,
      },
    ];
  });
}

/** The day a one-off alarm set now would ring: today if the time is still ahead, else tomorrow. */
export function oneOffDate(time: string, now = new Date()): string {
  const [h, m] = time.split(":").map(Number);
  const at = new Date(now);
  at.setHours(h ?? 0, m ?? 0, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return isoDate(at);
}

/** Every time it will ring from `from` over the next `days` days, snooze included, soonest first. */
export function ringTimes(a: Alarm, from: number, days = 7): number[] {
  if (!a.enabled) return [];
  const out: number[] = [];
  if (a.snoozeUntil && Date.parse(a.snoozeUntil) >= from) out.push(Date.parse(a.snoozeUntil));
  const [h, m] = a.time.split(":").map(Number);
  for (let i = 0; i <= days; i++) {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    d.setHours(h ?? 0, m ?? 0, 0, 0);
    const due = a.days.length ? a.days.includes(d.getDay()) : a.date === isoDate(d);
    if (due && d.getTime() >= from) out.push(d.getTime());
  }
  return out.sort((x, y) => x - y);
}

export function nextRing(alarms: Alarm[], from: number): { alarm: Alarm; at: number } | null {
  let best: { alarm: Alarm; at: number } | null = null;
  for (const alarm of alarms) {
    const at = ringTimes(alarm, from)[0];
    if (at !== undefined && (!best || at < best.at)) best = { alarm, at };
  }
  return best;
}

/** "Once", "Every day", "Weekdays", "Weekends" or "Mon, Wed, Fri". */
export function repeatLabel(days: number[]): string {
  const set = [...new Set(days)].sort();
  if (!set.length) return "Once";
  if (set.length === 7) return "Every day";
  if (set.join() === "1,2,3,4,5") return "Weekdays";
  if (set.join() === "0,6") return "Weekends";
  return [1, 2, 3, 4, 5, 6, 0]
    .filter((d) => set.includes(d))
    .map((d) => NAMES[d])
    .join(", ");
}

export const ringsIn = (at: number, now = Date.now()) =>
  at - now < 60_000 ? "in under a minute" : `in ${fmtDuration(Math.round((at - now) / 60_000))}`;

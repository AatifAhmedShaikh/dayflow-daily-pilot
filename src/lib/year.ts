import type { Holiday } from "@/lib/holidays";
import { addDays } from "@/lib/time";

/**
 * A whole-year academic or office calendar: terms, exam weeks, breaks and events,
 * read from an upload once and kept with the interface settings.
 */

export const PERIOD_KINDS = ["term", "exam", "break", "event"] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];

export const PERIOD_LABEL: Record<PeriodKind, string> = {
  term: "Term",
  exam: "Exams",
  break: "Break",
  event: "Event",
};

/** How many days before the start the early heads-up comes, by kind. */
export const DEFAULT_REMIND: Record<PeriodKind, number> = { term: 3, exam: 7, break: 3, event: 2 };

export type YearPeriod = {
  id: string;
  title: string;
  /** first and last day, both inclusive */
  start: string;
  end: string;
  kind: PeriodKind;
  /** days before the start for the early heads-up; 0 or 1 means just the evening before and the morning of */
  remind: number;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// ponytail: kept in ui_preferences like alarms; fine for a few hundred periods, a table if it grows past that
export function readYear(raw: unknown): YearPeriod[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((r) => {
      const p = (r ?? {}) as Partial<YearPeriod>;
      if (typeof p.id !== "string" || typeof p.title !== "string" || !ISO.test(p.start ?? ""))
        return [];
      const start = p.start!;
      const kind = PERIOD_KINDS.includes(p.kind as PeriodKind) ? (p.kind as PeriodKind) : "event";
      return [
        {
          id: p.id,
          title: p.title,
          start,
          end: ISO.test(p.end ?? "") && p.end! >= start ? p.end! : start,
          kind,
          remind:
            Number.isInteger(p.remind) && p.remind! >= 0
              ? Math.min(60, p.remind!)
              : DEFAULT_REMIND[kind],
        },
      ];
    })
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

/**
 * Periods as day chips beside public holidays, for days in [from, to). A term would
 * sit on every day for months, so it only marks its first and last day.
 */
export function yearHolidays(periods: YearPeriod[], from: string, to: string): Holiday[] {
  const day = (id: string, title: string, date: string, note: string): Holiday => ({
    id,
    title,
    date,
    end: addDays(date, 1),
    kind: "festival",
    note,
  });
  return periods
    .flatMap((p): Holiday[] =>
      p.kind === "term"
        ? [
            day(`${p.id}:start`, `${p.title} starts`, p.start, "Term"),
            ...(p.end > p.start ? [day(`${p.id}:end`, `${p.title} ends`, p.end, "Term")] : []),
          ]
        : [
            {
              id: p.id,
              title: p.title,
              date: p.start,
              end: addDays(p.end, 1),
              kind: p.kind === "break" ? "public" : "festival",
              note: PERIOD_LABEL[p.kind],
            },
          ],
    )
    .filter((h) => h.date < to && h.end > from);
}

import { useState, type ReactNode } from "react";

/**
 * The few chart pieces DayFlow uses, so Money, Insights and the other pages draw numbers
 * the same way: a stat with a label and a note, a donut for shares of a whole, and
 * columns for something over time. Series colours come from --series-1 to --series-8.
 */

export const seriesColour = (n: number | null) =>
  n === null ? "var(--color-inksoft)" : `var(--series-${n})`;

/** One number that matters, what it is, and a line of context under it. */
export function Stat({
  label,
  value,
  note,
  tone,
  children,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: "good" | "bad" | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="caps text-inksoft">{label}</p>
      <p
        className={`mt-1 font-display text-heading font-extrabold tracking-[-0.02em] tnum sm:text-display ${
          tone === "bad" ? "text-rose" : ""
        }`}
      >
        {value}
      </p>
      {note && <p className="mt-0.5 text-meta text-inksoft tnum">{note}</p>}
      {children}
    </div>
  );
}

export type Slice = { key: string; label: string; value: number; colour: string };

/**
 * Shares of a whole. A thin ring with a small gap between slices; the total sits in the
 * middle and hovering or focusing a slice shows that slice instead.
 */
export function Donut({
  slices,
  total,
  label,
  format,
}: {
  slices: Slice[];
  total: string;
  label: string;
  format: (n: number) => string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const sum = slices.reduce((s, x) => s + x.value, 0);
  const shown = slices.find((s) => s.key === active);
  // slices are measured in hundredths of the ring; the gap is a sliver of surface
  const GAP = slices.length > 1 ? 0.9 : 0;
  let at = 0;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[200px]">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={label}>
        <circle
          cx="60"
          cy="60"
          r="48"
          fill="none"
          strokeWidth="14"
          style={{ stroke: "color-mix(in oklch, var(--color-ink) 7%, transparent)" }}
        />
        {sum > 0 &&
          slices.map((s) => {
            const len = (s.value / sum) * 100;
            const start = at;
            at += len;
            if (len <= 0) return null;
            return (
              <circle
                key={s.key}
                cx="60"
                cy="60"
                r="48"
                fill="none"
                pathLength={100}
                strokeWidth={active === s.key ? 17 : 14}
                strokeDasharray={`${Math.max(len - GAP, 0.3)} ${100 - Math.max(len - GAP, 0.3)}`}
                strokeDashoffset={-start}
                style={{ stroke: s.colour, transition: "stroke-width 150ms" }}
                onMouseEnter={() => setActive(s.key)}
                onMouseLeave={() => setActive(null)}
              >
                <title>{`${s.label}: ${format(s.value)}`}</title>
              </circle>
            );
          })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div className="max-w-[60%]">
          <p className="truncate text-caption text-inksoft">{shown ? shown.label : "Total"}</p>
          <p className="font-display text-title font-extrabold tnum">
            {shown ? format(shown.value) : total}
          </p>
          {shown && sum > 0 && (
            <p className="text-caption text-inksoft tnum">
              {Math.round((shown.value / sum) * 100)}%
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export type Column = { key: string; value: number; label: string; tick?: string | undefined };

/**
 * Something over time as thin columns on one axis. Hover or focus a column for its value;
 * an optional dashed line marks a target, such as an even daily pace.
 */
export function Columns({
  columns,
  format,
  label,
  target,
  targetLabel,
  highlight,
  height = "h-36",
}: {
  columns: Column[];
  format: (n: number) => string;
  label: string;
  target?: number | null | undefined;
  targetLabel?: string | undefined;
  highlight?: string | string[] | undefined;
  height?: string;
}) {
  const peak = Math.max(1, target ?? 0, ...columns.map((c) => c.value));
  const marked = new Set([highlight ?? []].flat());
  return (
    <figure aria-label={label}>
      <div className={`relative ${height}`}>
        {/* a few faint guide lines, so heights read without numbers on every column */}
        {[0.5, 1].map((f) => (
          <div
            key={f}
            aria-hidden
            className="absolute inset-x-0 border-t border-line/70"
            style={{ bottom: `${f * 100}%` }}
          />
        ))}
        {target != null && target > 0 && (
          <div
            aria-hidden
            className="absolute inset-x-0 z-10 border-t-[1.5px] border-dashed border-ink/45"
            style={{ bottom: `${(target / peak) * 100}%` }}
          >
            {targetLabel && (
              <span className="absolute -top-5 right-0 rounded bg-cream/90 px-1 text-label font-semibold text-inksoft">
                {targetLabel}
              </span>
            )}
          </div>
        )}
        <div role="list" className="absolute inset-0 flex items-end gap-[2px]">
          {columns.map((c) => (
            <div
              key={c.key}
              role="listitem"
              tabIndex={0}
              aria-label={`${c.label}: ${format(c.value)}`}
              className="group relative flex h-full flex-1 items-end outline-none"
            >
              <div
                className={`w-full rounded-t-[4px] transition-colors ${
                  marked.has(c.key)
                    ? "bg-olive"
                    : "bg-ink/25 group-hover:bg-ink/45 group-focus-visible:bg-ink/45"
                }`}
                style={{ height: c.value > 0 ? `max(3px, ${(c.value / peak) * 100}%)` : "0" }}
              />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-caption text-cream shadow-soft group-hover:block group-focus-visible:block">
                <span className="font-semibold tnum">{format(c.value)}</span>
                <span className="opacity-75"> · {c.label}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex h-4 gap-[2px] text-label text-inksoft tnum" aria-hidden>
        {columns.map((c) => (
          <span key={c.key} className="relative flex-1">
            {c.tick && <span className="absolute left-1/2 -translate-x-1/2">{c.tick}</span>}
          </span>
        ))}
      </div>
    </figure>
  );
}

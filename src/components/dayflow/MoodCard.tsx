import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DFButton } from "@/components/dayflow/Button";
import { useLogMood, type Mood } from "@/lib/api";
import { energyLevel, type MoodAction, type MoodReport } from "@/lib/mood";
import { WEEKDAY_LABELS, weekdayOf } from "@/lib/time";
import { haptic } from "@/lib/haptics";

const MOODS = [
  { score: 1, label: "Very low" },
  { score: 2, label: "Low" },
  { score: 3, label: "Okay" },
  { score: 4, label: "Good" },
  { score: 5, label: "Great" },
];

export function MoodCard({
  date,
  today,
  report,
  onAdd,
  name,
}: {
  name: string;
  date: string;
  today: Mood | undefined;
  report: MoodReport;
  onAdd: ((action: MoodAction) => void) | null;
}) {
  const logMood = useLogMood();
  const [note, setNote] = useState(today?.note ?? "");
  // the week chart and ideas fold away, so the check-in itself stays one tap
  const [more, setMore] = useState(false);
  useEffect(() => setNote(today?.note ?? ""), [today?.note, date]);

  const save = (score: number, withNote = note) =>
    logMood.mutate(
      { date, score, note: withNote.trim() || null },
      { onError: (e) => toast.error(e.message) },
    );

  return (
    <div className="card p-5">
      <h2 className="text-lead font-bold">
        {name ? `How are you feeling, ${name}?` : "How are you feeling?"}
      </h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {MOODS.map((m) => (
          <button
            key={m.score}
            onClick={() => {
              haptic();
              save(m.score);
            }}
            aria-pressed={today?.score === m.score}
            className={`rounded-xl border px-3 py-2 text-body-sm font-semibold ${
              today?.score === m.score
                ? "border-ink bg-ink text-cream"
                : "border-line bg-paper text-ink"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {today && (
        <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Energy">
          <span className="text-body-sm font-semibold">Energy</span>
          {(
            [
              [1, "Low"],
              [3, "Medium"],
              [5, "High"],
            ] as const
          ).map(([level, label]) => {
            const on = energyLevel(today.energy) === energyLevel(level);
            return (
              <button
                key={level}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  logMood.mutate(
                    { date, score: today.score, note: today.note, energy: level },
                    { onError: (e) => toast.error(e.message) },
                  )
                }
                className={`rounded-full border px-3 py-1.5 text-meta font-semibold ${
                  on ? "border-ink bg-ink text-cream" : "border-line bg-paper text-ink"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {today && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save(today.score);
            toast.success("Saved.");
          }}
        >
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={280}
            placeholder="Anything on your mind? (optional)"
            aria-label="Mood note"
            className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-paper px-3 text-body-sm"
          />
          <DFButton type="submit" size="sm" variant="quiet" disabled={note === (today.note ?? "")}>
            Save
          </DFButton>
        </form>
      )}

      <p className="mt-3 text-body-sm font-semibold">{report.headline}</p>
      <button
        onClick={() => setMore(!more)}
        aria-expanded={more}
        className="mt-1 text-meta font-semibold text-inksoft underline"
      >
        {more
          ? "Hide"
          : report.actions.length
            ? `See ${Math.min(3, report.actions.length)} ideas and your week`
            : "See your week"}
      </button>
      {more && (
        <>
          <div className="mt-4 flex items-end gap-1.5" aria-label="Your last seven days">
            {report.days.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-12 w-full items-end rounded bg-ink/5">
                  <div
                    className={`w-full rounded ${d.score === null ? "" : d.score <= 2 ? "bg-rose/70" : d.score === 3 ? "bg-amber/70" : "bg-olive/70"}`}
                    style={{ height: d.score === null ? 0 : `${d.score * 20}%` }}
                    title={d.score === null ? "No check-in" : MOODS[d.score - 1]?.label}
                  />
                </div>
                <span className="text-[10px] text-inksoft">
                  {WEEKDAY_LABELS[weekdayOf(d.date)]?.[0]}
                </span>
              </div>
            ))}
          </div>

          {report.insights.map((line) => (
            <p key={line} className="mt-1 text-meta text-inksoft">
              {line}
            </p>
          ))}

          {report.actions.length > 0 && (
            <ul className="mt-3 space-y-2">
              {report.actions.slice(0, 3).map((a) => (
                <li key={a.title} className="flex items-center justify-between gap-2 text-body-sm">
                  <span>{a.title}</span>
                  {onAdd && (
                    <DFButton size="sm" variant="quiet" onClick={() => onAdd(a)}>
                      Add to today
                    </DFButton>
                  )}
                </li>
              ))}
            </ul>
          )}

          <p className="mt-4 text-caption leading-snug text-inksoft">
            DayFlow spots patterns, it can't diagnose. If things feel heavy for a while, talk to
            someone you trust or a professional.
          </p>
        </>
      )}
    </div>
  );
}

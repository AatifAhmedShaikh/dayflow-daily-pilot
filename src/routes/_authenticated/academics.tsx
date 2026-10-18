import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { useAllDeadlines, useBlocks, useCourseMutations, useCourses, type Course } from "@/lib/api";
import {
  attendance,
  gradeScenario,
  neededOnRemaining,
  workloadWeeks,
  type Assessment,
} from "@/lib/academics";
import { isoDate, shortDate, weekStart } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/academics")({
  head: () => ({
    meta: [
      { title: "Academics | DayFlow" },
      {
        name: "description",
        content: "Attendance, grade scenarios and your semester at a glance.",
      },
      { property: "og:title", content: "Academics | DayFlow" },
      {
        property: "og:description",
        content: "Attendance, grade scenarios and your semester at a glance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AcademicsPage,
});

const input =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";

function readAssessments(raw: Course["assessments"]): Assessment[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    if (!r || typeof r !== "object" || Array.isArray(r)) return [];
    const a = r as Record<string, unknown>;
    return [
      {
        name: String(a["name"] ?? ""),
        weight: Number(a["weight"]) || 0,
        score: a["score"] === null || a["score"] === undefined ? null : Number(a["score"]),
        max: Number(a["max"]) || 100,
      },
    ];
  });
}

function AcademicsPage() {
  const courses = useCourses();
  const blocks = useBlocks();
  const deadlines = useAllDeadlines();
  const m = useCourseMutations();
  const [name, setName] = useState("");

  const have = new Set((courses.data ?? []).map((c) => c.name.toLowerCase()));
  const fromTimetable = [
    ...new Set(
      (blocks.data ?? [])
        .filter((b) => b.type === "class" || b.type === "lecture")
        .map((b) => b.title.trim())
        .filter((t) => t && !have.has(t.toLowerCase())),
    ),
  ];
  const weeks = workloadWeeks(
    (deadlines.data ?? []).filter((d) => d.date >= weekStart(isoDate())),
    isoDate(),
    16,
  );
  const peak = Math.max(1, ...weeks.map((w) => w.load));

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          eyebrow="Your semester"
          title="Academics"
          subtitle="Keep attendance above the line, see what each grade outcome would mean, and spot the heavy weeks early."
        />

        <section className="rounded-2xl border border-line bg-cream p-5">
          <h2 className="text-[16px] font-extrabold">Add a course</h2>
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              m.create.mutate([name.trim()], {
                onSuccess: () => {
                  setName("");
                  toast.success("Course added.");
                },
              });
            }}
          >
            <input
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder="Data structures"
              aria-label="Course name"
              className={`${input} min-w-[200px] flex-1`}
            />
            <DFButton type="submit" size="sm" disabled={!name.trim()}>
              Add
            </DFButton>
          </form>
          {fromTimetable.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-inksoft">
              From your timetable:
              <DFButton
                size="sm"
                variant="outline"
                onClick={() =>
                  m.create.mutate(fromTimetable, {
                    onSuccess: () => toast.success(`Added ${fromTimetable.length} courses.`),
                  })
                }
              >
                Add {fromTimetable.slice(0, 3).join(", ")}
                {fromTimetable.length > 3 ? ` +${fromTimetable.length - 3}` : ""}
              </DFButton>
            </div>
          )}
        </section>

        {courses.isLoading ? (
          <p className="text-[14px] text-inksoft">Loading your courses…</p>
        ) : !(courses.data ?? []).length ? (
          <p className="text-[15px] text-inksoft">
            No courses yet. Add one above to track attendance and grades.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {(courses.data ?? []).map((c) => (
              <CourseCard key={c.id} course={c} />
            ))}
          </div>
        )}

        <section>
          <h2 className="text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
            Semester workload map
          </h2>
          <p className="mt-1 text-[14px] text-inksoft">
            The next 16 weeks. Exams weigh most, then submissions and presentations.
          </p>
          <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {weeks.map((w) => {
              const level = w.load / peak;
              return (
                <li
                  key={w.week}
                  className="min-h-[92px] rounded-xl border border-line p-2.5"
                  style={{
                    background: w.load
                      ? `color-mix(in oklch, var(--${w.load >= 5 ? "rose" : "olive"}) ${Math.round(12 + level * 38)}%, var(--cream))`
                      : "var(--cream)",
                  }}
                >
                  <p className="flex justify-between text-[12px] font-bold">
                    <span>{shortDate(w.week)}</span>
                    <span className="text-inksoft">
                      {w.load === 0
                        ? "Free"
                        : w.load >= 5
                          ? "Heavy"
                          : w.load >= 3
                            ? "Busy"
                            : "Light"}
                    </span>
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[12px] leading-snug">
                    {w.items.slice(0, 3).map((d) => (
                      <li key={d.id} className="truncate">
                        {d.title}
                      </li>
                    ))}
                    {w.items.length > 3 && (
                      <li className="text-inksoft">+{w.items.length - 3} more</li>
                    )}
                  </ul>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </AppShell>
  );
}

/** Commits when you leave the field, so clearing it to retype doesn't save a zero. */
function NumberField({
  label,
  value,
  min,
  max,
  onCommit,
  suffix,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  onCommit: (v: number) => void;
  suffix?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() === "" || !Number.isFinite(n)) return setText(String(value));
    const v = Math.min(max ?? Infinity, Math.max(min, Math.round(n)));
    setText(String(v));
    if (v !== value) onCommit(v);
  };
  return (
    <label className="text-[12px] text-inksoft">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className={`${input} ml-1 w-16`}
      />
      {suffix}
    </label>
  );
}

function CourseCard({ course }: { course: Course }) {
  const m = useCourseMutations();
  const [rows, setRows] = useState<Assessment[]>(() => readAssessments(course.assessments));
  const [rest, setRest] = useState(70);
  const [goal, setGoal] = useState(70);

  useEffect(() => setRows(readAssessments(course.assessments)), [course.assessments]);

  const att = attendance(course.attended, course.total, Number(course.target_pct));
  const below = att.pct < Number(course.target_pct);
  const scenario = gradeScenario(rows, rest);
  const needed = neededOnRemaining(rows, goal);
  const save = (patch: Partial<Course>) => m.update.mutate({ id: course.id, ...patch });
  const saveRows = (next: Assessment[]) => {
    setRows(next);
    save({ assessments: next });
  };

  return (
    <section className="rounded-2xl border-2 border-ink bg-cream p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[18px] font-extrabold">{course.name}</h2>
        <button
          className="text-[13px] text-rose underline"
          onClick={() => {
            if (window.confirm(`Remove ${course.name}?`)) m.remove.mutate(course.id);
          }}
        >
          Remove
        </button>
      </div>

      <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.16em] text-inksoft">
        Attendance
      </p>
      <div className="mt-1 flex flex-wrap items-end gap-x-4 gap-y-2">
        <p
          className={`text-[30px] font-extrabold leading-none tnum ${below ? "text-rose" : "text-olive"}`}
        >
          {att.pct}%
        </p>
        <NumberField
          label="Attended"
          value={course.attended}
          min={0}
          onCommit={(v) => save({ attended: v, total: Math.max(v, course.total) })}
        />
        <NumberField
          label="of"
          value={course.total}
          min={0}
          onCommit={(v) => save({ total: v, attended: Math.min(v, course.attended) })}
        />
        <NumberField
          label="Target"
          value={Number(course.target_pct)}
          min={1}
          max={100}
          suffix="%"
          onCommit={(v) => save({ target_pct: v })}
        />
      </div>
      <p className="mt-2 text-[14px]">
        {course.total === 0
          ? "Log each class as you go and DayFlow will tell you where you stand."
          : below
            ? Number.isFinite(att.needed)
              ? `Attend the next ${att.needed} class${att.needed === 1 ? "" : "es"} in a row to get back to ${Number(course.target_pct)}%.`
              : "A 100% target can't be recovered once a class is missed."
            : att.canSkip
              ? `You can miss ${att.canSkip} more class${att.canSkip === 1 ? "" : "es"} and stay at or above ${Number(course.target_pct)}%.`
              : "You're right at the line. Don't miss the next one."}
      </p>
      <div className="mt-2 flex gap-2">
        <DFButton
          size="sm"
          variant="olive"
          onClick={() => save({ attended: course.attended + 1, total: course.total + 1 })}
        >
          I went
        </DFButton>
        <DFButton size="sm" variant="quiet" onClick={() => save({ total: course.total + 1 })}>
          I missed one
        </DFButton>
      </div>

      <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-inksoft">
        Grade scenarios
      </p>
      {rows.length > 0 && (
        <div className="mt-1 space-y-1.5">
          <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_3.75rem_1.25rem] gap-1.5 text-[11px] text-inksoft">
            <span>Assessment</span>
            <span>Weight %</span>
            <span>Score</span>
            <span>Out of</span>
            <span />
          </div>
          {rows.map((r, i) => {
            const set = (patch: Partial<Assessment>) =>
              setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            const commit = () => save({ assessments: rows });
            return (
              <div
                key={i}
                className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_3.75rem_1.25rem] items-center gap-1.5"
              >
                <input
                  value={r.name}
                  aria-label="Assessment name"
                  onChange={(e) => set({ name: e.target.value })}
                  onBlur={commit}
                  className={`${input} h-9 min-w-0`}
                />
                <input
                  type="number"
                  min={0}
                  value={r.weight}
                  aria-label="Weight"
                  onChange={(e) => set({ weight: Number(e.target.value) || 0 })}
                  onBlur={commit}
                  className={`${input} h-9 px-1 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
                />
                <input
                  type="number"
                  min={0}
                  value={r.score ?? ""}
                  placeholder="-"
                  aria-label="Score"
                  onChange={(e) =>
                    set({ score: e.target.value === "" ? null : Number(e.target.value) })
                  }
                  onBlur={commit}
                  className={`${input} h-9 px-1 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
                />
                <input
                  type="number"
                  min={1}
                  value={r.max}
                  aria-label="Out of"
                  onChange={(e) => set({ max: Number(e.target.value) || 1 })}
                  onBlur={commit}
                  className={`${input} h-9 px-1 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
                />
                <button
                  aria-label={`Remove ${r.name || "assessment"}`}
                  className="text-[16px] text-inksoft"
                  onClick={() => saveRows(rows.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
      <DFButton
        className="mt-2"
        size="sm"
        variant="quiet"
        onClick={() =>
          saveRows([
            ...rows,
            {
              name: rows.length ? `Assessment ${rows.length + 1}` : "Midterm",
              weight: 30,
              score: null,
              max: 100,
            },
          ])
        }
      >
        + Assessment
      </DFButton>

      {rows.length > 0 && (
        <div className="mt-3 space-y-3 rounded-xl bg-paper p-3">
          {scenario.remainingWeight > 0 ? (
            <label className="block text-[14px]">
              If I average <strong className="tnum">{rest}%</strong> on what's left, I finish on{" "}
              <strong className="tnum">{scenario.final}%</strong>
              <input
                type="range"
                min={0}
                max={100}
                value={rest}
                onChange={(e) => setRest(Number(e.target.value))}
                className="mt-1 w-full accent-[var(--olive)]"
              />
            </label>
          ) : (
            <p className="text-[14px]">
              Everything's marked. Final grade: <strong className="tnum">{scenario.final}%</strong>
            </p>
          )}
          {scenario.sofar !== null && (
            <p className="text-[13px] text-inksoft">
              {scenario.sofar}% on the {scenario.gradedWeight}% marked so far.
            </p>
          )}
          {needed !== null && (
            <p className="flex flex-wrap items-center gap-1.5 text-[14px]">
              To finish on
              <input
                type="number"
                min={0}
                max={100}
                value={goal}
                aria-label="Target grade"
                onChange={(e) => setGoal(Number(e.target.value) || 0)}
                className={`${input} h-8 w-16`}
              />
              % you need{" "}
              <strong className={needed > 100 ? "text-rose" : ""}>
                {needed > 100
                  ? "more than 100%: out of reach"
                  : needed <= 0
                    ? "nothing more: it's secured"
                    : `${needed}% on the remaining ${scenario.remainingWeight}%`}
              </strong>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

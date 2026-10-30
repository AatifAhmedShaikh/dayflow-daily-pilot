import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  typeLabel,
  useAllDeadlines,
  useBlocks,
  useCourseMutations,
  useCourses,
  type Course,
} from "@/lib/api";
import {
  attendance,
  gradeScenario,
  neededOnRemaining,
  workloadWeeks,
  type Assessment,
} from "@/lib/academics";
import { isoDate, parseISODate, shortDate, weekStart } from "@/lib/time";
import { useQueryClient } from "@tanstack/react-query";
import { removeWithUndo } from "@/lib/undo";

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

const loadLabel = (load: number) =>
  load === 0 ? "Free" : load >= 5 ? "Heavy" : load >= 3 ? "Busy" : "Light";
const loadTone = (load: number) =>
  load === 0 ? "bg-line" : load >= 5 ? "bg-rose" : load >= 3 ? "bg-amber" : "bg-olive";
const monthOf = (iso: string) =>
  parseISODate(iso).toLocaleDateString(undefined, { month: "short" });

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
  const busy = weeks.filter((w) => w.load > 0);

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
            className="mt-3 flex gap-2"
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
              className={`${input} h-11 min-w-0 flex-1`}
            />
            <DFButton type="submit" disabled={!name.trim()}>
              Add
            </DFButton>
          </form>
          {fromTimetable.length > 0 && (
            <div className="mt-4 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-inksoft">From your timetable</p>
                {fromTimetable.length > 1 && (
                  <DFButton
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      m.create.mutate(fromTimetable, {
                        onSuccess: () => toast.success(`Added ${fromTimetable.length} courses.`),
                      })
                    }
                  >
                    Add all {fromTimetable.length}
                  </DFButton>
                )}
              </div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {fromTimetable.map((course) => (
                  <li key={course} className="min-w-0 max-w-full">
                    <button
                      onClick={() =>
                        m.create.mutate([course], {
                          onSuccess: () => toast.success(`${course} added.`),
                        })
                      }
                      className="flex max-w-full items-start gap-1 rounded-full border border-line bg-paper px-3 py-1.5 text-left text-[13px] leading-snug transition-colors hover:border-ink"
                    >
                      <Plus size={14} className="mt-0.5 shrink-0" aria-hidden />
                      <span className="min-w-0">{course}</span>
                    </button>
                  </li>
                ))}
              </ul>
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
            The next 16 weeks at a glance. Exams weigh most, then submissions and presentations.
          </p>
          <div className="mt-3 rounded-2xl border border-line bg-cream p-4">
            <ol
              className="flex h-20 items-end gap-1"
              aria-label="Load for each of the next 16 weeks"
            >
              {weeks.map((w, i) => (
                <li
                  key={w.week}
                  title={`Week of ${shortDate(w.week)}: ${loadLabel(w.load)}`}
                  className={`flex-1 rounded-t-md ${loadTone(w.load)}`}
                  style={{ height: w.load ? `${Math.max(18, (w.load / peak) * 100)}%` : "8%" }}
                >
                  <span className="sr-only">
                    Week of {shortDate(w.week)}: {loadLabel(w.load)}
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-1 flex gap-1" aria-hidden>
              {weeks.map((w, i) => (
                <span key={w.week} className="flex flex-1 justify-center">
                  {i === 0 && <span className="size-1.5 rounded-full bg-ink" />}
                </span>
              ))}
            </div>
            <div
              className="mt-0.5 flex gap-1 text-[10px] font-semibold uppercase tracking-wider text-inksoft"
              aria-hidden
            >
              {weeks.map((w, i) => {
                const month = monthOf(w.week);
                return (
                  <span key={w.week} className="flex-1 overflow-visible whitespace-nowrap">
                    {i === 0 || month !== monthOf(weeks[i - 1]!.week) ? month : ""}
                  </span>
                );
              })}
            </div>
            <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-inksoft">
              {(["Light", "Busy", "Heavy"] as const).map((l, i) => (
                <span key={l} className="inline-flex items-center gap-1.5">
                  <span className={`size-2.5 rounded-sm ${loadTone([1, 3, 5][i]!)}`} aria-hidden />
                  {l}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-ink" aria-hidden />
                This week
              </span>
            </p>
          </div>

          {busy.length ? (
            <ul className="mt-3 space-y-2">
              {busy.map((w) => (
                <li key={w.week} className="flex gap-3 rounded-xl border border-line bg-cream p-3">
                  <span
                    className={`mt-1.5 size-2.5 shrink-0 rounded-full ${loadTone(w.load)}`}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline justify-between gap-2">
                      <span className="text-[14px] font-semibold">
                        {w.week === weeks[0]!.week ? "This week" : `Week of ${shortDate(w.week)}`}
                      </span>
                      <span className="text-[12px] font-semibold text-inksoft">
                        {loadLabel(w.load)}
                      </span>
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[13px] text-inksoft">
                      {w.items.map((d) => (
                        <li key={d.id} className="truncate">
                          {d.title} · {typeLabel(d.type)}, {shortDate(d.date)}
                        </li>
                      ))}
                    </ul>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[14px] text-inksoft">
              Nothing due in the next 16 weeks.{" "}
              <Link to="/deadlines" className="font-semibold text-ink underline">
                Add your exams and deadlines
              </Link>{" "}
              and the busy weeks show up here.
            </p>
          )}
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
  const qc = useQueryClient();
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
    <section className="rounded-2xl border border-line shadow-sm bg-cream p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[18px] font-extrabold">{course.name}</h2>
        <button
          className="text-[13px] text-rose underline"
          onClick={() =>
            removeWithUndo({
              qc,
              queryKey: "courses",
              id: course.id,
              message: `Removed ${course.name}.`,
              commit: () => m.remove.mutateAsync(course.id),
            })
          }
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

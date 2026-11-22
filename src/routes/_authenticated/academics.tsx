import { createFileRoute, Link } from "@tanstack/react-router";
import { GraduationCap, Plus } from "lucide-react";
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
  useUi,
  useUpdateUi,
  type Course,
} from "@/lib/api";
import {
  GRADE_SCALES,
  attendance,
  gradePointAverage,
  gradeScenario,
  letterFor,
  readMark,
  type GradeScale,
  neededOnRemaining,
  workloadWeeks,
  type Assessment,
} from "@/lib/academics";
import { daysUntil, isoDate, parseISODate, shortDate, weekStart } from "@/lib/time";
import { useQueryClient } from "@tanstack/react-query";
import { removeWithUndo } from "@/lib/undo";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";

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

const input = "field-sm";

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
  // sixteen weeks, or out to the last deadline set (a year at most), so a long term or a
  // final exam far off still shows
  const ahead = (deadlines.data ?? []).filter((d) => d.date >= weekStart(isoDate()));
  const last = ahead.reduce((m, d) => (d.date > m ? d.date : m), isoDate());
  const span = Math.min(
    52,
    Math.max(16, Math.ceil((daysUntil(last, weekStart(isoDate())) + 1) / 7)),
  );
  const weeks = workloadWeeks(ahead, isoDate(), span);
  const peak = Math.max(1, ...weeks.map((w) => w.load));
  const busy = weeks.filter((w) => w.load > 0);

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Your semester"
          title="Academics"
          subtitle="Keep attendance above the line, see what each grade outcome would mean, and spot the heavy weeks early."
        />

        <section className="card p-5">
          <h2 className="text-lead font-bold">Add a course</h2>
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
                <p className="text-meta font-semibold text-inksoft">From your timetable</p>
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
                      className="flex max-w-full items-start gap-1 rounded-full border border-line bg-paper px-3 py-1.5 text-left text-meta leading-snug transition-colors hover:border-ink"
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
          <LoadingRows label="Loading your courses" rows={2} />
        ) : !(courses.data ?? []).length ? (
          <EmptyState icon={GraduationCap} title="No courses yet">
            Add one above, or pick from your timetable, to track attendance and see what each grade
            would need.
          </EmptyState>
        ) : (
          <>
            <GpaCard courses={courses.data ?? []} />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(courses.data ?? []).map((c) => (
                <CourseCard key={c.id} course={c} />
              ))}
            </div>
          </>
        )}

        <section>
          <h2 className="caps text-inksoft">Semester workload map</h2>
          <p className="mt-1 text-body-sm text-inksoft">
            The next {span} weeks at a glance. Exams weigh most, then submissions and presentations.
          </p>
          <div className="mt-3 card p-4">
            <ol
              className={`flex h-20 items-end ${span > 26 ? "gap-px" : "gap-1"}`}
              aria-label={`Load for each of the next ${span} weeks`}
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
            <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-caption text-inksoft">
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
                      <span className="text-body-sm font-semibold">
                        {w.week === weeks[0]!.week ? "This week" : `Week of ${shortDate(w.week)}`}
                      </span>
                      <span className="text-caption font-semibold text-inksoft">
                        {loadLabel(w.load)}
                      </span>
                    </p>
                    <ul className="mt-1 space-y-0.5 text-meta text-inksoft">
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
            <p className="mt-3 text-body-sm text-inksoft">
              Nothing due in the next {span} weeks.{" "}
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
    <label className="text-caption text-inksoft">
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
  // a mark being typed, which may be a letter until it's read on leaving the box
  const [marks, setMarks] = useState<Record<number, string | undefined>>({});
  const scale = useUi().ui.gradeScale;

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
    <section className="card p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-title font-bold">{course.name}</h2>
        <span className="ml-auto">
          <NumberField
            label="Credits"
            value={Number(course.credits ?? 0)}
            min={0}
            max={60}
            onCommit={(v) => save({ credits: v || null })}
          />
        </span>
        <button
          className="text-meta text-rose underline"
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

      <p className="mt-3 caps text-inksoft">Attendance</p>
      <div className="mt-1 flex flex-wrap items-end gap-x-4 gap-y-2">
        <p
          className={`text-display font-extrabold leading-none tnum ${below ? "text-rose" : "text-olive"}`}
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
      <p className="mt-2 text-body-sm">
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

      <p className="mt-5 caps text-inksoft">Grade scenarios</p>
      {rows.length > 0 && (
        <div className="mt-1 space-y-1.5">
          <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_3.75rem_1.25rem] gap-1.5 text-label text-inksoft">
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
                  inputMode="decimal"
                  value={marks[i] ?? r.score ?? ""}
                  placeholder="-"
                  aria-label="Score, or a letter grade"
                  title="A number, or a letter such as B+"
                  onChange={(e) => setMarks({ ...marks, [i]: e.target.value })}
                  onBlur={() => {
                    const typed = marks[i];
                    setMarks({ ...marks, [i]: undefined });
                    if (typed === undefined) return;
                    // a number is the score; a letter is the lowest mark it stands for
                    const score = /^\s*\d+(\.\d+)?\s*$/.test(typed)
                      ? Number(typed)
                      : readMark(typed, scale) === null
                        ? typed.trim()
                          ? r.score
                          : null
                        : Math.round(((readMark(typed, scale) ?? 0) / 100) * r.max * 10) / 10;
                    saveRows(rows.map((x, j) => (j === i ? { ...x, score } : x)));
                  }}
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
                  className="text-lead text-inksoft"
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
            <label className="block text-body-sm">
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
            <p className="text-body-sm">
              Everything's marked. Final grade: <strong className="tnum">{scenario.final}%</strong>
            </p>
          )}
          {scenario.sofar !== null && (
            <p className="text-meta text-inksoft">
              {scenario.sofar}% on the {scenario.gradedWeight}% marked so far, a{" "}
              <strong className="text-ink">{letterFor(scenario.sofar, scale).letter}</strong>.
            </p>
          )}
          {needed !== null && (
            <p className="flex flex-wrap items-center gap-1.5 text-body-sm">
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

/** The grade point average so far, across every course with something marked. */
function GpaCard({ courses }: { courses: Course[] }) {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const scale = ui.gradeScale;
  const graded = courses.map((c) => ({
    name: c.name,
    pct: gradeScenario(readAssessments(c.assessments), 0).sofar,
    credits: c.credits === null ? null : Number(c.credits),
  }));
  const avg = gradePointAverage(graded, scale);
  return (
    <section
      className="hero flex flex-wrap items-end gap-x-8 gap-y-4 p-5 sm:p-6"
      aria-label="Grade point average"
    >
      <div>
        <p className="caps text-inksoft">Grade point average</p>
        <p className="mt-1 font-display text-display font-extrabold tnum">
          {avg ? avg.gpa.toFixed(2) : "None yet"}
          {avg && (
            <span className="text-title text-inksoft"> / {scale === "4" ? "4.0" : "10"}</span>
          )}
        </p>
        <p className="text-meta text-inksoft">
          {avg
            ? `Across ${avg.credits} credit${avg.credits === 1 ? "" : "s"}, weighted by credits.`
            : "Add a mark to any course to see it."}
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {graded
          .filter((g) => g.pct !== null)
          .map((g) => (
            <li key={g.name} className="rounded-full bg-cream/80 px-3 py-1 text-meta">
              {g.name}: <strong>{letterFor(g.pct!, scale).letter}</strong>
            </li>
          ))}
      </ul>
      <label className="ml-auto text-meta">
        <span className="mr-2 text-inksoft">Scale</span>
        <select
          value={scale}
          onChange={(e) => updateUi.save({ gradeScale: e.target.value as GradeScale })}
          className={`${input} h-9`}
        >
          {(Object.keys(GRADE_SCALES) as GradeScale[]).map((k) => (
            <option key={k} value={k}>
              {GRADE_SCALES[k].name}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}

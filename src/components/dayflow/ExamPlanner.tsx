import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { DFButton } from "@/components/dayflow/Button";
import { Sheet } from "@/components/dayflow/Sheet";
import { Stepper } from "@/components/dayflow/Stepper";
import {
  useBlocks,
  useDeadlineMutations,
  useProfile,
  useSavePlan,
  useTasks,
  type Deadline,
  type Task,
} from "@/lib/api";
import { readDocumentParts } from "@/lib/file-reader";
import { readSyllabus } from "@/lib/ocr.functions";
import { planExams, planStudySessions, type StudyItem } from "@/lib/scheduler";
import {
  addDays,
  daysUntil,
  fmtDuration,
  fmtTime,
  isoDate,
  longDate,
  nowMinutes,
  toMinutes,
} from "@/lib/time";

type Topic = { title: string; hours: number };

/**
 * Exam mode: give it an exam (or just an end date) and optionally a syllabus,
 * and it spreads revision over your free time without touching fixed commitments.
 */
export function ExamPlanner({
  deadline,
  onClose,
}: {
  deadline: Deadline | null;
  onClose: () => void;
}) {
  const today = isoDate();
  const [title, setTitle] = useState(deadline?.title ?? "");
  const [until, setUntil] = useState(deadline?.date ?? addDays(today, 14));
  const [type, setType] = useState<Deadline["type"]>(deadline?.type ?? "exam");
  const [from, setFrom] = useState(today);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [totalHours, setTotalHours] = useState(deadline?.type === "assignment" ? 6 : 10);
  const [dailyCap, setDailyCap] = useState(2);
  const [sessionMax, setSessionMax] = useState(60);
  const [reading, setReading] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [showPaste, setShowPaste] = useState(false);

  const profile = useProfile();
  const blocks = useBlocks();
  const tasks = useTasks(from, until);
  const savePlan = useSavePlan();
  const deadlineM = useDeadlineMutations();

  const label = title.trim() || "your exam";
  const items: StudyItem[] = useMemo(() => {
    const list = topics.length
      ? topics.map((t) => ({ title: `${label} · ${t.title}`, minutes: Math.round(t.hours * 60) }))
      : [{ title: `Revision: ${label}`, minutes: Math.round(totalHours * 60) }];
    if (type === "exam" && topics.length && daysUntil(until, from) >= 3)
      list.push({ title: `Full review: ${label}`, minutes: Math.min(120, dailyCap * 60) });
    return list;
  }, [topics, totalHours, label, type, until, from, dailyCap]);

  const plan = useMemo(() => {
    const byDate: Record<string, Task[]> = {};
    for (const t of tasks.data ?? []) {
      // the unfinished sessions of this plan are about to be replaced
      if (deadline && t.deadline_id === deadline.id && t.status === "planned") continue;
      (byDate[t.date] ??= []).push(t);
    }
    return planStudySessions({
      items,
      from,
      until,
      blocks: blocks.data ?? [],
      tasksByDate: byDate,
      wake: fmtTime(profile.data?.wake_time) || "07:00",
      sleep: fmtTime(profile.data?.sleep_time) || "23:00",
      now: from === today ? nowMinutes() : null,
      dailyCap: Math.round(dailyCap * 60),
      sessionMax,
    });
  }, [
    items,
    from,
    until,
    tasks.data,
    blocks.data,
    profile.data,
    dailyCap,
    sessionMax,
    deadline,
    today,
  ]);

  const days = useMemo(() => {
    const grouped: Record<string, typeof plan.sessions> = {};
    for (const s of plan.sessions) (grouped[s.date] ??= []).push(s);
    return Object.entries(grouped);
  }, [plan]);

  async function readFiles(files: File[], text = "") {
    try {
      setReading("Preparing your file…");
      // a long syllabus is read a part at a time, and the topics are put together
      const parts = files.length
        ? await readDocumentParts(files, "syllabus")
        : [{ images: [], text }];
      const res: Awaited<ReturnType<typeof readSyllabus>> = { subject: "", topics: [] };
      for (const [i, doc] of parts.entries()) {
        setReading(
          parts.length > 1
            ? `Reading the syllabus, part ${i + 1} of ${parts.length}…`
            : "Reading the syllabus…",
        );
        const got = await readSyllabus({ data: doc });
        res.subject ||= got.subject;
        for (const t of got.topics)
          if (!res.topics.some((x) => x.title.toLowerCase() === t.title.toLowerCase()))
            res.topics.push(t);
      }
      if (!res.topics.length) {
        toast.error("No topics could be found. Try pasting the list of units or chapters instead.");
        return;
      }
      setTopics(res.topics);
      if (!title.trim() && res.subject) setTitle(res.subject);
      setShowPaste(false);
      toast.success(`Found ${res.topics.length} topics. Adjust the hours if they look off.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reading the syllabus failed. Try again.");
    } finally {
      setReading(null);
    }
  }

  async function save() {
    const problem = !title.trim()
      ? "Give it a name first."
      : until <= from
        ? "The date needs to be after the start of the plan."
        : !plan.sessions.length
          ? "There isn't enough free time in that range. Try a higher daily limit or an earlier start."
          : null;
    if (problem) {
      toast.error(problem);
      return;
    }
    try {
      const id =
        deadline?.id ??
        (
          await deadlineM.create.mutateAsync({
            title: title.trim(),
            date: until,
            type,
            priority: 1,
          })
        ).id;
      const saved = await savePlan.mutateAsync({
        deadlineId: id,
        rows: plan.sessions.map((s) => ({
          title: s.title.slice(0, 120),
          date: s.date,
          start_time: s.start_time,
          end_time: s.end_time,
          category: "study" as const,
          category_key: "study",
          source: "exam_plan" as const,
          status: "planned" as const,
          priority: 1,
        })),
      });
      toast.success(
        `${saved.added} study ${saved.added === 1 ? "session" : "sessions"} added around your fixed week.${keptNote(saved.kept)}`,
      );
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The plan didn't save. Try again.");
    }
  }

  const free = plan.freeMinutes;
  const needed = plan.neededMinutes;
  const placed = needed - plan.unplacedMinutes;

  return (
    <Sheet
      open
      onClose={onClose}
      size="lg"
      eyebrow="Exam mode"
      title={deadline ? `Plan revision for ${deadline.title}` : "Organise a syllabus"}
      description="Sessions go into your free time only. Classes and anything already planned stay exactly where they are."
    >
      {!deadline && (
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block sm:col-span-3">
            <span className={labelClass}>What's it for?</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Database Systems final"
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Kind</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as Deadline["type"])}
              className={inputClass}
            >
              <option value="exam">Exam</option>
              <option value="assignment">Assignment</option>
              <option value="deadline">Finish by a date</option>
            </select>
          </label>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="block">
          <span className={labelClass}>Start studying</span>
          <input
            type="date"
            min={today}
            value={from}
            onChange={(e) => setFrom(e.target.value || today)}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>{type === "exam" ? "Exam date" : "Due date"}</span>
          <input
            type="date"
            min={addDays(from, 1)}
            value={until}
            disabled={!!deadline}
            onChange={(e) => setUntil(e.target.value)}
            className={inputClass}
          />
        </label>
      </div>

      <section className="mt-5 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lead font-bold">Syllabus</h3>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-9 cursor-pointer items-center rounded-full border border-ink/25 px-3.5 text-meta font-semibold focus-within:ring-2 focus-within:ring-olive">
              <input
                type="file"
                accept="application/pdf,.pdf,image/*,.heic,.txt,.md"
                multiple
                className="sr-only"
                disabled={!!reading}
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = "";
                  if (files.length) void readFiles(files);
                }}
              />
              {reading ?? "Upload syllabus"}
            </label>
            <DFButton size="sm" variant="quiet" onClick={() => setShowPaste((v) => !v)}>
              Paste text
            </DFButton>
          </div>
        </div>
        <p className="mt-1 text-meta text-inksoft">
          PDF, photo or screenshot. DayFlow splits it into topics and estimates the hours each
          needs.
        </p>
        {showPaste && (
          <div className="mt-3">
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={5}
              placeholder="Unit 1: Relational model…"
              aria-label="Syllabus text"
              className={`${inputClass} h-auto py-2`}
            />
            <DFButton
              className="mt-2"
              size="sm"
              disabled={!pasted.trim() || !!reading}
              onClick={() => void readFiles([], pasted)}
            >
              Read this
            </DFButton>
          </div>
        )}

        {topics.length ? (
          <ul className="mt-3 divide-y divide-line">
            {topics.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 py-2">
                <input
                  value={t.title}
                  aria-label={`Topic ${i + 1}`}
                  onChange={(e) =>
                    setTopics((prev) =>
                      prev.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)),
                    )
                  }
                  className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-paper px-2.5 text-body-sm"
                />
                <Stepper
                  hideLabel
                  label={`Hours for ${t.title}`}
                  value={t.hours}
                  step={0.5}
                  min={0.5}
                  max={12}
                  unit="h"
                  onChange={(hours) =>
                    setTopics((prev) => prev.map((x, j) => (j === i ? { ...x, hours } : x)))
                  }
                />
                <button
                  className="text-meta text-rose underline"
                  onClick={() => setTopics((prev) => prev.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </li>
            ))}
            <li className="flex gap-3 pt-2">
              <button
                className="text-meta font-semibold text-olive underline"
                onClick={() => setTopics((prev) => [...prev, { title: "New topic", hours: 1.5 }])}
              >
                Add a topic
              </button>
              <button className="text-meta text-inksoft underline" onClick={() => setTopics([])}>
                Clear topics
              </button>
            </li>
          </ul>
        ) : (
          <div className="mt-3 max-w-sm">
            <Stepper
              label="Hours of revision you need"
              value={totalHours}
              step={1}
              min={1}
              max={200}
              unit="h"
              onChange={setTotalHours}
            />
          </div>
        )}
      </section>

      <section className="mt-5 grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-2">
        <Stepper
          label="Most per day"
          value={dailyCap}
          step={0.5}
          min={0.5}
          max={8}
          unit="h"
          onChange={setDailyCap}
        />
        <label className="flex items-center justify-between gap-2 text-body-sm font-semibold">
          Longest session
          <select
            value={sessionMax}
            onChange={(e) => setSessionMax(Number(e.target.value))}
            className="h-9 rounded-lg border border-line bg-paper px-2 text-body-sm font-normal"
          >
            {[30, 45, 60, 90, 120].map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="mt-5 rounded-2xl border border-line bg-paper p-4" aria-live="polite">
        <p className="text-body font-semibold">
          You have {fmtDuration(free)} free before {longDate(until)}. This plan uses{" "}
          {fmtDuration(placed)} across {plan.sessions.length} session
          {plan.sessions.length === 1 ? "" : "s"}.
        </p>
        {plan.unplacedMinutes > 0 && (
          <p className="mt-1 text-body-sm text-rose">
            {fmtDuration(plan.unplacedMinutes)} didn't fit. Raise the daily limit, start earlier, or
            trim the topics.
          </p>
        )}
        <ol className="mt-3 max-h-64 space-y-2 overflow-y-auto">
          {days.map(([date, sessions]) => (
            <li key={date}>
              <p className="caps text-inksoft">{longDate(date)}</p>
              {sessions.map((s, i) => (
                <p key={i} className="text-body-sm tnum">
                  {s.start_time} - {s.end_time} · {s.title}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-5 flex gap-2">
        <DFButton
          className="flex-1"
          onClick={save}
          disabled={savePlan.isPending || deadlineM.create.isPending || !plan.sessions.length}
        >
          {savePlan.isPending ? "Saving…" : deadline ? "Save plan" : "Create plan"}
        </DFButton>
        <DFButton variant="quiet" onClick={onClose}>
          Cancel
        </DFButton>
      </div>
    </Sheet>
  );
}

const labelClass = "field-label";
const inputClass = "field w-full";

/**
 * Several exams close together: one plan that interleaves revision for all of them,
 * giving each slot to whichever subject is most behind for the days it has left.
 */
export function BalanceExams({ exams }: { exams: Deadline[] }) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState<Record<string, number>>({});
  const today = isoDate();
  const until = exams.reduce((m, e) => (e.date > m ? e.date : m), today);
  const profile = useProfile();
  const blocks = useBlocks();
  const tasks = useTasks(today, until);
  const savePlan = useSavePlan();
  const ids = new Set(exams.map((e) => e.id));

  const plan = useMemo(() => {
    const byDate: Record<string, Task[]> = {};
    for (const t of tasks.data ?? []) {
      // these exams' unfinished sessions are about to be replaced
      if (t.deadline_id && ids.has(t.deadline_id) && t.status === "planned") continue;
      (byDate[t.date] ??= []).push(t);
    }
    return planExams({
      exams: exams.map((e) => ({
        id: e.id,
        title: e.title,
        date: e.date,
        minutes: (hours[e.id] ?? 6) * 60,
      })),
      from: today,
      blocks: blocks.data ?? [],
      tasksByDate: byDate,
      wake: fmtTime(profile.data?.wake_time) || "07:00",
      sleep: fmtTime(profile.data?.sleep_time) || "23:00",
      now: nowMinutes(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exams, hours, tasks.data, blocks.data, profile.data, today]);

  async function save() {
    try {
      let added = 0;
      let kept = 0;
      for (const e of exams) {
        const saved = await savePlan.mutateAsync({
          deadlineId: e.id,
          rows: plan.sessions
            .filter((s) => s.examId === e.id)
            .map((s) => ({
              title: s.title.slice(0, 120),
              date: s.date,
              start_time: s.start_time,
              end_time: s.end_time,
              category: "study" as const,
              category_key: "study",
              source: "exam_plan" as const,
              status: "planned" as const,
              priority: 1,
            })),
        });
        added += saved.added;
        kept += saved.kept;
      }
      toast.success(
        `${added} ${added === 1 ? "session" : "sessions"} across ${exams.length} exams.${keptNote(kept)}`,
      );
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The plan didn't save. Try again.");
    }
  }

  return (
    <>
      <DFButton size="sm" variant="outline" onClick={() => setOpen(true)}>
        Balance all {exams.length} exams
      </DFButton>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Revise for every exam"
        description="Sessions alternate between subjects, and the one most behind for its date goes first. Your fixed week and plans stay as they are."
      >
        <ul className="divide-y divide-line">
          {exams.map((e) => {
            const placed = plan.sessions
              .filter((s) => s.examId === e.id)
              .reduce((m, s) => m + toMinutes(s.end_time) - toMinutes(s.start_time), 0);
            return (
              <li key={e.id} className="flex items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{e.title}</span>
                  <span className="block text-meta text-inksoft tnum">
                    {longDate(e.date)} · {fmtDuration(placed)} planned
                    {plan.short[e.id] ? `, ${fmtDuration(plan.short[e.id]!)} didn't fit` : ""}
                  </span>
                </span>
                <label className="flex items-center gap-1.5 text-meta">
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={hours[e.id] ?? 6}
                    onChange={(x) =>
                      setHours({
                        ...hours,
                        [e.id]: Math.max(1, Math.min(60, Number(x.target.value) || 1)),
                      })
                    }
                    aria-label={`Hours for ${e.title}`}
                    className="field-sm w-16 tnum"
                  />
                  h
                </label>
              </li>
            );
          })}
        </ul>
        <DFButton
          className="mt-4 w-full"
          disabled={savePlan.isPending || !plan.sessions.length}
          onClick={save}
        >
          Plan {plan.sessions.length} sessions
        </DFButton>
      </Sheet>
    </>
  );
}

/** Says how many changed sessions a re-plan left alone. */
function keptNote(kept: number) {
  return kept
    ? ` ${kept} ${kept === 1 ? "session you changed was" : "sessions you changed were"} kept as they are.`
    : "";
}

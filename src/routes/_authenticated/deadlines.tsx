import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  DEADLINE_TYPES,
  typeLabel,
  useDeadlineMutations,
  useAllDeadlines,
  useDeadlines,
  useIsStudent,
  type Deadline,
  usePlanTasks,
} from "@/lib/api";
import { deadlineUrgency, deadlineRisks } from "@/lib/academics";
import { readDocumentParts } from "@/lib/file-reader";
import { readDeadlines, type ParsedDeadline } from "@/lib/ocr.functions";
import { readSchoolFeed } from "@/lib/calendar.functions";
import { Hourglass, Upload } from "lucide-react";
import { daysUntil, fmtTime, isoDate, longDate, parseISODate } from "@/lib/time";
import { useQueryClient } from "@tanstack/react-query";
import { removeWithUndo } from "@/lib/undo";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";

export const Route = createFileRoute("/_authenticated/deadlines")({
  head: () => ({
    meta: [
      { title: "Deadlines | DayFlow" },
      {
        name: "description",
        content: "Every exam, submission, interview and bill, counting down.",
      },
      { property: "og:title", content: "Deadlines | DayFlow" },
      {
        property: "og:description",
        content: "Every exam, submission, interview and bill, counting down.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DeadlinesPage,
});

/** How many days ahead each kind usually needs to start worrying. */
const DEFAULT_WARN: Record<Deadline["type"], number> = {
  exam: 14,
  assignment: 5,
  deadline: 7,
  event: 2,
  submission: 7,
  presentation: 5,
  interview: 3,
  bill: 5,
  milestone: 7,
};

const input = "field-sm";

// the everyday kinds first; the rest are there when you need them
const COMMON: Deadline["type"][] = ["exam", "assignment", "deadline", "bill", "interview"];
const typeOptions = (
  <>
    {COMMON.map((t) => (
      <option key={t} value={t}>
        {typeLabel(t)}
      </option>
    ))}
    <optgroup label="More">
      {DEADLINE_TYPES.filter((t) => !COMMON.includes(t)).map((t) => (
        <option key={t} value={t}>
          {typeLabel(t)}
        </option>
      ))}
    </optgroup>
  </>
);

function dueAt(d: Pick<Deadline, "date" | "due_time">): Date {
  const at = parseISODate(d.date);
  const [h, m] = d.due_time ? fmtTime(d.due_time).split(":").map(Number) : [23, 59];
  at.setHours(h ?? 23, m ?? 59, 0, 0);
  return at;
}

function countdown(ms: number): string {
  if (ms <= 0) return "Due now";
  const mins = Math.floor(ms / 60_000);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  if (days) return `${days}d ${hours}h`;
  return hours ? `${hours}h ${mins % 60}m` : `${mins}m`;
}

/** The time left, redrawn on its own each minute so the rest of the page isn't. */
function Countdown({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return <>{countdown(at - now)}</>;
}

const TONE = {
  urgent: { bar: "bg-rose", text: "text-rose", label: "Urgent" },
  soon: { bar: "bg-amber", text: "text-ink", label: "Coming up" },
  later: { bar: "bg-olive", text: "text-olive", label: "On the horizon" },
};
const tone = (d: Deadline, ms: number) => TONE[deadlineUrgency(ms / 86_400_000, d.warn_days)];

function DeadlinesPage() {
  const today = isoDate();
  const deadlines = useDeadlines(today);
  const planTasks = usePlanTasks();
  const risks = new Map(
    deadlineRisks(deadlines.data ?? [], planTasks.data ?? [], today).map((r) => [
      r.deadline.id,
      r.reason,
    ]),
  );
  const m = useDeadlineMutations();
  const qc = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<Deadline["type"] | "all">("all");
  const [type, setType] = useState<Deadline["type"]>("exam");
  const [editing, setEditing] = useState<string | null>(null);

  // the order and colours change by the day, so the list is redrawn every quarter hour (and
  // on coming back to the app); each countdown keeps its own minute
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 15 * 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const rows = (deadlines.data ?? [])
    .map((d) => ({ d, ms: dueAt(d).getTime() - now }))
    .filter(({ ms }) => ms > -3_600_000)
    .sort((a, b) => a.ms - b.ms);
  const kinds = DEADLINE_TYPES.filter((t) => rows.some((r) => r.d.type === t));
  const active = filter !== "all" && kinds.includes(filter) ? filter : "all";
  const shown = rows.filter((r) => active === "all" || r.d.type === active);

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Countdown"
          title="Deadlines"
          subtitle="Everything with a due date, counting down. Amber means it's getting close, red means it's urgent."
        />

        {kinds.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Show">
            {(["all", ...kinds] as const).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={active === k}
                onClick={() => setFilter(k)}
                className={`h-8 rounded-full px-3 text-meta font-semibold ${
                  active === k ? "bg-ink text-cream" : "border border-line text-inksoft"
                }`}
              >
                {k === "all" ? "Everything" : typeLabel(k)}
              </button>
            ))}
          </div>
        )}

        {deadlines.isLoading ? (
          <LoadingRows label="Loading your deadlines" />
        ) : !shown.length ? (
          <EmptyState icon={Hourglass} title="Nothing counting down">
            Add an exam, a bill or a milestone below, or read them from a photo of your schedule.
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {shown.map(({ d, ms }) => {
              const t = tone(d, ms);
              const warnSpan = Math.max(1, d.warn_days) * 86_400_000;
              const fill = Math.min(100, Math.max(4, (1 - ms / warnSpan) * 100));
              return (
                <li key={d.id} className="card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="line-clamp-2 break-words text-lead font-bold" title={d.title}>
                        {d.title}
                      </p>
                      <p className="text-caption text-inksoft">
                        {typeLabel(d.type)} · {longDate(d.date)}
                        {d.due_time ? ` · ${fmtTime(d.due_time)}` : ""}
                      </p>
                    </div>
                    <p className={`shrink-0 text-right text-heading font-bold tnum ${t.text}`}>
                      <Countdown at={dueAt(d).getTime()} />
                    </p>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/8">
                    <div className={`h-full rounded-full ${t.bar}`} style={{ width: `${fill}%` }} />
                  </div>
                  <p className="mt-1.5 text-caption text-inksoft">
                    {t.label} · warns {d.warn_days} day{d.warn_days === 1 ? "" : "s"} ahead
                    {daysUntil(d.date, today) === 0 ? " · today" : ""}
                  </p>
                  {risks.has(d.id) && (
                    <p className="mt-1 text-caption font-semibold text-rose">
                      At risk: {risks.get(d.id)}
                    </p>
                  )}

                  {editing === d.id ? (
                    <form
                      className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const data = new FormData(e.currentTarget);
                        m.update.mutate(
                          {
                            id: d.id,
                            title: String(data.get("title")).trim() || d.title,
                            date: String(data.get("date")) || d.date,
                            due_time: String(data.get("time") ?? "") || null,
                            warn_days: Number(data.get("warn")),
                          },
                          {
                            onSuccess: () => {
                              setEditing(null);
                              toast.success("Saved.");
                            },
                            onError: (err) => toast.error(err.message),
                          },
                        );
                      }}
                    >
                      <input
                        name="title"
                        defaultValue={d.title}
                        aria-label="Name"
                        className={`${input} w-full`}
                      />
                      <input
                        name="date"
                        type="date"
                        defaultValue={d.date}
                        aria-label="Date"
                        className={input}
                      />
                      <input
                        name="time"
                        type="time"
                        defaultValue={fmtTime(d.due_time)}
                        aria-label="Time"
                        className={input}
                      />
                      <input
                        name="warn"
                        type="number"
                        min={0}
                        max={365}
                        defaultValue={d.warn_days}
                        aria-label="Warning days"
                        className={`${input} w-16`}
                      />
                      <DFButton type="submit" size="sm">
                        Save
                      </DFButton>
                      <DFButton size="sm" variant="ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </DFButton>
                    </form>
                  ) : (
                    <div className="mt-2 flex gap-3 text-meta">
                      <button className="underline" onClick={() => setEditing(d.id)}>
                        Edit
                      </button>
                      {(d.type === "exam" || d.type === "assignment") && (
                        <Link
                          to="/month"
                          search={{ plan: d.id }}
                          className="font-semibold underline"
                        >
                          Plan revision
                        </Link>
                      )}
                      <button
                        className="text-rose underline"
                        onClick={() =>
                          removeWithUndo({
                            qc,
                            queryKey: "deadlines",
                            id: d.id,
                            message: `Removed ${d.title}.`,
                            commit: () => m.remove.mutateAsync(d.id),
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <section className="card p-5">
          <h2 className="text-lead font-bold">Add a deadline</h2>
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const title = String(data.get("title") ?? "").trim();
              const date = String(data.get("date") ?? "");
              if (!title || !date) {
                toast.error("It needs a name and a date.");
                return;
              }
              m.create.mutate(
                {
                  title,
                  date,
                  type,
                  priority: 1,
                  due_time: String(data.get("time") ?? "") || null,
                  warn_days: Number(data.get("warn") ?? DEFAULT_WARN[type]),
                },
                {
                  onSuccess: () => {
                    form.reset();
                    toast.success(`${title} is on the board.`);
                  },
                  onError: (err) => toast.error(err.message),
                },
              );
            }}
          >
            <input
              name="title"
              placeholder="Internship interview"
              aria-label="Name"
              maxLength={120}
              className={`${input} min-w-[180px] flex-1`}
            />
            <select
              aria-label="Type"
              value={type}
              onChange={(e) => setType(e.target.value as Deadline["type"])}
              className={input}
            >
              {typeOptions}
            </select>
            <input name="date" type="date" min={today} aria-label="Date" className={input} />
            <input name="time" type="time" aria-label="Time (optional)" className={input} />
            <label className="flex items-center gap-1.5 text-meta text-inksoft">
              Warn
              <input
                key={type}
                name="warn"
                type="number"
                min={0}
                max={365}
                defaultValue={DEFAULT_WARN[type]}
                aria-label="Warning days"
                className={`${input} w-16`}
              />
              days before
            </label>
            <DFButton type="submit" size="sm" disabled={m.create.isPending}>
              Add
            </DFButton>
          </form>
        </section>

        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          <DeadlineUpload existing={deadlines.data ?? []} source="any" />
          <DeadlineUpload existing={deadlines.data ?? []} source="classroom" />
          <div className="sm:col-span-2">
            <DeadlineUpload existing={deadlines.data ?? []} source="lms" />
          </div>
        </div>

        <PastDeadlines today={today} />
      </div>
    </AppShell>
  );
}

type Found = ParsedDeadline & { keep: boolean; dupe: boolean };

/** A photo, screenshot or PDF of due dates becomes deadlines you check before they're added. */
function DeadlineUpload({
  existing,
  source,
}: {
  existing: Deadline[];
  source: "any" | "classroom" | "lms";
}) {
  const classroom = source === "classroom";
  const lms = source === "lms";
  const [feed, setFeed] = useState("");
  const m = useDeadlineMutations();
  const [reading, setReading] = useState<string | null>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [saving, setSaving] = useState(false);

  async function read(files: File[]) {
    if (!files.length) return;
    try {
      setReading("Preparing your file…");
      // a long course outline is read a part at a time, and the dates are put together
      const parts = await readDocumentParts(files, "syllabus");
      const today = isoDate();
      const res = { deadlines: [] as ParsedDeadline[] };
      for (const [i, doc] of parts.entries()) {
        setReading(
          parts.length > 1
            ? `Finding the dates, part ${i + 1} of ${parts.length}…`
            : "Finding the dates…",
        );
        const got = await readDeadlines({ data: { doc, today, source } });
        for (const d of got.deadlines)
          if (
            !res.deadlines.some(
              (x) => x.date === d.date && x.title.toLowerCase() === d.title.toLowerCase(),
            )
          )
            res.deadlines.push(d);
      }
      if (!res.deadlines.length) {
        toast.error(
          classroom
            ? "No assignments with due dates were found. Screenshot the To-do page with the due dates showing."
            : "No upcoming dates were found. Try a sharper photo, or add them above.",
        );
        return;
      }
      const onBoard = new Set(existing.map((d) => `${d.date}|${d.title.toLowerCase()}`));
      setFound(
        res.deadlines.map((d) => {
          const dupe = onBoard.has(`${d.date}|${d.title.toLowerCase()}`);
          return { ...d, keep: !dupe, dupe };
        }),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reading that file failed. Try again.");
    } finally {
      setReading(null);
    }
  }

  /** A course site's calendar link: its coming events, ready to check before adding. */
  async function readFeed() {
    try {
      setReading("Reading your course calendar…");
      const today = isoDate();
      const events = await readSchoolFeed({ data: { url: feed, from: today } });
      const onBoard = new Set(existing.map((d) => `${d.date}|${d.title.toLowerCase()}`));
      const items = events
        .map((e) => {
          const at = e.allDay ? null : new Date(e.start);
          const date = at ? isoDate(at) : e.start.slice(0, 10);
          const time = at
            ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`
            : null;
          const type: Deadline["type"] = /\b(exam|midterm|mid-term|final|test|quiz)\b/i.test(
            e.title,
          )
            ? "exam"
            : "assignment";
          const dupe = onBoard.has(`${date}|${e.title.toLowerCase()}`);
          return { title: e.title.slice(0, 120), date, time, type, keep: !dupe, dupe };
        })
        .filter((f) => f.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!items.length) {
        toast.error("Nothing coming up in that calendar.");
        return;
      }
      setFound(items);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reading that calendar failed. Try again.");
    } finally {
      setReading(null);
    }
  }

  async function addAll() {
    const picked = (found ?? []).filter((f) => f.keep && f.title.trim() && f.date);
    setSaving(true);
    try {
      await Promise.all(
        picked.map((f) =>
          m.create.mutateAsync({
            title: f.title.trim(),
            date: f.date,
            type: f.type,
            priority: 1,
            due_time: f.time,
            warn_days: DEFAULT_WARN[f.type],
          }),
        ),
      );
      toast.success(`${picked.length} deadline${picked.length === 1 ? "" : "s"} on the board.`);
      setFound(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add them. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const set = (i: number, patch: Partial<Found>) =>
    setFound((list) => list && list.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const count = (found ?? []).filter((f) => f.keep).length;

  return (
    <section id={classroom ? "classroom" : undefined} className="scroll-mt-24 card p-5">
      <h2 className="text-lead font-bold">
        {lms
          ? "Add from Canvas, Moodle, Blackboard or Brightspace"
          : classroom
            ? "Add from Google Classroom"
            : "Add from a photo or PDF"}
      </h2>
      {lms ? (
        <>
          <p className="mt-1 text-body-sm text-inksoft">
            Your course site has a calendar link with every assignment and exam. Paste it once and
            the whole term goes on the board, after you check it.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-body-sm">
            <li>Canvas: Calendar, then Calendar Feed at the bottom right.</li>
            <li>Moodle: Calendar, then Export calendar, then Get calendar URL.</li>
            <li>Blackboard: Calendar, the settings cog, then Share calendar.</li>
            <li>Brightspace: Calendar, then Subscribe.</li>
          </ul>
          {!found && (
            <form
              className="mt-3 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (feed.trim()) void readFeed();
              }}
            >
              <input
                value={feed}
                onChange={(e) => setFeed(e.target.value)}
                placeholder="https://school.instructure.com/feeds/calendars/user_….ics"
                aria-label="Course calendar link"
                className={`${input} min-w-0 flex-1`}
              />
              <DFButton type="submit" size="sm" disabled={!feed.trim() || !!reading}>
                {reading ?? "Read it"}
              </DFButton>
            </form>
          )}
        </>
      ) : classroom ? (
        <>
          <p className="mt-1 text-body-sm text-inksoft">
            Turn your Classroom to-do list into deadlines with reminders.
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-body-sm">
            <li>
              Open{" "}
              <a
                href="https://classroom.google.com"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Classroom
              </a>{" "}
              and go to To-do (or a class's Classwork).
            </li>
            <li>Take a screenshot with the due dates showing, and scroll for more.</li>
            <li>Choose the screenshots here. You can pick several at once.</li>
          </ol>
        </>
      ) : (
        <p className="mt-1 text-body-sm text-inksoft">
          Snap an assignment sheet, an exam timetable or your class portal. DayFlow finds the dates,
          and you check them before they go on the board.
        </p>
      )}
      {!found && !lms && (
        <label
          className={`mt-3 inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-ink/25 px-4 text-body-sm font-semibold ${reading ? "pointer-events-none opacity-60" : ""}`}
        >
          <Upload size={16} aria-hidden />
          {reading ?? (classroom ? "Choose Classroom screenshots" : "Choose a photo or PDF")}
          <input
            type="file"
            accept="image/*,application/pdf,text/plain,.heic,.heif"
            multiple
            className="sr-only"
            disabled={!!reading}
            onChange={(e) => {
              void read([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {found && (
        <>
          <p className="mt-3 text-meta font-semibold text-inksoft">
            Found {found.length}. Untick anything you don't want, and fix any that look off.
          </p>
          <ul className="mt-2 divide-y divide-line">
            {found.map((f, i) => (
              <li key={i} className="flex items-start gap-3 py-3">
                <input
                  type="checkbox"
                  checked={f.keep}
                  onChange={(e) => set(i, { keep: e.target.checked })}
                  aria-label={`Add ${f.title}`}
                  className="mt-3 h-4 w-4 shrink-0 accent-[var(--olive)]"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <input
                    value={f.title}
                    maxLength={120}
                    onChange={(e) => set(i, { title: e.target.value })}
                    aria-label="Name"
                    className={`${input} w-full`}
                  />
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <select
                      value={f.type}
                      onChange={(e) => set(i, { type: e.target.value as Deadline["type"] })}
                      aria-label="Type"
                      className={`${input} col-span-2 w-full sm:col-span-1`}
                    >
                      {typeOptions}
                    </select>
                    <input
                      type="date"
                      value={f.date}
                      onChange={(e) => set(i, { date: e.target.value })}
                      aria-label="Date"
                      className={`${input} w-full`}
                    />
                    <input
                      type="time"
                      value={f.time ?? ""}
                      onChange={(e) => set(i, { time: e.target.value || null })}
                      aria-label="Time (optional)"
                      className={`${input} w-full`}
                    />
                  </div>
                  {f.dupe && <p className="text-caption text-inksoft">Already on the board.</p>}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <DFButton size="sm" disabled={!count || saving} onClick={addAll}>
              {saving ? "Adding…" : `Add ${count} to the board`}
            </DFButton>
            <DFButton size="sm" variant="quiet" onClick={() => setFound(null)}>
              Cancel
            </DFButton>
          </div>
        </>
      )}
    </section>
  );
}

/** What's already been and gone: kept as a record instead of disappearing once it passes. */
function PastDeadlines({ today }: { today: string }) {
  const all = useAllDeadlines();
  const student = useIsStudent();
  const past = (all.data ?? []).filter((d) => d.date < today).reverse();
  if (!past.length) return null;
  return (
    <details className="card p-5">
      <summary className="cursor-pointer text-lead font-bold">
        Past <span className="text-meta font-semibold text-inksoft">({past.length})</span>
      </summary>
      <ul className="mt-3 divide-y divide-line">
        {past.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-2 text-body-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{d.title}</span>
              <span className="block text-meta text-inksoft">
                {typeLabel(d.type)}, {longDate(d.date)}
              </span>
            </span>
            {student && (d.type === "exam" || d.type === "assignment") && (
              <Link to="/academics" className="text-meta font-semibold text-olive underline">
                Add the mark
              </Link>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

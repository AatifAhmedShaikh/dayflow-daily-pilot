import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  DEADLINE_TYPES,
  typeLabel,
  useDeadlineMutations,
  useDeadlines,
  type Deadline,
} from "@/lib/api";
import { DEFAULT_WARN, deadlineUrgency } from "@/lib/academics";
import { CLASSROOM_CLIENT_ID, loadGoogle, readClassroom } from "@/lib/classroom";
import { readDocument } from "@/lib/file-reader";
import { readDeadlines, type ParsedDeadline } from "@/lib/ocr.functions";
import { GraduationCap, Upload } from "lucide-react";
import { daysUntil, fmtTime, isoDate, longDate, parseISODate } from "@/lib/time";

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

const input =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";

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

const TONE = {
  urgent: { bar: "bg-rose", text: "text-rose", label: "Urgent" },
  soon: { bar: "bg-amber", text: "text-ink", label: "Coming up" },
  later: { bar: "bg-olive", text: "text-olive", label: "On the horizon" },
};
const tone = (d: Deadline, ms: number) => TONE[deadlineUrgency(ms / 86_400_000, d.warn_days)];

function DeadlinesPage() {
  const today = isoDate();
  const deadlines = useDeadlines(today);
  const m = useDeadlineMutations();
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<Deadline["type"] | "all">("all");
  const [type, setType] = useState<Deadline["type"]>("exam");
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const rows = (deadlines.data ?? [])
    .map((d) => ({ d, ms: dueAt(d).getTime() - now }))
    .filter(({ ms }) => ms > -3_600_000)
    .sort((a, b) => a.ms - b.ms);
  const kinds = DEADLINE_TYPES.filter((t) => rows.some((r) => r.d.type === t));
  const shown = rows.filter((r) => filter === "all" || r.d.type === filter);

  return (
    <AppShell>
      <div className="space-y-7">
        <PageHeader
          eyebrow="Countdown"
          title="Deadlines"
          subtitle="Exams, submissions, interviews, bills and milestones. Each one turns amber inside its warning window and red when it's close."
        />

        <section className="rounded-2xl border border-line bg-cream p-5">
          <h2 className="text-[16px] font-extrabold">Add one</h2>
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
              {DEADLINE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </select>
            <input name="date" type="date" min={today} aria-label="Date" className={input} />
            <input name="time" type="time" aria-label="Time (optional)" className={input} />
            <label className="flex items-center gap-1.5 text-[13px] text-inksoft">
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

        <DeadlineUpload existing={deadlines.data ?? []} />

        {kinds.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Show">
            {(["all", ...kinds] as const).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={filter === k}
                onClick={() => setFilter(k)}
                className={`h-8 rounded-full px-3 text-[13px] font-semibold ${
                  filter === k ? "bg-ink text-cream" : "border border-line text-inksoft"
                }`}
              >
                {k === "all" ? "Everything" : typeLabel(k)}
              </button>
            ))}
          </div>
        )}

        {deadlines.isLoading ? (
          <p className="text-[14px] text-inksoft">Loading your deadlines…</p>
        ) : !shown.length ? (
          <p className="text-[15px] text-inksoft">
            Nothing counting down. Add an exam, a bill or a milestone above.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {shown.map(({ d, ms }) => {
              const t = tone(d, ms);
              const warnSpan = Math.max(1, d.warn_days) * 86_400_000;
              const fill = Math.min(100, Math.max(4, (1 - ms / warnSpan) * 100));
              return (
                <li key={d.id} className="rounded-2xl border-2 border-ink bg-cream p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[16px] font-extrabold">{d.title}</p>
                      <p className="text-[12px] text-inksoft">
                        {typeLabel(d.type)} · {longDate(d.date)}
                        {d.due_time ? ` · ${fmtTime(d.due_time)}` : ""}
                      </p>
                    </div>
                    <p className={`shrink-0 text-right text-[20px] font-extrabold tnum ${t.text}`}>
                      {countdown(ms)}
                    </p>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-line">
                    <div className={`h-full rounded-full ${t.bar}`} style={{ width: `${fill}%` }} />
                  </div>
                  <p className="mt-1.5 text-[12px] text-inksoft">
                    {t.label} · warns {d.warn_days} day{d.warn_days === 1 ? "" : "s"} ahead
                    {daysUntil(d.date, today) === 0 ? " · today" : ""}
                  </p>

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
                    <div className="mt-2 flex gap-3 text-[13px]">
                      <button className="underline" onClick={() => setEditing(d.id)}>
                        Edit
                      </button>
                      <button
                        className="text-rose underline"
                        onClick={() => {
                          if (window.confirm(`Remove ${d.title}?`))
                            m.remove.mutate(d.id, { onError: (err) => toast.error(err.message) });
                        }}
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
      </div>
    </AppShell>
  );
}

type Found = ParsedDeadline & { keep: boolean; dupe: boolean };

/** A photo, screenshot or PDF of due dates, or Google Classroom, becomes deadlines you check before they're added. */
function DeadlineUpload({ existing }: { existing: Deadline[] }) {
  const m = useDeadlineMutations();
  const [reading, setReading] = useState<string | null>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // the sign-in pop-up must open straight from the tap, so Google's script loads first
    if (CLASSROOM_CLIENT_ID) loadGoogle().catch(() => {});
  }, []);

  function review(list: ParsedDeadline[]) {
    const onBoard = new Set(existing.map((d) => `${d.date}|${d.title.toLowerCase()}`));
    setFound(
      list.map((d) => {
        const dupe = onBoard.has(`${d.date}|${d.title.toLowerCase()}`);
        return { ...d, keep: !dupe, dupe };
      }),
    );
  }

  async function read(files: File[]) {
    if (!files.length) return;
    try {
      setReading("Preparing your file…");
      const doc = await readDocument(files, "syllabus");
      setReading("Finding the dates…");
      const today = isoDate();
      const res = await readDeadlines({ data: { doc, today } });
      if (!res.deadlines.length) {
        toast.error("No upcoming dates were found. Try a sharper photo, or add them above.");
        return;
      }
      review(res.deadlines);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reading that file failed. Try again.");
    } finally {
      setReading(null);
    }
  }

  async function fromClassroom() {
    try {
      setReading("Reading Google Classroom…");
      const list = await readClassroom(isoDate());
      if (!list.length) {
        toast.success("Nothing due in Google Classroom. You're all caught up.");
        return;
      }
      review(list);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Google Classroom didn't answer. Try again.");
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
    <section className="rounded-2xl border border-line bg-cream p-5">
      <h2 className="text-[16px] font-extrabold">Add from a photo, PDF or Google Classroom</h2>
      <p className="mt-1 text-[14px] text-inksoft">
        Snap an assignment sheet, an exam timetable or your class portal, or bring in what's due in
        Google Classroom. DayFlow finds the dates, and you check them before they go on the board.
      </p>
      <p className="mt-1 text-[13px] text-inksoft">
        Got the whole year's academic or office calendar?{" "}
        <Link to="/year" className="font-semibold underline">
          Upload it on Year calendar
        </Link>{" "}
        to get its terms, breaks and exams in one go.
      </p>
      {!found && (
        <div className="mt-3 flex flex-wrap gap-2">
          <label
            className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border-2 border-ink px-4 text-[14px] font-semibold ${reading ? "pointer-events-none opacity-60" : ""}`}
          >
            <Upload size={16} aria-hidden />
            {reading ?? "Choose a photo or PDF"}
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
          <button
            type="button"
            disabled={!!reading || !CLASSROOM_CLIENT_ID}
            onClick={() => void fromClassroom()}
            className="inline-flex h-10 items-center gap-2 rounded-full border-2 border-ink px-4 text-[14px] font-semibold disabled:opacity-60"
          >
            <GraduationCap size={16} aria-hidden />
            Import from Google Classroom
          </button>
        </div>
      )}
      {!found && !CLASSROOM_CLIENT_ID && (
        <p className="mt-2 text-[12px] text-inksoft">
          Google Classroom import switches on once the app has a Google client ID
          (VITE_GOOGLE_CLIENT_ID).
        </p>
      )}
      {found && (
        <>
          <p className="mt-3 text-[13px] font-semibold text-inksoft">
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
                      {DEADLINE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {typeLabel(t)}
                        </option>
                      ))}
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
                  {f.dupe && <p className="text-[12px] text-inksoft">Already on the board.</p>}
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

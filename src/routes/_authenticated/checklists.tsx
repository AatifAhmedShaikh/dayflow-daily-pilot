import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  checklistGroup,
  checklistItems,
  routineIs,
  useChecklistMutations,
  useChecklists,
  useUi,
  useUpdateUi,
  type Checklist,
} from "@/lib/api";
import {
  RoutineHistory,
  RoutineSchedule,
  RoutineTicks,
  useRun,
} from "@/components/dayflow/Routines";
import { addDays, isoDate, shortDate } from "@/lib/time";
import { useQueryClient } from "@tanstack/react-query";
import { removeWithUndo } from "@/lib/undo";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { ListChecks } from "lucide-react";

export const Route = createFileRoute("/_authenticated/checklists")({
  head: () => ({
    meta: [
      { title: "Routines | DayFlow" },
      {
        name: "description",
        content: "Reusable checklists and routines, with every version kept.",
      },
      { property: "og:title", content: "Routines | DayFlow" },
      {
        property: "og:description",
        content: "Reusable checklists and routines, with every version kept.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ChecklistsPage,
});

// a time on a step, like "(5 min)" at the end or "5 min:" at the start, gives it a time limit
const TEMPLATES: { title: string; items: string[] }[] = [
  {
    title: "Morning routine",
    items: [
      "Drink a glass of water (2 min)",
      "Stretch (5 min)",
      "Shower and get ready (20 min)",
      "Breakfast (15 min)",
      "Look over today's plan (5 min)",
    ],
  },
  {
    title: "Study session",
    items: [
      "Clear the desk and silence your phone (2 min)",
      "Review last session's notes (10 min)",
      "Focused study block (25 min)",
      "Short break (5 min)",
      "Second study block (25 min)",
      "Test yourself on what you covered (10 min)",
      "Note what to do next time (3 min)",
    ],
  },
  {
    title: "Work day start",
    items: [
      "Check calendar and messages (10 min)",
      "Pick today's top three (5 min)",
      "First deep work block (50 min)",
      "Stand up and stretch (5 min)",
    ],
  },
  {
    title: "Home workout",
    items: [
      "Warm-up (5 min)",
      "Strength circuit (20 min)",
      "Cardio (10 min)",
      "Cool down and stretch (5 min)",
      "Drink water and log the workout (2 min)",
    ],
  },
  {
    title: "Evening wind-down",
    items: [
      "Tidy the desk (5 min)",
      "Set out tomorrow's things (5 min)",
      "Close the day in DayFlow (3 min)",
      "Screens off and read (20 min)",
      "Lights out",
    ],
  },
  {
    title: "Gym session",
    items: [
      "Warm-up: 5 min cardio",
      "Mobility: hips and shoulders",
      "Squat 3 × 8",
      "Bench press 3 × 8",
      "Row 3 × 10",
      "Plank 3 × 45s",
      "Stretch and cool down",
      "Log water and protein",
    ],
  },
  {
    title: "College day",
    items: [
      "Check today's timetable",
      "Pack laptop, charger and notes",
      "ID card",
      "Water bottle and snack",
      "Review yesterday's lecture notes",
      "Note any new deadlines",
    ],
  },
  {
    title: "Coding project",
    items: [
      "Pull latest and run the app",
      "Pick one issue for this session",
      "Write or update tests",
      "Commit with a clear message",
      "Push and open a pull request",
      "Update the project notes",
    ],
  },
  {
    title: "Internship application",
    items: [
      "Read the role and note key skills",
      "Tailor CV to the role",
      "Write a short cover letter",
      "Link portfolio or GitHub",
      "Submit the application",
      "Add a follow-up date to Deadlines",
    ],
  },
  {
    title: "Travel packing",
    items: [
      "Tickets and ID",
      "Phone, charger and power bank",
      "Medication",
      "Clothes for each day",
      "Toiletries",
      "Keys, wallet, headphones",
      "Unplug and lock up",
    ],
  },
];

const input = "field-sm";

function ChecklistsPage() {
  const today = isoDate();
  const lists = useChecklists();
  const m = useChecklistMutations();
  const [creating, setCreating] = useState(false);

  // one entry per checklist; older versions sit behind it
  const groups = useMemo(() => {
    const byGroup = new Map<string, Checklist[]>();
    for (const c of lists.data ?? [])
      byGroup.set(checklistGroup(c), [...(byGroup.get(checklistGroup(c)) ?? []), c]);
    return [...byGroup.values()].map((versions) => ({
      versions,
      active: versions.find((v) => v.active) ?? versions[versions.length - 1]!,
    }));
  }, [lists.data]);
  const unused = TEMPLATES.filter((t) => !groups.some((g) => g.active.title === t.title));

  // once you have checklists they come first; templates move below them
  const templates = (unused.length > 0 || !creating) && (
    <section className="card p-5">
      <h2 className="text-lead font-bold">
        {groups.length ? "Add another" : "Start from a template"}
      </h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {unused.map((t) => (
          <DFButton
            key={t.title}
            size="sm"
            variant="outline"
            disabled={m.create.isPending}
            onClick={() =>
              m.create.mutate(t, { onSuccess: () => toast.success(`${t.title} added.`) })
            }
          >
            + {t.title}
          </DFButton>
        ))}
        <DFButton size="sm" variant="quiet" onClick={() => setCreating(true)}>
          + Your own
        </DFButton>
      </div>
    </section>
  );

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Track"
          title="Routines"
          subtitle="Tick through them each day. Change one and save it as a new version, so you can always go back."
        />

        {groups.length > 0 && <Vacation />}
        {!groups.length && templates}

        {creating && (
          <Editor
            title=""
            items={[]}
            onCancel={() => setCreating(false)}
            onSave={(title, items) =>
              m.create.mutate(
                { title, items },
                {
                  onSuccess: () => {
                    setCreating(false);
                    toast.success(`${title} added.`);
                  },
                },
              )
            }
          />
        )}

        {lists.isLoading ? (
          <LoadingRows label="Loading your checklists" rows={2} />
        ) : !groups.length ? (
          <EmptyState icon={ListChecks} title="No checklists yet">
            Pick a template above or make your own. Tick through it each day, and it resets by
            itself.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {groups.map((g) => (
              <ChecklistCard
                key={checklistGroup(g.active)}
                active={g.active}
                versions={g.versions}
                date={today}
              />
            ))}
          </div>
        )}

        {groups.length > 0 && templates}
      </div>
    </AppShell>
  );
}

/** Items added and removed going from one version to the next. */
function diff(from: string[], to: string[]) {
  return {
    added: to.filter((i) => !from.includes(i)),
    removed: from.filter((i) => !to.includes(i)),
  };
}

function ChecklistCard({
  active,
  versions,
  date,
}: {
  active: Checklist;
  versions: Checklist[];
  date: string;
}) {
  const m = useChecklistMutations();
  const qc = useQueryClient();
  const updateUi = useUpdateUi();
  const [editing, setEditing] = useState(false);
  const { items, done, reset } = useRun(active, date);
  const ordered = [...versions].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const previous = ordered[ordered.indexOf(active) - 1];
  const changes = previous ? diff(checklistItems(previous), items) : null;
  if (editing)
    return (
      <Editor
        title={active.title}
        items={items}
        versioned
        onCancel={() => setEditing(false)}
        onSave={async (title, list, asNew) => {
          try {
            // a rename applies to every version so they stay together
            if (title !== active.title) {
              await Promise.all(versions.map((v) => m.update.mutateAsync({ id: v.id, title })));
              updateUi.save((cur) => ({
                routines: cur.routines.map((r) => (routineIs(r, active) ? { ...r, title } : r)),
              }));
            }
            if (asNew) {
              const n = Math.max(
                0,
                ...versions.map((v) => Number(v.version_label.match(/\d+/)?.[0] ?? 0)),
              );
              await m.create.mutateAsync({
                title,
                items: list,
                version_label: `Version ${n + 1}`,
                ...(active.group_id ? { group_id: active.group_id } : {}),
              });
            } else {
              await m.update.mutateAsync({ id: active.id, items: list });
            }
            setEditing(false);
            toast.success(asNew ? "Saved as a new version." : "Saved.");
          } catch {
            /* the mutation already said what went wrong */
          }
        }}
      />
    );

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-title font-bold">{active.title}</h2>
          <p className="text-caption text-inksoft tnum">
            {done.size} of {items.length} today · {active.version_label}
          </p>
        </div>
        {versions.length > 1 && (
          <select
            aria-label={`Version of ${active.title}`}
            value={active.id}
            onChange={(e) => {
              const v = versions.find((x) => x.id === e.target.value);
              if (v)
                m.activate.mutate(v, { onSuccess: () => toast(`Switched to ${v.version_label}.`) });
            }}
            className={input}
          >
            {ordered.map((v) => (
              <option key={v.id} value={v.id}>
                {v.version_label} · {shortDate(isoDate(new Date(v.created_at)))}
              </option>
            ))}
          </select>
        )}
      </div>

      <RoutineTicks list={active} date={date} />
      <RoutineSchedule list={active} />
      <RoutineHistory list={active} />

      {changes && (changes.added.length > 0 || changes.removed.length > 0) && (
        <p className="mt-3 text-caption text-inksoft">
          Since {previous!.version_label}:{" "}
          {[
            changes.added.length && `added ${changes.added.join(", ")}`,
            changes.removed.length && `removed ${changes.removed.join(", ")}`,
          ]
            .filter(Boolean)
            .join("; ")}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-3 text-meta">
        <button className="underline" onClick={() => setEditing(true)}>
          Edit
        </button>
        {done.size > 0 && (
          <button className="underline" onClick={reset}>
            Reset today
          </button>
        )}
        <button
          className="text-rose underline"
          onClick={() => {
            const fallback = ordered.filter((v) => v.id !== active.id).at(-1);
            removeWithUndo({
              qc,
              queryKey: "checklists",
              id: active.id,
              message: `Deleted ${active.version_label} of ${active.title}.`,
              commit: async () => {
                await m.remove.mutateAsync(active.id);
                if (fallback) m.activate.mutate(fallback);
              },
            });
          }}
        >
          Delete {versions.length > 1 ? "this version" : ""}
        </button>
      </div>
    </section>
  );
}

function Editor({
  title: initialTitle,
  items: initialItems,
  versioned = false,
  onSave,
  onCancel,
}: {
  title: string;
  items: string[];
  versioned?: boolean;
  onSave: (title: string, items: string[], asNewVersion: boolean) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [text, setText] = useState(initialItems.join("\n"));
  const items = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const ok = title.trim().length > 0 && items.length > 0;
  return (
    <section className="card p-5">
      <label className="block text-meta font-semibold">
        Name
        <input
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          className={`${input} mt-1 w-full`}
          placeholder="Sunday reset"
        />
      </label>
      <label className="mt-3 block text-meta font-semibold">
        Items, one per line
        <span className="block font-normal text-inksoft">
          Add a time to a line, like “Stretch (5 min)” or “10 min: Read”, to give that step a time
          limit.
        </span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={Math.max(5, items.length + 1)}
          className="mt-1 w-full rounded-lg border border-line bg-paper p-2.5 text-body-sm outline-none focus:border-ink"
        />
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        {versioned && (
          <DFButton size="sm" disabled={!ok} onClick={() => onSave(title.trim(), items, true)}>
            Save as new version
          </DFButton>
        )}
        <DFButton
          size="sm"
          variant={versioned ? "outline" : "solid"}
          disabled={!ok}
          onClick={() => onSave(title.trim(), items, false)}
        >
          {versioned ? "Update this version" : "Save"}
        </DFButton>
        <DFButton size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </DFButton>
      </div>
    </section>
  );
}

/** Days off, as many as are planned: routines take a break unless they're set to run on vacation. */
function Vacation() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const today = isoDate();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const coming = ui.vacations.filter((v) => v.to >= today);
  return (
    <section className="card p-5" aria-label="Vacation and exam weeks">
      <h2 className="text-lead font-bold">Vacation and exam weeks</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        Exam weeks are worked out from your exams: the seven days before each one. On vacation,
        routines rest unless you've set them to run on vacation too.
      </p>
      {coming.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-body-sm">
          {coming.map((v) => (
            <li key={`${v.from}-${v.to}`} className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">
                {v.from <= today ? "On vacation" : "Vacation"} {shortDate(v.from)} to{" "}
                {shortDate(v.to)}
              </span>
              <button
                type="button"
                className="font-semibold underline"
                onClick={() =>
                  updateUi.save((cur) => ({
                    vacations: cur.vacations.filter((x) => x.from !== v.from || x.to !== v.to),
                  }))
                }
              >
                {v.from <= today ? "End it" : "Remove"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (to < from) {
            toast.error("The vacation needs to end after it starts.");
            return;
          }
          if (coming.some((v) => from <= v.to && v.from <= to)) {
            toast.error("That overlaps a vacation you've already set.");
            return;
          }
          updateUi.save((cur) => ({
            // the ones long past go, so the list stays short
            vacations: [...cur.vacations.filter((v) => v.to >= addDays(today, -365)), { from, to }],
          }));
          toast.success(`Vacation set, ${shortDate(from)} to ${shortDate(to)}.`);
        }}
      >
        <label className="text-meta font-semibold">
          From
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="field-sm mt-1 block"
          />
        </label>
        <label className="text-meta font-semibold">
          To
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
            className="field-sm mt-1 block"
          />
        </label>
        <DFButton size="sm" type="submit">
          {coming.length ? "Add another" : "Set vacation"}
        </DFButton>
      </form>
    </section>
  );
}

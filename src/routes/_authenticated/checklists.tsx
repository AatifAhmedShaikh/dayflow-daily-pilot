import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  checklistItems,
  useChecklistMutations,
  useChecklistRuns,
  useChecklists,
  type Checklist,
} from "@/lib/api";
import { isoDate, shortDate } from "@/lib/time";
import { haptic } from "@/lib/haptics";
import { useQueryClient } from "@tanstack/react-query";
import { removeWithUndo } from "@/lib/undo";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { ListChecks } from "lucide-react";

export const Route = createFileRoute("/_authenticated/checklists")({
  head: () => ({
    meta: [
      { title: "Checklists | DayFlow" },
      {
        name: "description",
        content: "Reusable checklists and routines, with every version kept.",
      },
      { property: "og:title", content: "Checklists | DayFlow" },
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

const TEMPLATES: { title: string; items: string[] }[] = [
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

  // one entry per checklist name; older versions sit behind it
  const groups = useMemo(() => {
    const byTitle = new Map<string, Checklist[]>();
    for (const c of lists.data ?? []) byTitle.set(c.title, [...(byTitle.get(c.title) ?? []), c]);
    return [...byTitle.values()].map((versions) => ({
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
          eyebrow="Routines"
          title="Checklists"
          subtitle="Tick through them each day. Change one and save it as a new version, so you can always go back."
        />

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
          <div className="grid gap-4 lg:grid-cols-2">
            {groups.map((g) => (
              <ChecklistCard
                key={g.active.title}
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
  const runs = useChecklistRuns(date);
  const [editing, setEditing] = useState(false);
  const items = checklistItems(active);
  const run = (runs.data ?? []).find((r) => r.checklist_id === active.id);
  const done = new Set(Array.isArray(run?.done) ? (run.done as number[]) : []);
  const ordered = [...versions].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const previous = ordered[ordered.indexOf(active) - 1];
  const changes = previous ? diff(checklistItems(previous), items) : null;

  const tick = (i: number) => {
    const next = new Set(done);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    m.tick.mutate(
      { checklist_id: active.id, date, done: [...next].sort((a, b) => a - b) },
      {
        onSuccess: () => {
          if (next.size === items.length && items.length)
            toast.success(`${active.title}: all done.`);
        },
      },
    );
  };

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
            if (title !== active.title)
              await Promise.all(versions.map((v) => m.update.mutateAsync({ id: v.id, title })));
            if (asNew) {
              const n = Math.max(
                0,
                ...versions.map((v) => Number(v.version_label.match(/\d+/)?.[0] ?? 0)),
              );
              await m.create.mutateAsync({ title, items: list, version_label: `Version ${n + 1}` });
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

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-olive transition-[width]"
          style={{ width: `${items.length ? (done.size / items.length) * 100 : 0}%` }}
        />
      </div>

      <ul className="mt-3 space-y-1">
        {items.map((item, i) => (
          <li key={`${i}-${item}`}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-body hover:bg-ink/5">
              <input
                type="checkbox"
                checked={done.has(i)}
                onChange={() => {
                  haptic(done.has(i) ? 8 : [12, 40, 16]);
                  tick(i);
                }}
                className="size-4 accent-[var(--olive)]"
              />
              <span className={done.has(i) ? "text-inksoft line-through" : ""}>{item}</span>
            </label>
          </li>
        ))}
      </ul>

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
          <button
            className="underline"
            onClick={() => m.tick.mutate({ checklist_id: active.id, date, done: [] })}
          >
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

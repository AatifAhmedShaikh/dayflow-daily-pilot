import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Cake, Upload, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { currentUserId, useOwn, useOwnMutations } from "@/lib/api";
import { supabase } from "@/integrations/supabase/client";
import { dbError } from "@/lib/errors";
import { dateLabel, nextOccurrence, readContacts } from "@/lib/life";
import { daysUntil, isoDate, longDate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/dates")({
  head: () => ({
    meta: [
      { title: "Special dates | DayFlow" },
      {
        name: "description",
        content: "Birthdays, anniversaries and other dates that come round each year.",
      },
    ],
  }),
  component: DatesPage,
});

const KINDS = [
  ["birthday", "Birthday"],
  ["anniversary", "Anniversary"],
  ["other", "Other yearly date"],
] as const;

function DatesPage() {
  const today = isoDate();
  const dates = useOwn("special_dates");
  const m = useOwnMutations("special_dates");
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("birthday");
  const [when, setWhen] = useState("");
  const [knowYear, setKnowYear] = useState(false);
  const [remind, setRemind] = useState(1);
  const list = (dates.data ?? [])
    .map((d) => ({ d, on: nextOccurrence(d.month, d.day, today) }))
    .sort((a, b) => a.on.localeCompare(b.on));
  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Plan"
          title="Special dates"
          subtitle="Birthdays, anniversaries and other days that come round every year, with a reminder before each."
        />
        <label className="flex w-fit cursor-pointer items-center gap-2 rounded-full border border-line px-4 py-2 text-meta font-semibold text-inksoft hover:text-ink">
          <Upload size={15} aria-hidden />
          Import birthdays from contacts (.vcf)
          <input
            type="file"
            accept=".vcf,text/vcard,text/x-vcard"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 10_000_000) {
                toast.error("That file is over 10 MB.");
                return;
              }
              const found = readContacts(await file.text());
              // a person already on the list for that kind isn't added twice
              const have = new Set(
                (dates.data ?? []).map((d) => `${d.kind}:${d.title.toLowerCase()}`),
              );
              const fresh = found.filter((f) => !have.has(`${f.kind}:${f.title.toLowerCase()}`));
              if (!fresh.length) {
                toast(
                  found.length
                    ? "Everyone in that file is already here."
                    : "No birthdays or anniversaries in that file.",
                );
                return;
              }
              try {
                // saved together, a couple of hundred at a time, instead of one by one
                const uid = await currentUserId();
                for (let i = 0; i < fresh.length; i += 200) {
                  const { error } = await supabase
                    .from("special_dates")
                    .insert(
                      fresh.slice(i, i + 200).map((f) => ({ ...f, remind_days: 1, user_id: uid })),
                    );
                  if (error) throw dbError(error);
                }
                await qc.invalidateQueries({ queryKey: ["special_dates"] });
                toast.success(
                  `Added ${fresh.length} ${fresh.length === 1 ? "date" : "dates"} from your contacts.`,
                );
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          />
        </label>
        <form
          className="card flex flex-wrap items-end gap-2 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim() || !when) return;
            const [y, mo, d] = when.split("-").map(Number) as [number, number, number];
            m.save.mutate(
              {
                title: title.trim(),
                kind,
                month: mo,
                day: d,
                year: knowYear ? y : null,
                remind_days: remind,
              },
              {
                onSuccess: () => {
                  toast.success(`${title.trim()} added.`);
                  setTitle("");
                  setWhen("");
                },
              },
            );
          }}
        >
          <label className="min-w-[12rem] flex-1">
            <span className="field-label">Whose, or what</span>
            <input
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Mum's birthday"
              className="field w-full"
            />
          </label>
          <label>
            <span className="field-label">Kind</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
              className="field"
            >
              {KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label">Date</span>
            <input
              type="date"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              className="field"
            />
          </label>
          <label>
            <span className="field-label">Remind me</span>
            <select
              value={remind}
              onChange={(e) => setRemind(Number(e.target.value))}
              className="field"
            >
              {[0, 1, 2, 3, 7, 14].map((n) => (
                <option key={n} value={n}>
                  {n === 0
                    ? "On the day"
                    : n === 7
                      ? "A week before"
                      : n === 14
                        ? "Two weeks before"
                        : `${n} ${n === 1 ? "day" : "days"} before`}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-3 text-body-sm">
            <input
              type="checkbox"
              checked={knowYear}
              onChange={(e) => setKnowYear(e.target.checked)}
              className="size-4 accent-[var(--olive)]"
            />
            The year is right (to show ages)
          </label>
          <DFButton type="submit" disabled={!title.trim() || !when}>
            Add
          </DFButton>
        </form>
        {dates.isLoading ? (
          <LoadingRows label="Loading your dates" rows={3} />
        ) : !list.length ? (
          <EmptyState icon={Cake} title="No special dates yet">
            Add a birthday or anniversary and DayFlow reminds you before it, and on the day.
          </EmptyState>
        ) : (
          <ul className="card divide-y divide-line">
            {list.map(({ d, on }) => {
              const left = daysUntil(on, today);
              return (
                <li key={d.id} className="flex items-center gap-3 px-5 py-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{dateLabel(d, on)}</span>
                    <span className="block text-meta text-inksoft">
                      {longDate(on)} ·{" "}
                      {left === 0 ? "today" : left === 1 ? "tomorrow" : `in ${left} days`}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete ${d.title}`}
                    onClick={() => m.remove.mutate(d.id)}
                    className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
                  >
                    <X size={16} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </AppShell>
  );
}

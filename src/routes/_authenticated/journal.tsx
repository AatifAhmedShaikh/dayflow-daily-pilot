import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState } from "@/components/dayflow/States";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId, useOwn, useOwnMutations, useUi, type Row } from "@/lib/api";
import { intentionOn } from "@/lib/modes";
import { shrinkPhoto } from "@/lib/file-reader";
import { addDays, daysUntil, isoDate, longDate } from "@/lib/time";
import { dbError } from "@/lib/errors";

export const Route = createFileRoute("/_authenticated/journal")({
  head: () => ({
    meta: [
      { title: "Journal | DayFlow" },
      { name: "description", content: "A private daily journal with gratitude, notes and photos." },
    ],
  }),
  component: JournalPage,
});

const PROMPTS = [
  "What are three things you're grateful for today?",
  "Who made today a little better?",
  "What went better than you expected?",
  "What's something small that made you smile?",
  "What did you learn today?",
  "What are you looking forward to?",
  "What's one thing you did well today?",
  "Which moment from today do you want to remember?",
  "What helped you when things got hard?",
  "What would you like to thank yourself for?",
];
const MAX_PHOTOS = 6;

type Entry = Row<"journal_entries">;

function JournalPage() {
  const today = isoDate();
  const [date, setDate] = useState(today);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(60);
  // a year at a time; going back further than that reads further back, so an older
  // entry is always on screen before it can be written over
  const [years, setYears] = useState(1);
  const reach = Math.max(years, Math.ceil(-daysUntil(date, today) / 365) || 1);
  const entries = useOwn("journal_entries", {
    column: "date",
    from: addDays(today, -365 * reach),
    to: today,
  });
  const entry = (entries.data ?? []).find((e) => e.date === date);
  const past = (entries.data ?? [])
    .filter((e) => e.date !== date)
    .filter((e) => (e.body + " " + e.gratitude).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Track"
          title="Journal"
          subtitle="A few lines a day, a moment of thanks, and photos you want to keep. Only you can see it."
        />
        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setDate(addDays(date, -1))}>
            ← Day before
          </DFButton>
          <span className="text-lead font-bold">{date === today ? "Today" : longDate(date)}</span>
          {date < today && (
            <DFButton variant="quiet" size="sm" onClick={() => setDate(addDays(date, 1))}>
              Day after →
            </DFButton>
          )}
        </div>
        <EntryEditor key={date} date={date} entry={entry} />

        <section className="space-y-3" aria-label="Earlier entries">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="caps mr-auto text-inksoft">Earlier entries</h2>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(60);
              }}
              placeholder="Search your journal"
              aria-label="Search your journal"
              className="field-sm w-full sm:w-64"
            />
          </div>
          {!past.length ? (
            <EmptyState
              icon={BookOpen}
              title={query ? "Nothing matches that" : "No earlier entries yet"}
            >
              {query ? "Try another word." : "Write a little each day and they'll gather here."}
            </EmptyState>
          ) : (
            <ul className="card divide-y divide-line">
              {past.slice(0, shown).map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => setDate(e.date)}
                    className="block w-full px-5 py-3 text-left hover:bg-ink/4"
                  >
                    <span className="block text-meta font-semibold text-olive">
                      {longDate(e.date)}
                      {e.photos.length > 0 &&
                        ` · ${e.photos.length} ${e.photos.length === 1 ? "photo" : "photos"}`}
                    </span>
                    <span className="line-clamp-2 block text-body-sm">{e.body || e.gratitude}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-center">
            {past.length > shown ? (
              <DFButton variant="quiet" size="sm" onClick={() => setShown(shown + 60)}>
                Show more
              </DFButton>
            ) : (
              <DFButton
                variant="quiet"
                size="sm"
                disabled={entries.isFetching}
                onClick={() => setYears(reach + 1)}
              >
                {entries.isFetching ? "Looking…" : "Look back another year"}
              </DFButton>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}

function EntryEditor({ date, entry }: { date: string; entry: Entry | undefined }) {
  const qc = useQueryClient();
  const m = useOwnMutations("journal_entries", "user_id,date");
  const [gratitude, setGratitude] = useState(entry?.gratitude ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "kept">("");
  const { ui } = useUi();
  const intention = intentionOn(ui, date);
  const photos = entry?.photos ?? [];
  // what's typed is saved a second after typing stops, and straight away when the page is
  // left, the app is put away or the tab is closed; nothing waits for a tap elsewhere
  const latest = useRef({ gratitude, body });
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = useRef(() => {});
  const prompt =
    PROMPTS[((daysUntil(date, "2026-01-01") % PROMPTS.length) + PROMPTS.length) % PROMPTS.length]!;

  const save = (patch: Partial<Pick<Entry, "gratitude" | "body" | "photos">>) =>
    m.save.mutateAsync({
      date,
      gratitude,
      body,
      photos,
      ...patch,
      updated_at: new Date().toISOString(),
    });

  flush.current = () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    const sent = latest.current;
    setStatus(navigator.onLine ? "saving" : "kept");
    void save(sent).then(
      () => {
        const now = latest.current;
        if (now.gratitude !== sent.gratitude || now.body !== sent.body) return;
        dirty.current = false;
        setStatus("saved");
      },
      () => setStatus(""),
    );
  };
  const typed = (next: Partial<{ gratitude: string; body: string }>) => {
    latest.current = { ...latest.current, ...next };
    dirty.current = true;
    setStatus("");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush.current(), 1000);
  };

  // a save from elsewhere shows here, unless something typed here hasn't been saved yet
  useEffect(() => {
    if (dirty.current) return;
    setGratitude(entry?.gratitude ?? "");
    setBody(entry?.body ?? "");
    latest.current = { gratitude: entry?.gratitude ?? "", body: entry?.body ?? "" };
  }, [entry?.gratitude, entry?.body]);

  useEffect(() => {
    const now = () => flush.current();
    const hidden = () => document.visibilityState === "hidden" && now();
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", hidden);
      now();
    };
  }, []);

  const signed = useQuery({
    queryKey: ["journal-photos", photos],
    enabled: photos.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("journal").createSignedUrls(photos, 3600);
      if (error) throw dbError(error);
      return new Map(data.map((d) => [d.path ?? "", d.signedUrl]));
    },
  });

  const addPhotos = async (files: FileList | null) => {
    const list = [...(files ?? [])].slice(0, MAX_PHOTOS - photos.length);
    if (!list.length) return;
    if (list.some((f) => f.size > 25 * 1024 * 1024)) {
      toast.error("Photos need to be under 25 MB each.");
      return;
    }
    setUploading(true);
    try {
      const uid = await currentUserId();
      const paths: string[] = [];
      for (const f of list) {
        // stored small, so entries open quickly on mobile data; a format this browser
        // can't redraw goes up as it is
        const small = await shrinkPhoto(f).catch(() => null);
        const body = small ?? f;
        if (body.size > 5 * 1024 * 1024) throw new Error("That photo is too big. Try a JPG.");
        const ext = small
          ? "jpg"
          : (f.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        const path = `${uid}/${date}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage
          .from("journal")
          .upload(path, body, { contentType: small ? "image/jpeg" : f.type });
        if (error) throw dbError(error);
        paths.push(path);
      }
      await save({ photos: [...photos, ...paths] });
      toast.success(paths.length === 1 ? "Photo added." : `${paths.length} photos added.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That photo didn't upload.");
    } finally {
      setUploading(false);
    }
  };
  const removePhoto = async (path: string) => {
    await save({ photos: photos.filter((p) => p !== path) });
    await supabase.storage.from("journal").remove([path]);
    void qc.invalidateQueries({ queryKey: ["journal-photos"] });
  };

  return (
    <section className="card space-y-4 p-5" aria-label="Your entry">
      {intention && (
        <p className="text-body-sm">
          <span className="caps mr-2 text-olive">Intention</span>
          {intention}
        </p>
      )}
      <label className="block">
        <span className="field-label">{prompt}</span>
        <textarea
          rows={3}
          maxLength={1000}
          value={gratitude}
          onChange={(e) => {
            setGratitude(e.target.value);
            typed({ gratitude: e.target.value });
          }}
          onBlur={() => flush.current()}
          className="field h-auto w-full py-2"
        />
      </label>
      <label className="block">
        <span className="field-label">How was the day?</span>
        <textarea
          rows={6}
          maxLength={20000}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            typed({ body: e.target.value });
          }}
          onBlur={() => flush.current()}
          placeholder="Write as much or as little as you like."
          className="field h-auto w-full py-2"
        />
        <span aria-live="polite" className="mt-1 block min-h-5 text-meta text-inksoft">
          {status === "saving"
            ? "Saving…"
            : status === "saved"
              ? "Saved"
              : status === "kept"
                ? "Kept on this device. It's sent when you're back online."
                : ""}
        </span>
      </label>
      <div>
        <span className="field-label">Photos</span>
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => (
            <figure key={p} className="relative size-24 overflow-hidden rounded-xl bg-ink/5">
              {signed.data?.get(p) && (
                <img
                  src={signed.data.get(p) ?? undefined}
                  alt="A journal photo"
                  className="size-full object-cover"
                />
              )}
              <button
                type="button"
                aria-label="Remove this photo"
                onClick={() => void removePhoto(p)}
                className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-cream/90 text-ink"
              >
                <X size={14} aria-hidden />
              </button>
            </figure>
          ))}
          {photos.length < MAX_PHOTOS && (
            <label className="grid size-24 cursor-pointer place-items-center rounded-xl border border-dashed border-ink/25 text-inksoft hover:bg-ink/4">
              <span className="flex flex-col items-center gap-1 text-meta">
                <ImagePlus size={20} aria-hidden />
                {uploading ? "Adding…" : "Add"}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic"
                multiple
                disabled={uploading}
                onChange={(e) => void addPhotos(e.target.files)}
                aria-label="Add photos"
                className="sr-only"
              />
            </label>
          )}
        </div>
        <p className="mt-1 text-meta text-inksoft">Up to six, kept private to you.</p>
      </div>
    </section>
  );
}

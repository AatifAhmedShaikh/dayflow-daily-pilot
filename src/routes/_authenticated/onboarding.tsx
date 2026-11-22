import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { DayPreview } from "@/components/dayflow/DayPreview";
import {
  AddBlockForm,
  TimetableEditor,
  TimetableUpload,
  type BlockDraft,
} from "@/components/dayflow/TimetableEditor";
import {
  useBlockMutations,
  useBlocks,
  useGoalMutations,
  useGoals,
  useProfile,
  useUi,
  useUpdateProfile,
  useUpdateUi,
  type Category,
} from "@/lib/api";
import { GENDERS, WEEK_FILLS, WHO, type Gender, type Who } from "@/lib/modes";
import { fmtTime, isoDate, weekStart } from "@/lib/time";
import { readRotation } from "@/lib/scheduler";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: "Set up DayFlow" },
      { name: "description", content: "Tell DayFlow your fixed week once. It plans the rest." },
      { property: "og:title", content: "Set up DayFlow" },
      {
        property: "og:description",
        content: "Tell DayFlow your fixed week once. It plans the rest.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Onboarding,
});

const PRIORITY_OPTIONS: { key: Category; label: string }[] = [
  { key: "study", label: "Studying" },
  { key: "career", label: "Work and career" },
  { key: "coding", label: "Coding / side projects" },
  { key: "fitness", label: "Fitness" },
  { key: "friends", label: "Friends" },
  { key: "family", label: "Family" },
  { key: "hobbies", label: "Hobbies" },
  { key: "rest", label: "Rest" },
];

const DEFAULT_TARGETS: Record<string, { value: number; unit: string }> = {
  study: { value: 12, unit: "hours" },
  coding: { value: 6, unit: "hours" },
  career: { value: 3, unit: "hours" },
  fitness: { value: 3, unit: "sessions" },
  friends: { value: 3, unit: "hours" },
  family: { value: 3, unit: "hours" },
  hobbies: { value: 3, unit: "hours" },
  rest: { value: 6, unit: "hours" },
};

function Onboarding() {
  const navigate = useNavigate();
  const profile = useProfile();
  const prefs = useUi();
  const { ui } = prefs;
  const updateUi = useUpdateUi();
  const updateProfile = useUpdateProfile();
  const blockM = useBlockMutations();
  const goalM = useGoalMutations(weekStart(isoDate()));
  const goals = useGoals(weekStart(isoDate()));

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [fills, setFills] = useState<string[]>([]);
  const [who, setWho] = useState<Who | null>(null);
  const [gender, setGender] = useState<Gender | null>(null);
  // Academics, marks and grades are for students; everyone else goes without them
  const role = (who ? who === "student" : fills.includes("classes")) ? "student" : "professional";
  const touchedPriorities = useRef(false);
  const [wake, setWake] = useState("07:00");
  const [sleep, setSleep] = useState("23:00");
  // Saturday and Sunday can run on other hours; unset means the same as the week
  const [weekend, setWeekend] = useState<{ wake: string; sleep: string } | null>(null);
  const [blocks, setBlocks] = useState<BlockDraft[]>([]);
  const [priorities, setPriorities] = useState<string[]>(["study", "fitness", "friends"]);
  const [saving, setSaving] = useState(false);
  const existing = useBlocks();
  const redoing = !!profile.data?.onboarded;

  // redoing setup starts from what you already have, not a blank page
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || !profile.data || !existing.data || prefs.isLoading) return;
    filled.current = true;
    const p = profile.data;
    setName(p.name ?? "");
    // someone who set up before this question existed keeps what they chose then
    setFills(
      ui.fills.length ? ui.fills : p.onboarded ? [p.role === "student" ? "classes" : "job"] : [],
    );
    setWho(ui.who ?? (p.onboarded ? (p.role === "student" ? "student" : "professional") : null));
    setGender(ui.gender);
    if (p.wake_time) setWake(fmtTime(p.wake_time));
    if (p.sleep_time) setSleep(fmtTime(p.sleep_time));
    if (ui.weekendHours) setWeekend(ui.weekendHours);
    if (p.priorities?.length) setPriorities(p.priorities);
    setBlocks(
      existing.data.map((b) => ({
        id: b.id,
        weekday: b.weekday,
        title: b.title,
        start_time: fmtTime(b.start_time),
        end_time: fmtTime(b.end_time),
        location: b.location ?? "",
        type: b.type,
        rotation: readRotation(b.rotation),
      })),
    );
  }, [profile.data, existing.data, prefs.isLoading, ui.fills, ui.who, ui.gender, ui.weekendHours]);

  const displayName = name;
  const firstName = displayName.trim().split(/\s+/)[0] ?? "";

  async function finish() {
    if (!displayName.trim()) {
      toast.error("A first name helps DayFlow talk to you properly.");
      setStep(0);
      return;
    }
    setSaving(true);
    try {
      const clean = blocks.filter((b) => b.title.trim() && b.start_time < b.end_time);
      // the edited list replaces the old week, so redoing setup never doubles it
      await blockM.replace.mutateAsync(
        clean.map((b) => ({
          weekday: b.weekday,
          title: b.title.trim(),
          start_time: b.start_time,
          end_time: b.end_time,
          location: b.location.trim() || null,
          type: b.type,
          rotation: b.rotation ?? null,
          locked: true,
        })),
      );
      for (const p of priorities) {
        const target = DEFAULT_TARGETS[p];
        // keep a target you already chose
        if (!target || (goals.data ?? []).some((g) => (g.category_key ?? g.category) === p))
          continue;
        await goalM.upsert.mutateAsync({
          category: p as Category,
          target_value: target.value,
          target_unit: target.unit,
        });
      }
      // gender sets how DayFlow refers to them, unless they've already chosen in Settings
      const pronouns = GENDERS.find((g) => g.key === gender)?.pronouns;
      updateUi.save({
        fills,
        who,
        gender,
        weekendHours: weekend,
        ...(pronouns && !ui.pronouns ? { pronouns } : {}),
      });
      await updateProfile.mutateAsync({
        name: displayName.trim(),
        role,
        wake_time: wake,
        sleep_time: sleep,
        priorities,
        onboarded: true,
      });
      toast.success(
        redoing ? `Setup updated, ${firstName}.` : `You're all set, ${firstName}. Here's your day.`,
      );
      navigate({ to: "/today" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something didn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-paper bg-glow">
      <div className="mx-auto grid grid-cols-1 w-full max-w-[1120px] gap-12 px-5 py-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16">
        <div className="mx-auto w-full max-w-2xl">
          <div className="mb-8 flex items-center gap-2.5">
            <img src="/logo.png" alt="" width={32} height={32} className="size-8" />
            <span className="text-lead font-extrabold tracking-tight">DayFlow</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-meta font-semibold text-olive">Step {step + 1} of 3</p>
            {redoing && (
              <button
                onClick={() => navigate({ to: "/settings" })}
                className="text-meta font-semibold text-inksoft underline"
              >
                Keep my current setup
              </button>
            )}
          </div>
          <div className="mt-3 flex gap-1.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-2 flex-1 overflow-hidden rounded-full bg-ink/8">
                <span
                  className={`block h-full rounded-full bg-olive transition-[width] duration-500 ${i <= step ? "w-full" : "w-0"}`}
                />
              </span>
            ))}
          </div>

          <div key={step} className="animate-rise">
            {step === 0 && (
              <section className="mt-8">
                <h1 className="text-display font-extrabold leading-[1.02] tracking-tight sm:text-display-lg">
                  First, the basics.
                </h1>
                <p className="mt-3 text-lead text-inksoft">
                  DayFlow plans around your real day, so it needs to know when your day starts and
                  ends.
                </p>

                <div className="mt-7 space-y-4">
                  <label className="block">
                    <span className={labelClass}>Your name</span>
                    <input
                      value={displayName}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Aisha"
                      className={inputClass}
                    />
                  </label>

                  <Choice
                    legend="You are a"
                    options={WHO}
                    value={who}
                    onChange={(k) => setWho(k as Who | null)}
                  />
                  <Choice
                    legend="Gender (optional)"
                    options={GENDERS}
                    value={gender}
                    onChange={(k) => setGender(k as Gender | null)}
                  />

                  <fieldset>
                    <legend className={labelClass}>What fills your week? Pick any that fit.</legend>
                    <div className="flex flex-wrap gap-2">
                      {WEEK_FILLS.map((f) => {
                        const on = fills.includes(f.key);
                        return (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() =>
                              setFills((prev) =>
                                on ? prev.filter((k) => k !== f.key) : [...prev, f.key],
                              )
                            }
                            aria-pressed={on}
                            className={`rounded-xl border px-3.5 py-2.5 text-body font-semibold ${
                              on ? "border-ink bg-ink text-cream" : "border-line bg-cream"
                            }`}
                          >
                            {f.label}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className={labelClass}>You usually wake at</span>
                      <input
                        type="time"
                        value={wake}
                        onChange={(e) => setWake(e.target.value)}
                        className={inputClass}
                      />
                    </label>
                    <label className="block">
                      <span className={labelClass}>You usually sleep at</span>
                      <input
                        type="time"
                        value={sleep}
                        onChange={(e) => setSleep(e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-body-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={!!weekend}
                      onChange={(e) => setWeekend(e.target.checked ? { wake, sleep } : null)}
                      className="size-4 accent-[var(--olive)]"
                    />
                    Different hours on weekends
                  </label>
                  {weekend && (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className={labelClass}>On weekends you wake at</span>
                        <input
                          type="time"
                          value={weekend.wake}
                          onChange={(e) =>
                            e.target.value && setWeekend({ ...weekend, wake: e.target.value })
                          }
                          className={inputClass}
                        />
                      </label>
                      <label className="block">
                        <span className={labelClass}>and sleep at</span>
                        <input
                          type="time"
                          value={weekend.sleep}
                          onChange={(e) =>
                            e.target.value && setWeekend({ ...weekend, sleep: e.target.value })
                          }
                          className={inputClass}
                        />
                      </label>
                    </div>
                  )}
                </div>

                <DFButton
                  className="mt-7 w-full"
                  onClick={() => {
                    // a first guess at what matters, unless they've already chosen
                    if (!redoing && !touchedPriorities.current)
                      setPriorities(
                        role === "student"
                          ? ["study", "fitness", "friends"]
                          : ["career", "fitness", "family"],
                      );
                    setStep(1);
                  }}
                >
                  Next
                </DFButton>
              </section>
            )}

            {step === 1 && (
              <section className="mt-8">
                {firstName && (
                  <p className="mb-2 text-body font-semibold text-olive">
                    Nice to meet you, {firstName}.
                  </p>
                )}
                <h1 className="text-display font-extrabold leading-[1.02] tracking-tight sm:text-display-lg">
                  Now the parts you can't move.
                </h1>
                <p className="mt-3 text-lead text-inksoft">
                  {fills.includes("classes") ? "Classes, lectures, " : "Work hours, "}
                  shifts, standing meetings, school runs: anything at the same time each week.
                  Upload a photo, screenshot or PDF of your schedule, or type it in. You only do
                  this once, and you can skip it for now.
                </p>

                <div className="mt-6">
                  <TimetableUpload onBlocks={(found) => setBlocks((prev) => [...prev, ...found])} />
                </div>

                <div className="mt-6 card px-4 py-1">
                  <TimetableEditor
                    blocks={blocks}
                    onChange={(i, patch) =>
                      setBlocks((prev) =>
                        prev.map((b, idx) => (idx === i ? { ...b, ...patch } : b)),
                      )
                    }
                    onRemove={(i) => setBlocks((prev) => prev.filter((_, idx) => idx !== i))}
                  />
                  <div className="pb-4">
                    <AddBlockForm onAdd={(added) => setBlocks((prev) => [...prev, ...added])} />
                  </div>
                </div>

                <div className="mt-7 flex gap-2">
                  <DFButton variant="quiet" onClick={() => setStep(0)}>
                    Back
                  </DFButton>
                  <DFButton className="flex-1" onClick={() => setStep(2)}>
                    {blocks.length ? "Next" : "I'll add this later"}
                  </DFButton>
                </div>
              </section>
            )}

            {step === 2 && (
              <section className="mt-8">
                <h1 className="text-display font-extrabold leading-[1.02] tracking-tight sm:text-display-lg">
                  What matters to you right now?
                </h1>
                <p className="mt-3 text-lead text-inksoft">
                  Pick a few. DayFlow uses these to decide what to suggest in your free time, and to
                  tell you when one is being squeezed out.
                </p>

                <div className="mt-6 flex flex-wrap gap-2">
                  {PRIORITY_OPTIONS.map((p) => {
                    const on = priorities.includes(p.key);
                    return (
                      <button
                        key={p.key}
                        onClick={() => {
                          touchedPriorities.current = true;
                          setPriorities((prev) =>
                            on ? prev.filter((x) => x !== p.key) : [...prev, p.key],
                          );
                        }}
                        aria-pressed={on}
                        className={`rounded-xl border px-3.5 py-2.5 text-body font-semibold ${
                          on ? "border-ink bg-ink text-cream" : "border-line bg-cream"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-8 flex gap-2">
                  <DFButton variant="quiet" onClick={() => setStep(1)}>
                    Back
                  </DFButton>
                  <DFButton className="flex-1" onClick={finish} disabled={saving}>
                    {saving ? "Setting things up…" : "Start planning my days"}
                  </DFButton>
                </div>
              </section>
            )}
          </div>
        </div>

        <aside aria-hidden className="hidden lg:block">
          <div className="sticky top-12">
            <DayPreview />
            <div className="card mt-12 bg-cream/80 p-5">
              <p className="text-body font-extrabold">{TIPS[step]![0]}</p>
              <p className="mt-1 text-body-sm leading-relaxed text-inksoft">{TIPS[step]![1]}</p>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

/** One answer from a row of chips; tapping the chosen one again clears it. */
function Choice({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly { key: string; label: string }[];
  value: string | null;
  onChange: (key: string | null) => void;
}) {
  return (
    <fieldset>
      <legend className={labelClass}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value === o.key;
          return (
            <button
              key={o.key}
              type="button"
              onClick={() => onChange(on ? null : o.key)}
              aria-pressed={on}
              className={`rounded-xl border px-3.5 py-2.5 text-body font-semibold ${
                on ? "border-ink bg-ink text-cream" : "border-line bg-cream"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** One line per step on why DayFlow asks. */
const TIPS = [
  ["Your day has edges", "Wake and sleep times set the frame. DayFlow never plans outside them."],
  ["Fixed stays fixed", "Everything else is planned around these blocks, never on top of them."],
  [
    "Priorities steer suggestions",
    "When one keeps getting squeezed out, DayFlow notices and makes room.",
  ],
];

const labelClass = "field-label";
const inputClass = "field h-12 w-full text-lead [--field-bg:var(--color-cream)]";

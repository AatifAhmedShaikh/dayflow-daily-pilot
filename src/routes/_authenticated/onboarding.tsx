import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { DayPreview } from "@/components/dayflow/DayPreview";
import {
  AddBlockRow,
  TimetableEditor,
  TimetableUpload,
  newBlockDraft,
  type BlockDraft,
} from "@/components/dayflow/TimetableEditor";
import {
  useBlockMutations,
  useBlocks,
  useGoalMutations,
  useGoals,
  useProfile,
  useUpdateProfile,
  type Category,
} from "@/lib/api";
import { fmtTime, isoDate, weekStart } from "@/lib/time";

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
  { key: "coding", label: "Coding / side projects" },
  { key: "career", label: "Career & applications" },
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
  const updateProfile = useUpdateProfile();
  const blockM = useBlockMutations();
  const goalM = useGoalMutations(weekStart(isoDate()));
  const goals = useGoals(weekStart(isoDate()));

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [role, setRole] = useState<"student" | "professional">("student");
  const [wake, setWake] = useState("07:00");
  const [sleep, setSleep] = useState("23:00");
  const [blocks, setBlocks] = useState<BlockDraft[]>([]);
  const [priorities, setPriorities] = useState<string[]>(["study", "fitness", "friends"]);
  const [saving, setSaving] = useState(false);
  const existing = useBlocks();
  const redoing = !!profile.data?.onboarded;

  // redoing setup starts from what you already have, not a blank page
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || !profile.data || !existing.data) return;
    filled.current = true;
    const p = profile.data;
    setName(p.name ?? "");
    if (p.role === "student" || p.role === "professional") setRole(p.role);
    if (p.wake_time) setWake(fmtTime(p.wake_time));
    if (p.sleep_time) setSleep(fmtTime(p.sleep_time));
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
      })),
    );
  }, [profile.data, existing.data]);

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
      <div className="mx-auto grid w-full max-w-[1120px] gap-12 px-5 py-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16">
        <div className="mx-auto w-full max-w-2xl">
          <div className="mb-8 flex items-center gap-2.5">
            <img src="/logo.png" alt="" width={32} height={32} className="size-8" />
            <span className="text-[18px] font-extrabold tracking-tight">DayFlow</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] font-semibold text-olive">Step {step + 1} of 3</p>
            {redoing && (
              <button
                onClick={() => navigate({ to: "/settings" })}
                className="text-[13px] font-semibold text-inksoft underline"
              >
                Keep my current setup
              </button>
            )}
          </div>
          <div className="mt-3 flex gap-1.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                <span
                  className={`block h-full rounded-full bg-olive transition-[width] duration-500 ${i <= step ? "w-full" : "w-0"}`}
                />
              </span>
            ))}
          </div>

          <div key={step} className="animate-rise">
            {step === 0 && (
              <section className="mt-8">
                <h1 className="text-[32px] font-extrabold leading-[1.02] tracking-tight sm:text-[40px]">
                  First, the basics.
                </h1>
                <p className="mt-3 text-[16px] text-inksoft">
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

                  <fieldset>
                    <legend className={labelClass}>You're currently</legend>
                    <div className="flex gap-2">
                      {(["student", "professional"] as const).map((r) => (
                        <button
                          key={r}
                          onClick={() => setRole(r)}
                          aria-pressed={role === r}
                          className={`flex-1 rounded-xl border px-4 py-3 text-[15px] font-semibold ${
                            role === r ? "border-ink bg-ink text-cream" : "border-line bg-cream"
                          }`}
                        >
                          {r === "student" ? "A student" : "Working"}
                        </button>
                      ))}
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
                </div>

                <DFButton className="mt-7 w-full" onClick={() => setStep(1)}>
                  Next
                </DFButton>
              </section>
            )}

            {step === 1 && (
              <section className="mt-8">
                {firstName && (
                  <p className="mb-2 text-[15px] font-semibold text-olive">
                    Nice to meet you, {firstName}.
                  </p>
                )}
                <h1 className="text-[32px] font-extrabold leading-[1.02] tracking-tight sm:text-[40px]">
                  Now the parts you can't move.
                </h1>
                <p className="mt-3 text-[16px] text-inksoft">
                  Classes, lectures, shifts, standing meetings. Upload a photo, screenshot or PDF of
                  your timetable, or type it in. You only do this once.
                </p>

                <div className="mt-6">
                  <TimetableUpload onBlocks={(found) => setBlocks((prev) => [...prev, ...found])} />
                </div>

                <div className="mt-6 rounded-2xl border border-line bg-cream shadow-card px-4">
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
                    <AddBlockRow
                      onAdd={(wd) => setBlocks((prev) => [...prev, newBlockDraft(wd)])}
                    />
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
                <h1 className="text-[32px] font-extrabold leading-[1.02] tracking-tight sm:text-[40px]">
                  What matters to you right now?
                </h1>
                <p className="mt-3 text-[16px] text-inksoft">
                  Pick a few. DayFlow uses these to decide what to suggest in your free time, and to
                  tell you when one is being squeezed out.
                </p>

                <div className="mt-6 flex flex-wrap gap-2">
                  {PRIORITY_OPTIONS.map((p) => {
                    const on = priorities.includes(p.key);
                    return (
                      <button
                        key={p.key}
                        onClick={() =>
                          setPriorities((prev) =>
                            on ? prev.filter((x) => x !== p.key) : [...prev, p.key],
                          )
                        }
                        aria-pressed={on}
                        className={`rounded-xl border px-3.5 py-2.5 text-[15px] font-semibold ${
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
            <div className="mt-12 rounded-2xl border border-line bg-cream/80 p-5 shadow-card backdrop-blur">
              <p className="text-[15px] font-extrabold">{TIPS[step]![0]}</p>
              <p className="mt-1 text-[14px] leading-relaxed text-inksoft">{TIPS[step]![1]}</p>
            </div>
          </div>
        </aside>
      </div>
    </main>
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

const labelClass =
  "mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.14em] text-inksoft";
const inputClass =
  "h-12 w-full rounded-xl border border-line bg-cream px-3.5 text-[16px] outline-none transition-shadow focus:border-olive focus:ring-4 focus:ring-olive/15";

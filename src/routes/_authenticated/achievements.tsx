import { createFileRoute } from "@tanstack/react-router";
import { Gift, Lock, Trophy, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { useAchievements } from "@/components/dayflow/Achievements";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { useUi, useUpdateUi } from "@/lib/api";
import { CHALLENGE_XP, type Group, type Rarity } from "@/lib/achievements";
import { isoDate, shortDate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/achievements")({
  head: () => ({
    meta: [
      { title: "Achievements | DayFlow" },
      { name: "description", content: "XP, levels and achievements for real progress." },
    ],
  }),
  component: AchievementsPage,
});

const RARITY: Record<Rarity, { label: string; tone: string }> = {
  common: { label: "Common", tone: "bg-inksoft" },
  uncommon: { label: "Uncommon", tone: "bg-olive" },
  rare: { label: "Rare", tone: "bg-sky" },
  epic: { label: "Epic", tone: "bg-rose" },
  legendary: { label: "Legendary", tone: "bg-amber" },
};

const GROUPS: Group[] = [
  "Getting things done",
  "Planning",
  "Focus",
  "Wellbeing",
  "Routines",
  "Goals",
  "Bouncing back",
  "Milestones",
];

function AchievementsPage() {
  const { on, isLoading, result } = useAchievements();
  const updateUi = useUpdateUi();

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Progress"
          title="Achievements"
          subtitle="Earned by doing, kept for good. Rest days and missed days never cost you anything."
        />
        {!on ? (
          <EmptyState
            icon={Trophy}
            title="Achievements are switched off"
            action={
              <DFButton
                size="sm"
                onClick={() => updateUi.save((cur) => ({ rewards: { ...cur.rewards, on: true } }))}
              >
                Switch them on
              </DFButton>
            }
          >
            Turn them back on any time, here or in Settings.
          </EmptyState>
        ) : isLoading || !result ? (
          <LoadingRows label="Adding up your progress" rows={3} />
        ) : (
          <Body result={result} />
        )}
      </div>
    </AppShell>
  );
}

type Result = NonNullable<ReturnType<typeof useAchievements>["result"]>;

function Body({ result }: { result: Result }) {
  const { list, xp, level, into, span, stats, unlockedAt } = result;
  const earned = list.filter((a) => a.earned);
  const recent = [...earned]
    .filter((a) => unlockedAt.has(a.key))
    .sort((a, b) => unlockedAt.get(b.key)!.localeCompare(unlockedAt.get(a.key)!))
    .slice(0, 5);
  const bests: [string, string][] = [
    ["Tasks finished", String(stats.done)],
    ["Best day", `${stats.bestDay} done`],
    ["Best week", `${stats.bestWeek} done`],
    ["Focused", `${Math.floor(stats.focusMinutes / 60)}h ${stats.focusMinutes % 60}m`],
  ];

  return (
    <>
      <section className="card rounded-3xl p-6" aria-label="Your level">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="caps text-olive">Level {level}</p>
            <p className="mt-1 font-display text-display font-extrabold tnum">
              {xp.toLocaleString()} XP
            </p>
          </div>
          <p className="text-meta text-inksoft tnum">
            {span - into} XP to level {level + 1} · {earned.length} of {list.length} earned
          </p>
        </div>
        <div
          role="progressbar"
          aria-label={`Level ${level} progress`}
          aria-valuenow={Math.round((into / span) * 100)}
          className="mt-4 h-2 overflow-hidden rounded-full bg-olive/15"
        >
          <div
            className="h-full rounded-full bg-olive transition-[width] duration-700"
            style={{ width: `${(into / span) * 100}%` }}
          />
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {bests.map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-ink/4 px-4 py-3">
              <dt className="text-meta text-inksoft">{k}</dt>
              <dd className="text-lead font-bold tnum">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-meta text-inksoft">
          5 XP for each finished task and 1 for every 10 minutes of focus, plus what each
          achievement is worth.
        </p>
      </section>

      <section className="card p-5" aria-label="This week's challenges">
        <h2 className="text-lead font-bold">This week's challenges</h2>
        <p className="text-meta text-inksoft">New ones every Monday, {CHALLENGE_XP} XP each.</p>
        <ul className="mt-3 space-y-3">
          {result.challenges.map((c) => (
            <li key={c.key}>
              <div className="flex items-center justify-between gap-2 text-body-sm">
                <span className={`font-semibold ${c.done ? "text-olive" : ""}`}>
                  {c.done ? "✓ " : ""}
                  {c.title}
                </span>
                <span className="text-inksoft tnum">
                  {c.value}/{c.goal}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full bg-olive"
                  style={{ width: `${(c.value / c.goal) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <Rewards xp={xp} />

      {recent.length > 0 && (
        <section>
          <h2 className="caps mb-3 text-inksoft">Recently earned</h2>
          <ul className="card divide-y divide-line">
            {recent.map((a) => (
              <li key={a.key} className="flex items-center gap-3 px-5 py-3">
                <span className={`size-2.5 shrink-0 rounded-full ${RARITY[a.rarity].tone}`} />
                <span className="min-w-0 flex-1 font-semibold">{a.title}</span>
                <span className="text-meta text-inksoft tnum">
                  {shortDate(isoDate(new Date(unlockedAt.get(a.key)!)))} · +{a.xp} XP
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {GROUPS.map((g) => {
        const items = list
          .filter((a) => a.group === g)
          .sort(
            (a, b) =>
              Number(b.earned) - Number(a.earned) || b.progress / b.goal - a.progress / a.goal,
          );
        return (
          <section key={g} aria-label={g}>
            <h2 className="caps mb-3 text-inksoft">{g}</h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((a) => {
                const hidden = a.secret && !a.earned;
                return (
                  <li
                    key={a.key}
                    className={`card p-4 ${a.earned ? "" : "bg-transparent shadow-none"}`}
                  >
                    <div className="flex items-center gap-2 text-label font-semibold uppercase tracking-caps text-inksoft">
                      <span className={`size-2 rounded-full ${RARITY[a.rarity].tone}`} />
                      {hidden ? "Secret" : RARITY[a.rarity].label}
                      <span className="ml-auto tnum">+{a.xp} XP</span>
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 text-body font-bold">
                      {!a.earned && (
                        <>
                          <Lock size={13} className="text-inksoft" aria-hidden />
                          <span className="sr-only">Locked:</span>
                        </>
                      )}
                      {hidden ? "Keep going to find this one" : a.title}
                    </p>
                    {!hidden && <p className="mt-0.5 text-body-sm text-inksoft">{a.how}</p>}
                    {a.earned ? (
                      <p className="mt-2 text-meta font-semibold text-olive">
                        Earned
                        {unlockedAt.has(a.key) &&
                          ` ${shortDate(isoDate(new Date(unlockedAt.get(a.key)!)))}`}
                      </p>
                    ) : (
                      !hidden &&
                      a.goal > 1 && (
                        <div className="mt-3 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                            <div
                              className="h-full rounded-full bg-olive"
                              style={{ width: `${(a.progress / a.goal) * 100}%` }}
                            />
                          </div>
                          <span className="text-meta text-inksoft tnum">
                            {a.progress.toLocaleString()}/{a.goal.toLocaleString()}
                          </span>
                        </div>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/** Rewards you set for yourself, paid for with the XP you've earned. Optional, and yours. */
function Rewards({ xp }: { xp: number }) {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const [title, setTitle] = useState("");
  const [cost, setCost] = useState(200);
  const spent = ui.rewardsList.filter((r) => r.claimed).reduce((s, r) => s + r.xp, 0);
  const points = Math.max(0, xp - spent);
  const put = (rewardsList: typeof ui.rewardsList) => updateUi.save({ rewardsList });
  return (
    <section className="card p-5" aria-label="Your rewards">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lead font-bold">Your rewards</h2>
        <span className="text-meta text-inksoft tnum">{points.toLocaleString()} XP to spend</span>
      </div>
      <p className="text-meta text-inksoft">
        Treat yourself for the work you put in. Claiming one doesn't lower your level.
      </p>
      <ul className="mt-3 divide-y divide-line">
        {ui.rewardsList.map((r) => (
          <li key={r.id} className="flex items-center gap-2 py-2 text-body-sm">
            <Gift size={16} className="shrink-0 text-olive" aria-hidden />
            <span className="min-w-0 flex-1">
              <span
                className={`block font-semibold ${r.claimed ? "text-inksoft line-through" : ""}`}
              >
                {r.title}
              </span>
              <span className="block text-meta text-inksoft tnum">
                {r.claimed ? `Claimed ${shortDate(r.claimed)}` : `${r.xp} XP`}
              </span>
            </span>
            {!r.claimed && (
              <DFButton
                size="sm"
                variant={points >= r.xp ? "solid" : "outline"}
                disabled={points < r.xp}
                onClick={() => {
                  put(
                    ui.rewardsList.map((x) => (x.id === r.id ? { ...x, claimed: isoDate() } : x)),
                  );
                  toast.success(`Enjoy ${r.title}. You earned it.`);
                }}
              >
                {points >= r.xp ? "Claim" : `${r.xp - points} XP to go`}
              </DFButton>
            )}
            <button
              type="button"
              aria-label={`Delete ${r.title}`}
              onClick={() => put(ui.rewardsList.filter((x) => x.id !== r.id))}
              className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
            >
              <X size={15} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          put([
            ...ui.rewardsList,
            { id: crypto.randomUUID(), title: title.trim(), xp: cost, claimed: null },
          ]);
          setTitle("");
        }}
      >
        <input
          value={title}
          maxLength={60}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Movie night"
          aria-label="A reward"
          className="field-sm min-w-0 flex-1"
        />
        <select
          value={cost}
          onChange={(e) => setCost(Number(e.target.value))}
          aria-label="XP it costs"
          className="field-sm"
        >
          {[100, 200, 300, 500, 1000, 2000].map((n) => (
            <option key={n} value={n}>
              {n} XP
            </option>
          ))}
        </select>
        <DFButton size="sm" variant="outline" type="submit" disabled={!title.trim()}>
          Add reward
        </DFButton>
      </form>
    </section>
  );
}

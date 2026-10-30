import { createFileRoute } from "@tanstack/react-router";
import { Lock, Trophy } from "lucide-react";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { useAchievements } from "@/components/dayflow/Achievements";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { useUpdateUi } from "@/lib/api";
import type { Group, Rarity } from "@/lib/achievements";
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

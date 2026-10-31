import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { useAchievementData, usePrefs, useUi, useUnlockAchievements, useUpdateUi } from "@/lib/api";
import { computeStats, standing, weeklyChallenges } from "@/lib/achievements";
import { wellnessPrefs } from "@/lib/wellness";

/** Every achievement with progress, plus XP and level. Off when rewards are switched off. */
export function useAchievements() {
  const { ui } = useUi();
  const prefs = usePrefs();
  const data = useAchievementData(ui.rewards.on);
  const waterTarget = wellnessPrefs(prefs.data?.wellness_preferences).water_target_ml ?? 2000;
  const result = useMemo(() => {
    if (!data.data) return null;
    const unlockedAt = new Map(data.data.unlocked.map((u) => [u.key, u.unlocked_at]));
    const all = {
      ...data.data,
      waterTarget,
      budget: ui.money.budget,
      savings: ui.money.savings,
    };
    const stats = computeStats(all);
    // finished weekly challenges are stored like achievements, under wk- keys
    const challengeXp = data.data.unlocked
      .filter((u) => u.key.startsWith("wk-"))
      .reduce((s, u) => s + u.xp, 0);
    return {
      stats,
      unlockedAt,
      challenges: weeklyChallenges(all),
      ...standing(stats, new Set(unlockedAt.keys()), challengeXp),
    };
  }, [data.data, waterTarget, ui.money.budget, ui.money.savings]);
  return { on: ui.rewards.on, notify: ui.rewards.notify, isLoading: data.isLoading, result };
}

/**
 * Lives in the app shell: after anything is saved it looks again, stores what's newly
 * earned and says so (unless notes are switched off).
 */
export function AchievementWatcher() {
  const qc = useQueryClient();
  const { on, notify, result } = useAchievements();
  const unlock = useUnlockAchievements();
  const sent = useRef(new Set<string>());

  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = qc.getMutationCache().subscribe((e) => {
      if (e.type !== "updated" || e.mutation.state.status !== "success") return;
      clearTimeout(timer);
      timer = setTimeout(() => void qc.invalidateQueries({ queryKey: ["achievement-data"] }), 1500);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [qc, on]);

  useEffect(() => {
    if (!result) return;
    const fresh = result.list.filter(
      (a) => a.earned && !result.unlockedAt.has(a.key) && !sent.current.has(a.key),
    );
    const challenges = result.challenges.filter(
      (c) => c.done && !result.unlockedAt.has(c.key) && !sent.current.has(c.key),
    );
    if (!fresh.length && !challenges.length) return;
    [...fresh, ...challenges].forEach((a) => sent.current.add(a.key));
    unlock.mutate([
      ...fresh.map((a) => ({ key: a.key, xp: a.xp })),
      ...challenges.map((c) => ({ key: c.key, xp: c.xp })),
    ]);
    if (!notify) return;
    for (const c of challenges)
      toast(`Weekly challenge done: ${c.title}`, { description: `+${c.xp} XP` });
    if (!fresh.length) return;
    // the first look at someone's history can find a lot at once: one note, not a pile
    if (fresh.length > 3)
      toast(`You've earned ${fresh.length} achievements`, {
        description: "See them under Progress, Achievements.",
      });
    else
      for (const a of fresh)
        toast(`Achievement unlocked: ${a.secret ? `${a.title} (secret)` : a.title}`, {
          description: `${a.how}. +${a.xp} XP`,
        });
  }, [result, notify, unlock]);

  return null;
}

/** Settings: show achievements at all, and whether to pop up a note for each one. */
export function RewardSettings() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const set = (patch: Partial<typeof ui.rewards>) =>
    updateUi.save((cur) => ({ rewards: { ...cur.rewards, ...patch } }));
  return (
    <section className="card p-5">
      <h2 className="text-title font-bold">Achievements</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        XP for finished tasks and focus time, and badges for real progress. Rest days never cost you
        anything.
      </p>
      <div className="mt-3 space-y-2">
        <label className="flex items-center gap-3 text-body">
          <input
            type="checkbox"
            checked={ui.rewards.on}
            onChange={(e) => set({ on: e.target.checked })}
            className="size-4 accent-[var(--olive)]"
          />
          Show achievements and XP
        </label>
        {ui.rewards.on && (
          <label className="flex items-center gap-3 text-body">
            <input
              type="checkbox"
              checked={ui.rewards.notify}
              onChange={(e) => set({ notify: e.target.checked })}
              className="size-4 accent-[var(--olive)]"
            />
            Tell me when I unlock one
          </label>
        )}
      </div>
    </section>
  );
}

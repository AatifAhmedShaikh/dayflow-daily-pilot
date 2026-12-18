import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  ACHIEVEMENT_SOURCES,
  useAchievementData,
  usePrefs,
  useUi,
  useUnlockAchievements,
  useUpdateUi,
} from "@/lib/api";
import { evaluate } from "@/lib/achievements";
import { wellnessPrefs } from "@/lib/wellness";

/**
 * Every achievement with progress, plus XP and level. Off when rewards are switched off.
 * Reading it means reading fifteen lists, so a caller that only watches for unlocks can
 * hold off (`load` false) until something is saved; a page showing them loads at once.
 */
export function useAchievements(load = true) {
  const { ui } = useUi();
  const prefs = usePrefs();
  const data = useAchievementData(ui.rewards.on && load);
  const waterTarget = wellnessPrefs(prefs.data?.wellness_preferences).water_target_ml ?? 2000;
  const result = useMemo(() => {
    if (!data.data) return null;
    const all = {
      ...data.data,
      waterTarget,
      budget: ui.money.budget,
      savings: ui.money.savings,
    };
    return evaluate(all, data.data.unlocked);
  }, [data.data, waterTarget, ui.money.budget, ui.money.savings]);
  return { on: ui.rewards.on, notify: ui.rewards.notify, isLoading: data.isLoading, result };
}

/**
 * Lives in the app shell: after anything is saved it looks again, stores what's newly
 * earned and says so (unless notes are switched off).
 */
export function AchievementWatcher() {
  const qc = useQueryClient();
  // nothing is read until the first save that could earn something: opening the app
  // shouldn't load the whole history just to watch it
  const [awake, setAwake] = useState(false);
  const { on, notify, result } = useAchievements(awake);
  const unlock = useUnlockAchievements();
  const sent = useRef(new Set<string>());

  useEffect(() => {
    if (!on) return;
    // after a save, read again only the parts of the history it touched
    let timer: ReturnType<typeof setTimeout> | undefined;
    const touched = new Set<string>();
    const touch = (name: unknown) => {
      const parts = ACHIEVEMENT_SOURCES[String(name)];
      if (!parts) return;
      setAwake(true);
      for (const p of parts) touched.add(p);
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const p of touched) void qc.invalidateQueries({ queryKey: ["achievement-data", p] });
        touched.clear();
      }, 1500);
    };
    // a list refreshed after a save names what changed...
    const stopQueries = qc.getQueryCache().subscribe((e) => {
      if (e.type === "updated" && e.action.type === "invalidate") touch(e.query.queryKey[0]);
    });
    // ...and a quick log saved where that list isn't open names its table
    const stopSaves = qc.getMutationCache().subscribe((e) => {
      if (e.type !== "updated" || e.mutation.state.status !== "success") return;
      const vars = e.mutation.state.variables as { table?: unknown } | undefined;
      if (vars && typeof vars === "object" && "table" in vars) touch(vars.table);
    });
    return () => {
      clearTimeout(timer);
      stopQueries();
      stopSaves();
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
    unlock.mutate();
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

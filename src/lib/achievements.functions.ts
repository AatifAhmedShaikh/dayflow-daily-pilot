import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { evaluate } from "@/lib/achievements";
import { loadAchievementData } from "@/lib/api";
import { readUi } from "@/lib/modes";
import { daysUntil, isoDate } from "@/lib/time";
import { wellnessPrefs } from "@/lib/wellness";
import { friendlyError } from "@/lib/errors";

/**
 * Stores newly earned achievements and weekly challenges. Worked out here from the
 * person's own data, with the XP the app defines, so nobody can write in a win or XP
 * of their own choosing (migration 0017 leaves the table read-only to them).
 */
export const unlockAchievements = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    // their device's date, since days are local, but never more than a day from ours
    if (Math.abs(daysUntil(data.today, isoDate())) > 1)
      throw new Error("Check your device's date.");
    const [history, prefs] = await Promise.all([
      loadAchievementData(context.supabase),
      context.supabase
        .from("user_preferences")
        .select("ui_preferences,wellness_preferences")
        .eq("user_id", context.userId)
        .maybeSingle(),
    ]);
    if (prefs.error) throw new Error(friendlyError(prefs.error));
    const ui = readUi(prefs.data?.ui_preferences);
    const result = evaluate(
      {
        ...history,
        waterTarget: wellnessPrefs(prefs.data?.wellness_preferences).water_target_ml ?? 2000,
        budget: ui.money.budget,
        savings: ui.money.savings,
      },
      history.unlocked,
      data.today,
    );
    const rows = [
      ...result.list.filter((a) => a.earned),
      ...result.challenges.filter((c) => c.done),
    ]
      .filter((a) => !result.unlockedAt.has(a.key))
      .map((a) => ({ user_id: context.userId, key: a.key, xp: a.xp }));
    if (!rows.length) return { added: 0 };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const saved = await supabaseAdmin
      .from("achievements")
      .upsert(rows, { onConflict: "user_id,key", ignoreDuplicates: true });
    if (saved.error) throw new Error(friendlyError(saved.error));
    return { added: rows.length };
  });

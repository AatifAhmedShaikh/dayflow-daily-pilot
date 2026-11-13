import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { friendlyError } from "@/lib/errors";

/** Reading photos and planning with the AI: this many in any 24 hours, per person. */
export const AI_DAILY_LIMIT = 30;

export const AI_LIMIT_MESSAGE = `You've used today's ${AI_DAILY_LIMIT} AI reads. They open again within a day, and you can still type things in.`;

/**
 * Counts one use of the AI before it's called. The database holds the cap (migration 0018),
 * so it can't be passed by sending several at once. Returns false when today's are used up.
 */
export async function spendAi(db: SupabaseClient<Database>, userId: string) {
  const { error } = await db.from("ai_usage").insert({ user_id: userId });
  if (!error) return true;
  if (error.message.includes("ai_limit")) return false;
  throw new Error(friendlyError(error));
}

/** The same, for the photo readers: stops with a plain message when the day's are used up. */
export async function spendAiOrStop(db: SupabaseClient<Database>, userId: string) {
  if (!(await spendAi(db, userId))) throw new Error(AI_LIMIT_MESSAGE);
}

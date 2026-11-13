import { ToolError, type ToolContext } from "@lovable.dev/mcp-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUILTIN_KEYS } from "@/lib/planner-rules";

export function requireCaller(ctx: ToolContext): string {
  if (!ctx.isAuthenticated()) throw new ToolError("Sign in to DayFlow before using planner tools.");
  const userId = ctx.getUserId();
  if (!userId) throw new ToolError("Your DayFlow account could not be verified.");
  return userId;
}

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isClockTime(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [hour, minute] = value.split(":").map(Number);
  return hour !== undefined && minute !== undefined && hour < 24 && minute < 60;
}

export function isBuiltinCategory(key: string): boolean {
  return BUILTIN_KEYS.includes(key);
}

export async function verifyCategory(
  supabase: SupabaseClient,
  userId: string,
  key: string,
): Promise<void> {
  if (isBuiltinCategory(key)) return;
  if (!key.startsWith("custom:")) throw new ToolError("Choose an available DayFlow category.");
  const id = key.slice("custom:".length);
  const { data, error } = await supabase
    .from("custom_categories")
    .select("id")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new ToolError("Could not check that category.");
  if (!data) throw new ToolError("That category is not available in your account.");
}

export function categoryColumn(key: string): string {
  const enumValues = [
    "study",
    "coding",
    "career",
    "fitness",
    "family",
    "friends",
    "hobbies",
    "rest",
    "personal",
    "meal",
    "commute",
    "other",
  ];
  return enumValues.includes(key) ? key : "personal";
}
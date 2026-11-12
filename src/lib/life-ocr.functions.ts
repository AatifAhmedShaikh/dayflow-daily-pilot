import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { spendAiOrStop } from "@/lib/ai-limit";
import { EXPENSE_CATEGORIES, WORKOUT_KINDS } from "@/lib/life";
import { normalizeFood, normalizeReceipt, normalizeWorkout } from "@/lib/ocr-parse";

/**
 * Reading photos for the Life section: a receipt into an expense, food or a label into
 * calories and protein, and a fitness app screenshot into a workout. What comes back is
 * checked and shown to the person to confirm; nothing is saved from here.
 */

const Photo = z.object({
  images: z
    .array(
      z
        .string()
        .regex(/^data:image\/(png|jpe?g|webp);base64,/)
        .max(8_000_000),
    )
    .min(1)
    .max(2),
});

async function look(system: string, intro: string, images: string[]) {
  const { aiJson } = await import("@/lib/ai.server");
  return aiJson(
    system,
    [
      { type: "text", text: intro },
      ...images.map((url) => ({ type: "image_url" as const, image_url: { url } })),
    ],
    { timeoutMs: 25_000 },
  );
}

const NO_DASHES = "Never use em dashes or en dashes.";

export const readReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    Photo.extend({ today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    await spendAiOrStop(context.supabase, context.userId);
    const raw = await look(
      `You read receipts, bills and payment screenshots (UPI, cards, wallets). Return JSON only: {"amount": the final total paid as a number, "merchant": "who was paid", "date": "YYYY-MM-DD" or null, "category": one of ${JSON.stringify(EXPENSE_CATEGORIES)}}. Use the grand total including tax and tip. If you can't read a total, use null. Don't invent anything. ${NO_DASHES}`,
      `Today is ${data.today}. Read this.`,
      data.images,
    );
    return normalizeReceipt(raw, EXPENSE_CATEGORIES, data.today);
  });

export const readFood = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Photo.parse(data))
  .handler(async ({ data, context }) => {
    await spendAiOrStop(context.supabase, context.userId);
    const raw = await look(
      `You estimate nutrition from a photo of a meal or a nutrition label. Return JSON only: {"items":[{"name":"short name","calories":number,"protein":grams}]}. For a label, give one item for one serving as printed. For a plate of food, list each visible item with a realistic portion and estimate; Indian and home-cooked food is common. Round calories to the nearest 10 and protein to the nearest gram. If it isn't food, return {"items":[]}. ${NO_DASHES}`,
      "What's in this, and roughly how much energy and protein?",
      data.images,
    );
    return normalizeFood(raw);
  });

export const readWorkout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Photo.parse(data))
  .handler(async ({ data, context }) => {
    await spendAiOrStop(context.supabase, context.userId);
    const raw = await look(
      `You read workout summaries from fitness apps and watches (Strava, Apple Fitness, Google Fit, Garmin, gym apps). Return JSON only: {"kind": the closest of ${JSON.stringify(WORKOUT_KINDS)}, "minutes": total duration in minutes, "effort": "easy" | "moderate" | "hard" | null, "note": one short line with distance, pace, calories or heart rate if shown}. Don't invent numbers that aren't shown. ${NO_DASHES}`,
      "Read this workout.",
      data.images,
    );
    return normalizeWorkout(raw, WORKOUT_KINDS);
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * AI polish layer over the deterministic scheduler.
 * Times, categories and rule keys stay exactly as the scheduler decided them —
 * the model only rewrites the wording so each suggestion reads like it knows
 * what the rest of your day looks like.
 */

const DraftIn = z.object({
  rule_key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullable(),
  reason: z.string(),
  category: z.string(),
  start_time: z.string().nullable(),
  end_time: z.string().nullable(),
});

const Input = z.object({
  date: z.string(),
  name: z.string().nullable().optional(),
  wake: z.string(),
  sleep: z.string(),
  priorities: z.array(z.string()).default([]),
  mood: z.number().nullable().optional(),
  fixed: z
    .array(z.object({ title: z.string(), start_time: z.string(), end_time: z.string() }))
    .default([]),
  planned: z
    .array(
      z.object({
        title: z.string(),
        start_time: z.string().nullable(),
        end_time: z.string().nullable(),
      }),
    )
    .default([]),
  drafts: z.array(DraftIn).min(1).max(8),
});

export type RefinedSuggestion = {
  rule_key: string;
  title: string;
  description: string | null;
  reason: string;
};

const SYSTEM = `You write the wording for slots a deterministic planner has already chosen in a personal day planner.
For each slot you are given its fixed time, its purpose and why the planner picked it, plus the person's fixed commitments and already-planned work for that day.
Rewrite each one so it reads like a calm, specific nudge from someone who can see their day.
Rules:
- title: max 48 characters, plain sentence case, no emoji, no exclamation marks. Reference the real context when it helps, e.g. "30 minutes to reset before Computer Networks".
- description: one short sentence saying what to actually do, or null.
- reason: one short clause explaining why now, e.g. "you have three classes back to back after this".
- Never change the timing, never invent commitments that are not listed, never add commentary.
Return JSON only: {"items":[{"rule_key":"...","title":"...","description":"... or null","reason":"..."}]} with one item per slot, same rule_key values.`;

export const refineSuggestions = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => Input.parse(data))
  .handler(async ({ data }): Promise<{ items: RefinedSuggestion[] }> => {
    const key = process.env["LOVABLE_API_KEY"];
    if (!key) return { items: [] };

    const context = {
      date: data.date,
      person: { name: data.name ?? null, wake: data.wake, sleep: data.sleep, priorities: data.priorities },
      mood_today_out_of_5: data.mood ?? null,
      fixed_commitments: data.fixed,
      already_planned: data.planned,
      slots: data.drafts.map((d) => ({
        rule_key: d.rule_key,
        purpose: d.category,
        planner_title: d.title,
        planner_reason: d.reason,
        start_time: d.start_time,
        end_time: d.end_time,
      })),
    };

    let res: Response;
    try {
      res = await fetch("https://ai.gateway.lovable.dev/v1/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Lovable-API-Key": key,
          "X-Lovable-AIG-SDK": "fetch",
        },
        body: JSON.stringify({
          model: "openai/gpt-6-astra",
          stream: true,
          instructions: SYSTEM,
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: `Write the wording for these slots. Return json only.\n${JSON.stringify(context)}`,
                },
              ],
            },
          ],
          reasoning: { effort: "low", summary: "auto" },
          store: false,
        }),
      });
    } catch {
      return { items: [] };
    }

    // Any gateway problem degrades to the planner's own wording — never blocks the day.
    if (!res.ok || !res.body) return { items: [] };

    let text = "";
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const event = JSON.parse(payload) as {
            type?: string;
            delta?: string;
            response?: { output_text?: string };
          };
          if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
            text += event.delta;
          } else if (event.type === "response.completed" && event.response?.output_text) {
            if (!text) text = event.response.output_text;
          }
        } catch {
          /* ignore partial events */
        }
      }
    }

    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return { items: [] };

    let parsed: unknown;
    try {
      parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
      return { items: [] };
    }

    const shape = z.object({
      items: z
        .array(
          z.object({
            rule_key: z.string(),
            title: z.string().min(1),
            description: z.string().nullable().optional(),
            reason: z.string().optional(),
          }),
        )
        .default([]),
    });
    const safe = shape.safeParse(parsed);
    if (!safe.success) return { items: [] };

    const known = new Set(data.drafts.map((d) => d.rule_key));
    return {
      items: safe.data.items
        .filter((i) => known.has(i.rule_key))
        .map((i) => ({
          rule_key: i.rule_key,
          title: i.title.trim().slice(0, 64),
          description: i.description?.trim() ? i.description.trim().slice(0, 200) : null,
          reason: (i.reason ?? "").trim().slice(0, 160),
        })),
    };
  });

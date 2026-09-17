import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const ParseInput = z.object({
  /** data URL of the uploaded timetable image */
  image: z.string().min(32),
});

export type ParsedBlock = {
  weekday: number;
  title: string;
  start_time: string;
  end_time: string;
  location: string | null;
};

const SYSTEM = `You read a photo or screenshot of a weekly timetable and extract every scheduled block.
Return JSON only, shaped: {"blocks":[{"weekday":0-6 (0=Sunday),"title":"Computer Networks","start_time":"09:00","end_time":"10:30","location":"Room 204 or null"}]}
Rules: 24-hour times. Skip breaks with no subject. If a day column is unclear, omit the block rather than guessing. No commentary.`;

export const parseTimetableImage = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ParseInput.parse(data))
  .handler(async ({ data }): Promise<{ blocks: ParsedBlock[] }> => {
    const key = process.env["LOVABLE_API_KEY"];
    if (!key) throw new Error("AI is not configured for this app yet.");

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Lovable-API-Key": key },
      body: JSON.stringify({
        model: "google/gemini-3.8-flash",
        messages: [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: [
              { type: "text", text: "Extract the timetable blocks from this image." },
              { type: "image_url", image_url: { url: data.image } },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      if (res.status === 429) throw new Error("Too many requests right now — try again in a minute.");
      if (res.status === 402)
        throw new Error("The app's AI credits are used up. Reading timetables is paused until they're topped up.");
      throw new Error(`Reading the timetable failed (${res.status}). ${body.slice(0, 160)}`);
    }

    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content ?? "{}";

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error("The timetable couldn't be read clearly. Try a sharper photo, or enter it manually.");
    }

    const shape = z.object({
      blocks: z
        .array(
          z.object({
            weekday: z.number().int().min(0).max(6),
            title: z.string().min(1),
            start_time: z.string().regex(/^\d{1,2}:\d{2}$/),
            end_time: z.string().regex(/^\d{1,2}:\d{2}$/),
            location: z.string().nullable().optional(),
          }),
        )
        .default([]),
    });

    const safe = shape.safeParse(parsed);
    if (!safe.success) return { blocks: [] };

    return {
      blocks: safe.data.blocks
        .filter((b) => b.start_time < b.end_time)
        .map((b) => ({
          weekday: b.weekday,
          title: b.title.slice(0, 80),
          start_time: b.start_time.padStart(5, "0"),
          end_time: b.end_time.padStart(5, "0"),
          location: b.location ?? null,
        })),
    };
  });

// Server-only access to the Lovable AI gateway. The key never leaves the server.

const GATEWAY = "https://ai.gateway.lovable.dev/v1/chat/completions";
// The second model is only tried if the first one is unavailable.
const MODELS = ["google/gemini-3.8-flash", "google/gemini-2.5-flash"];

export type AiPart =
  { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export class AiError extends Error {}

/** Pulls the JSON object out of a model reply, tolerating code fences and stray prose. */
export function parseJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  const start = cleaned.search(/[{[]/);
  const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
  if (start === -1 || end <= start) return undefined;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

export async function aiJson(
  system: string,
  user: string | AiPart[],
  opts: { timeoutMs?: number } = {},
): Promise<unknown> {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new AiError("AI isn't switched on for this app yet.");

  let problem = "The AI service is unavailable right now.";
  for (const model of MODELS) {
    let res: Response;
    try {
      res = await fetch(GATEWAY, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
          "Lovable-API-Key": key,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
      });
    } catch {
      problem = "The AI service took too long to answer. Try again.";
      continue;
    }
    if (res.status === 429)
      throw new AiError("Too many requests right now — try again in a minute.");
    if (res.status === 402)
      throw new AiError(
        "The app's AI credits are used up. Top them up in Lovable to keep using AI features.",
      );
    if (!res.ok) {
      problem = `The AI service returned an error (${res.status}).`;
      continue;
    }
    const json = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string } }[];
    } | null;
    const parsed = parseJson(json?.choices?.[0]?.message?.content ?? "");
    if (parsed !== undefined) return parsed;
    problem = "The AI answer couldn't be read.";
  }
  throw new AiError(problem);
}

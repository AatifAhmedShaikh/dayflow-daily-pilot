import type { Json } from "@/integrations/supabase/types";

/** One step inside a task, kept in tasks.steps */
export type Step = { id: string; title: string; done: boolean };

export const readSteps = (raw: Json | undefined): Step[] =>
  Array.isArray(raw)
    ? raw.flatMap((s) =>
        s && typeof s === "object" && !Array.isArray(s) && typeof s["title"] === "string"
          ? [{ id: String(s["id"] ?? s["title"]), title: s["title"], done: s["done"] === true }]
          : [],
      )
    : [];

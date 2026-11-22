import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { supabase } from "@/integrations/supabase/client";
import {
  currentUserId,
  missingTable,
  useOwn,
  useOwnMutations,
  useUi,
  useUpdateUi,
} from "@/lib/api";

export type SomedayItem = { id: string; title: string };

// one move at a time for the whole page, however many places show the list
let moving = false;

/**
 * Things to do one day, kept as their own rows (migration 0024). On a database without
 * that table yet they stay in the settings as before; once it's there, any left in the
 * settings move across by themselves.
 */
export function useSomeday() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const qc = useQueryClient();
  const table = useOwn("someday_items");
  const m = useOwnMutations("someday_items");
  const inSettings = table.isError && missingTable(table.error as { code?: string });

  useEffect(() => {
    if (!table.isSuccess || !ui.someday.length || moving) return;
    moving = true;
    const list = ui.someday;
    // one already moved (from another tab, say) isn't added twice
    const have = new Set((table.data ?? []).map((r) => r.title));
    const fresh = list.filter((x) => x.title.trim() && !have.has(x.title.slice(0, 200)));
    void (async () => {
      try {
        const uid = await currentUserId();
        const { error } = fresh.length
          ? await supabase
              .from("someday_items")
              .insert(fresh.map((x) => ({ user_id: uid, title: x.title.slice(0, 200) })))
          : { error: null };
        if (error) return;
        updateUi.save((cur) => ({
          someday: cur.someday.filter((x) => !list.some((y) => y.id === x.id)),
        }));
        await qc.invalidateQueries({ queryKey: ["someday_items"] });
      } finally {
        moving = false;
      }
    })();
  }, [table.isSuccess, table.data, ui.someday, updateUi, qc]);

  const items: SomedayItem[] = inSettings
    ? ui.someday
    : [...(table.data ?? [])]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((r) => ({ id: r.id, title: r.title }));
  return {
    items,
    add: (title: string, id: string = crypto.randomUUID()) =>
      inSettings
        ? updateUi.save((cur) => ({ someday: [...cur.someday, { id, title }] }))
        : m.save.mutate({ id, title: title.slice(0, 200) }),
    remove: (id: string) =>
      inSettings
        ? updateUi.save((cur) => ({ someday: cur.someday.filter((x) => x.id !== id) }))
        : m.remove.mutate(id),
  };
}

import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { dbError } from "@/lib/errors";

export type SharedBlock = {
  title: string;
  weekday: number;
  start: string;
  end: string;
  type: "class" | "lecture" | "meeting" | "office_hours" | "other";
  location: string | null;
  rotation: Json | null;
  starts_on?: string | null;
  ends_on?: string | null;
};
export type SharedTimetable = { name: string; blocks: SharedBlock[] };

/** What a class is, as text: two classes with the same key are the same class. */
export const blockKey = (b: {
  title: string;
  weekday: number;
  start: string;
  end: string;
  location: string | null;
  rotation: Json | null;
}) =>
  [
    b.title.trim(),
    b.weekday,
    b.start.slice(0, 5),
    b.end.slice(0, 5),
    b.location ?? "",
    JSON.stringify(b.rotation ?? null),
  ].join("|");

export async function readShared(token: string): Promise<SharedTimetable | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const { data, error } = await supabase.rpc("shared_timetable", { share_token: token });
  if (error) throw dbError(error);
  return (data as SharedTimetable | null) ?? null;
}

/**
 * Brings someone's own week in line with a timetable shared with them. Classes added from
 * it before (`keys`) that it no longer has are taken out; ones new to it are added.
 * Anything they changed or took out themselves is left as it is.
 * Returns what changed and the keys to remember for next time.
 */
export async function followShared(token: string, keys: string[]) {
  const shared = await readShared(token);
  if (!shared) return null;
  const mine = await supabase
    .from("timetable_blocks")
    .select("id,title,weekday,start_time,end_time,location,rotation");
  if (mine.error) throw dbError(mine.error);
  const own = (mine.data ?? []).map((b) => ({
    id: b.id,
    key: blockKey({ ...b, start: b.start_time, end: b.end_time }),
  }));
  const { gone, add, now } = sharedChanges(own, shared.blocks, keys);
  if (gone.length) {
    const del = await supabase.from("timetable_blocks").delete().in("id", gone);
    if (del.error) throw dbError(del.error);
  }
  if (add.length) {
    const uid = (await supabase.auth.getSession()).data.session?.user.id;
    if (!uid) throw new Error("Sign in again to update your week.");
    const ins = await supabase.from("timetable_blocks").insert(
      add.map((b) => ({
        user_id: uid,
        title: b.title.slice(0, 120),
        weekday: b.weekday,
        start_time: b.start,
        end_time: b.end,
        type: b.type,
        location: b.location,
        rotation: b.rotation,
        // term dates only when the sharer set them, so an older database still takes it
        ...(b.starts_on ? { starts_on: b.starts_on } : {}),
        ...(b.ends_on ? { ends_on: b.ends_on } : {}),
        locked: true,
      })),
    );
    if (ins.error) throw dbError(ins.error);
  }
  return { name: shared.name, added: add.length, removed: gone.length, keys: now };
}

/** Which of your classes to take out and which shared ones to add; see followShared. */
export function sharedChanges(
  own: { id: string; key: string }[],
  shared: SharedBlock[],
  keys: string[],
) {
  const now = new Set(shared.map(blockKey));
  const was = new Set(keys);
  const have = new Set(own.map((b) => b.key));
  return {
    gone: own.filter((b) => was.has(b.key) && !now.has(b.key)).map((b) => b.id),
    // new since last time, and not already in your week; one you changed or took out
    // yourself isn't brought back
    add: shared.filter((b) => !have.has(blockKey(b)) && !was.has(blockKey(b))),
    now: [...now],
  };
}

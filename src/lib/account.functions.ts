import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { friendlyError } from "@/lib/errors";

/**
 * Deletes the signed-in person's account for good: their journal photos, every row they
 * own, and the sign-in itself. Only ever acts on the caller's own account.
 */
export const deleteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const uid = context.userId;

    // photos first: files aren't tied to the account the way rows are. They sit in
    // <user>/<date>/<file>, so list the dates, then the files inside each.
    const bucket = supabaseAdmin.storage.from("journal");
    for (let round = 0; round < 50; round++) {
      const days = await bucket.list(uid, { limit: 100 });
      if (days.error) throw new Error(friendlyError(days.error));
      if (!days.data.length) break;
      const paths: string[] = [];
      for (const day of days.data) {
        // a file straight under the person's folder, or a folder for one date
        if (day.id) paths.push(`${uid}/${day.name}`);
        else {
          const files = await bucket.list(`${uid}/${day.name}`, { limit: 1000 });
          if (files.error) throw new Error(friendlyError(files.error));
          paths.push(...files.data.map((f) => `${uid}/${day.name}/${f.name}`));
        }
      }
      if (!paths.length) break;
      const gone = await bucket.remove(paths);
      if (gone.error) throw new Error(friendlyError(gone.error));
    }

    // the one table that isn't cleared along with the account
    const cats = await supabaseAdmin.from("custom_categories").delete().eq("user_id", uid);
    if (cats.error) throw new Error(friendlyError(cats.error));

    // everything else goes with the account itself
    const { error } = await supabaseAdmin.auth.admin.deleteUser(uid);
    if (error) throw new Error(friendlyError(error));
    return { deleted: true };
  });

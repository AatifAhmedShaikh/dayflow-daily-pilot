import { createFileRoute } from "@tanstack/react-router";

/**
 * Called every minute by a database job (pg_cron). It hands over the reminders that
 * are due and pushes them to every device the person turned notifications on for,
 * so they arrive even when DayFlow is closed. The bearer token lives only in the
 * database; the functions it calls reject anything else.
 */
export const Route = createFileRoute("/api/push/dispatch")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!token) return new Response("Unauthorized", { status: 401 });
        const { supabase } = await import("@/integrations/supabase/client");
        const { generateVapidKeys, sendPush } = await import("@/lib/webpush.server");

        const batch = await supabase.rpc("push_dispatch_batch", { token });
        if (batch.error) return new Response("Unauthorized", { status: 401 });
        const data = batch.data as {
          vapid_public: string | null;
          vapid_private: string | null;
          messages: {
            endpoint: string;
            p256dh: string;
            auth: string;
            title: string;
            body: string | null;
            tag: string;
          }[];
        };

        let keys =
          data.vapid_public && data.vapid_private
            ? { publicKey: data.vapid_public, privateJwk: data.vapid_private }
            : null;
        if (!keys) {
          // first run: create the app's push identity once and keep it in the database
          const fresh = await generateVapidKeys();
          const stored = await supabase.rpc("push_store_keys", {
            token,
            public_key: fresh.publicKey,
            private_key: fresh.privateJwk,
          });
          if (stored.error) return new Response(stored.error.message, { status: 500 });
          const saved = stored.data as { public: string; private: string };
          keys = { publicKey: saved.public, privateJwk: saved.private };
        }

        const subject = new URL(request.url).origin;
        const results = await Promise.allSettled(
          data.messages.map((m) =>
            sendPush(
              m,
              // the guest reminder opens Settings, where the progress gets saved
              {
                title: m.title,
                body: m.body,
                tag: m.tag,
                url: m.tag.startsWith("guest:") ? "/settings" : "/today",
              },
              keys,
              subject,
            ),
          ),
        );
        const gone = data.messages.filter((_, i) => {
          const r = results[i];
          return r?.status === "fulfilled" && (r.value === 404 || r.value === 410);
        });
        if (gone.length)
          await supabase.rpc("push_forget", { token, endpoints: gone.map((m) => m.endpoint) });

        const sent = results.filter((r) => r.status === "fulfilled" && r.value < 300).length;
        return Response.json({ due: data.messages.length, sent, removed: gone.length });
      },
    },
  },
});

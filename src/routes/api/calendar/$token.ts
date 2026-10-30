import { createFileRoute } from "@tanstack/react-router";

/**
 * The private link Google Calendar, Outlook or Apple Calendar subscribe to. The token in
 * the address is the only key; the database checks it and returns that person's plan.
 */
export const Route = createFileRoute("/api/calendar/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const token = params.token.replace(/\.ics$/, "");
        if (!/^[0-9a-f]{64}$/.test(token)) return new Response("Not found", { status: 404 });
        const { supabase } = await import("@/integrations/supabase/client");
        const { buildFeed } = await import("@/lib/ics-feed");
        const { data, error } = await supabase.rpc("calendar_feed", { feed_token: token });
        if (error) return new Response("Try again later", { status: 503 });
        if (!data) return new Response("Not found", { status: 404 });
        return new Response(buildFeed(data as Parameters<typeof buildFeed>[0]), {
          headers: {
            "content-type": "text/calendar; charset=utf-8",
            "cache-control": "private, max-age=900",
          },
        });
      },
    },
  },
});

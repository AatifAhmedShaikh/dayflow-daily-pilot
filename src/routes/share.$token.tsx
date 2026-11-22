import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { longDate } from "@/lib/time";
import { dbError } from "@/lib/errors";

type Item = { title: string; start: string | null; end: string | null; done?: boolean };
type SharedDay = {
  date: string;
  name: string;
  fixed: Item[];
  tasks: Item[];
  /** false when shared as times only */
  titles?: boolean;
};

export const Route = createFileRoute("/share/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "A shared day | DayFlow" },
      // a private link: never in search results
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SharedDayPage,
});

function SharedDayPage() {
  const { token } = Route.useParams();
  const day = useQuery({
    queryKey: ["shared", token],
    retry: 1,
    queryFn: async () => {
      if (!/^[0-9a-f]{64}$/.test(token)) return null;
      const { data, error } = await supabase.rpc("shared_day", { share_token: token });
      if (error) throw dbError(error);
      return (data as SharedDay | null) ?? null;
    },
  });
  const d = day.data;
  const items = d
    ? [
        ...d.fixed.map((x) => ({ ...x, fixed: true })),
        ...d.tasks.map((x) => ({ ...x, fixed: false })),
      ].sort((a, b) => (a.start ?? "99").localeCompare(b.start ?? "99"))
    : [];

  return (
    <div className="min-h-screen bg-paper text-ink">
      <main className="mx-auto max-w-[560px] px-4 py-10 sm:py-16">
        <Link to="/" className="flex items-center gap-2 font-display text-lead font-extrabold">
          <img src="/logo.png" alt="" width={28} height={28} className="size-7" />
          DayFlow
        </Link>
        {day.isLoading ? (
          <p className="mt-10 text-body text-inksoft">Opening the day…</p>
        ) : day.isError ? (
          <p className="mt-10 text-body text-inksoft">
            This day couldn't be loaded just now. Try again in a moment.
          </p>
        ) : !d ? (
          <section className="mt-10">
            <h1 className="text-display font-extrabold">This link isn't shared any more</h1>
            <p className="mt-2 text-body text-inksoft">
              Whoever sent it has switched it off, or the address isn't complete.
            </p>
          </section>
        ) : (
          <section className="mt-10">
            <p className="text-meta font-semibold text-olive">{longDate(d.date)}</p>
            <h1 className="mt-1 text-display font-extrabold tracking-[-0.03em]">{d.name}'s day</h1>
            {d.titles === false && (
              <p className="mt-2 text-body-sm text-inksoft">
                Shared as times only, so you can see when {d.name} is busy.
              </p>
            )}
            {items.length ? (
              <ol className="card mt-6 divide-y divide-line px-5">
                {items.map((x, i) => (
                  <li key={i} className="flex gap-4 py-3.5">
                    <span className="w-[52px] shrink-0 text-caption leading-tight tnum">
                      {x.start ? (
                        <>
                          <span className="block font-semibold">{x.start}</span>
                          {x.end && <span className="block text-inksoft">{x.end}</span>}
                        </>
                      ) : (
                        <span className="block font-semibold text-inksoft">Any time</span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`flex items-center gap-1.5 text-body font-semibold ${x.done ? "text-inksoft line-through" : ""}`}
                      >
                        {x.done && <Check size={14} className="text-olive" aria-label="Done" />}
                        {x.title}
                      </span>
                      {x.fixed && <span className="text-caption text-inksoft">Fixed</span>}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-6 text-body text-inksoft">Nothing planned on this day yet.</p>
            )}
            <p className="mt-8 text-meta text-inksoft">
              Shared from DayFlow, a planner that fits your day around what's fixed.{" "}
              <Link to="/" className="font-semibold text-ink underline">
                Try it
              </Link>
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

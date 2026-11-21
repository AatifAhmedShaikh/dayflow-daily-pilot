import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { supabase } from "@/integrations/supabase/client";
import { useUi, useUpdateUi } from "@/lib/api";
import { followShared, readShared } from "@/lib/shared-timetable";
import { WEEKDAY_FULL } from "@/lib/time";

export const Route = createFileRoute("/timetable/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "A shared timetable | DayFlow" },
      // a private link: never in search results
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SharedTimetablePage,
});

function SharedTimetablePage() {
  const { token } = Route.useParams();
  const week = useQuery({
    queryKey: ["shared-timetable", token],
    retry: 1,
    queryFn: () => readShared(token),
  });
  const session = useQuery({
    queryKey: ["session-user"],
    queryFn: async () => (await supabase.auth.getSession()).data.session?.user.id ?? null,
  });
  // adds the classes to your own fixed week, skipping any you already have, and remembers
  // the link so later changes to it can be brought in from Settings
  const updateUi = useUpdateUi();
  const { ui } = useUi();
  const copy = useMutation({
    mutationFn: async () => {
      const linked = ui.linkedTimetables.find((x) => x.token === token);
      const r = await followShared(token, linked?.keys ?? []);
      if (!r) throw new Error("This link isn't shared any more.");
      updateUi.save((cur) => ({
        linkedTimetables: [
          ...cur.linkedTimetables.filter((x) => x.token !== token),
          { token, name: r.name, keys: r.keys },
        ],
      }));
      return r.added;
    },
    onSuccess: (n) =>
      toast.success(
        n
          ? `Added ${n} to your fixed week. Changes to this timetable can be brought in from Settings.`
          : "You already have all of these in your week.",
      ),
    onError: (e) => toast.error(e.message),
  });
  const w = week.data;
  // Monday first, like the rest of DayFlow
  const days = [1, 2, 3, 4, 5, 6, 0]
    .map((d) => ({ d, blocks: (w?.blocks ?? []).filter((b) => b.weekday === d) }))
    .filter((x) => x.blocks.length);

  return (
    <div className="min-h-screen bg-paper text-ink">
      <main className="mx-auto max-w-[640px] px-4 py-10 sm:py-16">
        <Link to="/" className="flex items-center gap-2 font-display text-lead font-extrabold">
          <img src="/logo.png" alt="" width={28} height={28} className="size-7" />
          DayFlow
        </Link>
        {week.isLoading ? (
          <p className="mt-10 text-body text-inksoft">Opening the timetable…</p>
        ) : week.isError ? (
          <p className="mt-10 text-body text-inksoft">
            This timetable couldn't be loaded just now. Try again in a moment.
          </p>
        ) : !w ? (
          <section className="mt-10">
            <h1 className="text-display font-extrabold">This link isn't shared any more</h1>
            <p className="mt-2 text-body text-inksoft">
              Whoever sent it has switched it off, or the address isn't complete.
            </p>
          </section>
        ) : (
          <section className="mt-10">
            <p className="text-meta font-semibold text-olive">Fixed week</p>
            <h1 className="mt-1 text-display font-extrabold tracking-[-0.03em]">
              {w.name}'s timetable
            </h1>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {session.data ? (
                <DFButton
                  disabled={copy.isPending || !w.blocks.length}
                  onClick={() => copy.mutate()}
                >
                  {copy.isPending ? "Adding…" : "Add these to my week"}
                </DFButton>
              ) : (
                <Link
                  to="/auth"
                  className="inline-flex h-11 items-center rounded-full bg-ink px-5 text-body-sm font-bold text-cream"
                >
                  Sign in to add these to your week
                </Link>
              )}
              <span className="text-meta text-inksoft">
                {w.blocks.length} {w.blocks.length === 1 ? "class" : "classes and fixed times"}
              </span>
            </div>
            {days.length ? (
              <div className="mt-6 space-y-4">
                {days.map(({ d, blocks }) => (
                  <section key={d} className="card px-5 py-3">
                    <h2 className="caps pt-1 text-inksoft">{WEEKDAY_FULL[d]}</h2>
                    <ol className="divide-y divide-line">
                      {blocks.map((b, i) => (
                        <li key={i} className="flex gap-4 py-3">
                          <span className="w-[52px] shrink-0 text-caption leading-tight tnum">
                            <span className="block font-semibold">{b.start}</span>
                            <span className="block text-inksoft">{b.end}</span>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-body font-semibold">{b.title}</span>
                            {b.location && (
                              <span className="text-caption text-inksoft">{b.location}</span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}
              </div>
            ) : (
              <p className="mt-6 text-body text-inksoft">Nothing in this week yet.</p>
            )}
            <p className="mt-8 text-meta text-inksoft">
              Shared from DayFlow, a planner that fits your day around what's fixed.{" "}
              <Link to="/" className="font-semibold text-ink underline">
                See how it works
              </Link>
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

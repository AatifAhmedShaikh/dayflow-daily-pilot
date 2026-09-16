import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "DayFlow — your day, planned around what's fixed" },
      {
        name: "description",
        content:
          "Give DayFlow your timetable once. It plans study, fitness, rest and personal time around it.",
      },
      { property: "og:title", content: "DayFlow — your day, planned around what's fixed" },
      {
        property: "og:description",
        content: "A calm daily planner for students and early-career professionals.",
      },
    ],
  }),
  component: Entry,
});

function Entry() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (loading) return;
    navigate({ to: session ? "/today" : "/auth", replace: true });
  }, [loading, session, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper">
      <div className="text-center">
        <div className="mx-auto grid size-11 place-items-center rounded-full bg-olive font-bold text-cream">
          D
        </div>
        <p className="mt-4 text-[14px] text-inksoft">Opening DayFlow…</p>
      </div>
    </div>
  );
}

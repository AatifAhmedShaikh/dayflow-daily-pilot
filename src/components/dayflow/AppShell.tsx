import { RunningTaskCard, StartNowButton } from "./StartNow";
import { CategoryLabel } from "./Categories";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { signOut } from "@/hooks/useAuth";
import { computeBalance } from "@/lib/balance";
import { useGoals, useHabits, useProfile, useSuggestions, useTasks } from "@/lib/api";
import { isoDate, weekStart, addDays } from "@/lib/time";

const NAV = [
  { to: "/today", label: "Today" },
  { to: "/week", label: "Week" },
  { to: "/month", label: "Month" },
  { to: "/balance", label: "Balance" },
  { to: "/focus", label: "Focus timer" },
  { to: "/reflection", label: "Reflection" },
  { to: "/settings", label: "Settings" },
] as const;

const MOBILE_NAV = NAV.filter((n) =>
  ["/today", "/week", "/month", "/balance", "/settings"].includes(n.to),
);

const BAR_COLOR: Record<string, string> = {
  study: "bg-olive",
  coding: "bg-olive",
  career: "bg-sky",
  fitness: "bg-amber",
  friends: "bg-rose",
  family: "bg-rose",
  rest: "bg-inksoft",
};

export function AppShell({ children }: { children: ReactNode }) {
  const { data: profile, isLoading } = useProfile();
  const navigate = useNavigate();
  const today = isoDate();
  const week = weekStart(today);
  const { data: goals = [] } = useGoals(week);
  const { data: weekTasks = [] } = useTasks(week, addDays(week, 6));
  const { data: habits = [] } = useHabits(week, addDays(week, 6));
  const { data: suggestions = [] } = useSuggestions(today);
  const rows = computeBalance(goals, weekTasks, habits);
  const pending = suggestions.filter((s) => s.status === "pending").length;

  useEffect(() => {
    if (!isLoading && profile && !profile.onboarded) {
      navigate({ to: "/onboarding", replace: true });
    }
  }, [isLoading, profile, navigate]);

  const initials =
    (profile?.name || "You")
      .split(" ")
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "Y";

  return (
    <div className="min-h-screen bg-paper text-ink min-[900px]:grid min-[900px]:grid-cols-[248px_1fr]">
      <aside className="border-b-[3px] border-ink bg-cream p-5 min-[900px]:sticky min-[900px]:top-0 min-[900px]:flex min-[900px]:h-screen min-[900px]:flex-col min-[900px]:border-b-0 min-[900px]:border-r-[3px] min-[900px]:p-6">
        <div className="flex items-center justify-between">
          <Link to="/today" className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-full bg-olive text-[18px] font-bold leading-none text-cream">
              D
            </span>
            <span className="leading-tight">
              <span className="block text-[22px] font-extrabold tracking-tight">DayFlow</span>
              <span className="block text-[11px] text-inksoft">your day, planned</span>
            </span>
          </Link>
        </div>

        <div className="mt-4">
          <StartNowButton compact />
        </div>

        <nav
          aria-label="Main"
          className="mt-7 hidden space-y-1 text-[14px] font-medium min-[900px]:block min-[900px]:mt-8"
        >
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-inksoft transition-colors hover:bg-ink/5"
              activeProps={{ className: "bg-ink text-cream font-bold hover:bg-ink" }}
            >
              {item.label}
              {item.to === "/today" && pending > 0 && (
                <span className="rounded-full bg-amber px-2 py-0.5 text-[11px] font-semibold text-ink">
                  {pending}
                </span>
              )}
            </Link>
          ))}
        </nav>

        {rows.length > 0 && (
          <div className="mt-5 hidden min-[900px]:block">
            <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-inksoft">
              This week
            </p>
            <div className="space-y-3 px-3">
              {rows.slice(0, 4).map((r) => (
                <div key={r.categoryKey}>
                  <div className="mb-1 flex justify-between text-[12px] font-medium capitalize">
                    <CategoryLabel categoryKey={r.categoryKey} />
                    <span className="text-inksoft tnum">
                      {r.actual}
                      {r.unit === "hours" ? "h" : ""} / {r.target}
                      {r.unit === "hours" ? "h" : ""}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-ink/10">
                    <div
                      className={`h-full rounded-full ${BAR_COLOR[r.category] ?? "bg-ink"}`}
                      style={{ width: `${r.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 hidden border-t border-line pt-4 min-[900px]:mt-auto min-[900px]:block">
          <div className="flex items-center gap-3 px-3">
            <span className="grid size-9 place-items-center rounded-full bg-amber text-[13px] font-bold text-ink">
              {initials}
            </span>
            <span className="leading-tight">
              <span className="block text-[13px] font-semibold">{profile?.name || "You"}</span>
              <span className="block text-[11px] capitalize text-inksoft">
                {profile?.role === "professional" ? "Working professional" : "Student"}
              </span>
            </span>
          </div>
          <button
            onClick={async () => {
              await signOut();
              navigate({ to: "/auth", replace: true });
            }}
            className="mt-3 px-3 text-[13px] text-inksoft underline"
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="px-5 pb-28 pt-5 sm:px-7 sm:pt-7 min-[900px]:p-10 min-[900px]:pb-14">
        <RunningTaskCard />
        {children}
      </main>

      <nav
        aria-label="Sections"
        className="fixed inset-x-0 bottom-0 z-20 border-t-[3px] border-ink bg-cream min-[900px]:hidden"
      >
        <div className="flex items-stretch justify-between px-2">
          {MOBILE_NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-inksoft"
              activeProps={{ className: "text-ink font-bold" }}
            >
              <span className="text-[13px]">{item.label}</span>
              <span aria-hidden className="h-1 w-1 rounded-full bg-current opacity-40" />
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div>
        <p className="text-[13px] font-semibold text-olive">{eyebrow}</p>
        <h1 className="mt-1 text-[30px] font-extrabold leading-[0.98] tracking-tight sm:text-[40px]">
          {title}
        </h1>
      </div>
      {action}
    </header>
  );
}

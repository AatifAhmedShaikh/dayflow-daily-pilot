import { RunningTaskCard, StartNowButton } from "./StartNow";
import { CategoryLabel } from "./Categories";
import { QuickAddButton } from "./TaskDialog";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  AlarmClock,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChartColumn,
  Ellipsis,
  GraduationCap,
  Hourglass,
  ListChecks,
  NotebookPen,
  Plug,
  Scale,
  Settings,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ModeSwitcher } from "./ModePanel";
import { AlarmWatcher } from "./Clock";
import { signOut } from "@/hooks/useAuth";
import { computeBalance } from "@/lib/balance";
import { useFocusState } from "@/lib/focus-timer";
import { resolveTheme } from "@/lib/modes";
import { REMEMBERED_NAME, callName } from "@/lib/personal";
import { useGoals, useHabits, useProfile, useSuggestions, useTasks, useUi } from "@/lib/api";
import { isoDate, weekStart, addDays, nowMinutes } from "@/lib/time";
import { haptic } from "@/lib/haptics";

const NAV = [
  { to: "/today", label: "Today", short: "Today", icon: CalendarClock },
  { to: "/week", label: "Week", short: "Week", icon: CalendarRange },
  { to: "/month", label: "Month & exams", short: "Month", icon: CalendarDays },
  { to: "/focus", label: "Focus & alarms", short: "Clock", icon: AlarmClock },
  { to: "/deadlines", label: "Deadlines", short: "Deadlines", icon: Hourglass },
  { to: "/year", label: "Year calendar", short: "Year", icon: CalendarCheck },
  { to: "/checklists", label: "Checklists", short: "Checklists", icon: ListChecks },
  { to: "/academics", label: "Academics", short: "Academics", icon: GraduationCap },
  { to: "/insights", label: "Insights", short: "Insights", icon: ChartColumn },
  { to: "/balance", label: "Balance", short: "Balance", icon: Scale },
  { to: "/reflection", label: "Reflection", short: "Reflection", icon: NotebookPen },
  { to: "/connect", label: "How to connect", short: "Connect", icon: Plug },
  { to: "/settings", label: "Settings", short: "Settings", icon: Settings },
] as const;

// phones get the four daily screens as tabs; the rest sit under "More"
const TABS = NAV.slice(0, 4);
const MORE = NAV.slice(4);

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
  const { pathname } = useLocation();
  const inMore = MORE.some((m) => pathname.startsWith(m.to));
  const today = isoDate();
  const week = weekStart(today);
  const { data: goals = [] } = useGoals(week);
  const { data: weekTasks = [] } = useTasks(week, addDays(week, 6));
  const { data: habits = [] } = useHabits(week, addDays(week, 6));
  const { data: suggestions = [] } = useSuggestions(today);
  const rows = computeBalance(goals, weekTasks, habits);
  const pending = suggestions.filter((s) => s.status === "pending").length;

  // theme rules: a running focus session, then the mode, then the time of day
  const { ui } = useUi();
  const focus = useFocusState();
  const [minute, setMinute] = useState<number | null>(null);
  useEffect(() => {
    setMinute(nowMinutes());
    const id = setInterval(() => setMinute(nowMinutes()), 60_000);
    return () => clearInterval(id);
  }, []);
  const theme =
    minute === null
      ? null
      : resolveTheme(ui, { minute, focusRunning: !!focus && focus.endsAt !== null });
  useEffect(() => {
    if (theme) document.documentElement.dataset["theme"] = theme;
  }, [theme]);

  const name = callName(profile);
  useEffect(() => {
    try {
      if (name) localStorage.setItem(REMEMBERED_NAME, name);
    } catch {
      /* private mode */
    }
  }, [name]);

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
      <aside className="sticky top-0 z-30 border-b-[3px] border-ink bg-cream px-4 py-2.5 min-[900px]:flex min-[900px]:h-screen min-[900px]:flex-col min-[900px]:overflow-y-auto min-[900px]:border-b-0 min-[900px]:border-r-[3px] min-[900px]:p-6">
        <div className="flex items-center justify-between gap-2 min-[900px]:block">
          <Link to="/today" className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt=""
              width={36}
              height={36}
              className="size-8 shrink-0 min-[900px]:size-10"
            />
            <span className="leading-tight">
              <span className="block text-[19px] font-extrabold tracking-tight min-[900px]:text-[22px]">
                DayFlow
              </span>
              <span className="hidden text-[11px] text-inksoft min-[900px]:block">
                your day, planned
              </span>
            </span>
          </Link>
          <div className="flex gap-2 min-[900px]:mt-5">
            <StartNowButton compact />
            <QuickAddButton compact />
          </div>
        </div>

        <div className="mt-5 hidden min-[900px]:block">
          <ModeSwitcher compact />
        </div>

        <nav
          aria-label="Main"
          className="mt-4 hidden space-y-0.5 text-[14px] font-medium min-[900px]:block"
        >
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-inksoft transition-colors hover:bg-ink/5"
              activeProps={{ className: "bg-ink text-cream font-bold hover:bg-ink" }}
            >
              <item.icon size={17} aria-hidden />
              <span className="flex-1">{item.label}</span>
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
              if (await signOut()) navigate({ to: "/auth", replace: true });
            }}
            className="mt-3 px-3 text-[13px] text-inksoft underline"
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="px-5 pb-28 pt-5 sm:px-7 sm:pt-7 min-[900px]:p-10 min-[900px]:pb-14">
        <RunningTaskCard />
        <AlarmWatcher />
        {children}
      </main>

      <nav
        aria-label="Sections"
        className="fixed inset-x-0 bottom-0 z-20 border-t-[3px] border-ink bg-cream pb-[env(safe-area-inset-bottom)] min-[900px]:hidden"
      >
        <div className="flex items-stretch">
          {TABS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => haptic(8)}
              className="relative flex flex-1 flex-col items-center gap-1 pb-2 pt-1.5 text-[11px] font-medium text-inksoft"
              activeProps={{ className: "font-bold !text-ink" }}
            >
              {({ isActive }) => (
                <>
                  <TabIcon active={isActive}>
                    <item.icon size={20} aria-hidden />
                  </TabIcon>
                  {item.short}
                  {item.to === "/today" && pending > 0 && (
                    <span
                      className="absolute right-[calc(50%-26px)] top-1 h-2.5 w-2.5 rounded-full border-2 border-cream bg-amber"
                      aria-label={`${pending} suggestions`}
                    />
                  )}
                </>
              )}
            </Link>
          ))}
          <details className="relative flex flex-1">
            <summary
              aria-current={inMore ? "page" : undefined}
              className={`flex flex-1 cursor-pointer list-none flex-col items-center gap-1 pb-2 pt-1.5 text-[11px] [&::-webkit-details-marker]:hidden ${
                inMore ? "font-bold text-ink" : "font-medium text-inksoft"
              }`}
            >
              <TabIcon active={inMore}>
                <Ellipsis size={20} aria-hidden />
              </TabIcon>
              More
            </summary>
            <div className="absolute bottom-full right-2 mb-2 max-h-[70vh] w-56 overflow-y-auto rounded-2xl border-2 border-ink bg-cream p-2">
              {MORE.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] text-ink hover:bg-ink/5"
                  activeProps={{ className: "bg-ink/10 font-bold" }}
                >
                  <item.icon size={18} aria-hidden />
                  {item.label}
                </Link>
              ))}
              <button
                onClick={async () => {
                  if (await signOut()) navigate({ to: "/auth", replace: true });
                }}
                className="mt-1 w-full rounded-xl border-t border-line px-3 py-2.5 text-left text-[14px] text-inksoft"
              >
                Sign out
              </button>
            </div>
          </details>
        </div>
      </nav>
    </div>
  );
}

/** The selected tab gets a filled pill behind its icon, so it reads at a glance in every theme. */
function TabIcon({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      className={`grid h-8 w-14 place-items-center rounded-full transition-colors ${
        active ? "bg-ink text-cream" : ""
      }`}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div>
        <p className="text-[13px] font-semibold text-olive">{eyebrow}</p>
        <h1 className="mt-1 text-[30px] font-extrabold leading-[0.98] tracking-tight sm:text-[40px]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-2 max-w-xl text-[15px] leading-snug text-inksoft">{subtitle}</p>
        )}
      </div>
      {action}
    </header>
  );
}

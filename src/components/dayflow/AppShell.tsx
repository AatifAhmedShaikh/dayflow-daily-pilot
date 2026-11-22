import { useStopwatchSync } from "@/lib/stopwatch-sync";
import { RunningTaskCard, StartNowButton } from "./StartNow";
import { QuickAddButton } from "./TaskDialog";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  AlarmClock,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChevronRight,
  Download,
  Ellipsis,
  GraduationCap,
  LogOut,
  Settings,
  type LucideIcon,
  Sprout,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AlarmWatcher } from "./Clock";
import { FocusBar } from "./FocusBar";
import { OfflineBar } from "./OfflineBar";
import { Sheet } from "./Sheet";
import { AskDayFlow, AskSideButton } from "./Ask";
import { AchievementWatcher } from "./Achievements";
import { SearchButton } from "./Search";
import { signOut } from "@/hooks/useAuth";
import { useFocusState } from "@/lib/focus-timer";
import { resolveTheme } from "@/lib/modes";
import { isMoving } from "@/lib/device-move";
import { REMEMBERED_NAME, callName } from "@/lib/personal";
import { useProfile, useSuggestions, useUi, useUpdateUi } from "@/lib/api";
import { deviceZone, isoDate, nowMinutes } from "@/lib/time";
import { topUpSeries } from "@/lib/repeat";
import { useInstall } from "@/lib/install";
import { useQueryClient } from "@tanstack/react-query";
import { haptic } from "@/lib/haptics";

type Page = { to: string; label: string };
type Section = { key: string; label: string; icon: LucideIcon; blurb: string; pages: Page[] };

/** Every screen, grouped: a section with more than one page gets tabs at the top. */
const SECTIONS: Section[] = [
  {
    key: "today",
    label: "Today",
    icon: CalendarClock,
    blurb: "Your plan for the day",
    pages: [{ to: "/today", label: "Today" }],
  },
  {
    key: "plan",
    label: "Plan",
    icon: CalendarDays,
    blurb: "Week, month, year, deadlines and special dates",
    pages: [
      { to: "/week", label: "Week" },
      { to: "/month", label: "Month" },
      { to: "/year", label: "Year" },
      { to: "/deadlines", label: "Deadlines" },
      { to: "/dates", label: "Dates" },
    ],
  },
  {
    key: "track",
    label: "Track",
    icon: Sprout,
    blurb: "Money, meals, fitness, journal and routines",
    pages: [
      { to: "/money", label: "Money" },
      { to: "/meals", label: "Meals" },
      { to: "/fitness", label: "Fitness" },
      { to: "/journal", label: "Journal" },
      { to: "/checklists", label: "Routines" },
    ],
  },
  {
    key: "progress",
    label: "Progress",
    icon: ChartColumn,
    blurb: "Insights, goals, reviews and achievements",
    pages: [
      { to: "/insights", label: "Insights" },
      { to: "/balance", label: "Goals" },
      { to: "/reflection", label: "Reflection" },
      { to: "/achievements", label: "Achievements" },
      { to: "/timeline", label: "Timeline" },
    ],
  },
  {
    key: "focus",
    // the page holds the focus timer, a stopwatch and alarms, so "Clock" says it all
    label: "Clock",
    icon: AlarmClock,
    blurb: "Focus timer, stopwatch and alarms",
    pages: [{ to: "/focus", label: "Clock" }],
  },
  {
    key: "academics",
    label: "Academics",
    icon: GraduationCap,
    blurb: "Attendance and grades",
    pages: [{ to: "/academics", label: "Academics" }],
  },
  {
    key: "settings",
    label: "Settings",
    icon: Settings,
    blurb: "Your fixed week, calendars and reminders",
    pages: [
      { to: "/settings", label: "Settings" },
      { to: "/connect", label: "How to connect" },
      { to: "/trash", label: "Recently deleted" },
    ],
  },
];

// phones get the four everyday sections as tabs: the day, the plan, what you track and how
// it's going. Clock sits under "More", as Start at the top already opens a timer.
const TAB_KEYS = ["today", "plan", "track", "progress"];

// one stroke for every navigation icon, so none looks bolder than its neighbours
const ICON_STROKE = 1.75;

const sectionOf = (pathname: string) =>
  SECTIONS.find((s) => s.pages.some((p) => pathname.startsWith(p.to)));

export function AppShell({ children }: { children: ReactNode }) {
  const { data: profile, isLoading } = useProfile();
  const { pathname: path } = useLocation();
  // a stopwatch started on the phone shows running on the laptop, and the other way round
  useStopwatchSync(path.startsWith("/focus"));
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = sectionOf(pathname);
  const [moreOpen, setMoreOpen] = useState(false);
  const { canInstall, install } = useInstall();
  const { data: suggestions = [] } = useSuggestions(isoDate());
  const pending = suggestions.filter((s) => s.status === "pending").length;
  // the grades and attendance page is only for students
  const sections = SECTIONS.filter(
    (s) => s.key !== "academics" || profile?.role !== "professional" || active?.key === s.key,
  );
  const tabs = sections.filter((s) => TAB_KEYS.includes(s.key));
  const more = sections.filter((s) => !TAB_KEYS.includes(s.key));
  const inMore = !!active && more.includes(active);

  // theme rules: a running focus session, then the mode, then the time of day
  const { ui, isSuccess: prefsReady } = useUi();
  const updateUi = useUpdateUi();
  // the time zone the fixed week belongs to is noted once, from this device, so travel
  // later can be told apart from home
  useEffect(() => {
    if (prefsReady && !ui.homeZone) updateUi.save({ homeZone: deviceZone() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsReady, ui.homeZone]);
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

  // keeps repeating tasks topped up two weeks ahead, once a day
  const qc = useQueryClient();
  useEffect(() => {
    if (!profile?.onboarded) return;
    topUpSeries(isoDate()).then(
      (made) => {
        if (made) void qc.invalidateQueries({ queryKey: ["tasks"] });
      },
      () => {},
    );
  }, [profile?.onboarded, qc]);

  useEffect(() => {
    // a plan moving in from this device brings its setup with it
    if (!isLoading && profile && !profile.onboarded && !isMoving()) {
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
  const leave = async () => {
    if (await signOut()) navigate({ to: "/auth", replace: true });
  };

  return (
    <div className="app-bg min-h-screen bg-paper text-ink min-[900px]:grid min-[900px]:grid-cols-[260px_minmax(0,1fr)]">
      {/* phones: a frosted bar. Wider screens: a panel that floats on the page */}
      <aside className="sticky top-0 z-30 border-b border-line/70 bg-cream/85 px-4 py-2.5 backdrop-blur-md min-[900px]:top-3 min-[900px]:my-3 min-[900px]:ml-3 min-[900px]:flex min-[900px]:h-[calc(100dvh-1.5rem)] min-[900px]:flex-col min-[900px]:overflow-hidden min-[900px]:rounded-[28px] min-[900px]:border min-[900px]:border-line/70 min-[900px]:bg-cream min-[900px]:px-4 min-[900px]:py-6 min-[900px]:shadow-card min-[900px]:backdrop-blur-none">
        <div className="flex items-center justify-between gap-2 min-[900px]:block">
          <Link to="/today" className="flex items-center gap-2.5 min-[900px]:px-2">
            <img src="/logo.png" alt="" width={36} height={36} className="size-8 shrink-0" />
            <span className="text-title font-bold tracking-tight max-[439px]:sr-only">DayFlow</span>
          </Link>
          <div className="flex gap-2 min-[900px]:mt-6 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:px-1">
            <SearchButton />
            <QuickAddButton compact />
            <StartNowButton compact />
            <AskSideButton />
          </div>
        </div>

        <nav
          aria-label="Main"
          className="-mx-1 mt-5 hidden min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1 pb-2 min-[900px]:block"
        >
          {sections.map((s) => (
            <NavGroup
              key={s.key}
              section={s}
              on={s === active}
              pathname={pathname}
              badge={s.key === "today" ? pending : 0}
            />
          ))}
        </nav>

        {/* stays put at the bottom however long the list above gets */}
        <div className="hidden shrink-0 border-t border-line pt-4 min-[900px]:block">
          <div className="flex items-center gap-3 px-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber text-meta font-bold text-onamber">
              {initials}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-meta font-semibold">
                {profile?.name || "You"}
              </span>
              <button onClick={leave} className="text-caption text-inksoft hover:underline">
                Sign out
              </button>
            </span>
          </div>
        </div>
      </aside>

      <main className="relative px-4 pb-32 pt-5 sm:px-7 sm:pt-7 min-[900px]:px-10 min-[900px]:pb-14 min-[900px]:pt-9">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[380px] bg-glow opacity-80 [mask-image:linear-gradient(to_bottom,black,transparent)]"
        />
        <div className="relative mx-auto w-full max-w-[1080px]">
          {active && active.pages.length > 1 && <SectionTabs section={active} />}
          <OfflineBar />
          <RunningTaskCard />
          <FocusBar />
          <AlarmWatcher />
          <AskDayFlow />
          <AchievementWatcher />
          <div className="animate-fade">{children}</div>
        </div>
      </main>

      <nav
        aria-label="Sections"
        className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+10px)] z-20 rounded-[26px] border border-line/70 bg-cream/90 px-1.5 py-0.5 shadow-soft backdrop-blur-md min-[900px]:hidden"
      >
        <div className="flex items-stretch">
          {tabs.map((s) => {
            const on = s === active;
            return (
              <Link
                key={s.key}
                to={s.pages[0]!.to}
                aria-current={on ? "page" : undefined}
                onClick={() => haptic(8)}
                className={`relative flex flex-1 flex-col items-center gap-0.5 pb-1.5 pt-1.5 text-label ${
                  on ? "font-bold text-ink" : "font-medium text-inksoft"
                }`}
              >
                <TabIcon active={on}>
                  <s.icon size={20} strokeWidth={ICON_STROKE} aria-hidden />
                </TabIcon>
                {s.label}
                {s.key === "today" && pending > 0 && (
                  <span
                    className="absolute right-[calc(50%-26px)] top-1 h-2.5 w-2.5 rounded-full border-2 border-cream bg-amber"
                    aria-label={`${pending} suggestions`}
                  />
                )}
              </Link>
            );
          })}
          <>
            <button
              aria-current={inMore ? "page" : undefined}
              aria-haspopup="dialog"
              onClick={() => {
                haptic(8);
                setMoreOpen(true);
              }}
              className={`flex flex-1 flex-col items-center gap-0.5 pb-1.5 pt-1.5 text-label ${
                inMore ? "font-bold text-ink" : "font-medium text-inksoft"
              }`}
            >
              <TabIcon active={inMore}>
                <Ellipsis size={20} strokeWidth={ICON_STROKE} aria-hidden />
              </TabIcon>
              More
            </button>
            <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
              <ul className="-mx-2 space-y-1">
                {more.map((s) => (
                  <li key={s.key}>
                    <Link
                      to={s.pages[0]!.to}
                      onClick={() => setMoreOpen(false)}
                      className={`flex items-center gap-3 rounded-2xl px-3 py-3 ${
                        s === active ? "bg-ink/8" : "hover:bg-ink/5"
                      }`}
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-paper">
                        <s.icon size={19} strokeWidth={ICON_STROKE} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold">{s.label}</span>
                        <span className="block text-meta text-inksoft">{s.blurb}</span>
                      </span>
                      <ChevronRight size={18} className="text-inksoft" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
              {canInstall && (
                <button
                  onClick={async () => {
                    setMoreOpen(false);
                    await install();
                  }}
                  className="mt-1 flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-ink/5"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-paper">
                    <Download size={19} strokeWidth={ICON_STROKE} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold">Install the app</span>
                    <span className="block text-meta text-inksoft">
                      Opens like any other app, with reminders
                    </span>
                  </span>
                </button>
              )}
              <div className="mt-3 flex items-center gap-3 border-t border-line px-3 pt-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber text-meta font-bold text-onamber">
                  {initials}
                </span>
                <span className="min-w-0 flex-1 truncate text-body-sm font-semibold">
                  {profile?.name || "You"}
                </span>
                <button
                  onClick={leave}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-meta font-semibold text-inksoft"
                >
                  <LogOut size={15} aria-hidden />
                  Sign out
                </button>
              </div>
            </Sheet>
          </>
        </div>
      </nav>
    </div>
  );
}

// groups opened or closed by hand stay that way from page to page
const folded = new Map<string, boolean>();

/**
 * One sidebar row. A section with several pages can fold open to show them; the one
 * you're in starts open.
 */
function NavGroup({
  section: s,
  on,
  pathname,
  badge,
}: {
  section: Section;
  on: boolean;
  pathname: string;
  badge: number;
}) {
  const [open, setOpen] = useState(folded.get(s.key) ?? on);
  const toggle = () => {
    folded.set(s.key, !open);
    setOpen(!open);
  };
  const many = s.pages.length > 1;
  return (
    <div>
      <div className="group relative flex items-center">
        <Link
          to={s.pages[0]!.to}
          // a group marks the section you're in; the page itself is marked in the list below
          aria-current={on ? (many ? "true" : "page") : undefined}
          className={`flex h-10 flex-1 items-center gap-3 rounded-xl pl-3 text-body-sm transition-colors ${
            many ? "pr-10" : "pr-3"
          } ${on ? "bg-ink/[0.06] font-semibold text-ink" : "text-inksoft hover:bg-ink/[0.04] hover:text-ink"}`}
        >
          {on && (
            <span
              aria-hidden
              className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-olive"
            />
          )}
          <s.icon
            size={18}
            strokeWidth={ICON_STROKE}
            className={on ? "text-olive" : ""}
            aria-hidden
          />
          <span className="flex-1">{s.label}</span>
          {badge > 0 && (
            <span
              className="rounded-full bg-amber px-2 py-0.5 text-label font-semibold text-onamber"
              aria-label={`${badge} suggestions`}
            >
              {badge}
            </span>
          )}
        </Link>
        {many && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? "Hide" : "Show"} ${s.label} pages`}
            onClick={toggle}
            className="absolute right-1 grid size-8 place-items-center rounded-lg text-inksoft hover:bg-ink/[0.06] hover:text-ink"
          >
            <ChevronRight
              size={15}
              strokeWidth={ICON_STROKE}
              className={`transition-transform ${open ? "rotate-90" : ""}`}
              aria-hidden
            />
          </button>
        )}
      </div>
      {many && open && (
        <ul className="mb-1.5 ml-[21px] mt-0.5 space-y-0.5 border-l border-line pl-3">
          {s.pages.map((p) => {
            const here = pathname.startsWith(p.to);
            return (
              <li key={p.to}>
                <Link
                  to={p.to}
                  className={`flex h-8 items-center rounded-lg px-2.5 text-meta transition-colors ${
                    here
                      ? "font-semibold text-ink"
                      : "text-inksoft hover:bg-ink/[0.04] hover:text-ink"
                  }`}
                >
                  {p.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Week, Month and Year (and the other grouped pages) switch with one tap from the top. */
function SectionTabs({ section }: { section: Section }) {
  return (
    <nav
      aria-label={section.label}
      className="mb-6 flex w-full gap-1 overflow-x-auto rounded-full min-[900px]:hidden border border-line/70 bg-cream p-1 shadow-card [scrollbar-width:none] sm:w-fit"
    >
      {section.pages.map((p) => (
        <Link
          key={p.to}
          to={p.to}
          className="flex h-9 flex-1 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2 text-meta font-semibold text-inksoft transition-colors hover:text-ink sm:flex-none sm:px-4"
          activeProps={{ className: "bg-ink !text-cream shadow-sm" }}
        >
          {p.label}
        </Link>
      ))}
    </nav>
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
      <div className="min-w-0">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-olive/10 py-1 pl-2 pr-2.5 text-caption font-semibold text-olive">
          <span className="size-1.5 rounded-full bg-olive" aria-hidden />
          {eyebrow}
        </p>
        <h1 className="mt-2.5 text-display font-extrabold tracking-[-0.03em] sm:text-display-lg">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-2.5 max-w-2xl text-body leading-relaxed text-inksoft">{subtitle}</p>
        )}
      </div>
      {action}
    </header>
  );
}

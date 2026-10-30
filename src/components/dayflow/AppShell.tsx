import { RunningTaskCard, StartNowButton } from "./StartNow";
import { QuickAddButton } from "./TaskDialog";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlarmClock,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChevronRight,
  Download,
  Ellipsis,
  GraduationCap,
  Hourglass,
  ListChecks,
  LogOut,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AlarmWatcher } from "./Clock";
import { FocusBar } from "./FocusBar";
import { SearchButton } from "./Search";
import { signOut } from "@/hooks/useAuth";
import { useFocusState } from "@/lib/focus-timer";
import { resolveTheme } from "@/lib/modes";
import { REMEMBERED_NAME, callName } from "@/lib/personal";
import { useProfile, useSuggestions, useUi } from "@/lib/api";
import { isoDate, nowMinutes } from "@/lib/time";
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
    key: "calendar",
    label: "Calendar",
    icon: CalendarDays,
    blurb: "Week, month and the whole year",
    pages: [
      { to: "/week", label: "Week" },
      { to: "/month", label: "Month" },
      { to: "/year", label: "Year" },
    ],
  },
  {
    key: "deadlines",
    label: "Deadlines",
    icon: Hourglass,
    blurb: "Exams, bills and due dates",
    pages: [{ to: "/deadlines", label: "Deadlines" }],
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
    key: "progress",
    label: "Progress",
    icon: ChartColumn,
    blurb: "Insights, goals and reflection",
    pages: [
      { to: "/insights", label: "Insights" },
      { to: "/balance", label: "Goals" },
      { to: "/reflection", label: "Reflection" },
    ],
  },
  {
    key: "checklists",
    label: "Checklists",
    icon: ListChecks,
    blurb: "Routines you repeat",
    pages: [{ to: "/checklists", label: "Checklists" }],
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
    blurb: "Timetable, calendars and reminders",
    pages: [
      { to: "/settings", label: "Settings" },
      { to: "/connect", label: "How to connect" },
    ],
  },
];

// phones get the four everyday sections as tabs; the rest sit under "More"
const TAB_KEYS = ["today", "calendar", "deadlines", "focus"];

const sectionOf = (pathname: string) =>
  SECTIONS.find((s) => s.pages.some((p) => pathname.startsWith(p.to)));

export function AppShell({ children }: { children: ReactNode }) {
  const { data: profile, isLoading } = useProfile();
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
  const leave = async () => {
    if (await signOut()) navigate({ to: "/auth", replace: true });
  };

  return (
    <div className="min-h-screen bg-paper text-ink min-[900px]:grid min-[900px]:grid-cols-[232px_1fr]">
      <aside className="sticky top-0 z-30 border-b border-line bg-cream px-4 py-2.5 min-[900px]:flex min-[900px]:h-screen min-[900px]:flex-col min-[900px]:overflow-y-auto min-[900px]:border-b-0 min-[900px]:border-r min-[900px]:bg-cream min-[900px]:px-4 min-[900px]:py-6">
        <div className="flex items-center justify-between gap-2 min-[900px]:block">
          <Link to="/today" className="flex items-center gap-2.5 min-[900px]:px-2">
            <img src="/logo.png" alt="" width={36} height={36} className="size-8 shrink-0" />
            <span className="text-[19px] font-extrabold tracking-tight max-[379px]:sr-only">
              DayFlow
            </span>
          </Link>
          <div className="flex gap-2 min-[900px]:mt-6 min-[900px]:flex-wrap min-[900px]:px-1">
            <SearchButton />
            <StartNowButton compact />
            <QuickAddButton compact />
          </div>
        </div>

        <nav aria-label="Main" className="mt-6 hidden space-y-1 min-[900px]:block">
          {sections.map((s) => {
            const on = s === active;
            return (
              <Link
                key={s.key}
                to={s.pages[0]!.to}
                aria-current={on ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-colors ${
                  on
                    ? "bg-ink font-semibold text-cream"
                    : "text-inksoft hover:bg-ink/5 hover:text-ink"
                }`}
              >
                <s.icon size={18} aria-hidden />
                <span className="flex-1">{s.label}</span>
                {s.key === "today" && pending > 0 && (
                  <span
                    className="rounded-full bg-amber px-2 py-0.5 text-[11px] font-semibold text-ink"
                    aria-label={`${pending} suggestions`}
                  >
                    {pending}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto hidden border-t border-line pt-4 min-[900px]:block">
          <div className="flex items-center gap-3 px-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber text-[13px] font-bold text-ink">
              {initials}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13px] font-semibold">
                {profile?.name || "You"}
              </span>
              <button onClick={leave} className="text-[12px] text-inksoft hover:underline">
                Sign out
              </button>
            </span>
          </div>
        </div>
      </aside>

      <main className="px-4 pb-28 pt-5 sm:px-7 sm:pt-7 min-[900px]:px-10 min-[900px]:pb-14 min-[900px]:pt-9">
        <div className="mx-auto w-full max-w-[1080px]">
          {active && active.pages.length > 1 && <SectionTabs section={active} />}
          <RunningTaskCard />
          <FocusBar />
          <AlarmWatcher />
          {children}
        </div>
      </main>

      <nav
        aria-label="Sections"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-cream/95 pb-[env(safe-area-inset-bottom)] backdrop-blur min-[900px]:hidden"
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
                className={`relative flex flex-1 flex-col items-center gap-0.5 pb-2 pt-1.5 text-[11px] ${
                  on ? "font-bold text-ink" : "font-medium text-inksoft"
                }`}
              >
                <TabIcon active={on}>
                  <s.icon size={20} aria-hidden />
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
          <Dialog.Root open={moreOpen} onOpenChange={setMoreOpen}>
            <Dialog.Trigger
              aria-current={inMore ? "page" : undefined}
              onClick={() => haptic(8)}
              className={`flex flex-1 flex-col items-center gap-0.5 pb-2 pt-1.5 text-[11px] ${
                inMore ? "font-bold text-ink" : "font-medium text-inksoft"
              }`}
            >
              <TabIcon active={inMore}>
                <Ellipsis size={20} aria-hidden />
              </TabIcon>
              More
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
              <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-cream px-4 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3 shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom">
                <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" aria-hidden />
                <div className="flex items-center justify-between px-1">
                  <Dialog.Title className="text-[18px] font-extrabold">More</Dialog.Title>
                  <Dialog.Close
                    aria-label="Close"
                    className="grid size-9 place-items-center rounded-full text-inksoft hover:bg-ink/5"
                  >
                    <X size={18} aria-hidden />
                  </Dialog.Close>
                </div>
                <Dialog.Description className="sr-only">
                  Everything else in DayFlow
                </Dialog.Description>
                <ul className="mt-2 space-y-1">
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
                          <s.icon size={19} aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-semibold">{s.label}</span>
                          <span className="block text-[13px] text-inksoft">{s.blurb}</span>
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
                      <Download size={19} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">Install the app</span>
                      <span className="block text-[13px] text-inksoft">
                        Opens like any other app, with reminders
                      </span>
                    </span>
                  </button>
                )}
                <div className="mt-3 flex items-center gap-3 border-t border-line px-3 pt-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber text-[13px] font-bold text-ink">
                    {initials}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                    {profile?.name || "You"}
                  </span>
                  <button
                    onClick={leave}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-[13px] font-semibold text-inksoft"
                  >
                    <LogOut size={15} aria-hidden />
                    Sign out
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </nav>
    </div>
  );
}

/** Week, Month and Year (and the other grouped pages) switch with one tap from the top. */
function SectionTabs({ section }: { section: Section }) {
  return (
    <nav
      aria-label={section.label}
      className="mb-6 flex w-full gap-1 rounded-full bg-ink/6 p-1 sm:w-fit"
    >
      {section.pages.map((p) => (
        <Link
          key={p.to}
          to={p.to}
          className="flex h-9 flex-1 items-center justify-center rounded-full px-4 text-[13px] font-semibold text-inksoft transition-colors hover:text-ink sm:flex-none"
          activeProps={{ className: "bg-cream !text-ink shadow-sm" }}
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
        <p className="text-[13px] font-semibold text-olive">{eyebrow}</p>
        <h1 className="mt-1 text-[28px] font-extrabold leading-[1.05] tracking-tight sm:text-[34px]">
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

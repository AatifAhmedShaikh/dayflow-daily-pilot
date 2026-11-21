import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight,
  Briefcase,
  CalendarDays,
  Camera,
  Check,
  Coffee,
  GraduationCap,
  HeartPulse,
  House,
  Minus,
  MoonStar,
  Scale,
  Sparkles,
  Timer,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { DFButton } from "@/components/dayflow/Button";
import { DayPreview } from "@/components/dayflow/DayPreview";
import { REMEMBERED_NAME } from "@/lib/personal";
import { continueAsGuest, guestError, hasSavedGuest } from "@/lib/guest";
import { useAuth } from "@/hooks/useAuth";
import { LEGAL_READY, SITE_URL } from "@/lib/site";

const TITLE = "DayFlow: your day, planned around what's fixed";
const DESCRIPTION =
  "Give DayFlow your fixed hours once. It plans work, study, fitness, rest and personal time around them, and keeps your tasks, deadlines and routines in one calm place.";

/** Sign-in tokens this browser holds mean a returning person, who gets the opening screen. */
const SIGNED_IN = "/^sb-.*-auth-token$/";
const RETURNING_SCRIPT = `try{if(Object.keys(localStorage).some(function(k){return ${SIGNED_IN}.test(k)})||document.cookie.indexOf("dayflow_guest=")>-1)document.documentElement.classList.add("returning")}catch(e){}`;

export const Route = createFileRoute("/")({
  // rendered on the server, so search engines and link previews get the page itself
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: SITE_URL },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
    links: [{ rel: "canonical", href: SITE_URL }],
    scripts: [
      // someone already signed in here is on their way to Today: don't flash this page at them
      { children: RETURNING_SCRIPT },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "DayFlow",
          url: SITE_URL,
          description: DESCRIPTION,
          applicationCategory: "ProductivityApplication",
          operatingSystem: "Any",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }),
      },
    ],
  }),
  component: Entry,
});

function Entry() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  // set by the script in the head before anything is drawn
  const [returning, setReturning] = useState(false);

  useEffect(() => {
    setReturning(document.documentElement.classList.contains("returning"));
    try {
      setName(localStorage.getItem(REMEMBERED_NAME) ?? "");
    } catch {
      /* private mode */
    }
  }, []);

  // not signed in after all (an expired sign-in, say): show the page
  useEffect(() => {
    if (loading || session) return;
    document.documentElement.classList.remove("returning");
    setReturning(false);
  }, [loading, session]);

  useEffect(() => {
    if (!loading && session) navigate({ to: "/today", replace: true });
  }, [loading, session, navigate]);

  if (session || (returning && loading)) {
    return (
      <div data-opening className="flex min-h-screen items-center justify-center bg-paper">
        <div className="text-center">
          <img
            src="/logo.png"
            alt="DayFlow"
            width={64}
            height={64}
            className="mx-auto size-16 animate-float"
          />
          <p className="mt-4 text-[14px] text-inksoft">
            {name ? `Opening your day, ${name}…` : "Opening DayFlow…"}
          </p>
        </div>
      </div>
    );
  }
  return <Landing known={name} />;
}

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

const STEPS: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Camera,
    title: "Snap your timetable",
    body: "A photo, screenshot or PDF of your class, work or shift week. DayFlow reads it, you check it, or you type it in.",
  },
  {
    icon: CalendarDays,
    title: "See every free hour",
    body: "The gaps between your fixed times show up on one timeline, with your calendars beside them.",
  },
  {
    icon: Sparkles,
    title: "Say yes to a plan",
    body: "Suggestions land in those gaps, each with a reason. Accept, snooze or dismiss in a tap.",
  },
];

/* ---------------- the example day in the hero ---------------- */

type Slot = { start: string; end: string; title: string; why?: string };
const EXAMPLES: {
  key: string;
  label: string;
  icon: LucideIcon;
  fixed: Slot[];
  planned: Slot[];
}[] = [
  {
    key: "student",
    label: "Student",
    icon: GraduationCap,
    fixed: [
      { start: "09:00", end: "11:00", title: "Data Structures lecture" },
      { start: "13:00", end: "15:00", title: "Physics lab" },
    ],
    planned: [
      { start: "11:15", end: "12:30", title: "Revise linked lists", why: "Exam in 6 days" },
      { start: "16:00", end: "17:00", title: "Gym", why: "Fitness is behind this week" },
      { start: "19:30", end: "20:15", title: "Call home", why: "Family time is low" },
    ],
  },
  {
    key: "job",
    label: "Student with a job",
    icon: Coffee,
    fixed: [
      { start: "10:00", end: "12:00", title: "Lecture" },
      { start: "16:00", end: "21:00", title: "Café shift" },
    ],
    planned: [
      { start: "12:30", end: "13:30", title: "Assignment draft", why: "Due Friday" },
      { start: "14:00", end: "15:15", title: "Revise notes", why: "Fits before your shift" },
      { start: "21:45", end: "22:15", title: "Wind down", why: "Late shift, early class" },
    ],
  },
  {
    key: "work",
    label: "Office",
    icon: Briefcase,
    fixed: [
      { start: "09:30", end: "13:00", title: "Work" },
      { start: "14:00", end: "18:00", title: "Work" },
    ],
    planned: [
      { start: "07:00", end: "07:45", title: "Morning run", why: "3 workouts a week is your goal" },
      { start: "13:05", end: "13:50", title: "Lunch walk", why: "A break between long blocks" },
      { start: "19:00", end: "20:00", title: "Side project", why: "2 of 5 hours done this week" },
    ],
  },
  {
    key: "home",
    label: "Parent",
    icon: House,
    fixed: [
      { start: "08:00", end: "08:30", title: "School run" },
      { start: "15:00", end: "15:30", title: "School pickup" },
    ],
    planned: [
      { start: "09:00", end: "11:00", title: "Focused work", why: "Your quietest hours" },
      {
        start: "11:15",
        end: "12:00",
        title: "Groceries and bills",
        why: "Electricity bill due Thursday",
      },
      { start: "20:30", end: "21:00", title: "Time for you", why: "Rest is the lowest this week" },
    ],
  },
];

function ExampleDay() {
  const [pick, setPick] = useState(EXAMPLES[0]!.key);
  const ex = EXAMPLES.find((e) => e.key === pick)!;
  const rows = [
    ...ex.fixed.map((s) => ({ ...s, fixed: true })),
    ...ex.planned.map((s) => ({ ...s, fixed: false })),
  ].sort((x, y) => x.start.localeCompare(y.start));
  return (
    <div
      className="relative mx-auto w-full max-w-[440px] animate-rise lg:ml-auto"
      style={delay(200)}
    >
      <div className="rounded-[28px] border border-line bg-cream p-4 shadow-soft sm:p-5">
        <p className="text-[12px] font-semibold text-inksoft">An example day. Pick yours:</p>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Example days">
          {EXAMPLES.map((e) => (
            <button
              key={e.key}
              type="button"
              onClick={() => setPick(e.key)}
              aria-pressed={e.key === pick}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                e.key === pick
                  ? "border-ink bg-ink text-cream"
                  : "border-line bg-paper text-inksoft hover:text-ink"
              }`}
            >
              <e.icon size={14} aria-hidden />
              {e.label}
            </button>
          ))}
        </div>
        <ol key={pick} className="mt-4 space-y-1.5" aria-live="polite">
          {rows.map((r, i) => (
            <li
              key={`${r.start}${r.title}`}
              className="flex gap-3 animate-rise"
              style={delay(i * 70)}
            >
              <span className="w-[44px] shrink-0 pt-2 text-[11px] leading-tight text-inksoft tnum">
                <span className="block font-semibold text-ink">{r.start}</span>
                {r.end}
              </span>
              <span
                className={`min-w-0 flex-1 rounded-2xl px-3 py-2 ${
                  r.fixed ? "bg-ink text-cream" : "border border-olive/30 bg-olive/10"
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-[14px] font-bold">{r.title}</span>
                  <span
                    className={`shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] ${
                      r.fixed ? "text-cream/70" : "text-olive"
                    }`}
                  >
                    {r.fixed ? "Fixed" : "Planned"}
                  </span>
                </span>
                {r.why && (
                  <span className="mt-0.5 flex items-center gap-1 text-[12px] text-inksoft">
                    <Sparkles size={12} className="shrink-0 text-olive" aria-hidden />
                    {r.why}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[12px] text-inksoft">
          You set the dark blocks once. DayFlow fills the gaps and says why.
        </p>
      </div>
    </div>
  );
}

/* ---------------- the rest of the page ---------------- */

const TRUST = [
  "Free to use",
  "Try it without an account",
  "Works offline once loaded",
  "No ads",
  "Download or delete your data anytime",
];

const PAINS = [
  {
    title: "Your to-do list doesn't know about your 2 pm lab.",
    body: "So the plan you made in the morning is wrong by lunch.",
  },
  {
    title: "Your calendar shows what's fixed, not what to do with the gaps.",
    body: "Free hours slip by because nothing was planned for them.",
  },
  {
    title: "Exams arrive before revision ever got a slot.",
    body: "Revision needs room on real days, around real classes.",
  },
];

const WHO: { icon: LucideIcon; title: string; points: string[] }[] = [
  {
    icon: GraduationCap,
    title: "Students",
    points: [
      "Snap your timetable instead of typing it",
      "Exam mode spreads revision before each exam",
      "Attendance, marks and GPA in one place",
    ],
  },
  {
    icon: Coffee,
    title: "Students with a job",
    points: [
      "Shifts and classes on one timeline",
      "Rotating weeks (week A, week B) handled",
      "Travel time around classes and shifts kept free",
    ],
  },
  {
    icon: Briefcase,
    title: "Working professionals",
    points: [
      "Meetings from your calendar sit beside your plan",
      "Workouts and focus time land in real gaps",
      "Money and meals tracked in the same app",
    ],
  },
  {
    icon: House,
    title: "Parents and home",
    points: [
      "School runs and fixed chores set once",
      "Morning and evening routines you can tick off",
      "Birthdays and bills remembered for you",
    ],
  },
];

type Mark = "yes" | "no" | "partly";
const COMPARE: { row: string; calendar: Mark; todo: Mark }[] = [
  { row: "Knows your classes, shifts and meetings", calendar: "partly", todo: "no" },
  { row: "Plans tasks into your free time", calendar: "no", todo: "no" },
  { row: "Spreads exam revision over the days left", calendar: "no", todo: "no" },
  { row: "Tells you why it suggests something", calendar: "no", todo: "no" },
  { row: "Money, meals and journal in the same place", calendar: "no", todo: "no" },
];

const FAQ: [string, string][] = [
  ["Is DayFlow free?", "Yes. Everything on this page is free to use today."],
  [
    "Do I need an account?",
    "No. Try it as a guest, or keep everything on this device only. Add an email later to keep your plan safe and open it on your other devices.",
  ],
  [
    "Does it work without internet?",
    "Once it has loaded, yes. Changes you make offline are kept on your phone and sent when you're back online.",
  ],
  [
    "Can it really read my timetable photo?",
    "Upload a photo, screenshot or PDF and DayFlow reads the classes from it. You see what it read and fix anything before saving. Or type your week in yourself.",
  ],
  [
    "What happens to my data?",
    "It's yours. Download it or delete your account from Settings at any time. DayFlow shows no ads.",
  ],
  [
    "Is there an app?",
    "Install DayFlow from your browser. On Android, tap Install when it's offered. On iPhone, tap Share, then Add to Home Screen.",
  ],
];

function MarkCell({ mark }: { mark: Mark }) {
  const Icon = mark === "yes" ? Check : mark === "no" ? X : Minus;
  const word = mark === "yes" ? "Yes" : mark === "no" ? "No" : "Shows them";
  return (
    <td className="px-1 py-3 text-center sm:px-3">
      <span
        className={`inline-flex items-center gap-1 text-[13px] font-semibold ${
          mark === "yes" ? "text-olive" : "text-inksoft"
        }`}
      >
        <Icon size={15} aria-hidden />
        <span className={mark === "partly" ? "" : "sr-only"}>{word}</span>
      </span>
    </td>
  );
}

function Landing({ known }: { known: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [savedGuest, setSavedGuest] = useState(false);
  useEffect(() => setSavedGuest(hasSavedGuest()), []);

  // on phones, a start button stays at hand once the hero has scrolled away
  const heroCta = useRef<HTMLDivElement>(null);
  const endCta = useRef<HTMLDivElement>(null);
  const [heroGone, setHeroGone] = useState(false);
  const [endShown, setEndShown] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const watch = (el: Element | null, set: (v: boolean) => void, gone: boolean) => {
      if (!el) return () => {};
      const o = new IntersectionObserver(([e]) =>
        set(gone ? !e!.isIntersecting : e!.isIntersecting),
      );
      o.observe(el);
      return () => o.disconnect();
    };
    const a = watch(heroCta.current, setHeroGone, true);
    const b = watch(endCta.current, setEndShown, false);
    return () => {
      a();
      b();
    };
  }, []);
  const sticky = heroGone && !endShown;

  async function guest() {
    setBusy(true);
    try {
      await continueAsGuest();
      navigate({ to: "/today", replace: true });
    } catch (err) {
      toast.error(guestError(err));
      setBusy(false);
    }
  }

  const start = known
    ? { label: `Sign in as ${known}`, search: {} }
    : { label: "Plan my week", search: { mode: "signup" as const } };
  const tryLabel = savedGuest ? "Pick up where you left off" : "Try it without an account";

  return (
    <div data-landing className="min-h-screen overflow-x-clip bg-paper text-ink">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <img src="/logo.png" alt="" width={32} height={32} className="size-8" />
            <span className="text-[19px] font-extrabold tracking-tight">DayFlow</span>
          </Link>
          <nav className="hidden items-center gap-7 text-[14px] text-inksoft md:flex">
            <a href="#how" className="hover:text-ink">
              How it works
            </a>
            <a href="#who" className="hover:text-ink">
              Who it's for
            </a>
            <a href="#features" className="hover:text-ink">
              Features
            </a>
            <a href="#faq" className="hover:text-ink">
              Questions
            </a>
          </nav>
          <div className="flex items-center gap-1.5">
            <Link
              to="/auth"
              search={{ mode: "signin" }}
              className="hidden h-9 items-center rounded-full px-3.5 text-[14px] font-semibold text-inksoft hover:text-ink sm:inline-flex"
            >
              Sign in
            </Link>
            <Link
              to="/auth"
              search={start.search}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-cream hover:bg-ink/90"
            >
              {known ? "Sign in" : "Get started"}
            </Link>
          </div>
        </div>
      </header>

      <main className={sticky ? "pb-24 md:pb-0" : ""}>
        {/* hero */}
        <section className="relative bg-glow">
          <div className="pointer-events-none absolute inset-0 bg-dots [mask-image:linear-gradient(to_bottom,black,transparent_85%)] opacity-60" />
          <div className="relative mx-auto grid grid-cols-1 max-w-[1160px] items-center gap-10 px-4 pb-16 pt-10 sm:px-6 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:pb-24">
            <div>
              <p
                className="inline-flex items-center gap-2 rounded-full border border-line bg-cream/80 px-3 py-1 text-[12px] font-semibold text-inksoft animate-rise"
                style={delay(0)}
              >
                <span className="size-1.5 rounded-full bg-olive" />
                For anyone with a fixed week and a life around it
              </p>
              <h1
                className="mt-5 text-[40px] font-extrabold leading-[0.98] tracking-[-0.035em] animate-rise sm:text-[60px] lg:text-[68px]"
                style={delay(80)}
              >
                Your timetable is set.{" "}
                <span className="text-olive">
                  The rest falls{" "}
                  <span className="relative whitespace-nowrap">
                    into place.
                    <Swash />
                  </span>
                </span>
              </h1>
              <p
                className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-inksoft animate-rise sm:text-[19px]"
                style={delay(160)}
              >
                Tell DayFlow your classes, work hours or shifts once. It finds the free time around
                them, fills it with study, workouts, friends and real rest, and tells you why.
              </p>
              <div
                ref={heroCta}
                className="mt-8 flex flex-col gap-3 animate-rise sm:flex-row sm:items-center"
                style={delay(240)}
              >
                <Link
                  to="/auth"
                  search={start.search}
                  className="group inline-flex h-13 items-center justify-center gap-2 rounded-full bg-ink px-7 text-[16px] font-semibold text-cream shadow-soft transition-transform hover:bg-ink/90 active:scale-[0.97]"
                >
                  {start.label}
                  <ArrowRight
                    size={18}
                    className="transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>
                <DFButton
                  variant="outline"
                  size="lg"
                  className="h-13 px-6 text-[15px]"
                  onClick={guest}
                  disabled={busy}
                >
                  {busy ? "Setting up…" : tryLabel}
                </DFButton>
              </div>
              <p className="mt-3 text-[13px] text-inksoft animate-rise" style={delay(300)}>
                Setup takes a few minutes. No card needed.
              </p>
            </div>
            <ExampleDay />
          </div>
        </section>

        {/* what's true, in a line */}
        <section aria-label="At a glance" className="border-y border-line bg-cream">
          <ul className="mx-auto flex max-w-[1160px] flex-wrap justify-center gap-x-6 gap-y-2 px-4 py-4 text-[13px] font-semibold text-inksoft sm:px-6">
            {TRUST.map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <Check size={15} className="text-olive" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </section>

        {/* why plans fall apart */}
        <section className="mx-auto max-w-[1160px] px-4 py-20 sm:px-6 sm:py-24">
          <SectionHead
            eyebrow="Why plans fall apart"
            title="Most planners start from an empty day. Yours isn't empty."
          />
          <ul className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3">
            {PAINS.map((p) => (
              <li key={p.title} className="rounded-3xl border border-line bg-cream p-6">
                <p className="text-[17px] font-extrabold leading-snug">{p.title}</p>
                <p className="mt-2 text-[15px] leading-relaxed text-inksoft">{p.body}</p>
              </li>
            ))}
          </ul>
          <p className="mt-8 max-w-2xl text-[18px] font-semibold leading-relaxed">
            DayFlow starts from what can't move, then plans everything else around it. When your day
            changes, the plan changes with it.
          </p>
        </section>

        {/* how it works */}
        <section id="how" className="scroll-mt-16 border-t border-line bg-cream">
          <div className="mx-auto grid max-w-[1160px] grid-cols-1 items-center gap-12 px-4 py-20 sm:px-6 sm:py-24 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <SectionHead
                eyebrow="How it works"
                title="Set it up once. Feel the difference by lunch."
              />
              <ol className="mt-10 space-y-3">
                {STEPS.map((s, i) => (
                  <li
                    key={s.title}
                    className="flex gap-4 rounded-3xl border border-line bg-paper p-5"
                  >
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-ink text-cream">
                      <s.icon size={20} aria-hidden />
                    </span>
                    <span>
                      <span className="text-[12px] font-bold text-olive">Step {i + 1}</span>
                      <h3 className="text-[18px] font-extrabold">{s.title}</h3>
                      <p className="mt-1 text-[15px] leading-relaxed text-inksoft">{s.body}</p>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <DayPreview />
          </div>
        </section>

        {/* who it's for */}
        <section id="who" className="scroll-mt-16 border-t border-line">
          <div className="mx-auto max-w-[1160px] px-4 py-20 sm:px-6 sm:py-24">
            <SectionHead eyebrow="Who it's for" title="Made for weeks that already have a shape." />
            <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {WHO.map((w) => (
                <div key={w.title} className="rounded-3xl border border-line bg-cream p-6">
                  <span className="grid size-10 place-items-center rounded-xl bg-olive/15 text-olive">
                    <w.icon size={19} aria-hidden />
                  </span>
                  <h3 className="mt-4 text-[18px] font-extrabold">{w.title}</h3>
                  <ul className="mt-3 space-y-2">
                    {w.points.map((pt) => (
                      <li key={pt} className="flex gap-2 text-[14px] leading-snug text-inksoft">
                        <Check size={15} className="mt-0.5 shrink-0 text-olive" aria-hidden />
                        {pt}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* features */}
        <section id="features" className="scroll-mt-16 border-t border-line">
          <div className="mx-auto max-w-[1160px] px-4 py-20 sm:px-6 sm:py-24">
            <SectionHead
              eyebrow="Everything in one place"
              title="Not another to-do list. A plan for the whole day."
            />
            <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-6">
              <Tile
                className="md:col-span-4"
                icon={GraduationCap}
                tone="rose"
                title="Exam mode"
                body="Add the exam date and DayFlow spreads revision sessions across the days before it, around everything that's already fixed."
              >
                <div className="mt-6 flex items-end gap-2" aria-hidden>
                  {[35, 50, 45, 70, 60, 85, 100].map((h, i) => (
                    <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
                      <div
                        className={`w-full rounded-lg ${i === 6 ? "bg-rose" : i < 4 ? "bg-olive" : "bg-olive/30"}`}
                        style={{ height: `${h * 0.8}px` }}
                      />
                      <span className="text-[11px] text-inksoft">
                        {i === 6 ? "Exam" : ["M", "T", "W", "T", "F", "S"][i]}
                      </span>
                    </div>
                  ))}
                </div>
              </Tile>
              <Tile
                className="md:col-span-2"
                icon={Timer}
                tone="ink"
                title="Focus that counts"
                body="Focus timer, stopwatch and alarms. Every session adds to your week's progress."
              >
                <p
                  className="mt-6 font-display text-[48px] font-extrabold leading-none tracking-tight tnum"
                  aria-hidden
                >
                  25:00
                </p>
              </Tile>
              <Tile
                className="md:col-span-2"
                icon={Scale}
                tone="sky"
                title="Weekly balance"
                body="Set targets for work, study, fitness, friends and rest, then see where the week actually went."
              >
                <div className="mt-5 space-y-2" aria-hidden>
                  {[
                    ["Study", 80, "bg-olive"],
                    ["Fitness", 55, "bg-amber"],
                    ["Friends", 40, "bg-sky"],
                    ["Rest", 70, "bg-inksoft"],
                  ].map(([label, w, c]) => (
                    <div key={label} className="flex items-center gap-2 text-[12px]">
                      <span className="w-14 text-inksoft">{label}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink/8">
                        <span
                          className={`block h-full rounded-full ${c}`}
                          style={{ width: `${w}%` }}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              </Tile>
              <Tile
                className="md:col-span-2"
                icon={CalendarDays}
                tone="olive"
                title="Your calendars, too"
                body="Add your Google Calendar or Outlook link and events sit right next to your timetable."
              />
              <Tile
                className="md:col-span-2"
                icon={HeartPulse}
                tone="amber"
                title="Reads the room"
                body="A quick mood check-in. On a low day, DayFlow suggests lighter things, not more work."
              />
              <Tile
                className="md:col-span-3"
                icon={MoonStar}
                tone="ink"
                title="Close the day in two minutes"
                body="An evening wrap-up: tick off what's done, carry over what isn't, set tomorrow's priorities and switch off."
              />
              <Tile
                className="md:col-span-3"
                icon={Check}
                tone="olive"
                title="Built for real weeks"
                body="Money, meals, fitness and a journal, routines you repeat, reminders on your phone, a calendar from week to year, and attendance and grades if you study."
              />
            </div>
          </div>
        </section>

        {/* comparison */}
        <section className="border-t border-line bg-cream">
          <div className="mx-auto max-w-[1160px] px-4 py-20 sm:px-6 sm:py-24">
            <SectionHead
              eyebrow="Why not just a calendar?"
              title="A calendar holds your week. DayFlow plans it."
            />
            <div className="mt-10 overflow-hidden rounded-3xl border border-line bg-paper">
              <table className="w-full table-fixed text-left">
                <thead>
                  <tr className="border-b border-line text-[13px] text-inksoft">
                    <th scope="col" className="w-[46%] px-3 py-3 font-semibold sm:px-4">
                      <span className="sr-only">What it does</span>
                    </th>
                    <th
                      scope="col"
                      className="px-1 py-3 text-center text-[12px] font-semibold sm:px-3 sm:text-[13px]"
                    >
                      Calendar app
                    </th>
                    <th
                      scope="col"
                      className="px-1 py-3 text-center text-[12px] font-semibold sm:px-3 sm:text-[13px]"
                    >
                      To-do app
                    </th>
                    <th
                      scope="col"
                      className="px-1 py-3 text-center text-[12px] font-extrabold text-ink sm:px-3 sm:text-[13px]"
                    >
                      DayFlow
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARE.map((c) => (
                    <tr key={c.row} className="border-b border-line last:border-0">
                      <th
                        scope="row"
                        className="px-3 py-3 text-[13px] font-semibold leading-snug sm:px-4 sm:text-[14px]"
                      >
                        {c.row}
                      </th>
                      <MarkCell mark={c.calendar} />
                      <MarkCell mark={c.todo} />
                      <MarkCell mark="yes" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* questions */}
        <section id="faq" className="scroll-mt-16 border-t border-line">
          <div className="mx-auto max-w-[820px] px-4 py-20 sm:px-6 sm:py-24">
            <SectionHead eyebrow="Questions" title="The things people ask first." />
            <div className="mt-10 divide-y divide-line rounded-3xl border border-line bg-cream">
              {FAQ.map(([q, a]) => (
                <details key={q} className="group px-5 py-4 sm:px-6">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-bold [&::-webkit-details-marker]:hidden">
                    {q}
                    <span
                      className="grid size-7 shrink-0 place-items-center rounded-full border border-line text-inksoft transition-transform group-open:rotate-45"
                      aria-hidden
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-[15px] leading-relaxed text-inksoft">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* closing call to action */}
        <section className="px-4 pb-20 sm:px-6">
          <div
            ref={endCta}
            className="relative mx-auto max-w-[1160px] overflow-hidden rounded-[32px] bg-ink px-6 py-16 text-center text-cream sm:py-20"
          >
            <div className="pointer-events-none absolute inset-0 opacity-40 [background:radial-gradient(50%_70%_at_50%_0%,var(--olive),transparent_70%)]" />
            <div className="relative">
              <h2 className="mx-auto max-w-2xl text-[34px] font-extrabold leading-[1.05] sm:text-[48px]">
                Tomorrow starts tonight.
              </h2>
              <p className="mx-auto mt-4 max-w-md text-[16px] text-cream/70">
                Set up your week in a few minutes. DayFlow takes it from there.
              </p>
              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <Link
                  to="/auth"
                  search={start.search}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-cream px-7 text-[15px] font-semibold text-ink hover:bg-cream/90"
                >
                  {start.label}
                  <ArrowRight size={17} aria-hidden />
                </Link>
                <button
                  onClick={guest}
                  disabled={busy}
                  className="inline-flex h-12 items-center justify-center rounded-full border border-cream/25 px-6 text-[15px] font-semibold text-cream hover:bg-cream/10 disabled:opacity-50"
                >
                  {tryLabel}
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* phones: the way in stays at hand while reading */}
      <div
        className={`fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-30 transition-all duration-300 md:hidden ${
          sticky ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"
        }`}
        aria-hidden={!sticky}
      >
        <Link
          to="/auth"
          search={start.search}
          tabIndex={sticky ? 0 : -1}
          className="flex h-13 items-center justify-center gap-2 rounded-full bg-ink text-[16px] font-semibold text-cream shadow-soft"
        >
          {start.label}
          <ArrowRight size={18} aria-hidden />
        </Link>
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-4 py-8 text-[13px] text-inksoft sm:px-6">
          <span className="flex items-center gap-2">
            <img src="/logo.png" alt="" width={20} height={20} className="size-5" />
            DayFlow · your day, planned
          </span>
          <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {LEGAL_READY && (
              <>
                <Link to="/privacy" className="hover:text-ink">
                  Privacy
                </Link>
                <Link to="/terms" className="hover:text-ink">
                  Terms
                </Link>
              </>
            )}
            <Link to="/auth" search={{ mode: "signin" }} className="hover:text-ink">
              Sign in
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="max-w-2xl">
      <p className="text-[13px] font-semibold text-olive">{eyebrow}</p>
      <h2 className="mt-2 text-[32px] font-extrabold leading-[1.05] sm:text-[44px]">{title}</h2>
    </div>
  );
}

const TONES = {
  ink: "bg-ink text-cream",
  olive: "bg-olive/15 text-olive",
  amber: "bg-amber/25 text-ink",
  rose: "bg-rose/15 text-rose",
  sky: "bg-sky/15 text-sky",
};

function Tile({
  icon: Icon,
  tone,
  title,
  body,
  className = "",
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  body: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`rounded-3xl border border-line bg-cream p-6 transition-transform duration-300 hover:-translate-y-0.5 hover:shadow-soft ${className}`}
    >
      <span className={`grid size-10 place-items-center rounded-xl ${TONES[tone]}`}>
        <Icon size={19} aria-hidden />
      </span>
      <h3 className="mt-4 text-[19px] font-extrabold">{title}</h3>
      <p className="mt-1.5 max-w-md text-[15px] leading-relaxed text-inksoft">{body}</p>
      {children}
    </div>
  );
}

/** The hand-drawn underline under the headline's turn. */
function Swash() {
  return (
    <svg
      viewBox="0 0 300 16"
      preserveAspectRatio="none"
      className="absolute -bottom-2 left-0 h-3 w-full text-amber"
      aria-hidden
    >
      <path
        d="M3 11 C 70 3, 150 3, 297 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
        pathLength={1}
        className="[stroke-dasharray:1] [animation:draw_0.9s_0.5s_cubic-bezier(0.2,0.7,0.2,1)_backwards]"
      />
    </svg>
  );
}

import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight,
  CalendarDays,
  Camera,
  Check,
  GraduationCap,
  HeartPulse,
  MoonStar,
  Scale,
  Sparkles,
  Timer,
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
    body: "A photo or screenshot of your class, work or shift week. DayFlow reads it, or you type it in.",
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

function Landing({ known }: { known: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [savedGuest, setSavedGuest] = useState(false);
  useEffect(() => setSavedGuest(hasSavedGuest()), []);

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
            <a href="#features" className="hover:text-ink">
              Features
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

      <main>
        {/* hero */}
        <section className="relative bg-glow">
          <div className="pointer-events-none absolute inset-0 bg-dots [mask-image:linear-gradient(to_bottom,black,transparent_85%)] opacity-60" />
          <div className="relative mx-auto grid grid-cols-1 max-w-[1160px] items-center gap-14 px-4 pb-20 pt-12 sm:px-6 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:pb-28">
            <div>
              <p
                className="inline-flex items-center gap-2 rounded-full border border-line bg-cream/80 px-3 py-1 text-[12px] font-semibold text-inksoft animate-rise"
                style={delay(0)}
              >
                <span className="size-1.5 rounded-full bg-olive" />
                For anyone with a fixed week and a life around it
              </p>
              <h1
                className="mt-5 text-[42px] font-extrabold leading-[0.98] tracking-[-0.035em] animate-rise sm:text-[60px] lg:text-[68px]"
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
                Give DayFlow your classes, work hours or shifts once. It finds the free time around
                them and fills it with focused work, workouts, friends and real rest, and tells you
                why.
              </p>
              <div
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
              <ul
                className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-inksoft animate-rise"
                style={delay(320)}
              >
                {[
                  "No sign-up needed to try",
                  "Installs on your phone",
                  "Reads timetable photos",
                ].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <Check size={15} className="text-olive" aria-hidden />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <DayPreview className="animate-rise lg:ml-auto" />
          </div>
        </section>

        {/* how it works */}
        <section id="how" className="scroll-mt-16 border-t border-line bg-cream">
          <div className="mx-auto max-w-[1160px] px-4 py-20 sm:px-6 sm:py-24">
            <SectionHead
              eyebrow="How it works"
              title="Set it up once. Feel the difference by lunch."
            />
            <ol className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="relative rounded-3xl border border-line bg-paper p-6">
                  <span className="absolute right-6 top-5 font-display text-[44px] font-extrabold leading-none text-ink/8">
                    {i + 1}
                  </span>
                  <span className="grid size-11 place-items-center rounded-2xl bg-ink text-cream">
                    <s.icon size={20} aria-hidden />
                  </span>
                  <h3 className="mt-5 text-[19px] font-extrabold">{s.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-inksoft">{s.body}</p>
                </li>
              ))}
            </ol>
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
                <div className="mt-6 flex items-end gap-2">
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
                <p className="mt-6 font-display text-[48px] font-extrabold leading-none tracking-tight tnum">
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
                <div className="mt-5 space-y-2">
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
                body="Link Google Calendar or Outlook and events sit right next to your timetable."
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

        {/* closing call to action */}
        <section className="px-4 pb-20 sm:px-6">
          <div className="relative mx-auto max-w-[1160px] overflow-hidden rounded-[32px] bg-ink px-6 py-16 text-center text-cream sm:py-20">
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

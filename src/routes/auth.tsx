import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { LEGAL_READY } from "@/lib/site";
import { lovable } from "@/integrations/lovable/index";
import { DFButton } from "@/components/dayflow/Button";
import { DayPreview } from "@/components/dayflow/DayPreview";
import { useAuth } from "@/hooks/useAuth";
import { REMEMBERED_NAME } from "@/lib/personal";
import { continueAsGuest, guestError, hasSavedGuest } from "@/lib/guest";
import { isAuthApiError } from "@supabase/supabase-js";

// Google refuses to sign in inside these apps' built-in browsers
const IN_APP_BROWSER = /Instagram|FBAN|FBAV|FB_IAB|Snapchat|TikTok|musical_ly|Line\//i;

export const Route = createFileRoute("/auth")({
  ssr: false,
  // the landing page says which one the visitor picked
  validateSearch: (
    search: Record<string, unknown>,
  ): { mode?: "signup" | "signin" | undefined } => ({
    mode: search["mode"] === "signup" || search["mode"] === "signin" ? search["mode"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Sign in | DayFlow" },
      { name: "description", content: "Sign in to DayFlow to see your day." },
      { property: "og:title", content: "Sign in | DayFlow" },
      { property: "og:description", content: "Sign in to DayFlow to see your day." },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "forgot";

function AuthPage() {
  const search = Route.useSearch();
  const [mode, setMode] = useState<Mode>(search.mode ?? "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | "confirm" | "reset">(null);
  // signed up but never opened the confirmation link
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [savedGuest, setSavedGuest] = useState(false);
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  // the name from your last visit on this device, if any
  const [known, setKnown] = useState("");
  useEffect(() => {
    let remembered = "";
    try {
      remembered = localStorage.getItem(REMEMBERED_NAME) ?? "";
    } catch {
      /* private mode */
    }
    setKnown(remembered);
    setInApp(IN_APP_BROWSER.test(navigator.userAgent));
    setSavedGuest(hasSavedGuest());
    // someone who has never been here on this device is most likely new
    if (!search.mode && !remembered && !hasSavedGuest()) setMode("signup");
  }, [search.mode]);

  useEffect(() => {
    if (!loading && session) navigate({ to: "/today", replace: true });
  }, [loading, session, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin, data: { name } },
        });
        if (error) throw error;
        if (!data.session) setSent("confirm");
      } else if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (isAuthApiError(error) && error.code === "email_not_confirmed") {
          setUnconfirmed(true);
          return;
        }
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSent("reset");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) toast.error(error.message);
    else toast.success(`Sent. Check ${email}, and your spam folder too.`);
  }

  async function guest() {
    setBusy(true);
    try {
      const how = await continueAsGuest();
      if (how === "restored")
        toast.success("Welcome back. Your guest progress is right where you left it.");
      navigate({ to: "/today", replace: true });
    } catch (err) {
      toast.error(guestError(err));
      setBusy(false);
    }
  }

  async function oauth(provider: "google" | "apple") {
    setBusy(true);
    const result = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      toast.error(`${provider === "apple" ? "Apple" : "Google"} sign-in didn't complete.`);
      setBusy(false);
      return;
    }
    if (result.redirected) return;
    navigate({ to: "/today", replace: true });
  }

  if (sent) {
    return (
      <Frame>
        <h1 className="text-display font-extrabold leading-tight">Check your inbox</h1>
        <p className="mt-3 text-body text-inksoft">
          {sent === "confirm"
            ? `We sent a confirmation link to ${email}. Open it, then come back here and sign in.`
            : `We sent a password reset link to ${email}.`}
        </p>
        <p className="mt-2 text-body-sm text-inksoft">
          It can take a minute or two. Not there? Check your spam folder.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <DFButton
            variant="outline"
            onClick={() => {
              setSent(null);
              setMode("signin");
            }}
          >
            Back to sign in
          </DFButton>
          {sent === "confirm" && (
            <DFButton variant="quiet" onClick={resend} disabled={busy}>
              Send it again
            </DFButton>
          )}
        </div>
      </Frame>
    );
  }

  return (
    <Frame>
      {mode !== "forgot" && (
        <div
          role="tablist"
          aria-label="Account"
          className="mb-6 flex gap-1 rounded-full bg-ink/6 p-1"
        >
          {(
            [
              ["signup", "I'm new here"],
              ["signin", "I have an account"],
            ] as const
          ).map(([m, text]) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setUnconfirmed(false);
              }}
              className={`h-10 flex-1 rounded-full text-body-sm font-semibold transition-colors ${
                mode === m ? "bg-cream text-ink shadow-sm" : "text-inksoft"
              }`}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      <h1 className="text-display font-extrabold leading-[1.05] sm:text-display-lg">
        {mode === "signup"
          ? "Plan your day around what's fixed"
          : mode === "forgot"
            ? "Reset your password"
            : known
              ? `Welcome back, ${known}`
              : "Welcome back"}
      </h1>
      <p className="mt-2 text-body text-inksoft">
        {mode === "signup"
          ? "Tell DayFlow your timetable once. It plans around it from then on."
          : mode === "forgot"
            ? "We'll email you a link to choose a new password."
            : "Your timeline is waiting."}
      </p>

      {unconfirmed && mode === "signin" && (
        <div role="alert" className="mt-6 rounded-2xl border border-amber/50 bg-amber/15 p-4">
          <p className="text-body font-semibold">Confirm your email first</p>
          <p className="mt-1 text-body-sm leading-snug">
            When you signed up we sent a link to {email}. Open it (check spam too), then sign in
            here again.
          </p>
          <DFButton size="sm" className="mt-3" onClick={resend} disabled={busy}>
            Send the link again
          </DFButton>
        </div>
      )}

      <form onSubmit={submit} className="mt-8 space-y-4">
        {mode === "signup" && (
          <Field label="Name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
              className={inputClass}
            />
          </Field>
        )}
        <Field label="Email">
          <input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setUnconfirmed(false);
            }}
            autoComplete="email"
            required
            className={inputClass}
          />
        </Field>
        {mode !== "forgot" && (
          <Field label="Password">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              // new passwords need 8 or more; older 6 character ones still sign in
              minLength={mode === "signup" ? 8 : 6}
              required
              className={inputClass}
            />
          </Field>
        )}

        <DFButton type="submit" block disabled={busy} size="lg">
          {busy
            ? "One moment…"
            : mode === "signup"
              ? "Create account"
              : mode === "forgot"
                ? "Send reset link"
                : "Sign in"}
        </DFButton>
      </form>

      {mode !== "forgot" && (
        <>
          <div className="my-6 flex items-center gap-3 caps text-inksoft">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
          {/* each in its brand's standard style: Apple black (white on dark themes), Google's
              neutral button with its light and dark colours */}
          <DFButton
            variant="outline"
            block
            size="lg"
            className="border-black bg-black text-white hover:border-black hover:bg-black/85 dark:border-white dark:bg-white dark:text-black dark:hover:bg-white/90"
            onClick={() => oauth("apple")}
            disabled={busy}
          >
            <svg
              viewBox="0 0 17 20"
              className="size-[18px] -mt-0.5"
              fill="currentColor"
              aria-hidden
            >
              <path d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.5 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4zM11.6 3c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z" />
            </svg>
            Continue with Apple
          </DFButton>
          <DFButton
            variant="outline"
            block
            size="lg"
            className="mt-3 border-[#747775] bg-white text-[#1F1F1F] hover:border-[#747775] hover:bg-[#F2F2F2] dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3] dark:hover:bg-[#1F1F20]"
            onClick={() => oauth("google")}
            disabled={busy}
          >
            <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            Continue with Google
          </DFButton>
          {inApp && (
            <p className="mt-2 text-meta text-inksoft">
              Google and Apple sign-in don't work inside Instagram and other in-app browsers. Open
              this page in Safari or Chrome to use it.
            </p>
          )}
          <DFButton
            variant="outline"
            block
            size="lg"
            className="mt-3"
            onClick={guest}
            disabled={busy}
          >
            {savedGuest ? "Continue as guest where you left off" : "Try it without an account"}
          </DFButton>
          <p className="mt-2 text-center text-meta text-inksoft">
            No email needed. Your progress is saved on this device, and you can add an email later.
          </p>
        </>
      )}

      {mode !== "forgot" && (
        <p className="mt-5 text-meta leading-relaxed text-inksoft">
          By continuing you confirm you're 13 or older
          {LEGAL_READY ? (
            <>
              {" "}
              and agree to the{" "}
              <Link to="/terms" className="underline">
                Terms
              </Link>{" "}
              and{" "}
              <Link to="/privacy" className="underline">
                Privacy
              </Link>{" "}
              page
            </>
          ) : null}
          .
        </p>
      )}

      <div className="mt-7 space-y-2 text-body-sm">
        {mode === "signin" && (
          <>
            <button className="text-inksoft underline" onClick={() => setMode("forgot")}>
              Forgot your password?
            </button>
          </>
        )}
        {mode === "forgot" && (
          <p className="text-inksoft">
            <button className="font-semibold text-ink underline" onClick={() => setMode("signin")}>
              Back to sign in
            </button>
          </p>
        )}
      </div>
    </Frame>
  );
}

const inputClass = "field w-full [--field-bg:var(--color-cream)]";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="px-5 py-10 sm:grid sm:place-items-center sm:py-12">
        <div className="mx-auto w-full max-w-[26rem] animate-rise">
          <Link to="/" className="mb-10 flex w-fit items-center gap-2.5">
            <img src="/logo.png" alt="" width={40} height={40} className="size-10 shrink-0" />
            <div className="leading-tight">
              <p className="text-heading font-extrabold tracking-tight">DayFlow</p>
              <p className="text-label text-inksoft">your day, planned</p>
            </div>
          </Link>
          {children}
        </div>
      </div>
      <aside
        aria-hidden
        className="relative hidden overflow-hidden border-l border-line bg-cream bg-glow lg:flex lg:flex-col lg:items-center lg:justify-center lg:px-12"
      >
        <div className="pointer-events-none absolute inset-0 bg-dots opacity-50 [mask-image:radial-gradient(70%_60%_at_50%_45%,black,transparent)]" />
        <DayPreview className="relative" />
        <p className="relative mt-14 max-w-sm text-center font-display text-heading font-extrabold leading-snug tracking-tight">
          Your timetable once. <span className="text-olive">A plan for every free hour after.</span>
        </p>
      </aside>
    </main>
  );
}

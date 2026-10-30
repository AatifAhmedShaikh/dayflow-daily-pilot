import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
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
  validateSearch: (search: Record<string, unknown>): { mode?: "signup" | undefined } => ({
    mode: search["mode"] === "signup" ? "signup" : undefined,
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
    try {
      setKnown(localStorage.getItem(REMEMBERED_NAME) ?? "");
    } catch {
      /* private mode */
    }
    setInApp(IN_APP_BROWSER.test(navigator.userAgent));
    setSavedGuest(hasSavedGuest());
  }, []);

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

  async function google() {
    setBusy(true);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      toast.error("Google sign-in didn't complete.");
      setBusy(false);
      return;
    }
    if (result.redirected) return;
    navigate({ to: "/today", replace: true });
  }

  if (sent) {
    return (
      <Frame>
        <h1 className="text-[30px] font-extrabold leading-tight">Check your inbox</h1>
        <p className="mt-3 text-[15px] text-inksoft">
          {sent === "confirm"
            ? `We sent a confirmation link to ${email}. Open it, then come back here and sign in.`
            : `We sent a password reset link to ${email}.`}
        </p>
        <p className="mt-2 text-[14px] text-inksoft">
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
      <h1 className="text-[32px] font-extrabold leading-[1.05] sm:text-[38px]">
        {mode === "signup"
          ? "Set up your day"
          : mode === "forgot"
            ? "Reset your password"
            : known
              ? `Welcome back, ${known}`
              : "Welcome back"}
      </h1>
      <p className="mt-2 text-[15px] text-inksoft">
        {mode === "signup"
          ? "Tell DayFlow your timetable once. It plans around it from then on."
          : mode === "forgot"
            ? "We'll email you a link to choose a new password."
            : "Your timeline is waiting."}
      </p>

      {unconfirmed && mode === "signin" && (
        <div role="alert" className="mt-6 rounded-2xl border border-amber/50 bg-amber/15 p-4">
          <p className="text-[15px] font-semibold">Confirm your email first</p>
          <p className="mt-1 text-[14px] leading-snug">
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
              minLength={6}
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
          <div className="my-6 flex items-center gap-3 text-[12px] uppercase tracking-[0.18em] text-inksoft">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
          <DFButton variant="outline" block size="lg" onClick={google} disabled={busy}>
            Continue with Google
          </DFButton>
          {inApp && (
            <p className="mt-2 text-[13px] text-inksoft">
              Google sign-in doesn't work inside Instagram and other in-app browsers. Open this page
              in Safari or Chrome to use it.
            </p>
          )}
          <DFButton
            variant="quiet"
            block
            size="lg"
            className="mt-3"
            onClick={guest}
            disabled={busy}
          >
            {savedGuest ? "Continue as guest where you left off" : "Continue as guest"}
          </DFButton>
          <p className="mt-2 text-center text-[13px] text-inksoft">
            No account needed. Your progress is saved on this device.
          </p>
        </>
      )}

      <div className="mt-7 space-y-2 text-[14px]">
        {mode === "signin" && (
          <>
            <button className="text-inksoft underline" onClick={() => setMode("forgot")}>
              Forgot your password?
            </button>
            <p className="text-inksoft">
              New here?{" "}
              <button
                className="font-semibold text-ink underline"
                onClick={() => setMode("signup")}
              >
                Create an account
              </button>
            </p>
          </>
        )}
        {mode !== "signin" && (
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

const inputClass =
  "h-12 w-full rounded-xl border border-line bg-cream px-3.5 text-[15px] text-ink outline-none transition-shadow focus:border-olive focus:ring-4 focus:ring-olive/15";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.14em] text-inksoft">
        {label}
      </span>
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
              <p className="text-[20px] font-extrabold tracking-tight">DayFlow</p>
              <p className="text-[11px] text-inksoft">your day, planned</p>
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
        <p className="relative mt-14 max-w-sm text-center font-display text-[22px] font-extrabold leading-snug tracking-tight">
          Your timetable once. <span className="text-olive">A plan for every free hour after.</span>
        </p>
      </aside>
    </main>
  );
}

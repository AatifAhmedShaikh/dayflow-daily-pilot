import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { DFButton } from "@/components/dayflow/Button";
import { useAuth } from "@/hooks/useAuth";
import { REMEMBERED_NAME } from "@/lib/personal";

export const Route = createFileRoute("/auth")({
  ssr: false,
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
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | "confirm" | "reset">(null);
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
            ? `We sent a confirmation link to ${email}. Open it and you're in.`
            : `We sent a password reset link to ${email}.`}
        </p>
        <DFButton
          variant="outline"
          className="mt-6"
          onClick={() => {
            setSent(null);
            setMode("signin");
          }}
        >
          Back to sign in
        </DFButton>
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
            onChange={(e) => setEmail(e.target.value)}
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
  "h-11 w-full rounded-xl border border-line bg-cream px-3.5 text-[15px] text-ink outline-none focus:border-ink";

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
    <main className="min-h-screen bg-paper px-5 py-12 sm:grid sm:place-items-center">
      <div className="mx-auto w-full max-w-[26rem]">
        <div className="mb-10 flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-full bg-olive font-bold leading-none text-cream">
            D
          </div>
          <div className="leading-tight">
            <p className="text-[20px] font-extrabold tracking-tight">DayFlow</p>
            <p className="text-[11px] text-inksoft">your day, planned</p>
          </div>
        </div>
        {children}
      </div>
    </main>
  );
}

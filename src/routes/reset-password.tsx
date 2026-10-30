import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { DFButton } from "@/components/dayflow/Button";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Choose a new password | DayFlow" },
      { name: "description", content: "Set a new password for your DayFlow account." },
      { property: "og:title", content: "Choose a new password | DayFlow" },
      { property: "og:description", content: "Set a new password for your DayFlow account." },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Password updated");
    navigate({ to: "/today", replace: true });
  }

  return (
    <main className="min-h-screen bg-paper bg-glow px-5 py-12 sm:grid sm:place-items-center">
      <div className="mx-auto w-full max-w-[26rem]">
        <h1 className="text-[30px] font-extrabold leading-tight">Choose a new password</h1>
        <p className="mt-2 text-[15px] text-inksoft">
          Pick something you'll remember, at least 6 characters.
        </p>
        <form onSubmit={submit} className="mt-8 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.14em] text-inksoft">
              New password
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
              autoComplete="new-password"
              className="h-11 w-full rounded-xl border border-line bg-cream px-3.5 text-[15px] outline-none focus:border-ink"
            />
          </label>
          <DFButton type="submit" block size="lg" disabled={busy}>
            {busy ? "Saving…" : "Save password"}
          </DFButton>
        </form>
      </div>
    </main>
  );
}

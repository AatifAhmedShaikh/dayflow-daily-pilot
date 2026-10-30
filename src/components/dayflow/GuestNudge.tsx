import { useNavigate } from "@tanstack/react-router";
import { UserRoundPlus } from "lucide-react";
import { useEffect, useState } from "react";

import { DFButton } from "@/components/dayflow/Button";
import { useAuth } from "@/hooks/useAuth";
import { isGuestReminderDay } from "@/lib/notifications";
import { daysUntil, isoDate } from "@/lib/time";

const HIDDEN = "dayflow:guest-nudge-hidden";

/** Every fourth day, on Today, a guest is reminded that Settings can keep their progress. */
export function GuestNudge() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const today = isoDate();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(HIDDEN) === today);
    } catch {
      setHidden(false);
    }
  }, [today]);

  if (!user?.is_anonymous || hidden) return null;
  const since = isoDate(new Date(user.created_at));
  if (!isGuestReminderDay(since, today)) return null;

  return (
    <section
      aria-label="Keep your progress"
      className="rounded-2xl border border-amber/50 bg-amber/15 p-4"
    >
      <div className="flex items-start gap-3">
        <UserRoundPlus size={20} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 text-body-sm leading-snug">
          You've been using DayFlow as a guest for {daysUntil(today, since)} days. Add your email in
          Settings to keep everything safe in an account.
        </p>
      </div>
      <div className="mt-3 flex gap-2 pl-8">
        <DFButton size="sm" onClick={() => navigate({ to: "/settings" })}>
          Save my progress
        </DFButton>
        <DFButton
          size="sm"
          variant="quiet"
          onClick={() => {
            setHidden(true);
            try {
              localStorage.setItem(HIDDEN, today);
            } catch {
              /* private mode */
            }
          }}
        >
          Not now
        </DFButton>
      </div>
    </section>
  );
}

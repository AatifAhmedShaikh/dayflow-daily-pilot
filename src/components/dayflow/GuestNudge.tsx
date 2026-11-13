import { useNavigate } from "@tanstack/react-router";
import { UserRoundPlus } from "lucide-react";
import { useEffect, useState } from "react";

import { DFButton } from "@/components/dayflow/Button";
import { useAuth } from "@/hooks/useAuth";
import { isGuestReminderDay } from "@/lib/notifications";
import { daysUntil, isoDate } from "@/lib/time";

const HIDDEN = "dayflow:guest-nudge-hidden";

/**
 * As soon as a guest has something worth keeping, Today says plainly that it lives only in
 * this browser until an email is added. "Not now" puts it away for three days.
 */
export function GuestNudge({ worthKeeping }: { worthKeeping: boolean }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const today = isoDate();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      const until = localStorage.getItem(HIDDEN);
      setHidden(!!until && daysUntil(today, until) < 3);
    } catch {
      setHidden(false);
    }
  }, [today]);

  if (!user?.is_anonymous || hidden) return null;
  const since = isoDate(new Date(user.created_at));
  if (!worthKeeping && !isGuestReminderDay(since, today)) return null;

  return (
    <section
      aria-label="Keep your progress"
      className="rounded-2xl border border-amber/50 bg-amber/15 p-4"
    >
      <div className="flex items-start gap-3">
        <UserRoundPlus size={20} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 text-body-sm leading-snug">
          <span className="font-semibold">Your plans are only in this browser for now.</span>{" "}
          Clearing your browsing data, a private window or a new phone would lose them. Add your
          email to keep everything safe and open it anywhere.
        </p>
      </div>
      <div className="mt-3 flex gap-2 pl-8">
        <DFButton size="sm" onClick={() => navigate({ to: "/settings", search: { tab: "you" } })}>
          Save my progress
        </DFButton>
        <DFButton
          size="sm"
          variant="quiet"
          onClick={() => {
            setHidden(true);
            // back in three days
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

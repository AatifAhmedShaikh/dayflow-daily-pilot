import { BellRing, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import {
  enableNotifications,
  notificationBlocker,
  notificationPermission,
  type NotifyPermission,
} from "@/lib/notify";

const SNOOZE = "dayflow:notify-nudge-until";

/**
 * Asks on Today until notifications are on, because the daily good-morning hello and
 * wind-down nudge only reach you that way. "Not now" puts it away for two weeks, and
 * Settings, then Reminders, always has the switch.
 */
export function NotificationNudge({ name }: { name: string }) {
  const [state, setState] = useState<{
    permission: NotifyPermission;
    blocker: ReturnType<typeof notificationBlocker>;
  } | null>(null);
  const [snoozed, setSnoozed] = useState(true);
  useEffect(() => {
    setState({ permission: notificationPermission(), blocker: notificationBlocker() });
    try {
      setSnoozed(Number(localStorage.getItem(SNOOZE) ?? 0) > Date.now());
    } catch {
      setSnoozed(false);
    }
  }, []);

  if (snoozed || !state || state.permission === "granted" || state.blocker === "framed")
    return null;
  if (state.permission === "unsupported" && state.blocker !== "ios-install") return null;

  const text =
    state.blocker === "ios-install"
      ? "Add DayFlow to your Home Screen (Share, then Add to Home Screen) and open it from there to get your good-morning hello and wind-down nudge."
      : state.permission === "denied"
        ? "Notifications are blocked for DayFlow. Allow them in your phone or browser settings to get your good-morning hello and wind-down nudge."
        : `Turn on notifications so DayFlow can say good morning${name ? `, ${name}` : ""}, and nudge you to wind down at night.`;

  return (
    <section
      aria-label="Turn on notifications"
      className="card flex flex-wrap items-center gap-3 p-4"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-amber/20 text-ink">
        <BellRing size={19} aria-hidden />
      </span>
      <p className="min-w-0 flex-1 text-body-sm leading-snug">{text}</p>
      {state.permission === "default" && !state.blocker && (
        <DFButton
          size="sm"
          onClick={async () => {
            const result = await enableNotifications();
            setState({ permission: result, blocker: null });
            if (result === "granted")
              toast.success(`You're set. See you in the morning${name ? `, ${name}` : ""}.`);
          }}
        >
          Turn on
        </DFButton>
      )}
      <button
        aria-label="Not now"
        title="Not now"
        onClick={() => {
          try {
            localStorage.setItem(SNOOZE, String(Date.now() + 14 * 86_400_000));
          } catch {
            /* private mode */
          }
          setSnoozed(true);
          toast("Hidden for two weeks. Settings, then Reminders, has the switch any time.");
        }}
        className="grid size-8 shrink-0 place-items-center rounded-full text-inksoft hover:bg-ink/5"
      >
        <X size={16} aria-hidden />
      </button>
    </section>
  );
}

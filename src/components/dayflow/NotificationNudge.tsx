import { BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import {
  enableNotifications,
  notificationBlocker,
  notificationPermission,
  type NotifyPermission,
} from "@/lib/notify";

/**
 * Stays on Today until notifications are on, because the daily good-morning hello and
 * wind-down nudge only reach you that way. Browsers decide the permission, so this is
 * the most "compulsory" a web app can be.
 */
export function NotificationNudge({ name }: { name: string }) {
  const [state, setState] = useState<{
    permission: NotifyPermission;
    blocker: ReturnType<typeof notificationBlocker>;
  } | null>(null);
  useEffect(
    () => setState({ permission: notificationPermission(), blocker: notificationBlocker() }),
    [],
  );

  if (!state || state.permission === "granted" || state.blocker === "framed") return null;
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
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber/50 bg-amber/15 p-4"
    >
      <BellRing size={20} className="shrink-0 text-amber" aria-hidden />
      <p className="min-w-0 flex-1 text-[14px] leading-snug">{text}</p>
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
    </section>
  );
}

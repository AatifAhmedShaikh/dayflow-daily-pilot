import { Bell, BellRing } from "lucide-react";
import { toast } from "sonner";

import { useTaskMutations, useUi, useUpdateUi, type Block, type Task } from "@/lib/api";
import { alertKey } from "@/lib/calendar";
import { haptic } from "@/lib/haptics";
import { enableNotifications, notificationBlocker, notificationPermission } from "@/lib/notify";

/**
 * A bell on any event: when it's on, you get a notification the moment it starts.
 * Tasks keep it on the task (notify at start); classes and Google events keep it in
 * your preferences, a Google event for its whole series.
 */
export function AlertBell({ block, task }: { block?: Block | undefined; task?: Task | undefined }) {
  const { ui } = useUi();
  const update = useUpdateUi();
  const taskM = useTaskMutations();
  const title = task?.title ?? block?.title ?? "it";
  const on = task ? task.remind_before === 0 : !!block && ui.alerts.includes(alertKey(block));

  async function toggle() {
    haptic();
    if (task) taskM.update.mutate({ id: task.id, remind_before: on ? null : 0 });
    else if (block) {
      const key = alertKey(block);
      update.save({ alerts: on ? ui.alerts.filter((k) => k !== key) : [...ui.alerts, key] });
    }
    if (on) {
      toast(`No notification when ${title} starts.`);
      return;
    }
    let permission = notificationPermission();
    if (permission === "default" && !notificationBlocker())
      permission = await enableNotifications();
    if (permission === "granted") toast.success(`You'll get a notification when ${title} starts.`);
    else toast("Saved. Turn on notifications in Settings to get it.");
  }

  return (
    <button
      onClick={toggle}
      aria-pressed={on}
      aria-label={on ? `Notification on for ${title}` : `Notify me when ${title} starts`}
      title={on ? "Notifies you when it starts" : "Notify me when it starts"}
      className={`grid size-8 shrink-0 place-items-center rounded-full transition-colors ${
        on ? "bg-amber/30 text-ink" : "text-inksoft hover:bg-ink/5"
      }`}
    >
      {on ? <BellRing size={16} aria-hidden /> : <Bell size={16} aria-hidden />}
    </button>
  );
}

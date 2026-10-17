import { toast } from "sonner";

export type NotifyPermission = NotificationPermission | "unsupported";

export function notificationPermission(): NotifyPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

/** The worker only exists so phones (which can't use `new Notification`) can show alerts. */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return (
      (await navigator.serviceWorker.getRegistration("/")) ??
      (await navigator.serviceWorker.register("/sw.js"))
    );
  } catch {
    return null;
  }
}

export async function enableNotifications(): Promise<NotifyPermission> {
  if (notificationPermission() === "unsupported") return "unsupported";
  const result = await Notification.requestPermission();
  if (result === "granted") await registration();
  return result;
}

/**
 * In-app toast while DayFlow is on screen, a system notification otherwise.
 * The tag stops several open tabs from showing the same alert twice.
 */
export async function notify(title: string, body: string | null, tag: string) {
  const visible = typeof document !== "undefined" && document.visibilityState === "visible";
  if (visible || notificationPermission() !== "granted") {
    toast(title, body ? { description: body } : undefined);
    if (visible) return;
  }
  if (notificationPermission() !== "granted") return;
  const options: NotificationOptions = {
    ...(body ? { body } : {}),
    tag,
    icon: "/favicon.ico",
    data: { url: "/today" },
  };
  const reg = await registration();
  if (reg) await reg.showNotification(title, options);
  else new Notification(title, options);
}

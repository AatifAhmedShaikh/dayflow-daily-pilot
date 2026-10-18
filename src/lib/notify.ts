import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export type NotifyPermission = NotificationPermission | "unsupported";

export function notificationPermission(): NotifyPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

/** Why this device can't turn notifications on yet, in words the person can act on. */
export function notificationBlocker(): "ios-install" | "framed" | null {
  if (typeof window === "undefined") return null;
  if (window.self !== window.top) return "framed";
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return ios && !installed ? "ios-install" : null;
}

const PUSH_FLAG = "dayflow:push";
/** True once this device has a working push subscription saved, so the server delivers reminders. */
export function pushActive(): boolean {
  try {
    return localStorage.getItem(PUSH_FLAG) === "on";
  } catch {
    return false;
  }
}

/** Phones can't use `new Notification`, so alerts go through the service worker. */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    await navigator.serviceWorker.register("/sw.js");
    // subscribing needs the worker active; don't hang if it never activates
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
    ]);
  } catch {
    return null;
  }
}

const toKeyBytes = (b64: string) =>
  Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const keyText = (buf: ArrayBuffer | null) =>
  buf
    ? btoa(String.fromCharCode(...new Uint8Array(buf)))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "")
    : "";

/**
 * Subscribes this device for reminders pushed by the server (they arrive even when
 * DayFlow is closed) and saves it to the account. Safe to call on every visit.
 */
export async function subscribePush(): Promise<boolean> {
  try {
    const reg = await registration();
    if (!reg || !("pushManager" in reg) || notificationPermission() !== "granted") return false;
    const { data: key } = await supabase.rpc("push_public_key");
    if (!key) return false;
    let sub = await reg.pushManager.getSubscription();
    if (sub && keyText(sub.options.applicationServerKey) !== key) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: toKeyBytes(key),
    });
    const keys = sub.toJSON().keys ?? {};
    const { error } = await supabase.rpc("push_subscribe", {
      sub_endpoint: sub.endpoint,
      sub_p256dh: keys["p256dh"] ?? "",
      sub_auth: keys["auth"] ?? "",
    });
    if (error) return false;
    localStorage.setItem(PUSH_FLAG, "on");
    return true;
  } catch {
    return false;
  }
}

export async function enableNotifications(): Promise<NotifyPermission> {
  if (notificationPermission() === "unsupported") return "unsupported";
  const result = await Notification.requestPermission();
  if (result === "granted") await subscribePush();
  return result;
}

/** A real system notification, shown through the service worker (Android Chrome won't allow `new Notification`). */
export async function showSystemNotification(
  title: string,
  body: string | null,
  tag: string,
): Promise<boolean> {
  if (notificationPermission() !== "granted") return false;
  const options: NotificationOptions = {
    ...(body ? { body } : {}),
    tag,
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    data: { url: "/today" },
  };
  try {
    const reg = await registration();
    if (reg) await reg.showNotification(title, options);
    else new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * While you're looking at DayFlow: an in-app banner. Otherwise (another tab, another
 * window, phone locked): a system notification, unless the server is already
 * pushing this reminder to the device. The tag stops the same reminder showing twice.
 */
export async function notify(title: string, body: string | null, tag: string) {
  const watching =
    typeof document !== "undefined" &&
    document.visibilityState === "visible" &&
    document.hasFocus();
  if (watching || notificationPermission() !== "granted") {
    toast(title, body ? { description: body } : undefined);
    if (watching) return;
  }
  if (!pushActive()) await showSystemNotification(title, body, tag);
}

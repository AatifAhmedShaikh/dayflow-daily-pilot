// Shows DayFlow reminders (pushed by the server, or raised by an open tab) and
// brings the app forward when one is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data && event.data.text() };
  }
  // alarms stay on screen and buzz until dismissed
  const alarm = (data.tag || "").startsWith("alarm:");
  event.waitUntil(
    self.registration.showNotification(data.title || "DayFlow", {
      body: data.body || undefined,
      tag: data.tag || undefined,
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      requireInteraction: alarm,
      renotify: alarm && !!data.tag,
      vibrate: alarm ? [600, 300, 600, 300, 600, 300, 600] : undefined,
      data: { url: alarm ? "/focus?tab=alarms" : data.url || "/today" },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/today";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => "focus" in w);
      if (!open) return self.clients.openWindow(url);
      // already open somewhere else in the app: take it to the page the notification is about
      const there = new URL(open.url).pathname === new URL(url, self.location.origin).pathname;
      return open.focus().then((w) => (!there && w && "navigate" in w ? w.navigate(url) : w));
    }),
  );
});

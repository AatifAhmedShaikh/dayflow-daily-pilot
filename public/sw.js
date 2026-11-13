// Shows DayFlow reminders (pushed by the server, or raised by an open tab) and
// brings the app forward when one is tapped.
// Also keeps DayFlow's own files on the device, so it opens without signal.
const CACHE = "dayflow-app-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("dayflow-app-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);

const keep = (request, response) => {
  if (response.ok && response.type === "basic") {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy));
  }
  return response;
};

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // only DayFlow's own pages and files: data, sign-in and anything else go straight through
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_serverFn")) return;
  if (url.pathname.startsWith("/share/") || url.pathname.startsWith("/timetable/")) return;

  if (request.mode === "navigate") {
    // the newest page when there's signal; the last one kept when there isn't
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const shell = response.clone();
            caches.open(CACHE).then((cache) => cache.put("/__shell", shell));
          }
          return keep(request, response);
        })
        .catch(
          async () =>
            (await caches.match(request)) || (await caches.match("/__shell")) || Response.error(),
        ),
    );
    return;
  }

  // built files have their contents in their names, so a kept copy is always right
  if (
    url.pathname.startsWith("/assets/") ||
    /\.(png|ico|svg|woff2|webmanifest)$/.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((r) => keep(request, r))),
    );
  }
});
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

import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, lazy, type ReactNode } from "react";
import { keepWaiting, sendUnsent } from "@/lib/unsent";
import { toast } from "sonner";
import {
  cacheBelongsToSomeoneElse,
  cacheOwner,
  forgetCache,
  makePersister,
  persistOptions,
  savedCopyBehind,
} from "@/lib/offline";
import { Toaster } from "@/components/ui/sonner";
import { SITE_URL } from "@/lib/site";
import { supabase } from "@/integrations/supabase/client";
import { moveDevicePlan } from "@/lib/device-move";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-paper px-6 py-16">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-glow opacity-90" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-dots opacity-50 [mask-image:radial-gradient(closest-side,black,transparent)]"
      />
      <div className="relative w-full max-w-md text-center">
        <Link to="/" className="inline-flex items-center gap-2">
          <img src="/logo.png" alt="" width={32} height={32} className="size-8" />
          <span className="text-title font-bold tracking-tight">DayFlow</span>
        </Link>
        <p
          aria-hidden
          className="mt-10 font-display text-[7.5rem] font-extrabold leading-none tracking-[-0.06em] text-ink/10 tnum"
        >
          404
        </p>
        <h1 className="-mt-7 text-display font-extrabold leading-tight">
          This page isn't on the schedule
        </h1>
        <p className="mt-3 text-body text-inksoft">
          The link may be old, or the page has moved. Everything you've planned is safe.
        </p>
        <Link
          to="/"
          className="mt-7 inline-flex h-11 items-center rounded-full bg-ink px-6 text-body-sm font-bold text-cream shadow-soft"
        >
          Back to today
        </Link>
        <nav
          aria-label="Other pages"
          className="mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-body-sm font-semibold text-inksoft"
        >
          {(
            [
              ["/week", "Week"],
              ["/money", "Money"],
              ["/insights", "Insights"],
              ["/settings", "Settings"],
            ] as const
          ).map(([to, label]) => (
            <Link key={to} to={to} className="hover:text-ink hover:underline">
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}

const ErrorComponent = lazy(() => import("@/components/dayflow/RouteError"));

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      // lets phones install DayFlow to the Home Screen, which iPhones need before they allow notifications
      { name: "theme-color", content: "#fffdf9" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "DayFlow" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { title: "DayFlow: plan the day around what's already fixed" },
      {
        name: "description",
        content:
          "DayFlow takes your fixed hours once, then helps you plan work, study, fitness, rest and personal time around them.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "DayFlow" },
      { property: "og:title", content: "DayFlow: plan the day around what's already fixed" },
      {
        property: "og:description",
        content:
          "A calm daily planner that fits your tasks, goals and rest around your fixed hours.",
      },
      { property: "og:image", content: `${SITE_URL}/og.png` },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "DayFlow: your day, planned around what's fixed" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: `${SITE_URL}/og.png` },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    // the home page's head script may mark a returning person on this tag before React starts
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

// on the server: nothing to restore and nowhere to keep it
const NO_PERSIST = {
  persistClient: async () => {},
  restoreClient: async () => undefined,
  removeClient: async () => {},
};

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  // whose data is on screen, so a tab coming back doesn't read everything again
  const shownFor = useRef<string | null>(null);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // data saved on this device for someone else is never shown to the next person
      if (session && cacheBelongsToSomeoneElse(session.user.id)) queryClient.clear();
      // changes kept while the sign-in had run out go now, for the person they belong to
      if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION"))
        void sendUnsent(session.user.id).then((sent) => {
          if (!sent) return;
          toast.success(
            `Sent ${sent} ${sent === 1 ? "change" : "changes"} made before you signed in again.`,
          );
          void queryClient.invalidateQueries();
        });
      // a plan kept on this device goes into the account just signed in, once auth settles
      if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION"))
        setTimeout(() => {
          const moving = moveDevicePlan(session.user.id);
          if (!moving) return;
          const note = toast.loading("Moving the plan from this device into your account…");
          void moving.then((r) => {
            toast.dismiss(note);
            if (!r.error) toast.success("The plan from this device is in your account now.");
            else if (r.skipped) toast.error(r.error);
            else
              toast.error(`${r.error} The rest moves next time you open DayFlow.`, {
                duration: 10_000,
              });
            void queryClient.invalidateQueries();
          });
        }, 0);
      // the database client says "signed in" again each time the tab comes back; only a
      // different person signing in means everything on screen needs reading again
      const who = session?.user.id ?? null;
      const someoneElse = who !== shownFor.current;
      if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT")
        shownFor.current = who;
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      if (event === "SIGNED_IN" && !someoneElse) return;
      router.invalidate();
      if (event === "SIGNED_IN") queryClient.invalidateQueries();
      else {
        // anything still waiting is set aside first; a sign-out on purpose has cleared it
        keepWaiting(queryClient, cacheOwner());
        queryClient.clear();
        forgetCache();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [queryClient, router]);

  // Google or Apple sign-in that failed comes back with the reason in the address: say it
  // on the sign-in page instead of landing on the home page with nothing shown
  useEffect(() => {
    const back = new URLSearchParams(window.location.hash.slice(1));
    if (!back.get("error")) return;
    history.replaceState(null, "", window.location.pathname + window.location.search);
    const why = back.get("error_description") ?? "";
    const provider = /apple/i.test(why) ? "Apple" : /google/i.test(why) ? "Google" : null;
    toast.error(
      /not supported|not enabled/i.test(why) && provider
        ? `${provider} sign-in isn't switched on for DayFlow yet. Use email or another option for now.`
        : "Sign-in didn't complete. Try again.",
    );
    void router.navigate({ to: "/auth", replace: true });
  }, [router]);

  // the app's own files are kept by the service worker, so it opens without signal
  useEffect(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    // asks the browser not to clear DayFlow's saved data when space runs low, which keeps a
    // guest's way back in and the offline copy; browsers decide quietly, nothing is shown
    void navigator.storage?.persist?.().catch(() => {});
  }, []);

  // what was last loaded is kept on the device (none on the server, where there's no device)
  const [persister] = useState(makePersister);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ ...persistOptions, persister: persister ?? NO_PERSIST }}
      // what was saved shows straight away; changes made offline are sent, then refreshed
      onSuccess={() => {
        // the saved copy is out of date only when changes were just sent from this device, or
        // the app closed before a change reached it; otherwise anything older than five
        // minutes is read again on its own, and the rest is current
        const behind =
          savedCopyBehind() ||
          queryClient
            .getMutationCache()
            .getAll()
            .some((m) => m.state.isPaused);
        void queryClient.resumePausedMutations().then(() => {
          if (behind) void queryClient.invalidateQueries();
        });
      }}
    >
      <Outlet />
      {/* sits below the phone top bar so it never covers Start now / Add */}
      {/* above the tab bar on phones, one at a time, so messages never cover what you're doing */}
      <Toaster
        position="bottom-center"
        visibleToasts={1}
        offset={24}
        mobileOffset={{ bottom: 92 }}
      />
    </PersistQueryClientProvider>
  );
}

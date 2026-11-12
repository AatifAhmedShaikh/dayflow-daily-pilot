import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, lazy, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { SITE_URL } from "@/lib/site";
import { supabase } from "@/integrations/supabase/client";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper bg-glow px-6">
      <div className="max-w-sm">
        <p className="caps text-inksoft">Nothing here</p>
        <h1 className="mt-2 text-display font-extrabold leading-tight">
          That page isn't part of your day
        </h1>
        <p className="mt-2 text-body text-inksoft">The link may be old, or the page has moved.</p>
        <Link
          to="/"
          className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-5 text-body-sm font-bold text-cream"
        >
          Back to today
        </Link>
      </div>
    </div>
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

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
      else queryClient.clear();
    });
    return () => sub.subscription.unsubscribe();
  }, [queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      {/* sits below the phone top bar so it never covers Start now / Add */}
      {/* above the tab bar on phones, one at a time, so messages never cover what you're doing */}
      <Toaster
        position="bottom-center"
        visibleToasts={1}
        offset={24}
        mobileOffset={{ bottom: 92 }}
      />
    </QueryClientProvider>
  );
}

import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useReminders } from "@/hooks/useReminders";
import { rememberGuest, restoreGuest } from "@/lib/guest";
import { isOffline, savedUser } from "@/lib/offline";
import { useEffect } from "react";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    // the saved session answers without a round trip, so moving between pages doesn't ask
    // the server who this is every time; the database still checks every read and write
    const { data, error } = await supabase.auth.getSession();
    if (!error && data.session?.user) return { user: data.session.user };
    // no signal: the sign-in saved on this device is enough to open your own data
    if (isOffline(error)) {
      const user = savedUser();
      if (user) return { user };
    }
    const guest = await restoreGuest();
    if (!guest) throw redirect({ to: "/auth" });
    return { user: guest.user };
  },
  component: SignedIn,
});

function SignedIn() {
  useReminders();
  // keeps a guest's cookie current as their session refreshes
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => rememberGuest(session));
    return () => data.subscription.unsubscribe();
  }, []);
  return <Outlet />;
}

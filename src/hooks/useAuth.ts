import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { dropUnsent } from "@/lib/unsent";
import { supabase } from "@/integrations/supabase/client";
import { forgetGuest, restoreGuest } from "@/lib/guest";

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    supabase.auth.getSession().then(async ({ data }) => {
      // a guest whose session this browser lost comes back from the cookie
      setSession(data.session ?? (await restoreGuest()));
      setLoading(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return { session, user: (session?.user ?? null) as User | null, loading };
}

/** false when a guest decides to stay, since signing out would lose their progress */
export async function signOut(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.is_anonymous) {
    const sure = window.confirm(
      "You're using DayFlow as a guest. Signing out ends this guest session and its progress can't be brought back. To keep it, add your email in Settings first.\n\nSign out anyway?",
    );
    if (!sure) return false;
    forgetGuest();
  }
  // signing out on purpose leaves nothing behind to be sent later
  dropUnsent();
  await supabase.auth.signOut();
  return true;
}

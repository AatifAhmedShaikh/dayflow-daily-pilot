import { isAuthApiError, type Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { signInError } from "@/lib/errors";

/**
 * Guests have no email, so this cookie is what brings their progress back on this
 * device: the guest's id and refresh token, kept current as the token rotates.
 * Signed-in accounts never get one.
 */
const COOKIE = "dayflow_guest";

function readCookie(): { id: string; token: string } | null {
  if (typeof document === "undefined") return null;
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`));
  const [id, token] = hit ? decodeURIComponent(hit.slice(COOKIE.length + 1)).split("|") : [];
  return id && token ? { id, token } : null;
}

function writeCookie(value: string, maxAge: number) {
  if (typeof document === "undefined") return;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}

/** Keeps the cookie in step with the guest's session (call on every auth change). */
export function rememberGuest(session: Session | null) {
  if (!session) return;
  if (session.user.is_anonymous)
    writeCookie(`${session.user.id}|${session.refresh_token}`, 400 * 24 * 60 * 60);
  // the guest added an email, so the account holds it now
  else if (readCookie()?.id === session.user.id) forgetGuest();
}

export function forgetGuest() {
  writeCookie("", 0);
}

export const hasSavedGuest = () => !!readCookie();

/** Brings back the guest session saved on this device, if there is one. */
export async function restoreGuest(): Promise<Session | null> {
  const saved = readCookie();
  if (!saved) return null;
  const { data, error } = await supabase.auth.refreshSession({ refresh_token: saved.token });
  if (error || !data.session) {
    // only a refused token is gone for good; being offline isn't
    if (isAuthApiError(error)) forgetGuest();
    return null;
  }
  rememberGuest(data.session);
  return data.session;
}

/** Picks up where this device's guest left off, or starts a new guest. */
export async function continueAsGuest(): Promise<"restored" | "new"> {
  if (await restoreGuest()) return "restored";
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  rememberGuest(data.session);
  return "new";
}

/** The message to show when starting a guest session fails. */
export function guestError(err: unknown): string {
  return isAuthApiError(err) && err.code === "anonymous_provider_disabled"
    ? "Guest mode isn't switched on yet. Create an account for now."
    : signInError(err, "Couldn't start a guest session.");
}

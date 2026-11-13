/**
 * What went wrong, in words a person can act on. Database and connection errors arrive in
 * technical terms; these turn them into a plain sentence. Messages DayFlow wrote itself
 * (raised by its own database rules) are passed through as they are.
 */

/** A request that never reached the server: worth trying again, and never the person's fault. */
export const isNetworkError = (e: unknown) =>
  /failed to fetch|networkerror|load failed|network request failed|fetch failed|internet_disconnected/i.test(
    String((e as { message?: string } | null)?.message ?? e),
  );

/** The sign-in behind a request has run out, or was never there. */
export const isAuthError = (e: unknown) =>
  /jwt|not signed in|pgrst30[123]|refresh token|invalid claim|auth session missing/i.test(
    `${(e as { code?: string } | null)?.code ?? ""} ${(e as { message?: string } | null)?.message ?? e}`,
  );

// the look of a message meant for developers, not people
const TECHNICAL =
  /violates|duplicate key|relation |column |syntax|pgrst|constraint|null value|operator|does not exist|schema|permission denied|row-level security|invalid input|out of range|deadlock|timeout|unexpected token|json/i;

export function friendlyError(
  error: { message: string; code?: string | undefined } | null | undefined,
): string {
  const message = error?.message ?? "";
  const code = error?.code ?? "";
  if (code === "23505" && message.includes("one_live_task"))
    return "Something is already running. Finish or pause it first.";
  // DayFlow's own rules explain themselves (too many changes, a task waiting on itself)
  if (code === "P0001" || code === "P0429") return message;
  if (isNetworkError(error)) return "The connection dropped. Try again when you're back online.";
  if (isAuthError(error)) return "Your sign-in has run out. Sign in again to carry on.";
  if (code === "23505") return "That's already saved.";
  if (code === "23503")
    return "That's linked to something that no longer exists. Refresh and try again.";
  if (code === "42501" || /row-level security|permission denied/i.test(message))
    return "You don't have access to that. Try signing in again.";
  if (code === "PGRST116") return "That couldn't be found. It may have been deleted.";
  if (code === "57014") return "That took too long. Try again.";
  if (/^2[23]/.test(code)) return "One of those values isn't allowed. Check it and try again.";
  if (!message || TECHNICAL.test(message)) {
    if (message) console.warn("DayFlow:", code, message);
    return "Something went wrong there. Try again.";
  }
  return message;
}

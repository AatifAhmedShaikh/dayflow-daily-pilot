/**
 * What went wrong, in words a person can act on. Database and connection errors arrive in
 * technical terms; these turn them into a plain sentence. Messages DayFlow wrote itself
 * (raised by its own database rules) are passed through as they are.
 */

/** A request that never reached the server: worth trying again, and never the person's fault. */
export const isNetworkError = (e: unknown) =>
  /failed to fetch|networkerror|load failed|network request failed|fetch failed|internet_disconnected/i.test(
    raw(e),
  );

// what an error originally said: a DataError keeps it beside its plain message
const raw = (e: unknown) =>
  `${(e as { raw?: string } | null)?.raw ?? ""} ${(e as { message?: string } | null)?.message ?? e}`;

/** A sign-in error in plain words: one that never reached the server says so, instead of the
 * browser's "Load failed" or "Failed to fetch". */
export const signInError = (e: unknown, fallback = "Something went wrong. Try again.") =>
  isNetworkError(e)
    ? "DayFlow can't reach its servers right now. Check your connection, or try again in a few minutes."
    : e instanceof Error && e.message
      ? e.message
      : fallback;

/** The sign-in behind a request has run out, or was never there. */
export const isAuthError = (e: unknown) =>
  /jwt|not signed in|pgrst30[123]|refresh token|invalid claim|auth session missing/i.test(
    `${(e as { code?: string } | null)?.code ?? ""} ${raw(e)}`,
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

/**
 * A database error to throw: its message is the plain one, while the original code and text
 * stay on it, so retrying on a dropped connection and keeping changes when the sign-in has
 * run out still work.
 */
export class DataError extends Error {
  code: string | undefined;
  raw: string;
  constructor(error: { message: string; code?: string | undefined } | null | undefined) {
    super(friendlyError(error));
    this.code = error?.code;
    this.raw = error?.message ?? "";
  }
}
export const dbError = (error: { message: string; code?: string | undefined } | null | undefined) =>
  new DataError(error);

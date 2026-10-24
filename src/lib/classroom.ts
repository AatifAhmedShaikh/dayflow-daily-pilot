import type { ParsedDeadline } from "@/lib/ocr-parse";
import { isoDate } from "@/lib/time";

/**
 * Google Classroom: signs in with Google in a pop-up (read-only, nothing is stored)
 * and turns the coursework still to hand in into deadlines you check before adding.
 * Needs a Google OAuth client ID with the Classroom API switched on, in
 * VITE_GOOGLE_CLIENT_ID. Runs in the browser only.
 */

export const CLASSROOM_CLIENT_ID = (
  import.meta.env["VITE_GOOGLE_CLIENT_ID"] as string | undefined
)?.trim();

const SCOPES = [
  "https://www.googleapis.com/auth/classroom.courses.readonly",
  "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
].join(" ");

type TokenClient = { requestAccessToken: () => void };
type Gis = {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (r: { access_token?: string; error?: string }) => void;
        error_callback: (e: { type?: string }) => void;
      }) => TokenClient;
    };
  };
};

let gis: Promise<Gis> | null = null;
/** Loads Google's sign-in script once. Call it early, so the pop-up opens straight from the tap. */
export function loadGoogle(): Promise<Gis> {
  gis ??= new Promise<Gis>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      const g = (window as { google?: Gis }).google;
      if (g?.accounts?.oauth2) resolve(g);
      else reject(new Error("Google sign-in didn't load."));
    };
    script.onerror = () => {
      gis = null;
      reject(new Error("Google sign-in couldn't load. Check your connection."));
    };
    document.head.appendChild(script);
  });
  return gis;
}

async function signIn(): Promise<string> {
  if (!CLASSROOM_CLIENT_ID) throw new Error("Google Classroom isn't set up for this app yet.");
  const g = await loadGoogle();
  return new Promise((resolve, reject) =>
    g.accounts.oauth2
      .initTokenClient({
        client_id: CLASSROOM_CLIENT_ID,
        scope: SCOPES,
        callback: (r) =>
          r.access_token
            ? resolve(r.access_token)
            : reject(new Error("Google didn't let DayFlow see your classes.")),
        error_callback: (e) =>
          reject(
            new Error(
              e.type === "popup_failed_to_open"
                ? "Allow pop-ups for DayFlow, then try again."
                : "Google sign-in was closed before it finished.",
            ),
          ),
      })
      .requestAccessToken(),
  );
}

async function get<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`https://classroom.googleapis.com/v1/${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (res.status === 401 || res.status === 403)
    throw new Error("Google Classroom said no. Tick both boxes when Google asks, then try again.");
  if (!res.ok)
    throw new Error(`Google Classroom didn't answer (error ${res.status}). Try again soon.`);
  return (await res.json()) as T;
}

type GDate = { year?: number; month?: number; day?: number };
type GTime = { hours?: number; minutes?: number };
export type CourseWork = { id: string; title?: string; dueDate?: GDate; dueTime?: GTime };

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Classroom gives due dates and times in UTC (a zero hour or minute is left out);
 * this puts one on the local clock. Null when there's no due date or it's already past.
 */
export function courseWorkDeadline(
  course: string,
  work: CourseWork,
  today: string,
): ParsedDeadline | null {
  const d = work.dueDate;
  if (!d?.year || !d.month || !d.day) return null;
  const t = work.dueTime;
  const at = t
    ? new Date(Date.UTC(d.year, d.month - 1, d.day, t.hours ?? 0, t.minutes ?? 0))
    : null;
  const date = at ? isoDate(at) : `${d.year}-${pad(d.month)}-${pad(d.day)}`;
  if (date < today) return null;
  return {
    title: `${course}: ${work.title?.trim() || "Assignment"}`.slice(0, 120),
    date,
    time: at ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : null,
    type: "assignment",
  };
}

/** Everything due from today in your active classes that you haven't handed in, soonest first. */
export async function readClassroom(today: string): Promise<ParsedDeadline[]> {
  const token = await signIn();
  const { courses = [] } = await get<{ courses?: { id: string; name: string }[] }>(
    "courses?studentId=me&courseStates=ACTIVE&pageSize=50",
    token,
  );
  // ponytail: first page of 50 per class, newest due dates first; page through if classes get bigger
  const perCourse = await Promise.allSettled(
    courses.map(async (c) => {
      const id = encodeURIComponent(c.id);
      const [work, handed] = await Promise.all([
        get<{ courseWork?: CourseWork[] }>(
          `courses/${id}/courseWork?orderBy=dueDate%20desc&pageSize=50`,
          token,
        ),
        get<{ studentSubmissions?: { courseWorkId: string }[] }>(
          `courses/${id}/courseWork/-/studentSubmissions?userId=me&states=TURNED_IN&states=RETURNED&pageSize=200`,
          token,
        ),
      ]);
      const done = new Set((handed.studentSubmissions ?? []).map((s) => s.courseWorkId));
      return (work.courseWork ?? [])
        .filter((w) => !done.has(w.id))
        .map((w) => courseWorkDeadline(c.name, w, today));
    }),
  );
  // a class you teach rather than take refuses this; only give up if every class did
  const failed = perCourse.find((r) => r.status === "rejected");
  if (failed && perCourse.every((r) => r.status === "rejected")) throw failed.reason;
  return perCourse
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((d): d is ParsedDeadline => d !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
}

import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { CalendarDays, GraduationCap, Mail, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { CALENDAR_STEPS } from "@/components/dayflow/ConnectSteps";
import { useUi } from "@/lib/api";
import type { ConnectedCalendar } from "@/lib/modes";

type Service = "google" | "outlook" | "classroom";
const SERVICES: Service[] = ["google", "outlook", "classroom"];

export const Route = createFileRoute("/_authenticated/connect")({
  // an explicit undefined replaces a bad value, which the router would otherwise keep as typed
  validateSearch: (search: Record<string, unknown>): { service?: Service | undefined } => ({
    service: SERVICES.includes(search["service"] as Service)
      ? (search["service"] as Service)
      : undefined,
  }),
  head: () => ({
    meta: [
      { title: "How to connect | DayFlow" },
      {
        name: "description",
        content: "Step by step: connect Google Calendar, Outlook and Google Classroom to DayFlow.",
      },
      { property: "og:title", content: "How to connect | DayFlow" },
      {
        property: "og:description",
        content: "Step by step: connect Google Calendar, Outlook and Google Classroom to DayFlow.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ConnectPage,
});

type Guide = {
  tab: string;
  title: string;
  icon: LucideIcon;
  summary: string;
  time: string;
  steps: ReactNode[];
  help: string[];
  privacy: string;
  action: { to: "/settings" | "/deadlines"; hash: string; label: string; manage?: string };
};

const GUIDES: Record<Service, Guide> = {
  google: {
    tab: "Google Calendar",
    title: "Google Calendar",
    icon: CalendarDays,
    summary:
      "Your Google Calendar events show up beside your plan on Today, This week and the month, and DayFlow plans around them.",
    time: "About 2 minutes",
    steps: [
      ...CALENDAR_STEPS.google,
      <>
        Come back to DayFlow, paste it into the Google Calendar card in Settings and tap Connect.
      </>,
    ],
    help: [
      "Use the secret address in iCal format. The public link and the embed code won't work.",
      "Google can take a few hours to show new or changed events at this address. DayFlow re-reads it when you open the app, at most every 10 minutes.",
      "Got an error? Copy the address again and check you have all of it.",
    ],
    privacy:
      "DayFlow only reads your calendar and never changes it. Keep the address private, because anyone who has it can see your calendar. If it's ever shared by mistake, reset it in Google Calendar and connect again.",
    action: {
      to: "/settings",
      hash: "google-calendar",
      label: "Paste the address in Settings",
      manage: "Manage in Settings",
    },
  },
  outlook: {
    tab: "Outlook",
    title: "Outlook Calendar",
    icon: Mail,
    summary:
      "Your Outlook events (work, school or personal) show up beside your plan, next to Google Calendar if you use both.",
    time: "About 2 minutes",
    steps: [
      ...CALENDAR_STEPS.outlook,
      <>
        Come back to DayFlow, paste it into the Outlook Calendar card in Settings and tap Connect.
      </>,
    ],
    help: [
      'Choose "Can view all details", or your events will only show up as "Busy".',
      "Copy the ICS link, not the HTML one.",
      'Don\'t see "Publish a calendar"? Work and school accounts often have it switched off. Ask your IT team, or use a personal Outlook calendar.',
      "Outlook can take a few hours to update a published calendar.",
    ],
    privacy:
      "DayFlow only reads your calendar and never changes it. Keep the link private, because anyone who has it can see the events you published. To cut off access, unpublish the calendar in Outlook and disconnect it in DayFlow.",
    action: {
      to: "/settings",
      hash: "outlook-calendar",
      label: "Paste the link in Settings",
      manage: "Manage in Settings",
    },
  },
  classroom: {
    tab: "Classroom",
    title: "Google Classroom",
    icon: GraduationCap,
    summary:
      "Turn your Classroom to-do list into deadlines. Each assignment gets its class in the title, and reminders the evening before and the morning it's due.",
    time: "About a minute, and nothing to sign in to",
    steps: [
      <>
        Open{" "}
        <a
          href="https://classroom.google.com"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          Google Classroom
        </a>{" "}
        and go to To-do, or to a class's Classwork.
      </>,
      <>Take a screenshot with the due dates showing. Scroll and take more if the list is long.</>,
      <>
        In DayFlow, open Deadlines, find the Google Classroom card and choose the screenshots. You
        can pick several at once.
      </>,
      <>Check the assignments DayFlow found, untick any you don't want, and add them.</>,
    ],
    help: [
      "Make sure the due dates are visible in the screenshot. The To-do page shows them beside each assignment.",
      "Lots of classes? Take a few screenshots as you scroll. You can choose up to 8 at once.",
      "Do it again whenever new work is posted. Anything already on your Deadlines board is skipped.",
    ],
    privacy:
      "The screenshots are only used to read the dates. They aren't kept in your DayFlow account.",
    action: { to: "/deadlines", hash: "classroom", label: "Add from Classroom" },
  },
};

function statusOf(service: Service, cal: ConnectedCalendar | null) {
  if (service === "classroom") return { label: "No sign-in needed", tone: "bg-sky/20 text-ink" };
  if (!cal) return { label: "Not connected", tone: "bg-line text-inksoft" };
  return cal.enabled
    ? { label: "Connected", tone: "bg-olive/12 text-olive" }
    : { label: "Connected, switched off", tone: "bg-amber/30 text-ink" };
}

function ConnectPage() {
  const { ui } = useUi();
  const navigate = useNavigate({ from: Route.fullPath });
  const { service = "google" } = Route.useSearch();
  const connected = { google: ui.calendar, outlook: ui.outlook, classroom: null } as const;
  const guide = GUIDES[service];
  const status = statusOf(service, connected[service]);

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Set up"
          title="How to connect"
          subtitle="Bring your calendars and Classroom work into DayFlow. Pick one to see the steps."
        />

        <div role="tablist" aria-label="Choose what to connect" className="grid grid-cols-3 gap-2">
          {SERVICES.map((key) => {
            const on = key === service;
            const g = GUIDES[key];
            const isConnected = key !== "classroom" && connected[key]?.enabled;
            return (
              <button
                key={key}
                role="tab"
                id={`tab-${key}`}
                aria-selected={on}
                aria-controls="connect-panel"
                onClick={() => navigate({ search: { service: key }, replace: true })}
                className={`flex flex-col items-center gap-1 rounded-2xl border-2 px-2 py-3 text-center text-[13px] font-semibold leading-tight transition-colors ${
                  on
                    ? "border-ink bg-ink text-cream"
                    : "border-line bg-cream text-ink hover:border-ink"
                }`}
              >
                <g.icon size={20} aria-hidden />
                {g.tab}
                {isConnected && (
                  <span
                    className={`text-[11px] font-medium ${on ? "text-cream/80" : "text-olive"}`}
                  >
                    Connected
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <section
          role="tabpanel"
          id="connect-panel"
          aria-labelledby={`tab-${service}`}
          className="rounded-2xl border border-line bg-cream shadow-card p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[20px] font-extrabold">{guide.title}</h2>
            <span className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ${status.tone}`}>
              {status.label}
            </span>
          </div>
          <p className="mt-2 text-[15px] leading-snug">{guide.summary}</p>
          <p className="mt-1 text-[13px] text-inksoft">{guide.time}</p>

          <h3 className="mt-5 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
            Steps
          </h3>
          <ol className="mt-2 list-decimal space-y-2 pl-5 text-[15px] leading-snug">
            {guide.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>

          <Link
            to={guide.action.to}
            hash={guide.action.hash}
            className="mt-5 inline-flex h-10 items-center rounded-full border border-ink bg-ink px-5 text-[14px] font-semibold text-cream"
          >
            {connected[service] && guide.action.manage ? guide.action.manage : guide.action.label}
          </Link>

          <h3 className="mt-6 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
            If it doesn't work
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[14px] leading-snug">
            {guide.help.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>

          <p className="mt-5 rounded-xl bg-paper p-3 text-[13px] leading-snug text-inksoft">
            {guide.privacy}
          </p>
        </section>

        <p className="text-[13px] text-inksoft">
          Have a whole year's calendar for school or work?{" "}
          <Link to="/year" className="font-semibold text-ink underline">
            Upload it on the Year calendar page.
          </Link>
        </p>
      </div>
    </AppShell>
  );
}

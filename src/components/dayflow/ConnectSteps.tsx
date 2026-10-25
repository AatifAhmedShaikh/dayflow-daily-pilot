import type { ReactNode } from "react";

const link = (href: string, label: string) => (
  <a href={href} target="_blank" rel="noreferrer" className="underline">
    {label}
  </a>
);

/** How to get each calendar's address: shown on the Settings cards and on How to connect. */
export const CALENDAR_STEPS: Record<"google" | "outlook", ReactNode[]> = {
  google: [
    <>
      Open {link("https://calendar.google.com/calendar/r/settings", "Google Calendar settings")} on
      a computer, or in your phone's browser with "Desktop site" turned on.
    </>,
    <>Under "Settings for my calendars", pick your calendar.</>,
    <>In "Integrate calendar", copy the "Secret address in iCal format".</>,
  ],
  outlook: [
    <>
      Open Outlook in a browser:{" "}
      {link(
        "https://outlook.office.com/calendar/options/calendar/SharedCalendars",
        "work or school",
      )}{" "}
      or {link("https://outlook.live.com/calendar/0/options/calendar/SharedCalendars", "personal")}.
    </>,
    <>Under "Publish a calendar", pick your calendar and "Can view all details", then Publish.</>,
    <>Copy the ICS link.</>,
  ],
};

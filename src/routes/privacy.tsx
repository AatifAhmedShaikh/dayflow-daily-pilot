import { createFileRoute } from "@tanstack/react-router";

import { LegalPage, LegalSection } from "@/components/dayflow/LegalPage";
import { AI_DAILY_LIMIT } from "@/lib/ai-limit";
import { LEGAL_READY, SITE_URL } from "@/lib/site";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy | DayFlow" },
      {
        name: "description",
        content:
          "What DayFlow stores, who handles it, when AI is used, and how to download or delete your data.",
      },
      // kept out of search until there's a contact address on it
      ...(LEGAL_READY ? [] : [{ name: "robots", content: "noindex" }]),
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/privacy` }],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage title="Privacy">
      <LegalSection title="The short version">
        <p>
          DayFlow is a planner. It stores what you put into it so it can show your day back to you.
          It has no adverts, it doesn't sell your data, and it doesn't use tracking or advertising
          cookies. You can download everything or delete your account at any time from Settings.
        </p>
      </LegalSection>

      <LegalSection title="What DayFlow stores">
        <ul>
          <li>
            <strong>Your account:</strong> your email address and name, or nothing but a guest
            session if you try it without an account. If you sign in with Google, Google tells
            DayFlow your name and email address.
          </li>
          <li>
            <strong>What you add:</strong> your fixed week, tasks, deadlines, goals, routines, focus
            sessions, reviews, special dates and settings.
          </li>
          <li>
            <strong>On this device only:</strong> if you choose it, there is no account and your
            plan is kept in your browser. None of it is sent to DayFlow, and clearing your browser's
            data removes it.
          </li>
          <li>
            <strong>About you, only if you say:</strong> what you do (student, teacher, working and
            so on) and your gender. Gender is optional and only sets how DayFlow refers to you; it
            is never sent to the AI or anyone else.
          </li>
          <li>
            <strong>Wellbeing and life tracking, only if you use it:</strong> mood and energy
            check-ins, sleep, water and exercise logs, journal entries and their photos, spending,
            bills and savings goals, meals and food logs, workouts, and a weight or fitness goal if
            you enter one. Some of this is sensitive, so only add what you're comfortable keeping
            here.
          </li>
          <li>
            <strong>Calendar links:</strong> a private Google or Outlook calendar address, if you
            paste one, so your events can show beside your plan.
          </li>
          <li>
            <strong>Your rough location:</strong> only if you switch on weather. It's rounded before
            it's saved.
          </li>
          <li>
            <strong>Reminders:</strong> if you allow notifications, the address your browser gives
            for sending them to this device.
          </li>
        </ul>
        <p>
          On your device, DayFlow keeps you signed in and remembers a few preferences using your
          browser's storage. A guest session is remembered with one cookie so you can come back to
          it. None of this is used to follow you around the web.
        </p>
      </LegalSection>

      <LegalSection title="When AI is used">
        <p>
          DayFlow uses an AI model for a few things, and only when you use them: Ask DayFlow,
          suggestions for your free time, and reading a photo or file you choose (a timetable,
          syllabus, calendar, deadline list, receipt, meal or workout screenshot).
        </p>
        <ul>
          <li>
            For Ask DayFlow and suggestions, the AI is sent what it needs to plan with: your fixed
            times, tasks, deadlines, weekly goals, priorities, first name, what you do, and your
            wake and sleep times. Suggestions also use your recent mood and energy check-ins and
            your sleep, water and exercise logs, if you keep them, so a tired day gets a lighter
            plan.
          </li>
          <li>For photo and file reading, the AI is sent that photo or file.</li>
          <li>
            Your journal, money and meal records are not sent to the AI, apart from a photo you ask
            it to read.
          </li>
          <li>
            Anything the AI proposes is checked by DayFlow and nothing changes in your plan until
            you accept it. AI answers can be wrong, so treat them as suggestions.
          </li>
          <li>
            AI use is limited per person (Ask DayFlow messages, and {AI_DAILY_LIMIT} photo reads or
            plans a day).
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Who else handles your data">
        <p>DayFlow relies on a small number of services to run. They process data on its behalf:</p>
        <ul>
          <li>
            <strong>Lovable</strong> hosts the app and its backend, and passes AI requests to the
            model provider. Lovable also records basic visit statistics for the site, such as page
            views, country and device type.
          </li>
          <li>
            <strong>Supabase</strong>, through Lovable's backend, stores the database, handles
            sign-in and holds journal photos.
          </li>
          <li>
            <strong>Google</strong> provides the AI models (Gemini), sign-in with Google if you
            choose it, and your Google Calendar if you link it.
          </li>
          <li>
            <strong>Microsoft</strong>, only if you link an Outlook calendar.
          </li>
          <li>
            <strong>Open-Meteo</strong> provides the forecast if you switch on weather. Your device
            asks it directly, using your rounded location.
          </li>
          <li>
            <strong>Your browser's notification service</strong> (run by Apple, Google or Mozilla)
            delivers reminders if you allow them.
          </li>
        </ul>
        <p>Your data is not sold and is not shared for advertising.</p>
      </LegalSection>

      <LegalSection title="Keeping it safe">
        <p>
          Every record is tied to your account, and the database only lets an account read and
          change its own records. Journal photos are stored privately, not at public addresses.
          Connections are encrypted. No system is perfectly secure, so please use a strong password
          that you don't use elsewhere.
        </p>
      </LegalSection>

      <LegalSection title="How long it's kept, and your choices">
        <ul>
          <li>Your data is kept until you delete it or delete your account.</li>
          <li>Deleted tasks wait in Recently deleted for 30 days, then go for good.</li>
          <li>
            <strong>Download my data</strong> in Settings gives you a file of everything DayFlow
            holds for you.
          </li>
          <li>
            <strong>Delete my account</strong> in Settings removes your account, your records and
            your journal photos for good.
          </li>
          <li>You can switch off notifications, weather and calendar links whenever you like.</li>
        </ul>
        <p>
          Depending on where you live, you may have legal rights to see, correct, move or erase your
          data, or to object to how it's used. The tools above cover most of these directly.
        </p>
      </LegalSection>

      <LegalSection title="Age">
        <p>
          DayFlow is not for children under 13, and isn't knowingly used to collect their data. If
          you're under the age at which you can agree to this in your country, ask a parent or
          guardian first.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>If this page changes in a way that matters, the date at the top changes.</p>
      </LegalSection>
    </LegalPage>
  );
}

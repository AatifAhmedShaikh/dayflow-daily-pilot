import { Link, createFileRoute } from "@tanstack/react-router";

import { LegalPage, LegalSection } from "@/components/dayflow/LegalPage";
import { LEGAL_READY, SITE_URL } from "@/lib/site";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms | DayFlow" },
      {
        name: "description",
        content: "The terms for using DayFlow, in plain words.",
      },
      ...(LEGAL_READY ? [] : [{ name: "robots", content: "noindex" }]),
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/terms` }],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage title="Terms">
      <LegalSection title="Using DayFlow">
        <p>
          DayFlow is a personal planner. By using it you agree to these terms and to the{" "}
          <Link to="/privacy" className="font-semibold underline">
            Privacy
          </Link>{" "}
          page. If you don't agree, please don't use it.
        </p>
        <p>You need to be 13 or older to use DayFlow.</p>
      </LegalSection>

      <LegalSection title="Your account">
        <ul>
          <li>
            Keep your password to yourself. You're responsible for what happens in your account.
          </li>
          <li>
            A guest session lives on one device. If you clear your browser or lose the device, it
            may not be possible to bring it back, so add an email to keep your progress.
          </li>
          <li>You can stop using DayFlow and delete your account at any time from Settings.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Your content">
        <p>
          What you put into DayFlow stays yours. You give DayFlow permission to store and process it
          only so the app can work for you. Don't upload anything you don't have the right to use,
          or anything unlawful.
        </p>
      </LegalSection>

      <LegalSection title="Fair use">
        <ul>
          <li>Don't try to get into other people's data or break the service.</li>
          <li>Don't use scripts to send large numbers of requests.</li>
          <li>
            AI features have limits per person, and DayFlow may limit or suspend accounts that
            misuse them.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Suggestions are not professional advice">
        <p>
          DayFlow's suggestions about your schedule, money, food, exercise, sleep and wellbeing are
          general guidance to help you plan. They are not medical, mental health, nutritional or
          financial advice. AI answers and anything read from a photo can be wrong, so check them
          before you rely on them. If you're worried about your health or safety, talk to a
          qualified professional or your local emergency services.
        </p>
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          DayFlow is provided as it is. It may change, have faults or be unavailable at times, and
          reminders can be late or missed, so don't rely on it alone for anything critical. Keep
          your own copy of anything important: Download my data in Settings gives you one. To the
          extent the law allows, DayFlow isn't liable for losses that come from using it. Nothing
          here takes away rights the law gives you.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          These terms may be updated. If a change matters, the date at the top changes. Carrying on
          using DayFlow after that means you accept the new terms.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

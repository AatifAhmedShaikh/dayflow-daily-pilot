import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { CONTACT_EMAIL, LEGAL_UPDATED } from "@/lib/site";

/** The plain page the Privacy and Terms texts sit on. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[760px] items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2 font-display text-lead font-extrabold">
            <img src="/logo.png" alt="" width={28} height={28} className="size-7" />
            DayFlow
          </Link>
          <nav aria-label="Legal" className="flex gap-4 text-body-sm text-inksoft">
            <Link to="/privacy" className="hover:text-ink">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-ink">
              Terms
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[760px] px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="text-display font-extrabold leading-[1.05]">{title}</h1>
        <p className="mt-2 text-body-sm text-inksoft">Last updated {LEGAL_UPDATED}</p>
        <div className="mt-8 space-y-8">{children}</div>
        {CONTACT_EMAIL && (
          <section className="mt-8">
            <h2 className="text-title font-bold">Contact</h2>
            <p className="mt-2 text-body leading-relaxed">
              Questions or requests about this page or your data:{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold underline">
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

/** One titled part of a legal page. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-title font-bold">{title}</h2>
      <div className="mt-2 space-y-3 text-body leading-relaxed [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
        {children}
      </div>
    </section>
  );
}

import { Check, GraduationCap, Sparkles, Timer } from "lucide-react";

/**
 * A static, animated picture of the Today screen for signed-out visitors.
 * Sample content only: nothing here reads or writes real data.
 */
export function DayPreview({ className = "" }: { className?: string }) {
  return (
    <div className={`relative mx-auto w-full max-w-[420px] ${className}`} aria-hidden>
      <div className="rounded-[28px] border border-line bg-cream p-4 shadow-soft sm:p-5">
        <p className="text-[12px] font-semibold text-olive">Tuesday, 4 November</p>
        <p className="mt-0.5 font-display text-[22px] font-extrabold leading-tight tracking-tight">
          Good morning, Sam
        </p>
        <p className="mt-1 text-[13px] text-inksoft">2 classes and 3 tasks left today.</p>

        <div className="mt-4 rounded-2xl border border-olive/25 bg-olive/10 p-4">
          <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-olive">
            <span className="size-2 rounded-full bg-olive animate-pulse-ring" />
            Right now
          </p>
          <p className="mt-1 text-[17px] font-extrabold leading-snug">Data Structures lecture</p>
          <p className="text-[12px] text-inksoft tnum">Until 11:00 · 35m left</p>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-olive/15">
            <div
              className="h-full w-[62%] rounded-full bg-olive animate-fill"
              style={{ "--d": "400ms" } as React.CSSProperties}
            />
          </div>
        </div>

        <ol className="mt-3 text-[13px]">
          <Row time="11:00" end="12:30">
            <div className="flex flex-1 items-center justify-between rounded-xl border border-dashed border-ink/20 px-3 py-1.5">
              <span className="text-inksoft">1h 30m free</span>
              <span className="font-semibold text-olive">Plan this time</span>
            </div>
          </Row>
          <li
            className="animate-rise py-2 pl-[54px]"
            style={{ "--d": "900ms" } as React.CSSProperties}
          >
            <div className="rounded-2xl border border-amber/70 bg-cream p-3 shadow-soft">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-inksoft">
                <Sparkles size={12} className="text-amber" />
                Suggestion · 11:10
              </p>
              <p className="mt-1 text-[14px] font-semibold">Gym: upper body, 50 min</p>
              <p className="mt-0.5 text-[12px] leading-snug text-inksoft">
                <span className="font-semibold text-ink">Why? </span>
                You're free until 12:30 and haven't trained since Saturday.
              </p>
              <div className="mt-2 flex gap-1.5">
                <span className="rounded-full bg-amber px-3 py-1 text-[11px] font-semibold text-ink">
                  Accept
                </span>
                <span className="rounded-full border border-ink/25 px-3 py-1 text-[11px] font-semibold">
                  Snooze
                </span>
              </div>
            </div>
          </li>
          <Row time="14:00" end="15:30">
            <Block colour="olive" title="DBMS lab" tag="Fixed" />
          </Row>
          <Row time="16:00" end="17:00">
            <Block colour="sky" title="Revise normalisation" tag="Revision" />
          </Row>
          <Row time="Any">
            <div className="flex flex-1 items-center gap-2 py-1">
              <span className="grid size-4 place-items-center rounded-full bg-olive text-cream">
                <Check size={11} strokeWidth={3} />
              </span>
              <span className="text-inksoft line-through">Submit OS assignment</span>
            </div>
          </Row>
        </ol>
      </div>

      <div
        className="absolute -right-2 top-16 hidden items-center gap-2 rounded-2xl border border-line bg-cream px-3 py-2 shadow-soft animate-float sm:flex min-[480px]:-right-8"
        style={{ "--d": "300ms" } as React.CSSProperties}
      >
        <span className="grid size-8 place-items-center rounded-xl bg-ink text-cream">
          <Timer size={16} />
        </span>
        <span className="leading-tight">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-inksoft">
            Focus
          </span>
          <span className="block text-[15px] font-extrabold tnum">24:59</span>
        </span>
      </div>

      <div
        className="absolute -bottom-5 -left-2 hidden items-center gap-2 rounded-2xl border border-line bg-cream px-3 py-2 shadow-soft animate-float sm:flex min-[480px]:-left-8"
        style={{ "--d": "1500ms" } as React.CSSProperties}
      >
        <span className="grid size-8 place-items-center rounded-xl bg-rose/15 text-rose">
          <GraduationCap size={16} />
        </span>
        <span className="leading-tight">
          <span className="block text-[13px] font-bold">DBMS exam in 4 days</span>
          <span className="block text-[11px] text-inksoft">3 of 5 revision sessions done</span>
        </span>
      </div>
    </div>
  );
}

function Row({ time, end, children }: { time: string; end?: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 border-b border-line py-2 last:border-b-0">
      <span className="w-[42px] shrink-0 pt-0.5 text-right text-[11px] leading-tight tnum">
        <span className="block font-semibold">{time}</span>
        {end && <span className="block text-inksoft">{end}</span>}
      </span>
      {children}
    </li>
  );
}

function Block({ colour, title, tag }: { colour: string; title: string; tag: string }) {
  return (
    <div
      data-colour={colour}
      className="category-chip flex flex-1 items-center justify-between rounded-lg px-3 py-1.5"
    >
      <span className="font-semibold">{title}</span>
      <span className="text-[11px] text-inksoft">{tag}</span>
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Wallet, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { Columns, Donut, Stat, seriesColour } from "@/components/dayflow/Charts";
import { EmptyState } from "@/components/dayflow/States";
import { useOwn, useOwnMutations, useUi, useUpdateUi } from "@/lib/api";
import { billsDue, dailyPace, monthSpending, savingsPlan, spendingTip } from "@/lib/life";
import { readReceipt } from "@/lib/life-ocr.functions";
import { EXPENSE_CATEGORIES } from "@/lib/life";
import { PhotoButton } from "@/components/dayflow/PhotoButton";
import type { MoneyPrefs } from "@/lib/modes";
import { FX_CURRENCIES, codeOf, converted, fxRate } from "@/lib/fx";
import { addDays, daysUntil, isoDate, longDate, parseISODate, shortDate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/money")({
  head: () => ({
    meta: [
      { title: "Money | DayFlow" },
      {
        name: "description",
        content: "Track spending against a budget, remember bills and save towards goals.",
      },
    ],
  }),
  component: MoneyPage,
});

const CATEGORIES = EXPENSE_CATEGORIES;
// the common symbols first, then every currency code this browser knows
const COMMON = ["₹", "$", "€", "£", "¥", "AED", "SGD"];
const CURRENCIES = (() => {
  try {
    const all = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.(
      "currency",
    );
    return [...COMMON, ...(all ?? []).filter((x) => !COMMON.includes(x))];
  } catch {
    return COMMON;
  }
})();

// each category keeps its colour from month to month; the rest share grey
const SLOTS = ["Food", "Groceries", "Travel", "Fun", "Shopping", "Bills", "Rent", "Study"];
const slotOf = (name: string) => (SLOTS.includes(name) ? SLOTS.indexOf(name) + 1 : null);
const RECENT = 6;

/** The budget month a day falls in, starting on `start` (1 = the calendar month). */
const monthOf = (iso: string, start = 1) => {
  const d = parseISODate(iso);
  const back = d.getDate() < start ? 1 : 0;
  return isoDate(new Date(d.getFullYear(), d.getMonth() - back, start));
};
const shiftMonth = (month: string, by: number) => {
  const d = parseISODate(month);
  return isoDate(new Date(d.getFullYear(), d.getMonth() + by, d.getDate()));
};
const monthName = (month: string) => {
  const d = parseISODate(month);
  if (d.getDate() === 1) return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return `${shortDate(month)} to ${shortDate(addDays(shiftMonth(month, 1), -1))}`;
};

function MoneyPage() {
  const today = isoDate();
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const money = ui.money;
  const c = money.currency;
  const fmt = (n: number) =>
    `${c}${Math.round(n * 100) / 100 === Math.round(n) ? Math.round(n).toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const [picked, setMonth] = useState<string | null>(null);
  const month = picked ?? monthOf(today, money.startDay);
  const next = shiftMonth(month, 1);
  const expenses = useOwn("expenses", {
    column: "date",
    from: shiftMonth(month, -1),
    to: addDays(shiftMonth(month, 1), -1),
  });
  const bills = useOwn("bills");
  const em = useOwnMutations("expenses");
  const bm = useOwnMutations("bills");
  const setMoney = (patch: Partial<MoneyPrefs>) =>
    updateUi.save((cur) => ({ money: { ...cur.money, ...patch } }));

  const spend = useMemo(
    () => monthSpending(expenses.data ?? [], month, money, next),
    [expenses.data, month, money, next],
  );
  const before = useMemo(
    () => monthSpending(expenses.data ?? [], shiftMonth(month, -1), money, month).total,
    [expenses.data, month, money],
  );
  // a payday budget month runs from its start day to the next, not with the calendar
  const period = { start: month, next };
  const plan = savingsPlan(money, spend.total, today, period);
  const tip = spendingTip(spend.categories, today, period);
  const spentToday = (expenses.data ?? [])
    .filter((e) => e.date === today)
    .reduce((s, e) => s + Number(e.amount), 0);
  const pace =
    money.daily === null
      ? null
      : dailyPace(money.daily, spend.total, spentToday, today, money.budget, period);
  const inMonth = (expenses.data ?? [])
    .filter((e) => e.date >= month && e.date < next)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const upcoming = billsDue(
    (bills.data ?? []).map((b) => ({ ...b, amount: Number(b.amount) })),
    today,
    30,
  );

  const isThisMonth = month === monthOf(today, money.startDay);
  // where unspent budget could go: the first savings goal that isn't reached yet
  const fundable = money.savings.find((g) => g.saved < g.target) ?? null;
  const lastDay = daysUntil(next, month);
  const daysSoFar = isThisMonth ? daysUntil(today, month) + 1 : lastDay;
  const days = Array.from({ length: lastDay }, (_, i) => {
    const date = addDays(month, i);
    const n = Number(date.slice(8, 10));
    return {
      key: date,
      label: shortDate(date),
      value: inMonth.filter((e) => e.date === date).reduce((s, e) => s + Number(e.amount), 0),
      tick: i === 0 || n === 1 || n % 7 === 0 ? String(n) : undefined,
    };
  });
  const biggest = days.reduce<(typeof days)[number] | null>(
    (b, d) => (d.value > (b?.value ?? 0) ? d : b),
    null,
  );
  // the dashed line: your own daily target, or the budget spread evenly over the month
  const pacePerDay = money.daily ?? (money.budget !== null ? money.budget / lastDay : null);
  // categories without a colour of their own share the grey "everything else" slice
  const slices = useMemo(() => {
    const own = spend.categories.filter((x) => x.spent > 0 && slotOf(x.name) !== null);
    const rest = spend.categories
      .filter((x) => x.spent > 0 && slotOf(x.name) === null)
      .reduce((s, x) => s + x.spent, 0);
    return [
      ...own.map((x) => ({
        key: x.name,
        label: x.name,
        value: x.spent,
        colour: seriesColour(slotOf(x.name)),
      })),
      ...(rest > 0
        ? [{ key: "rest", label: "Everything else", value: rest, colour: seriesColour(null) }]
        : []),
    ];
  }, [spend.categories]);
  const [allRecent, setAllRecent] = useState(false);

  // add an expense
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Food");
  const [note, setNote] = useState("");
  const [on, setOn] = useState(today);
  // spending in another currency is converted to yours at today's rate when added
  const home = codeOf(c);
  const [cur, setCur] = useState<string | null>(null);
  const spentIn = cur ?? home;
  const fx = useQuery({
    queryKey: ["fx", spentIn, home],
    enabled: spentIn !== home,
    staleTime: 6 * 60 * 60_000,
    retry: 1,
    queryFn: () => fxRate(spentIn, home),
  });

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow={monthName(month)}
          title="Money"
          subtitle="What you spend, the bills that come round, and what you're saving for."
          action={
            <div className="flex shrink-0 items-center gap-1.5">
              <DFButton
                variant="quiet"
                size="icon"
                aria-label="Earlier month"
                onClick={() => setMonth(shiftMonth(month, -1))}
              >
                <ChevronLeft size={18} aria-hidden />
              </DFButton>
              <DFButton
                variant="quiet"
                size="icon"
                aria-label="Later month"
                disabled={month >= monthOf(today, money.startDay)}
                onClick={() => setMonth(shiftMonth(month, 1))}
              >
                <ChevronRight size={18} aria-hidden />
              </DFButton>
            </div>
          }
        />

        <section className="hero p-5 sm:p-6" aria-label="This month">
          <div className="grid grid-cols-2 gap-x-5 gap-y-6 lg:grid-cols-4">
            <Stat
              label="Spent"
              value={fmt(spend.total)}
              note={
                before > 0
                  ? `${fmt(Math.abs(spend.total - before))} ${spend.total > before ? "more" : "less"} than ${money.startDay === 1 ? monthName(shiftMonth(month, -1)).split(" ")[0] : "the month before"}`
                  : "Nothing the month before"
              }
            />
            <Stat
              label="Budget"
              value={
                spend.left === null
                  ? "Not set"
                  : spend.left >= 0
                    ? `${fmt(spend.left)} left`
                    : `${fmt(-spend.left)} over`
              }
              tone={spend.left !== null && spend.left < 0 ? "bad" : undefined}
              note={
                money.budget === null
                  ? "Set one below"
                  : spend.left !== null && spend.left >= 0
                    ? `${fmt(spend.left)} left of ${fmt(money.budget)}`
                    : `${fmt(-(spend.left ?? 0))} over your ${fmt(money.budget)} budget`
              }
            >
              {money.budget !== null && (
                <div
                  className="meter mt-2"
                  role="progressbar"
                  aria-label="Budget used"
                  aria-valuenow={Math.round((spend.total / money.budget) * 100)}
                >
                  <div
                    className={spend.left !== null && spend.left < 0 ? "bg-rose" : "bg-olive"}
                    style={{ width: `${Math.min(100, (spend.total / money.budget) * 100)}%` }}
                  />
                </div>
              )}
            </Stat>
            <Stat
              label="A day, on average"
              value={fmt(Math.round(spend.total / daysSoFar))}
              note={isThisMonth ? `${fmt(spentToday)} today` : `Over ${daysSoFar} days`}
            />
            <Stat
              label="Bills, next 30 days"
              value={fmt(upcoming.reduce((s, u) => s + u.bill.amount, 0))}
              note={
                upcoming[0]
                  ? `${upcoming[0].bill.name} on ${shortDate(upcoming[0].date)}`
                  : "None coming up"
              }
            />
          </div>
          {spend.over.length > 0 && (
            <p className="mt-5 text-body-sm font-semibold text-rose">
              Over the limit on {spend.over.join(", ")}.
            </p>
          )}
        </section>

        <form
          className="card flex flex-wrap items-end gap-2 p-4"
          aria-label="Add spending"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(amount);
            if (!(n > 0)) return;
            if (spentIn !== home && !fx.data) {
              toast.error(
                fx.error?.message ?? "Getting today's exchange rate. Try again in a moment.",
              );
              return;
            }
            const entry =
              spentIn === home
                ? { amount: n, note: note.trim() || null }
                : converted(n, spentIn, fx.data!, note.trim() || null);
            em.save.mutate(
              { date: on, amount: entry.amount, category, note: entry.note },
              {
                onSuccess: () => {
                  toast.success(`${fmt(entry.amount)} on ${category} added.`);
                  setAmount("");
                  setNote("");
                },
              },
            );
          }}
        >
          {/* two fields under one heading, each with its own name */}
          <div>
            <span className="field-label" aria-hidden>
              Amount
            </span>
            <span className="flex">
              <select
                value={spentIn}
                onChange={(e) => setCur(e.target.value === home ? null : e.target.value)}
                aria-label="Currency"
                className="field w-[5.5rem] rounded-r-none border-r-0 px-2"
              >
                {[home, ...FX_CURRENCIES.filter((x) => x !== home)].map((x) => (
                  <option key={x} value={x}>
                    {x === home ? `${c} ${x}` : x}
                  </option>
                ))}
              </select>
              <input
                type="number"
                inputMode="decimal"
                min={0.01}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-label={`Amount in ${spentIn}`}
                className="field w-28 rounded-l-none"
              />
            </span>
            {spentIn !== home && (
              <span className="mt-1 block text-caption text-inksoft tnum">
                {fx.data
                  ? `${Number(amount) > 0 ? `≈ ${fmt(Math.round(Number(amount) * fx.data * 100) / 100)} · ` : ""}1 ${spentIn} = ${fx.data.toFixed(2)} ${home}`
                  : fx.isError
                    ? "No rate right now"
                    : "Getting today's rate…"}
              </span>
            )}
          </div>
          <label>
            <span className="field-label">On</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="field"
            >
              {CATEGORIES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="min-w-[10rem] flex-1">
            <span className="field-label">Note (optional)</span>
            <input
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Lunch with Ria"
              className="field w-full"
            />
          </label>
          <label>
            <span className="field-label">Date</span>
            <input
              type="date"
              value={on}
              max={today}
              onChange={(e) => setOn(e.target.value)}
              className="field"
            />
          </label>
          <DFButton type="submit" disabled={!(Number(amount) > 0)}>
            Add
          </DFButton>
          <PhotoButton
            label="Scan a receipt"
            onRead={async (images) => {
              const r = await readReceipt({ data: { images, today } });
              if (r.amount) setAmount(String(r.amount));
              setCategory(r.category);
              setNote(r.note ?? "");
              setOn(r.date);
              toast(
                r.amount
                  ? "Read it. Check the details, then Add."
                  : "Couldn't find a total, so check the amount.",
              );
            }}
          />
        </form>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="card p-5" aria-label="By category">
            <h2 className="text-lead font-bold">Where it went</h2>
            {spend.categories.some((x) => x.spent > 0) ? (
              <div className="mt-4 grid grid-cols-1 items-center gap-5 sm:grid-cols-[160px_minmax(0,1fr)] lg:grid-cols-1 xl:grid-cols-[160px_minmax(0,1fr)]">
                <Donut
                  label={`Spending by category in ${monthName(month)}`}
                  total={fmt(spend.total)}
                  format={fmt}
                  slices={slices}
                />
                <ul className="space-y-2.5">
                  {spend.categories.map((x) => (
                    <li key={x.name}>
                      <div className="flex items-center gap-2 text-body-sm">
                        <span
                          aria-hidden
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ background: seriesColour(slotOf(x.name)) }}
                        />
                        <span className="min-w-0 flex-1 truncate font-semibold">{x.name}</span>
                        <span className="tnum text-inksoft">
                          {spend.total > 0 ? `${Math.round((x.spent / spend.total) * 100)}%` : ""}
                        </span>
                        <span className="shrink-0 text-right tnum">
                          {fmt(x.spent)}
                          {x.limit !== null && (
                            <span className="text-inksoft"> / {fmt(x.limit)}</span>
                          )}
                        </span>
                      </div>
                      {x.limit !== null && (
                        <div className="meter mt-1 ml-[18px] !h-1.5">
                          <div
                            className={x.spent > x.limit ? "bg-rose" : "bg-olive"}
                            style={{ width: `${Math.min(100, (x.spent / x.limit) * 100)}%` }}
                          />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-2 text-body-sm text-inksoft">Nothing spent this month yet.</p>
            )}
          </section>

          <section className="card p-5" aria-label="Day by day">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lead font-bold">Day by day</h2>
              {biggest && (
                <p className="text-meta text-inksoft tnum">
                  Biggest: {fmt(biggest.value)} on {biggest.label}
                </p>
              )}
            </div>
            <div className="mt-6">
              <Columns
                label={`Spending each day in ${monthName(month)}`}
                columns={days}
                format={fmt}
                highlight={isThisMonth ? today : undefined}
                target={pacePerDay}
                targetLabel={
                  pacePerDay
                    ? `${money.daily !== null ? "Daily target" : "Even pace"} ${fmt(Math.round(pacePerDay))}`
                    : undefined
                }
              />
            </div>
          </section>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="card p-5" aria-label="Spending this month">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-lead font-bold">Recent</h2>
              {inMonth.length > RECENT && (
                <button
                  type="button"
                  onClick={() => setAllRecent(!allRecent)}
                  className="text-meta font-semibold text-inksoft hover:text-ink"
                >
                  {allRecent ? "Show less" : `All ${inMonth.length}`}
                </button>
              )}
            </div>
            {inMonth.length ? (
              <ul className="mt-2 divide-y divide-line">
                {(allRecent ? inMonth : inMonth.slice(0, RECENT)).map((x) => (
                  <li key={x.id} className="flex items-center gap-3 py-2 text-body-sm">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: seriesColour(slotOf(x.category)) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{x.note || x.category}</span>
                      <span className="block truncate text-meta text-inksoft">
                        {x.note ? `${x.category} · ` : ""}
                        {shortDate(x.date)}
                      </span>
                    </span>
                    <span className="font-semibold tnum">{fmt(Number(x.amount))}</span>
                    <button
                      type="button"
                      aria-label={`Delete ${fmt(Number(x.amount))} on ${x.category}`}
                      onClick={() => em.remove.mutate(x.id)}
                      className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
                    >
                      <X size={15} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={Wallet} title="Nothing logged this month">
                Add what you spend above and the month adds itself up.
              </EmptyState>
            )}
          </section>

          <section className="card p-5" aria-label="Bills">
            <h2 className="text-lead font-bold">Bills</h2>
            <p className="text-meta text-inksoft">
              You'll get a reminder the evening before each one.
            </p>
            <ul className="mt-3 divide-y divide-line">
              {(bills.data ?? []).map((b) => {
                const next = upcoming.find((u) => u.bill.id === b.id);
                return (
                  <li key={b.id} className="flex items-center gap-2 py-2 text-body-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        {b.name} · {fmt(Number(b.amount))}
                      </span>
                      <span className="block text-meta text-inksoft">
                        Day {b.day} each month{next ? ` · next ${longDate(next.date)}` : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Delete ${b.name}`}
                      onClick={() => bm.remove.mutate(b.id)}
                      className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
                    >
                      <X size={15} aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
            <AddBill
              currency={c}
              onAdd={(row) =>
                bm.save.mutate(row, { onSuccess: () => toast.success(`${row.name} added.`) })
              }
            />
          </section>
        </div>

        {isThisMonth && (plan.goals.length > 0 || plan.allowance !== null || tip || pace) && (
          <section className="card space-y-2 p-5" aria-label="Suggestions">
            <h2 className="text-lead font-bold">Suggestions</h2>
            {plan.allowance !== null && money.budget !== null && (
              <p className="text-body-sm">
                {plan.allowance > 0 ? (
                  <>
                    <strong className="tnum">{fmt(money.budget - spend.total)}</strong> of your{" "}
                    {fmt(money.budget)} budget is left for the next {plan.daysLeft}{" "}
                    {plan.daysLeft === 1 ? "day" : "days"}
                    {plan.saving > 0
                      ? `. After ${fmt(Math.ceil(plan.saving))} a day for your goals, that's about `
                      : ", about "}
                    <strong className="tnum">{fmt(Math.floor(plan.allowance))}</strong> a day
                    {plan.saving > 0 ? " to spend" : ""}.
                  </>
                ) : (
                  <>
                    This month's budget is used up
                    {plan.saving > 0 ? " once your savings are put aside" : ""}. Easy days from here
                    help.
                  </>
                )}
              </p>
            )}
            {pace && money.daily !== null && (
              <>
                {pace.left >= 0 ? (
                  <p className="text-body-sm">
                    Today: <strong className="tnum">{fmt(spentToday)}</strong> of your{" "}
                    {fmt(money.daily)} a day, so {fmt(pace.left)} to go.
                  </p>
                ) : (
                  <p className="text-body-sm font-semibold text-rose">
                    Today is {fmt(-pace.left)} over your {fmt(money.daily)} a day.{" "}
                    {pace.oneDayFix
                      ? "A lighter day tomorrow evens it out."
                      : "If it was a one-off, keep the next few days light."}
                  </p>
                )}
                {pace.spare !== null && (
                  <p className="text-body-sm">
                    {pace.spare >= 0
                      ? `Keeping to ${fmt(money.daily)} a day leaves about ${fmt(Math.floor(pace.spare))} of the budget unspent this month${
                          fundable ? `, which could go to ${fundable.title}` : " to save"
                        }.`
                      : `At ${fmt(money.daily)} a day you'd end the month ${fmt(Math.ceil(-pace.spare))} over budget.${
                          plan.allowance !== null && plan.allowance > 0
                            ? ` About ${fmt(Math.floor(plan.allowance))} a day keeps you within it.`
                            : ""
                        }`}
                  </p>
                )}
              </>
            )}
            {spend.total === 0 && daysSoFar >= 7 ? (
              <p className="text-body-sm text-inksoft">
                Nothing is logged this month yet. Log what you spend, and these numbers stay true.
              </p>
            ) : (
              pace &&
              money.daily !== null &&
              pace.avg !== null && (
                <p className="text-body-sm">
                  You've averaged <span className="tnum">{fmt(Math.round(pace.avg))}</span> a day
                  this month
                  {pace.monthly > 0
                    ? `. Sticking to ${fmt(money.daily)} a day would save about ${fmt(pace.monthly)} a month.`
                    : ", within your target."}
                </p>
              )
            )}
            {plan.goals.map((g) => (
              <p key={g.id} className="text-body-sm">
                {g.days > 0 ? (
                  <>
                    For <strong>{g.title}</strong>, put aside{" "}
                    <strong className="tnum">{fmt(Math.ceil(g.perDay))}</strong> a day (
                    <span className="tnum">{fmt(Math.ceil(g.perDay * 7))}</span> a week) to have{" "}
                    {fmt(g.left)} more in {g.days} days.
                  </>
                ) : (
                  <>
                    <strong>{g.title}</strong>'s date has passed with {fmt(g.left)} to go. To get
                    there in a year, put aside about{" "}
                    <strong className="tnum">{fmt(Math.ceil(g.left / 12))}</strong> a month (
                    <span className="tnum">{fmt(Math.ceil(g.left / 365))}</span> a day), or pick a
                    new date under Saving for.
                  </>
                )}
              </p>
            ))}
            {tip && (
              <p className="text-body-sm text-inksoft">
                {tip.replace(/about (\d+)/, (_, n) => `about ${fmt(Number(n))}`)}
              </p>
            )}
          </section>
        )}

        <YearOfSpending month={month} money={money} fmt={fmt} onPick={setMonth} />

        <Savings money={money} fmt={fmt} onChange={(savings) => setMoney({ savings })} />

        <section
          className="card grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-5"
          aria-label="Money settings"
        >
          <label>
            <span className="field-label">Currency</span>
            <select
              value={c}
              onChange={(e) => setMoney({ currency: e.target.value })}
              className="field w-full"
            >
              {/* a currency set before that isn't listed stays selectable */}
              {(CURRENCIES.includes(c) ? CURRENCIES : [c, ...CURRENCIES]).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label">Budget month starts on</span>
            <select
              value={money.startDay}
              onChange={(e) => {
                setMonth(null);
                setMoney({ startDay: Number(e.target.value) });
              }}
              className="field w-full"
            >
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "The 1st (calendar month)" : `Day ${d}, such as payday`}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label">Monthly budget</span>
            <input
              type="number"
              min={0}
              defaultValue={money.budget ?? ""}
              onBlur={(e) =>
                setMoney({ budget: Number(e.target.value) > 0 ? Number(e.target.value) : null })
              }
              placeholder="No budget"
              className="field w-full"
            />
          </label>
          <label>
            <span className="field-label">Daily spending target</span>
            <input
              type="number"
              min={0}
              defaultValue={money.daily ?? ""}
              onBlur={(e) =>
                setMoney({ daily: Number(e.target.value) > 0 ? Number(e.target.value) : null })
              }
              placeholder="No target"
              className="field w-full"
            />
          </label>
          <LimitEditor money={money} onChange={(limits) => setMoney({ limits })} />
        </section>
      </div>
    </AppShell>
  );
}

function AddBill({
  currency,
  onAdd,
}: {
  currency: string;
  onAdd: (row: { name: string; amount: number; day: number; active: boolean }) => void;
}) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("");
  const dayN = Number(day);
  const okDay = Number.isInteger(dayN) && dayN >= 1 && dayN <= 31;
  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || !okDay) return;
        onAdd({ name: name.trim(), amount: Number(amount) || 0, day: dayN, active: true });
        setName("");
        setAmount("");
        setDay("");
      }}
    >
      <input
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        placeholder="Phone bill"
        aria-label="Bill name"
        className="field-sm min-w-0 basis-full sm:basis-auto sm:flex-1"
      />
      <input
        type="number"
        min={0}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder={`${currency}0`}
        aria-label="Bill amount"
        className="field-sm w-24"
      />
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={31}
        value={day}
        onChange={(e) => setDay(e.target.value)}
        placeholder="Due day (1 to 31)"
        aria-label="Due day of the month"
        className="field-sm w-40"
      />
      <DFButton size="sm" variant="outline" type="submit" disabled={!name.trim() || !okDay}>
        Add bill
      </DFButton>
    </form>
  );
}

function LimitEditor({
  money,
  onChange,
}: {
  money: MoneyPrefs;
  onChange: (l: Record<string, number>) => void;
}) {
  const [cat, setCat] = useState("Food");
  return (
    <label>
      <span className="field-label">Limit for a category</span>
      <span className="flex gap-2">
        <select
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          aria-label="Category"
          className="field min-w-0 flex-1"
        >
          {CATEGORIES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <input
          key={cat}
          type="number"
          min={0}
          defaultValue={money.limits[cat] ?? ""}
          onBlur={(e) => {
            const n = Number(e.target.value);
            const next = { ...money.limits };
            if (n > 0) next[cat] = n;
            else delete next[cat];
            onChange(next);
          }}
          placeholder="No limit"
          aria-label={`Monthly limit for ${cat}`}
          className="field w-24"
        />
      </span>
    </label>
  );
}

function Savings({
  money,
  fmt,
  onChange,
}: {
  money: MoneyPrefs;
  fmt: (n: number) => string;
  onChange: (s: MoneyPrefs["savings"]) => void;
}) {
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [by, setBy] = useState("");
  const [adding, setAdding] = useState<Record<string, string>>({});
  return (
    <section className="card p-5" aria-label="Saving for">
      <h2 className="text-lead font-bold">Saving for</h2>
      <ul className="mt-3 space-y-3">
        {money.savings.map((s) => (
          <li key={s.id}>
            <div className="flex items-center justify-between gap-2 text-body-sm">
              <span className="font-semibold">{s.title}</span>
              <span className="tnum text-inksoft">
                {fmt(s.saved)} of {fmt(s.target)}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink/8">
              <div
                className="h-full rounded-full bg-olive"
                style={{ width: `${Math.min(100, (s.saved / s.target) * 100)}%` }}
              />
            </div>
            <label className="mt-2 flex items-center gap-2 text-meta text-inksoft">
              By
              <input
                type="date"
                value={s.by ?? ""}
                min={isoDate()}
                onChange={(e) =>
                  onChange(
                    money.savings.map((x) =>
                      x.id === s.id
                        ? {
                            id: x.id,
                            title: x.title,
                            target: x.target,
                            saved: x.saved,
                            // clearing the date leaves the goal with none
                            ...(e.target.value ? { by: e.target.value } : {}),
                          }
                        : x,
                    ),
                  )
                }
                aria-label={`Date for ${s.title}`}
                className="field-sm w-40"
              />
              {!s.by && <span>No date yet</span>}
            </label>
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(adding[s.id]);
                if (!n) return;
                onChange(
                  money.savings.map((x) =>
                    x.id === s.id ? { ...x, saved: Math.max(0, x.saved + n) } : x,
                  ),
                );
                setAdding({ ...adding, [s.id]: "" });
                if (s.saved < s.target && s.saved + n >= s.target)
                  toast.success(`You reached ${s.title}.`);
              }}
            >
              <input
                type="number"
                value={adding[s.id] ?? ""}
                onChange={(e) => setAdding({ ...adding, [s.id]: e.target.value })}
                placeholder="Add, or -100 to take out"
                aria-label={`Add to ${s.title}`}
                className="field-sm min-w-0 flex-1"
              />
              <DFButton size="sm" variant="outline" type="submit">
                Save
              </DFButton>
              <button
                type="button"
                aria-label={`Delete ${s.title}`}
                onClick={() => onChange(money.savings.filter((x) => x.id !== s.id))}
                className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
              >
                <X size={15} aria-hidden />
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(target);
          if (!title.trim() || !(n > 0)) return;
          onChange([
            ...money.savings,
            {
              id: crypto.randomUUID(),
              title: title.trim(),
              target: n,
              saved: 0,
              ...(by ? { by } : {}),
            },
          ]);
          setTitle("");
          setTarget("");
          setBy("");
        }}
      >
        <input
          value={title}
          maxLength={60}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New laptop"
          aria-label="Saving for"
          className="field-sm min-w-0 basis-full sm:basis-auto sm:flex-1"
        />
        <input
          type="number"
          min={1}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="Target"
          aria-label="Target amount"
          className="field-sm w-28"
        />
        <label className="flex items-center gap-2 text-meta text-inksoft">
          By (optional)
          <input
            type="date"
            value={by}
            min={isoDate()}
            onChange={(e) => setBy(e.target.value)}
            aria-label="By when (optional)"
            className="field-sm w-40"
          />
        </label>
        <DFButton
          size="sm"
          variant="outline"
          type="submit"
          disabled={!title.trim() || !(Number(target) > 0)}
        >
          Add goal
        </DFButton>
      </form>
    </section>
  );
}

/** The twelve budget months up to the one shown, as bars; tap one to open it. */
function YearOfSpending({
  month,
  money,
  fmt,
  onPick,
}: {
  month: string;
  money: MoneyPrefs;
  fmt: (n: number) => string;
  onPick: (month: string) => void;
}) {
  const first = shiftMonth(month, -11);
  const year = useOwn("expenses", {
    column: "date",
    from: first,
    to: addDays(shiftMonth(month, 1), -1),
  });
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(first, i)).map((m) => ({
    m,
    total: monthSpending(year.data ?? [], m, money, shiftMonth(m, 1)).total,
  }));
  const top = Math.max(1, ...months.map((x) => x.total));
  const spent = months.filter((x) => x.total > 0);
  if (!spent.length) return null;
  const average = spent.reduce((s, x) => s + x.total, 0) / spent.length;
  return (
    <section className="card p-5" aria-label="The last twelve months">
      <h2 className="text-lead font-bold">The last twelve months</h2>
      <p className="mt-1 text-meta text-inksoft">
        {fmt(spent.reduce((s, x) => s + x.total, 0))} in all, about {fmt(average)} a month when you
        spent anything.
      </p>
      <ol className="mt-3 space-y-1">
        {months.map(({ m, total }) => (
          <li key={m}>
            <button
              type="button"
              onClick={() => onPick(m)}
              aria-current={m === month ? "true" : undefined}
              className="flex w-full items-center gap-3 rounded-md px-1 py-0.5 text-left text-meta hover:bg-ink/5"
            >
              <span className={`w-20 shrink-0 ${m === month ? "font-bold" : ""}`}>
                {parseISODate(m).toLocaleDateString("en-GB", { month: "short", year: "2-digit" })}
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink/8">
                <span
                  className="block h-full rounded-full bg-olive"
                  style={{ width: `${(total / top) * 100}%` }}
                />
              </span>
              <span className="w-24 shrink-0 text-right tnum">{total ? fmt(total) : "None"}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

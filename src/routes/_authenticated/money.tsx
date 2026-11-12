import { createFileRoute } from "@tanstack/react-router";
import { Wallet, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState } from "@/components/dayflow/States";
import { useOwn, useOwnMutations, useUi, useUpdateUi } from "@/lib/api";
import { billsDue, dailyPace, monthSpending, savingsPlan, spendingTip } from "@/lib/life";
import { readReceipt } from "@/lib/life-ocr.functions";
import { EXPENSE_CATEGORIES } from "@/lib/life";
import { PhotoButton } from "@/components/dayflow/PhotoButton";
import type { MoneyPrefs } from "@/lib/modes";
import { addDays, isoDate, longDate, parseISODate } from "@/lib/time";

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
const CURRENCIES = ["₹", "$", "€", "£", "¥", "AED", "SGD"];

const monthOf = (iso: string) => `${iso.slice(0, 7)}-01`;
const shiftMonth = (month: string, by: number) => {
  const d = parseISODate(month);
  return isoDate(new Date(d.getFullYear(), d.getMonth() + by, 1));
};
const monthName = (month: string) =>
  parseISODate(month).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

function MoneyPage() {
  const today = isoDate();
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const money = ui.money;
  const c = money.currency;
  const fmt = (n: number) =>
    `${c}${Math.round(n * 100) / 100 === Math.round(n) ? Math.round(n).toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const [month, setMonth] = useState(monthOf(today));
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
    () => monthSpending(expenses.data ?? [], month, money),
    [expenses.data, month, money],
  );
  const before = useMemo(
    () => monthSpending(expenses.data ?? [], shiftMonth(month, -1), money).total,
    [expenses.data, month, money],
  );
  const plan = savingsPlan(money, spend.total, today);
  const tip = spendingTip(spend.categories, today);
  const spentToday = (expenses.data ?? [])
    .filter((e) => e.date === today)
    .reduce((s, e) => s + Number(e.amount), 0);
  const pace =
    money.daily === null
      ? null
      : dailyPace(money.daily, spend.total, spentToday, today, money.budget);
  const inMonth = (expenses.data ?? [])
    .filter((e) => e.date.slice(0, 7) === month.slice(0, 7))
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const upcoming = billsDue(
    (bills.data ?? []).map((b) => ({ ...b, amount: Number(b.amount) })),
    today,
    30,
  );

  // add an expense
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Food");
  const [note, setNote] = useState("");
  const [on, setOn] = useState(today);

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Track"
          title="Money"
          subtitle="What you spend, the bills that come round, and what you're saving for."
        />

        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setMonth(shiftMonth(month, -1))}>
            ← Earlier
          </DFButton>
          <span className="text-lead font-bold">{monthName(month)}</span>
          {month < monthOf(today) && (
            <DFButton variant="quiet" size="sm" onClick={() => setMonth(shiftMonth(month, 1))}>
              Later →
            </DFButton>
          )}
        </div>

        <section className="card rounded-3xl p-6" aria-label="This month">
          <p className="caps text-olive">Spent</p>
          <p className="mt-1 font-display text-display font-extrabold tnum">{fmt(spend.total)}</p>
          <p className="text-body-sm text-inksoft tnum">
            {before > 0
              ? `${spend.total > before ? "More" : "Less"} than ${monthName(shiftMonth(month, -1))} (${fmt(before)}).`
              : "Nothing logged the month before to compare with."}
          </p>
          {money.budget !== null && (
            <>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-line">
                <div
                  className={`h-full rounded-full ${spend.left !== null && spend.left < 0 ? "bg-rose" : "bg-olive"}`}
                  style={{ width: `${Math.min(100, (spend.total / money.budget) * 100)}%` }}
                />
              </div>
              <p className="mt-1 text-meta text-inksoft tnum">
                {spend.left !== null && spend.left >= 0
                  ? `${fmt(spend.left)} left of ${fmt(money.budget)}`
                  : `${fmt(-(spend.left ?? 0))} over your ${fmt(money.budget)} budget`}
              </p>
            </>
          )}
          {spend.over.length > 0 && (
            <p className="mt-2 text-body-sm font-semibold text-rose">
              Over the limit on {spend.over.join(", ")}.
            </p>
          )}
        </section>

        {month === monthOf(today) &&
          (plan.goals.length > 0 || plan.allowance !== null || tip || pace) && (
            <section className="card space-y-2 p-5" aria-label="Suggestions">
              <h2 className="text-lead font-bold">Suggestions</h2>
              {plan.allowance !== null && (
                <p className="text-body-sm">
                  {plan.allowance > 0 ? (
                    <>
                      You can spend about{" "}
                      <strong className="tnum">{fmt(Math.floor(plan.allowance))}</strong> a day for
                      the rest of the month
                      {plan.saving > 0
                        ? " and still put aside what your goals need"
                        : " and stay within budget"}
                      .
                    </>
                  ) : (
                    <>
                      This month's budget is used up
                      {plan.saving > 0 ? " once your savings are put aside" : ""}. Easy days from
                      here help.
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
                  {pace.avg !== null && (
                    <p className="text-body-sm">
                      You've averaged <span className="tnum">{fmt(Math.round(pace.avg))}</span> a
                      day this month
                      {pace.monthly > 0
                        ? `. Sticking to ${fmt(money.daily)} a day would save about ${fmt(pace.monthly)} a month.`
                        : ", within your target."}
                    </p>
                  )}
                  {pace.spare !== null && (
                    <p className="text-body-sm">
                      {pace.spare >= 0
                        ? `Keep to it and about ${fmt(Math.floor(pace.spare))} of your budget is left to save this month.`
                        : `At ${fmt(money.daily)} a day you'd end the month ${fmt(Math.ceil(-pace.spare))} over budget.${
                            plan.allowance !== null && plan.allowance > 0
                              ? ` About ${fmt(Math.floor(plan.allowance))} a day keeps you within it.`
                              : ""
                          }`}
                    </p>
                  )}
                </>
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
                      <strong>{g.title}</strong> is past its date with {fmt(g.left)} to go. Pick a
                      new date for it under Saving for to get a daily amount.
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

        <form
          className="card flex flex-wrap items-end gap-2 p-4"
          aria-label="Add spending"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(amount);
            if (!(n > 0)) return;
            em.save.mutate(
              { date: on, amount: n, category, note: note.trim() || null },
              {
                onSuccess: () => {
                  toast.success(`${fmt(n)} on ${category} added.`);
                  setAmount("");
                  setNote("");
                },
              },
            );
          }}
        >
          <label>
            <span className="field-label">Amount ({c})</span>
            <input
              type="number"
              inputMode="decimal"
              min={0.01}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="field w-32"
            />
          </label>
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
            <h2 className="text-lead font-bold">By category</h2>
            {spend.categories.length ? (
              <ul className="mt-3 space-y-3">
                {spend.categories.map((x) => (
                  <li key={x.name}>
                    <div className="flex items-center justify-between gap-2 text-body-sm">
                      <span className="font-semibold">{x.name}</span>
                      <span className="tnum text-inksoft">
                        {fmt(x.spent)}
                        {x.limit !== null && ` of ${fmt(x.limit)}`}
                      </span>
                    </div>
                    {x.limit !== null && (
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                        <div
                          className={`h-full rounded-full ${x.spent > x.limit ? "bg-rose" : "bg-olive"}`}
                          style={{ width: `${Math.min(100, (x.spent / x.limit) * 100)}%` }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-body-sm text-inksoft">Nothing spent this month yet.</p>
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

        <Savings money={money} fmt={fmt} onChange={(savings) => setMoney({ savings })} />

        <section className="card p-5" aria-label="Spending this month">
          <h2 className="text-lead font-bold">Spending in {monthName(month)}</h2>
          {inMonth.length ? (
            <ul className="mt-2 divide-y divide-line">
              {inMonth.map((x) => (
                <li key={x.id} className="flex items-center gap-2 py-2 text-body-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      {fmt(Number(x.amount))} · {x.category}
                    </span>
                    <span className="block truncate text-meta text-inksoft">
                      {longDate(x.date)}
                      {x.note ? ` · ${x.note}` : ""}
                    </span>
                  </span>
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

        <section
          className="card grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4"
          aria-label="Money settings"
        >
          <label>
            <span className="field-label">Currency</span>
            <select
              value={c}
              onChange={(e) => setMoney({ currency: e.target.value })}
              className="field w-full"
            >
              {CURRENCIES.map((x) => (
                <option key={x}>{x}</option>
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
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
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

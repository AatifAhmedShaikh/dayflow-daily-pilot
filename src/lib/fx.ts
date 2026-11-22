/**
 * Spending in another currency, turned into your own at today's rate. Rates come from the
 * European Central Bank through Frankfurter, which is only ever sent the two currency codes.
 */

// the symbols DayFlow's money settings use, as the codes rates are published under
const CODES: Record<string, string> = { "₹": "INR", $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY" };
export const codeOf = (currency: string) => CODES[currency] ?? currency.toUpperCase();

/** Currencies with a published daily rate. */
export const FX_CURRENCIES = [
  "INR",
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "SGD",
  "AUD",
  "CAD",
  "CHF",
  "CNY",
  "HKD",
  "NZD",
  "THB",
  "MYR",
  "IDR",
  "PHP",
  "KRW",
  "ZAR",
  "SEK",
  "NOK",
  "DKK",
  "BRL",
  "MXN",
  "TRY",
];

/** How many of `to` one `from` buys today. */
export async function fxRate(from: string, to: string): Promise<number> {
  if (from === to) return 1;
  if (!FX_CURRENCIES.includes(from) || !FX_CURRENCIES.includes(to))
    throw new Error(`There's no daily rate for ${FX_CURRENCIES.includes(from) ? to : from}.`);
  const res = await fetch(`https://api.frankfurter.dev/v1/latest?from=${from}&to=${to}`, {
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const rate = res?.ok
    ? ((await res.json()) as { rates?: Record<string, number> }).rates?.[to]
    : undefined;
  if (typeof rate !== "number" || !(rate > 0))
    throw new Error("Couldn't get today's exchange rate. Enter it in your own currency for now.");
  return rate;
}

/** An amount in another currency as one in yours, and the note that keeps the original. */
export function converted(amount: number, from: string, rate: number, note: string | null) {
  const original = `${from} ${amount.toLocaleString("en", { maximumFractionDigits: 2 })}`;
  return {
    amount: Math.round(amount * rate * 100) / 100,
    note: note ? `${original} · ${note}` : original,
  };
}

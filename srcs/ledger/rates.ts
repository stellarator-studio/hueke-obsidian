// Reference rates the plugin carries, so that a value can always be worked out: used only when
// neither the ledger nor the fallback prices give a way to convert, and never written to the
// ledger. They are rough, of about mid-2025, each in US dollars; Core joins them with the
// ledger's prices into a path (hueke docs/core/valuation.md, "Price tables").

import { compareText, type PriceEntry } from "@hueke/hueke";

/** When the reference rates are of, roughly. */
export const REFERENCE_DATE = "2025-06";

/** Units of each currency one US dollar buys, roughly. */
const PER_DOLLAR: Readonly<Record<string, string>> = {
  AUD: "1.53",
  CAD: "1.37",
  CHF: "0.8",
  CNY: "7.18",
  EUR: "0.87",
  GBP: "0.74",
  HKD: "7.85",
  IDR: "16300",
  INR: "85.5",
  JPY: "145",
  KRW: "1380",
  MOP: "8.08",
  MYR: "4.25",
  // The New Taiwan dollar, under either code a ledger may use.
  NTD: "30",
  TWD: "30",
  NZD: "1.68",
  PHP: "56.5",
  SGD: "1.28",
  THB: "32.5",
  VND: "26000",
};

/** The reference rates as a price table: one US dollar in each currency. */
export const REFERENCE_RATES: readonly PriceEntry[] = Object.entries(PER_DOLLAR)
  .sort(([a], [b]) => compareText(a, b))
  .map(([quote, unitPrice]) => ({ commodity: "USD", quote, unitPrice }));

const pairOf = (e: { readonly commodity: string; readonly quote: string }): string =>
  [e.commodity, e.quote].sort(compareText).join(" ");

/**
 * The fallback prices, then the reference rates of the pairs they do not price, as Core takes one
 * row per pair: a fallback price always wins over a reference rate.
 */
export function withReference(fallback: readonly PriceEntry[]): PriceEntry[] {
  const own = new Set(fallback.map(pairOf));
  return [...fallback, ...REFERENCE_RATES.filter((e) => !own.has(pairOf(e)))];
}

/** Whether a step that came from the fallback table is a reference rate, not a fallback price. */
export function isReference(
  fallback: readonly PriceEntry[],
  step: { readonly commodity: string; readonly quote: string },
): boolean {
  const pair = pairOf(step);
  return (
    !fallback.some((e) => pairOf(e) === pair) && REFERENCE_RATES.some((e) => pairOf(e) === pair)
  );
}

/** The reference rates that price a commodity directly: of the dollar, or the dollar in it. */
export function referenceRows(commodity: string): PriceEntry[] {
  return REFERENCE_RATES.filter((e) => e.commodity === commodity || e.quote === commodity);
}

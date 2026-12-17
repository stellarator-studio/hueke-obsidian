// What a chart is drawn in: one commodity as the ledger has it, or every commodity converted to
// one by Core's `convert` (hueke docs/core/valuation.md, "Converting amounts"), with the fallback
// prices. A period's amounts are converted at its last day's prices.

import {
  convert,
  multiplyValues,
  sumValues,
  type Amount,
  type Hueke,
  type PriceEntry,
} from "@hueke/hueke";
import { perLedgerKey } from "./memo";

export interface Measure {
  /** The commodity the chart's amounts are in. */
  readonly commodity: string;
  /** When set, every commodity is converted to `commodity`; otherwise only it is counted. */
  readonly converted?: { readonly fallback: readonly PriceEntry[] };
}

/** One commodity as it is. */
export const asWritten = (commodity: string): Measure => ({ commodity });

/** Every commodity converted to `commodity`. */
export const convertedTo = (commodity: string, fallback: readonly PriceEntry[]): Measure => ({
  commodity,
  converted: { fallback },
});

/** A key for what a measure counts, for values kept per ledger. */
export const measureKey = (m: Measure): string =>
  JSON.stringify([m.commodity, m.converted?.fallback ?? null]);

/** The measure a key of `measureKey` stands for. */
export function measureOf(key: string): Measure {
  const [commodity, fallback] = JSON.parse(key) as [string, PriceEntry[] | null];
  return fallback === null ? asWritten(commodity) : convertedTo(commodity, fallback);
}

/** Each measure's `measureKey`, worked out once per measure. */
const keyOfMeasure = new WeakMap<Measure, string>();
function keyOf(m: Measure): string {
  let key = keyOfMeasure.get(m);
  if (key === undefined) {
    key = measureKey(m);
    keyOfMeasure.set(m, key);
  }
  return key;
}

/**
 * The unit prices found in a ledger for one measure, by commodity and day; null for none. Kept
 * per ledger and measure, filled as they are asked for.
 */
const unitPrices = perLedgerKey((): Map<string, string | null> => new Map());

/**
 * What one unit of `commodity` is worth in a measure that converts, at the end of `date`, as Core's
 * `convert` finds it; none without a way to convert it. Kept per ledger: a chart converts the
 * same commodities at the same days' ends over and over.
 */
function unitPrice(
  ledger: Hueke,
  m: Measure,
  fallback: readonly PriceEntry[],
  commodity: string,
  date: string,
): string | undefined {
  if (commodity === m.commodity) return "1";
  const kept = unitPrices(ledger, keyOf(m));
  const key = `${commodity}\u0000${date}`;
  let price = kept.get(key);
  if (price === undefined) {
    const x = convert(ledger, {
      amounts: [{ value: "1", commodity }],
      quote: m.commodity,
      at: date,
      fallback,
    });
    price = x.unconverted.length > 0 ? null : x.amount.value;
    kept.set(key, price);
  }
  return price ?? undefined;
}

/**
 * Amounts in the measure at the end of `date`, and those it cannot count. Converted, each amount
 * is its value times its commodity's unit price, as Core's `convert` works it out, exactly.
 */
function inMeasure(
  ledger: Hueke,
  m: Measure,
  amounts: readonly Amount[],
  date: string,
): { readonly amount: Amount; readonly unconverted: readonly Amount[] } {
  const { converted } = m;
  if (converted) {
    const values: string[] = [];
    const unconverted: Amount[] = [];
    for (const a of amounts) {
      const price = unitPrice(ledger, m, converted.fallback, a.commodity, date);
      if (price === undefined) unconverted.push(a);
      else values.push(price === "1" ? a.value : multiplyValues(a.value, price));
    }
    return { amount: { value: sumValues(values), commodity: m.commodity }, unconverted };
  }
  return {
    amount: {
      value: sumValues(amounts.filter((a) => a.commodity === m.commodity).map((a) => a.value)),
      commodity: m.commodity,
    },
    unconverted: amounts.filter((a) => a.commodity !== m.commodity),
  };
}

/** Amounts added up in the measure at the end of `date`; zero when none counts. */
export function measured(
  ledger: Hueke,
  m: Measure,
  amounts: readonly Amount[] | undefined,
  date: string,
): Amount {
  return inMeasure(ledger, m, amounts ?? [], date).amount;
}

/** The commodities of `amounts` the measure cannot count at the end of `date`, once each. */
export function leftOut(
  ledger: Hueke,
  m: Measure,
  amounts: readonly Amount[],
  date: string,
): string[] {
  return [...new Set(inMeasure(ledger, m, amounts, date).unconverted.map((a) => a.commodity))];
}

/**
 * A list of amounts as one amount in the measure, for code that picks the measure's commodity out
 * of a list; nothing else is left in it. Without conversion, the list is as it is.
 */
export function asList(
  ledger: Hueke,
  m: Measure,
  amounts: readonly Amount[] | undefined,
  date: string,
): Amount[] {
  return m.converted ? [measured(ledger, m, amounts, date)] : [...(amounts ?? [])];
}

/** One amount in the measure at the end of `date`, or none when the measure cannot count it. */
export function convertedValue(
  ledger: Hueke,
  m: Measure,
  amount: Amount,
  date: string,
): Amount | undefined {
  const x = inMeasure(ledger, m, [amount], date);
  return x.unconverted.length > 0 ? undefined : x.amount;
}

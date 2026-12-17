// Amounts added up by commodity, with Core's exact arithmetic; never converted between
// commodities.

import { sumValues, type Amount } from "@hueke/hueke";

/** Amounts added up by commodity, as amounts, in the order each commodity first comes. */
export function sumAmounts(amounts: Iterable<Amount>): Amount[] {
  return [...sumByCommodity(amounts)].map(([commodity, value]) => ({ value, commodity }));
}

/** The values added up by commodity, in the order each commodity first comes. */
export function sumByCommodity<C>(
  amounts: Iterable<{ readonly value: string; readonly commodity: C }>,
): Map<C, string> {
  const values = new Map<C, string[]>();
  for (const a of amounts) {
    const list = values.get(a.commodity) ?? [];
    list.push(a.value);
    values.set(a.commodity, list);
  }
  return new Map([...values].map(([commodity, v]) => [commodity, sumValues(v)] as const));
}

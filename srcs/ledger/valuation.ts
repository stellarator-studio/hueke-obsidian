// What the commodity dialog shows about prices: the commodity's history of exchange and its
// value now, both from Core (hueke docs/core/valuation.md), in the report commodity; where a price
// entered by hand is written; and the fallback table's rows of one commodity.

import {
  compareText,
  priceAt,
  prices,
  type Hueke,
  type PriceEntry,
  type PriceQuote,
  type PriceRow,
} from "@hueke/hueke";
import { today } from "./calendar";
import { perLedger, perLedgerKey } from "./memo";

/** The commodity with the most postings, by code among ties; undefined in a ledger without any. */
const mostUsed = perLedger((ledger: Hueke): string | undefined => {
  const counts = new Map<string, number>();
  for (const t of ledger.transactions)
    for (const p of t.postings)
      counts.set(p.amount.commodity, (counts.get(p.amount.commodity) ?? 0) + 1);
  let best: [string, number] | undefined;
  for (const entry of [...counts].sort(([a], [b]) => compareText(a, b)))
    if (!best || entry[1] > best[1]) best = entry;
  return best?.[0];
});

/**
 * The commodity values are reported in: the setting when it names a commodity of the ledger,
 * otherwise the one with the most postings.
 */
export function reportCommodity(ledger: Hueke, setting: string): string | undefined {
  const named = setting.trim();
  if (named !== "" && ledger.commodities.some((c) => c.id === named)) return named;
  return mostUsed(ledger);
}

/** The module a price entered by hand is written to: the setting when it is one, else the root. */
export function priceFile(ledger: Hueke, setting: string): string {
  const named = setting.trim();
  return ledger.modules.includes(named) ? named : ledger.root;
}

/** The fallback table's rows for one commodity, in the order they were added. */
export function fallbackRows(table: readonly PriceEntry[], commodity: string): PriceEntry[] {
  return table.filter((e) => e.commodity === commodity);
}

/**
 * The table with the row of `commodity` in `quote` set to `unitPrice`, or removed without one; a
 * row the other way round, of `quote` in `commodity`, is replaced too, as Core takes one row per
 * pair.
 */
export function withFallback(
  table: readonly PriceEntry[],
  commodity: string,
  quote: string,
  unitPrice?: string,
): PriceEntry[] {
  const others = table.filter(
    (e) =>
      !(e.commodity === commodity && e.quote === quote) &&
      !(e.commodity === quote && e.quote === commodity),
  );
  return unitPrice === undefined ? others : [...others, { commodity, quote, unitPrice }];
}

/** A commodity's history of exchange, Core's `prices`, kept per ledger and commodity. */
export const priceHistory = perLedgerKey((ledger: Hueke, commodity: string): readonly PriceRow[] =>
  prices(ledger, { commodity }),
);

/** The commodities the history prices it in, by code. */
export function historyQuotes(rows: readonly PriceRow[]): string[] {
  return [...new Set(rows.map((r) => r.quote))].sort(compareText);
}

/**
 * The commodity's value today in `quote`, with the fallback table, and with `trial` as a price
 * tried out in place of the ledger's; undefined without a path.
 */
export function valueNow(
  ledger: Hueke,
  commodity: string,
  quote: string,
  fallback: readonly PriceEntry[],
  trial?: string,
): PriceQuote | undefined {
  return priceAt(ledger, {
    commodity,
    quote,
    at: today(),
    fallback,
    ...(trial !== undefined && { override: [{ commodity, quote, unitPrice: trial }] }),
  });
}

// What is held and what it is worth now, for the planning tab: Core's `holdings` for the quantity
// and the cost, and `priceAt` for the unit price (hueke docs/core/valuation.md). Costs come from
// the ledger's own prices alone: the fallback prices and the reference rates have no date, so
// converting an old cost at them would make up a gain. They do give a value now, where the ledger
// has no way to convert, and so do the prices tried out.

import {
  compareText,
  compareValues,
  holdings,
  multiplyValues,
  negateValue,
  priceAt,
  sumValues,
  type Holding,
  type Hueke,
  type PriceEntry,
  type PriceQuote,
} from "@hueke/hueke";
import { perLedger, perLedgerKey } from "./memo";
import { withReference } from "./rates";

/** One commodity held, in the commodity it is valued in. */
export interface Position {
  readonly commodity: string;
  readonly quantity: string;
  /** Left out when the ledger does not tell what all of it cost. */
  readonly cost?: string;
  /** The unit price now; left out without a way to convert, as `value` is. */
  readonly price?: PriceQuote;
  readonly value?: string;
  /** The value less the cost, when both are known. */
  readonly unrealized?: string;
}

/** The quantities and costs of a quote and a day, `<quote> <day>`, which no trial changes. */
export const held = perLedgerKey((ledger: Hueke, key: string): readonly Holding[] => {
  const [quote = "", at = ""] = key.split(" ");
  return holdings(ledger, { quote, at, convertCosts: true }).holdings;
});

/**
 * A commodity's unit price now, with the prices tried out: its own, or those of the commodities it
 * is converted through anyway, as a stock priced in dollars follows the dollar. A trial of
 * another one gives it no way of its own: a price tried for that stock says nothing about the
 * dollar, unless nothing else does.
 */
function priceNow(
  ledger: Hueke,
  pair: { readonly commodity: string; readonly quote: string; readonly at: string },
  fallback: readonly PriceEntry[],
  trials: readonly PriceEntry[],
): PriceQuote | undefined {
  const own = trials.filter((e) => e.commodity === pair.commodity);
  if (own.length > 0) return priceAt(ledger, { ...pair, override: own, fallback });
  const usual = priceAt(ledger, { ...pair, fallback });
  const through = usual
    ? trials.filter((e) => usual.steps.some((s) => s.commodity === e.commodity))
    : trials;
  return through.length === 0 ? usual : priceAt(ledger, { ...pair, override: through, fallback });
}

/**
 * Every commodity but `quote` held in the asset accounts at the end of `at`, a local date: the
 * largest value first, and what has no value last, by code. `trials` are unit prices in `quote`
 * by commodity, in place of the ledger's; one of a commodity no longer held is left aside.
 */
export function positions(
  ledger: Hueke,
  quote: string,
  at: string,
  fallback: readonly PriceEntry[],
  trials: ReadonlyMap<string, string>,
): Position[] {
  const rows = held(ledger, `${quote} ${at}`);
  const tried = [...trials]
    .filter(([commodity]) => rows.some((r) => r.commodity === commodity))
    .map(([commodity, unitPrice]) => ({ commodity, quote, unitPrice }));
  const table = withReference(fallback);
  return rows
    .map(({ commodity, quantity, cost }): Position => {
      const price = priceNow(ledger, { commodity, quote, at }, table, tried);
      const value = price && multiplyValues(quantity, price.unitPrice);
      return {
        commodity,
        quantity,
        ...(cost !== undefined && { cost }),
        ...(price && { price }),
        ...(value !== undefined && { value }),
        ...(value !== undefined &&
          cost !== undefined && { unrealized: sumValues([value, negateValue(cost)]) }),
      };
    })
    .sort((a, b) => {
      if (a.value !== undefined && b.value !== undefined)
        return compareValues(b.value, a.value) || compareText(a.commodity, b.commodity);
      if (a.value === undefined && b.value === undefined)
        return compareText(a.commodity, b.commodity);
      return a.value === undefined ? 1 : -1;
    });
}

/**
 * The commodities the ledger prices others in: in a price or a cost of what occurred, or a price
 * record. Not those priced, though a price can be read the other way round: a stock is priced in
 * dollars, not dollars in the stock.
 */
export const pricedIn = perLedger((ledger: Hueke): readonly string[] => {
  const quotes = new Set(ledger.prices.map((p) => p.quote));
  for (const t of ledger.transactions) {
    if (t.occurrence !== "occurred") continue;
    for (const { amount, price, cost } of t.postings)
      for (const x of [price, cost])
        if (x && x.commodity !== amount.commodity) quotes.add(x.commodity);
  }
  return [...quotes].sort(compareText);
});

/** The commodities the holdings can be valued in: `report`, then those the ledger prices others in. */
export const holdingQuotes = (ledger: Hueke, report: string): string[] => [
  report,
  ...pricedIn(ledger).filter((q) => q !== report),
];

export interface HoldingTotals {
  /** Of what can be converted; undefined when nothing can. */
  readonly value?: string;
  /** Of what has both a value and a cost, and that cost; undefined when nothing has. */
  readonly gain?: { readonly unrealized: string; readonly cost: string };
}

export function holdingTotals(rows: readonly Position[]): HoldingTotals {
  const values = rows.flatMap((r) => r.value ?? []);
  const known = rows.flatMap(({ unrealized, cost }) =>
    unrealized !== undefined && cost !== undefined ? [{ unrealized, cost }] : [],
  );
  return {
    ...(values.length > 0 && { value: sumValues(values) }),
    ...(known.length > 0 && {
      gain: {
        unrealized: sumValues(known.map((k) => k.unrealized)),
        cost: sumValues(known.map((k) => k.cost)),
      },
    }),
  };
}

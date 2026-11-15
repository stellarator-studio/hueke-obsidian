// Breakdown lines, for tracking items: which names a ledger has, how many lines each, and a line's
// commodity and total. The lines come from Core's listing (hueke docs/core/query.md, "Breakdown
// lines"), which covers occurred transactions only. Nothing here is accounting: a total that is
// not written is worked out from quantity and unit price with Core's exact arithmetic, and only
// for display.

import {
  multiplyValues,
  query,
  type Breakdown,
  type BreakdownLineRow,
  type Hueke,
} from "@hueke/hueke";
import { sumByCommodity } from "./amounts";
import type { Presenter } from "./display";
import { perLedger } from "./memo";
import { byUse, compareText } from "./order";

export interface BreakdownName {
  readonly name: string;
  /** How many lines have the name. */
  readonly count: number;
}

/** A line's total: as written, else quantity × unit price, marked as derived. */
export interface LineTotal {
  readonly value: string;
  readonly commodity?: string;
  readonly derived: boolean;
}

/** A sum of line totals in one commodity; none for totals written without one. */
export interface CommodityTotal {
  readonly value: string;
  readonly commodity?: string;
}

/** The breakdown names of the ledger, sorted by code point, each with how many lines have it. */
export const breakdownNames = perLedger((ledger: Hueke): readonly BreakdownName[] =>
  [...lineCounts(query(ledger).breakdownLines())]
    .sort(([a], [b]) => compareText(a, b))
    .map(([name, count]) => ({ name, count })),
);

/** The breakdown names from most to least lines, then by code point. */
export const breakdownsByUse = perLedger((ledger: Hueke): readonly BreakdownName[] =>
  byUse(breakdownNames(ledger), (x) => x.name),
);

/** How many of the rows have each name. */
function lineCounts(rows: readonly BreakdownLineRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.line.name, (counts.get(r.line.name) ?? 0) + 1);
  return counts;
}

/** A line's total as written, else quantity × unit price; none when neither can be had. */
export function lineTotal(line: Breakdown): LineTotal | undefined {
  if (line.total)
    return {
      value: line.total.value,
      ...(line.total.commodity !== undefined && { commodity: line.total.commodity }),
      derived: false,
    };
  if (!line.quantity || !line.unitPrice) return undefined;
  return {
    value: multiplyValues(line.quantity.value, line.unitPrice.value),
    ...(line.unitPrice.commodity !== undefined && { commodity: line.unitPrice.commodity }),
    derived: true,
  };
}

/**
 * The lines' totals added up by commodity, never converted; totals written without a commodity
 * make one sum of their own, first. Lines without a total are left out. `valueOf` gives the value
 * a line's total is added as, such as with its sign as shown for its account; as written without.
 */
export function totalsByCommodity(
  lines: readonly Breakdown[],
  valueOf: (total: LineTotal, index: number) => string = (total) => total.value,
): CommodityTotal[] {
  const totals = lines.flatMap((line, i) => {
    const total = lineTotal(line);
    return total ? [{ value: valueOf(total, i), commodity: total.commodity }] : [];
  });
  return [...sumByCommodity(totals)]
    .sort(([a], [b]) => (a === undefined ? -1 : b === undefined ? 1 : compareText(a, b)))
    .map(([commodity, value]) => ({ value, ...(commodity !== undefined && { commodity }) }));
}

/**
 * Whether a line is in a chosen commodity, written on its unit price or its total: every line is
 * when none is chosen; a line written without a commodity is in none.
 */
export function lineInCommodities(line: Breakdown, chosen: readonly string[]): boolean {
  if (chosen.length === 0) return true;
  return [line.unitPrice?.commodity, line.total?.commodity].some(
    (c) => c !== undefined && chosen.includes(c),
  );
}

/** A quantity as written, with its unit: "3 cups". */
export function quantityText(q: NonNullable<Breakdown["quantity"]>): string {
  return `${q.value}${q.unit !== undefined ? ` ${q.unit}` : ""}`;
}

/**
 * A figure as amounts are written: with its commodity when written (`Presenter.amount`, through
 * the commodity's format); one written without a commodity is the value alone, rounded as a
 * commodity of precision 0 would be. With `account`, the account the figure's posting is on, its
 * sign is flipped as that account's amounts are.
 */
export function figureText(
  f: { readonly value: string; readonly commodity?: string },
  show: Presenter,
  account?: string,
): string {
  return f.commodity !== undefined
    ? show.amount({ value: f.value, commodity: f.commodity }, account)
    : show.value({ value: f.value, commodity: "" }, account);
}

// What the commodity dialog shows about one commodity: Core's commodity as it is (hueke
// docs/core/commodities.md), where it is declared, the commodities directly under it, an example
// of its format, the diagnostics on its declaration, and how many transactions the query tab lists
// for it alone.

import type { Commodity, Diagnostic, Hueke } from "@hueke/hueke";
import { NO_FILTERS, queryFeed } from "./filters";
import { commodityIndex, perLedgerKey } from "./memo";
import { formatted, valueText } from "./format";
import { compareText } from "./order";
import { commodityPlace, type Place } from "./place";

/** The value written through a format to show what it looks like. */
const EXAMPLE_VALUE = "1234";

export interface CommodityDetails {
  readonly commodity: Commodity;
  /** Where it is declared; absent for a commodity used without a declaration. */
  readonly place?: Place;
  /** Whether its parent is a commodity of the ledger, which can be shown in turn. */
  readonly parentListed: boolean;
  /** The commodities whose parent it is, sorted by code point. */
  readonly children: readonly string[];
  /** Its format with an example amount written through it; absent without a format. */
  readonly example?: string;
  /** The diagnostics Core reports on its declaration. */
  readonly diagnostics: readonly Diagnostic[];
  /** The transactions the query tab lists with this commodity as its one condition. */
  readonly transactions: number;
}

/** How many entries the query tab lists with only this commodity as its condition. */
const transactionCount = perLedgerKey(
  (ledger: Hueke, id: string): number => queryFeed(ledger, { ...NO_FILTERS, commodity: id }).length,
);

/** The details of a commodity of the ledger, or undefined when the ledger has none of that code. */
export function commodityDetails(
  ledger: Hueke,
  diagnostics: readonly Diagnostic[],
  id: string,
): CommodityDetails | undefined {
  const commodity = commodityIndex(ledger).get(id);
  if (!commodity) return undefined;
  const place = commodityPlace(ledger, commodity);
  const parent = commodity.parent;
  const example =
    commodity.format === undefined
      ? undefined
      : formatted(commodity, valueText(ledger)({ value: EXAMPLE_VALUE, commodity: id }));
  return {
    commodity,
    ...(place && { place }),
    parentListed: parent !== undefined && ledger.commodities.some((c) => c.id === parent),
    children: ledger.commodities
      .filter((c) => c.parent === id)
      .map((c) => c.id)
      .sort(compareText),
    ...(example !== undefined && { example }),
    diagnostics: diagnostics.filter(
      (d) =>
        place !== undefined &&
        d.source === place.source &&
        d.span !== undefined &&
        d.span.start === commodity.span?.start,
    ),
    transactions: transactionCount(ledger, id),
  };
}

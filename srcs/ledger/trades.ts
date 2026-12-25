// What the commodity dialog shows of one commodity's holdings: what has happened to them, from
// Core's `trades` and `holdings` (hueke docs/core/valuation.md), as of today and in one commodity.
// Costs come from the ledger's own prices alone, as in `holdings.ts`; what they are worth now is
// the planning tab's.

import {
  compareTime,
  compareValues,
  sumValues,
  trades,
  type Hueke,
  type PriceRow,
  type TradeRow,
} from "@hueke/hueke";
import { held, pricedIn } from "./holdings";
import { perLedgerKey, postingIndex } from "./memo";
import { priceHistory } from "./valuation";

/** A trade: bought or sold at a price or a cost of its own, or else moved in or out. */
export interface Trade extends TradeRow {
  readonly kind: "buy" | "sell" | "in" | "out";
}

export interface TradeHistory {
  /** What is held; "0" once all of it is gone. */
  readonly quantity: string;
  /** Left out when nothing is held, or the ledger does not tell what it cost. */
  readonly cost?: string;
  readonly averageCost?: string;
  /** The trade from which on the cost of what is held is unknown. */
  readonly unknownSince?: Trade;
  /** The gains of the sales that have one, added up; left out without any. */
  readonly realized?: string;
  /** How many have none: the cost of what was sold, or its price in the quote, is unknown. */
  readonly unrealizable: number;
  /** The newest first. */
  readonly trades: readonly Trade[];
}

/** The first day a trade is looked for: before any ledger's. */
const EVER = "1900-01-01";

const isZero = (value: string): boolean => compareValues(value, "0") === 0;

const history = perLedgerKey((ledger: Hueke, key: string): TradeHistory => {
  const [commodity = "", quote = "", at = ""] = key.split(" ");
  const range = `${EVER}..${at}`;
  const postings = postingIndex(ledger);
  const rows = trades(ledger, { commodity, quote, range, convertCosts: true }).rows.map(
    (r): Trade => {
      const posting = postings.get(r.posting);
      const own = posting?.price !== undefined || posting?.cost !== undefined;
      const more = compareValues(r.quantity, "0") > 0;
      return { ...r, kind: more ? (own ? "buy" : "in") : own ? "sell" : "out" };
    },
  );
  const holding = held(ledger, `${quote} ${at}`).find((h) => h.commodity === commodity);
  const gains = rows.flatMap((r) => r.realized ?? []);
  const since = holding && holding.cost === undefined ? unknownFrom(rows) : undefined;
  return {
    quantity: holding?.quantity ?? "0",
    ...(holding?.cost !== undefined && { cost: holding.cost }),
    ...(holding?.averageCost !== undefined && { averageCost: holding.averageCost }),
    ...(since && { unknownSince: since }),
    ...(gains.length > 0 && { realized: sumValues(gains) }),
    unrealizable: rows.filter((r) => r.realized === undefined && compareValues(r.quantity, "0") < 0)
      .length,
    trades: rows.reverse(),
  };
});

/**
 * The first trade after the last point at which the cost was known, or nothing was held. A trade
 * from less than nothing to something starts afresh, as Core does: what is held came with it.
 */
function unknownFrom(rows: readonly Trade[]): Trade | undefined {
  let quantity = "0";
  let since: Trade | undefined;
  for (const r of rows) {
    const short = compareValues(quantity, "0") < 0;
    quantity = sumValues([quantity, r.quantity]);
    if (short && compareValues(quantity, "0") > 0) since = undefined;
    if (r.averageCost !== undefined || isZero(quantity)) since = undefined;
    else since ??= r;
  }
  return since;
}

/**
 * A commodity's holdings and trades in the asset accounts up to the end of `at`, a local date,
 * in `quote`, another commodity.
 */
export const tradeHistory = (
  ledger: Hueke,
  commodity: string,
  quote: string,
  at: string,
): TradeHistory => history(ledger, `${commodity} ${quote} ${at}`);

/** A trade, with its price as Core reads it from the ledger, if any; or a price alone. */
export type TradeEntry =
  | { readonly trade: Trade; readonly price?: PriceRow }
  | { readonly trade?: never; readonly price: PriceRow };

/**
 * A commodity's trades and its history of prices as one list, the newest first. A price of a
 * trade is with it, not on its own; nor is one read the other way round in a transaction listed as
 * a trade, nor one in a commodity the ledger prices nothing in, such as the dollar's in a stock.
 */
export function tradeEntries(
  ledger: Hueke,
  commodity: string,
  listed: readonly Trade[],
): TradeEntry[] {
  const postings = postingIndex(ledger);
  const quotes = pricedIn(ledger);
  const trades = new Set(listed.map((r) => r.posting));
  const transactions = new Set(listed.map((r) => r.transaction));
  const byPosting = new Map<string, PriceRow>();
  const alone: TradeEntry[] = [];
  for (const price of priceHistory(ledger, commodity)) {
    const { posting, transaction } = price;
    if (posting !== undefined && trades.has(posting)) {
      byPosting.set(posting, price);
      continue;
    }
    const reversed = posting !== undefined && postings.get(posting)?.amount.commodity !== commodity;
    if (reversed && transaction !== undefined && transactions.has(transaction)) continue;
    if (quotes.includes(price.quote)) alone.push({ price });
  }
  const entries: TradeEntry[] = [
    ...[...listed].reverse().map((trade): TradeEntry => {
      const price = byPosting.get(trade.posting);
      return { trade, ...(price && { price }) };
    }),
    ...alone,
  ];
  // By Core's order of times, a price record after the postings of its time; what is still equal
  // stays as Core gave it.
  const record = (e: TradeEntry): number => (!e.trade && e.price.basis === "price" ? 1 : 0);
  const time = (e: TradeEntry): TradeRow["effective"] => (e.trade ?? e.price).effective;
  return entries.sort((a, b) => compareTime(time(a), time(b)) || record(a) - record(b)).reverse();
}

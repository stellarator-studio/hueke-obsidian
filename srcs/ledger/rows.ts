// Postings with their transactions, as the views list them.

import {
  compareText,
  timeOnAxis,
  timeText,
  type Axis,
  type Hueke,
  type Posting,
  type Transaction,
} from "@hueke/hueke";
import { transactionIndex } from "./memo";

/** A posting with its transaction, as the views list it. */
export interface PostingRow {
  readonly date: string; // the posting's time on the axis, as written, with its zone when not the ledger's
  readonly transaction: Transaction;
  readonly posting: Posting;
}

export function postingRows(ledger: Hueke, postings: readonly Posting[], axis: Axis): PostingRow[] {
  const transactions = transactionIndex(ledger);
  return postings.flatMap((p) => {
    const t = transactions.get(p.transaction);
    if (!t) return [];
    return [
      {
        date: timeText(timeOnAxis(t, p, axis), ledger.settings.timezone),
        transaction: t,
        posting: p,
      },
    ];
  });
}

/**
 * Core's order of two times (hueke docs/core/transactions.md, "Order of transactions"): by their
 * end, in UTC; at the same end, an interval before a point, and the shorter interval first. The
 * rest, generated after written and then source position, is left to the caller. A copy of Core's
 * rule, which hueke 0.1.0 does not export yet; to be replaced by Core's once it does.
 */
export function compareTimes(a: Transaction["effective"], b: Transaction["effective"]): number {
  if (a.end !== b.end) return compareText(a.end, b.end);
  const aPoint = a.start === a.end;
  const bPoint = b.start === b.end;
  if (aPoint !== bPoint) return aPoint ? 1 : -1;
  return compareText(b.start, a.start);
}

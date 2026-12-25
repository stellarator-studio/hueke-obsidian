// Postings with their transactions, as the views list them.

import {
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

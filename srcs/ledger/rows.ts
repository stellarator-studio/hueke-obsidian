// Postings with their transactions, as the views list them.

import {
  timeOnAxis,
  type Axis,
  type Hueke,
  type Id,
  type Posting,
  type Transaction,
} from "@hueke/hueke";
import { perLedger } from "./memo";

/** A posting with its transaction, as the views list it. */
export interface PostingRow {
  readonly date: string; // the posting's time on the axis, as written
  readonly transaction: Transaction;
  readonly posting: Posting;
}

const transactionIndex = perLedger(
  (ledger): ReadonlyMap<Id, Transaction> => new Map(ledger.transactions.map((t) => [t.id, t])),
);

export function postingRows(ledger: Hueke, postings: readonly Posting[], axis: Axis): PostingRow[] {
  const transactions = transactionIndex(ledger);
  return postings.flatMap((p) => {
    const t = transactions.get(p.transaction);
    if (!t) return [];
    return [{ date: timeOnAxis(t, p, axis).literal, transaction: t, posting: p }];
  });
}

/** Every posting of the ledger by ID. */
export const postingIndex = perLedger(
  (ledger): ReadonlyMap<Id, Posting> =>
    new Map(ledger.transactions.flatMap((t) => t.postings.map((p) => [p.id, p] as const))),
);

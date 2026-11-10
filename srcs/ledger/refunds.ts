// Refunds: how much of a transaction its refunds (`#refund:<anchor>`) have given back. Core
// measures them (hueke docs/core/anchors.md, "`refunds`"); this only adds the record refunded and
// a state to show.

import {
  compareValues,
  refunds,
  type Hueke,
  type Id,
  type Posting,
  type RefundProgress as CoreProgress,
  type Transaction,
  type Amount,
} from "@hueke/hueke";
import { perLedger } from "./memo";
import { tagTarget } from "./tags";

/** The scope of a refund tag, `#refund:t_taxi`. */
const REFUND_SCOPE = "refund";

/** Whether a tag key, `<scope>:<anchor>`, is a refund's. */
export const isRefundKey = (key: string): boolean => key.startsWith(`${REFUND_SCOPE}:`);

/**
 * How far a transaction is refunded: not at all, in part, exactly, or beyond the original. One
 * account and commodity, or all of them.
 */
export type RefundState = "none" | "partial" | "full" | "exceeds";

/**
 * One account and commodity measured, both amounts not below zero: an income or expense account
 * of the transaction refunded, or the account of the posting refunded.
 */
export interface RefundLine {
  readonly account: Id;
  /** The original's net on the account, without its sign. */
  readonly original: Amount;
  /** What the refunds took off it, counted the other way from the original. */
  readonly refunded: Amount;
  readonly state: RefundState;
}

export interface RefundProgress {
  /** The transaction refunded, or the one that holds the posting refunded. */
  readonly original: Transaction;
  /** The posting refunded, when the tag names a posting; left out when it names a transaction. */
  readonly posting?: Posting;
  readonly state: RefundState;
  /** In the order of the original's postings. */
  readonly lines: readonly RefundLine[];
}

/**
 * The refund of the tag `key`, `refund:<anchor>`; none when its anchor names neither a transaction
 * nor a posting.
 */
export function refundProgress(ledger: Hueke, key: string): RefundProgress | undefined {
  const target = tagTarget(ledger, key);
  const found = target === undefined ? undefined : refundable(ledger).get(target);
  if (target === undefined || !found) return undefined;
  const lines = (measured(ledger).get(target) ?? []).map((r): RefundLine => ({
    account: r.account,
    original: r.original,
    refunded: r.refunded,
    state: lineState(r),
  }));
  return {
    original: found.original,
    ...(found.posting && { posting: found.posting }),
    state: overallState(lines),
    lines,
  };
}

/** Core's rows by the record refunded. */
const measured = perLedger((ledger: Hueke): ReadonlyMap<Id, readonly CoreProgress[]> => {
  const byTarget = new Map<Id, CoreProgress[]>();
  for (const r of refunds(ledger)) byTarget.set(r.target, [...(byTarget.get(r.target) ?? []), r]);
  return byTarget;
});

/**
 * Each record a refund tag may name, by its ID: a transaction, or a posting with the transaction
 * that holds it.
 */
const refundable = perLedger(
  (ledger: Hueke): ReadonlyMap<Id, { original: Transaction; posting?: Posting }> => {
    const records = new Map<Id, { original: Transaction; posting?: Posting }>();
    for (const tx of ledger.transactions) {
      records.set(tx.id, { original: tx });
      for (const p of tx.postings) records.set(p.id, { original: tx, posting: p });
    }
    return records;
  },
);

function lineState(r: CoreProgress): RefundState {
  if (compareValues(r.refunded.value, "0") <= 0) return "none";
  return r.exceeds ? "exceeds" : r.full ? "full" : "partial";
}

/** Beyond if any line is; exact if every line is; none if no line has any; else in part. */
function overallState(lines: readonly RefundLine[]): RefundState {
  if (lines.some((x) => x.state === "exceeds")) return "exceeds";
  if (lines.length > 0 && lines.every((x) => x.state === "full")) return "full";
  if (lines.every((x) => x.state === "none")) return "none";
  return "partial";
}

// Refunds: how much of a transaction its refunds (`#refund:<anchor>`) have given back. Core
// measures them (hueke docs/core/anchors.md, "`refunds`"); this adds the record refunded and a
// state to show, and what a new refund starts from.

import {
  compareValues,
  negateValue,
  refunds,
  replaceTransaction,
  sumValues,
  type Hueke,
  type Id,
  type Posting,
  type PostingData,
  type RefundProgress as CoreProgress,
  type TextPatch,
  type Transaction,
  type TransactionData,
  type Amount,
} from "@hueke/hueke";
import { perLedger, recordOf } from "./memo";
import { ruleOf } from "./periods";
import { tagTarget } from "./tags";
import { accountType } from "./tree";
import { isWritable } from "./write";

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
interface RefundLine {
  readonly account: Id;
  /** The original's net on the account, without its sign. */
  readonly original: Amount;
  /** What the refunds took off it, counted the other way from the original. */
  readonly refunded: Amount;
  readonly state: RefundState;
}

interface RefundProgress {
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
  const found = target === undefined ? undefined : recordOf(ledger, target);
  if (target === undefined || !found) return undefined;
  const lines = (measured(ledger).get(target) ?? []).map(lineOf);
  return {
    original: found.transaction,
    ...(found.posting && { posting: found.posting }),
    state: overallState(lines),
    lines,
  };
}

const lineOf = (r: CoreProgress): RefundLine => ({
  account: r.account,
  original: r.original,
  refunded: r.refunded,
  state: lineState(r),
});

/** Core's rows by the record refunded. */
const measured = perLedger((ledger: Hueke): ReadonlyMap<Id, readonly CoreProgress[]> => {
  const byTarget = new Map<Id, CoreProgress[]>();
  for (const r of refunds(ledger)) byTarget.set(r.target, [...(byTarget.get(r.target) ?? []), r]);
  return byTarget;
});

/**
 * Whether a refund of a transaction can be written: one written in the ledger that occurred, on an
 * income or expense account, and is not refunded in full. Not a period of a schedule or an
 * installment plan: Core reads no refund tag with a period.
 */
export function canRefund(ledger: Hueke, tx: Transaction): boolean {
  const { anchor } = tx.origin ?? {};
  if (tx.occurrence !== "occurred" || !isWritable(ledger, tx) || ruleOf(ledger, tx)) return false;
  if (anchor && (anchor.period !== undefined || anchor.scope !== undefined)) return false;
  if (!tx.postings.some((p) => isFlow(ledger, p.account))) return false;
  const state = overallState((measured(ledger).get(tx.id) ?? []).map(lineOf));
  return state !== "full" && state !== "exceeds";
}

/** Whether refunds of a transaction are measured on an account. */
function isFlow(ledger: Hueke, account: Id): boolean {
  const type = accountType(ledger, account);
  return type === "income" || type === "expense";
}

/**
 * A posting of a refund, from one of the original's: with its amount turned, with what is left to
 * refund, in the ledger's signs, or with none, for Core to fill in.
 */
export interface RefundPosting {
  readonly from: PostingData;
  readonly amount: "turned" | "none" | Amount;
}

/**
 * The postings a refund of the rest of a transaction starts with: all of the original turned; once
 * part of it is refunded, what is left on each income and expense account, and the other accounts
 * without an amount.
 */
export function refundPostings(ledger: Hueke, tx: Transaction): RefundPosting[] {
  const rows = measured(ledger).get(tx.id) ?? [];
  const written = tx.postings.flatMap((p) => (p.origin ? [{ p, from: p.origin }] : []));
  if (rows.every((r) => lineState(r) === "none"))
    return written.map(({ from }) => ({ from, amount: "turned" }));
  const done = new Set<CoreProgress>();
  return written.flatMap(({ p, from }): RefundPosting[] => {
    if (!isFlow(ledger, p.account)) return [{ from, amount: "none" }];
    const same = (x: { readonly account: Id; readonly commodity: Id }): boolean =>
      x.account === p.account && x.commodity === p.amount.commodity;
    const row = rows.find(same);
    if (!row || done.has(row) || compareValues(row.remaining.value, "0") <= 0) return [];
    done.add(row);
    const net = sumValues(
      tx.postings
        .filter((x) => same({ account: x.account, commodity: x.amount.commodity }))
        .map((x) => x.amount.value),
    );
    const { value, commodity } = row.remaining;
    return [
      {
        from,
        amount: { value: compareValues(net, "0") > 0 ? negateValue(value) : value, commodity },
      },
    ];
  });
}

/** The ID a refund names a transaction by: its own, or one free to give it, `t_20261224`. */
export function refundAnchor(ledger: Hueke, tx: Transaction): string {
  const own = tx.origin?.anchor?.name;
  if (own !== undefined) return own;
  const base = `t_${tx.effective.localDate.replace(/-/g, "")}`;
  const taken = (id: string): boolean =>
    recordOf(ledger, id) !== undefined ||
    ledger.accounts.some((a) => a.anchor === id) ||
    [...ledger.schedules, ...ledger.installments].some((r) => r.id === id);
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}_${String(n)}`;
  return id;
}

/** A refund tag as a form holds it, without its `#`: `refund:t_taxi`. */
export const refundWord = (anchor: string): string => `${REFUND_SCOPE}:${anchor}`;

/**
 * The patch that gives the transaction `tx` the ID `anchor`, for a refund to name it by; none when
 * it has one, or when `refund` does not name it so.
 */
export function namingPatch(
  ledger: Hueke,
  tx: Transaction,
  anchor: string,
  refund: TransactionData,
): TextPatch | undefined {
  const { origin } = tx;
  const names = (x: TransactionData["tags"][number]): boolean =>
    x.scope === REFUND_SCOPE && x.ref.name === anchor;
  if (!origin || origin.anchor || !refund.tags.some(names)) return undefined;
  return replaceTransaction(ledger, {
    id: tx.id,
    transaction: { ...origin, anchor: { name: anchor } },
  });
}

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

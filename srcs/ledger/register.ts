// An account's postings as one list, sub-accounts included and not grouped by account, in the
// ledger's posting order on an axis. `register` decides which postings count, such as leaving out
// settled obligations; the order is that of the whole ledger's postings on the axis, so a posting
// that `register` counts for spanning a period's boundary keeps its place.

import {
  query,
  register,
  sumValues,
  type Amount,
  type Axis,
  type Hueke,
  type Posting,
  type Query,
} from "@hueke/hueke";

/** The postings `register` counts for `q`, in order on `axis` (by default the effective axis). */
export function flatPostings(ledger: Hueke, q: Query, all: boolean, axis?: Axis): Posting[] {
  const kept = new Set(register(ledger, q, { all }).flatMap((r) => r.postings));
  const ordered = axis === undefined ? query(ledger) : query(ledger).axis(axis);
  return ordered.postings().filter((p) => kept.has(p));
}

/**
 * The balance after each posting, in its commodity: `counted` added in order from zero, or from
 * `start` in its commodities, such as a reconciliation's opening balance. To start a period from
 * the balance before it (hueke docs/core/query.md, "Ordering"), `counted` are the postings under
 * the same filters without the period; those shown are looked up in it.
 */
export function runningBalances(
  counted: readonly Posting[],
  start: readonly Amount[] = [],
): Map<Posting, Amount> {
  const balances = new Map<string, string>(start.map((a) => [a.commodity, a.value]));
  const running = new Map<Posting, Amount>();
  for (const p of counted) {
    const { commodity } = p.amount;
    const value = sumValues([balances.get(commodity) ?? "0", p.amount.value]);
    balances.set(commodity, value);
    running.set(p, { value, commodity });
  }
  return running;
}

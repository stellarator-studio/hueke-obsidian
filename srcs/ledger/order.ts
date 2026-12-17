// The order of names, IDs and dates in lists: by Core's `compareText`, which compares code points,
// the same in every locale; and lists from the most to the least used.

import { compareText, type Hueke, type Posting, type Transaction } from "@hueke/hueke";
import { groupOf } from "./groups";

/** The text that occurs most often, the first by `compareText` among equals; undefined for none. */
export function mostFrequent(texts: Iterable<string>): string | undefined {
  return byFrequency(texts)[0];
}

/** Each text once, from the one that occurs most often, the first by `compareText` among equals. */
export function byFrequency(texts: Iterable<string>): string[] {
  const seen = new Map<string, number>();
  for (const x of texts) seen.set(x, (seen.get(x) ?? 0) + 1);
  return [...seen].sort((x, y) => y[1] - x[1] || compareText(x[0], y[0])).map(([x]) => x);
}

/** Items from the most to the least used, then by `key` as `compareText` orders it. */
export function byUse<T extends { readonly count: number }>(
  items: readonly T[],
  key: (x: T) => string,
): T[] {
  return [...items].sort((a, b) => b.count - a.count || compareText(key(a), key(b)));
}

/**
 * How many times each key is written: once for each transaction whose own keys have it, and once
 * more for each posting whose own keys have it. A key twice in one place counts once there. What
 * Core generates, such as a pad's transaction, nobody wrote, so it does not count; a transaction
 * converted from a group ledger was written there, with its postings, and counts, without what
 * the conversion adds, which the callers leave out.
 */
export function writtenCounts(
  ledger: Hueke,
  ofTransaction: (tx: Transaction) => Iterable<string>,
  ofPosting: (p: Posting, tx: Transaction) => Iterable<string>,
): Map<string, number> {
  const counts = new Map<string, number>();
  const mark = (keys: Iterable<string>): void => {
    for (const key of new Set(keys)) counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  for (const tx of ledger.transactions) {
    const converted = groupOf(ledger, tx) !== undefined;
    if (tx.origin === undefined && !converted) continue;
    mark(ofTransaction(tx));
    for (const p of tx.postings) if (p.origin !== undefined || converted) mark(ofPosting(p, tx));
  }
  return counts;
}

// The order of names, IDs and dates in lists: by UTF-16 code unit, as `<` compares strings, the
// same in every locale; and lists from the most to the least used.

import type { Hueke, Posting, Transaction } from "@hueke/hueke";

/** Compares two strings for `sort`, by UTF-16 code unit. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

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
 * Core generates, such as a pad's transaction, nobody wrote, so it does not count.
 */
export function writtenCounts(
  ledger: Hueke,
  ofTransaction: (tx: Transaction) => Iterable<string>,
  ofPosting: (p: Posting) => Iterable<string>,
): Map<string, number> {
  const counts = new Map<string, number>();
  const mark = (keys: Iterable<string>): void => {
    for (const key of new Set(keys)) counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  for (const tx of ledger.transactions) {
    if (tx.origin === undefined) continue;
    mark(ofTransaction(tx));
    for (const p of tx.postings) if (p.origin !== undefined) mark(ofPosting(p));
  }
  return counts;
}

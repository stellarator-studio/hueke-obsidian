// Values worked out from one ledger, kept for as long as that ledger lives. Every reload makes a
// new `Hueke`, so a kept value never outlives the ledger it came from, and redrawing a view does
// not work it out again.

import type { Account, Commodity, Entity, Hueke, Id, Posting, Transaction } from "@hueke/hueke";

export function perLedger<T>(work: (ledger: Hueke) => T): (ledger: Hueke) => T {
  const kept = new WeakMap<Hueke, { readonly value: T }>();
  return (ledger) => {
    const found = kept.get(ledger);
    if (found) return found.value;
    const value = work(ledger);
    kept.set(ledger, { value });
    return value;
  };
}

/**
 * Values worked out from one ledger and a key, such as a period length, kept as `perLedger`
 * keeps them: one for each key asked for.
 */
export function perLedgerKey<T>(
  work: (ledger: Hueke, key: string) => T,
): (ledger: Hueke, key: string) => T {
  const kept = new WeakMap<Hueke, Map<string, { readonly value: T }>>();
  return (ledger, key) => {
    let values = kept.get(ledger);
    if (!values) {
      values = new Map();
      kept.set(ledger, values);
    }
    const found = values.get(key);
    if (found) return found.value;
    const value = work(ledger, key);
    values.set(key, { value });
    return value;
  };
}

/** The ledger's transactions by ID. */
export const transactionIndex = perLedger(
  (ledger: Hueke): ReadonlyMap<Id, Transaction> =>
    new Map(ledger.transactions.map((t) => [t.id, t])),
);

/** The ledger's accounts by ID. */
export const accountIndex = perLedger(
  (ledger: Hueke): ReadonlyMap<Id, Account> => new Map(ledger.accounts.map((a) => [a.id, a])),
);

/** The ledger's commodities by ID. */
export const commodityIndex = perLedger(
  (ledger: Hueke): ReadonlyMap<Id, Commodity> => new Map(ledger.commodities.map((c) => [c.id, c])),
);

/** The ledger's entities by ID. */
export const entityIndex = perLedger(
  (ledger: Hueke): ReadonlyMap<Id, Entity> => new Map(ledger.entities.map((e) => [e.id, e])),
);

/** Every posting of the ledger by ID. */
export const postingIndex = perLedger(
  (ledger): ReadonlyMap<Id, Posting> =>
    new Map(ledger.transactions.flatMap((t) => t.postings.map((p) => [p.id, p] as const))),
);

/**
 * The record an ID names, such as a tag's anchor: a transaction, or a posting with the
 * transaction that holds it. None when the ID names neither.
 */
export function recordOf(
  ledger: Hueke,
  id: Id,
): { readonly transaction: Transaction; readonly posting?: Posting } | undefined {
  const transaction = transactionIndex(ledger).get(id);
  if (transaction) return { transaction };
  const posting = postingIndex(ledger).get(id);
  const holder = posting && transactionIndex(ledger).get(posting.transaction);
  return posting && holder ? { transaction: holder, posting } : undefined;
}

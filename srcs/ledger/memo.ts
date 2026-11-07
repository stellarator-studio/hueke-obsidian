// Values worked out from one ledger, kept for as long as that ledger lives. Every reload makes a
// new `Hueke`, so a kept value never outlives the ledger it came from, and redrawing a view does
// not work it out again.

import type { Hueke } from "@hueke/hueke";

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

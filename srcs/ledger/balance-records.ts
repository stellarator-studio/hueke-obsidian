// The accounts by their Balance assertions as of a date: each with all of its own, and those with a
// problem. An obligation's are its obligation account's, as an obligation's own name is never shown.

import { compareText, type Diagnostic, type Hueke, type Id } from "@hueke/hueke";
import { assertionFailed, assertions, type Assertion } from "./assertions";
import { shownAccount } from "./navigation";

/** An account's own Balance assertions, sub-accounts left out. */
export interface BalanceRecords {
  readonly account: Id;
  /** Oldest first; never empty. */
  readonly all: readonly Assertion[];
  /** Those with a problem (`assertionFailed`), oldest first. */
  readonly failed: readonly Assertion[];
}

/**
 * Every account with a Balance assertion up to `at`, a local date: first those with a problem, the
 * latest problem first, then the others; in the ledger's order otherwise.
 */
export function balanceRecords(
  ledger: Hueke,
  diagnostics: readonly Diagnostic[],
  at: string,
): BalanceRecords[] {
  const byAccount = new Map<Id, Assertion[]>();
  for (const a of assertions(ledger, diagnostics, (b) => b.effective.localDate <= at)) {
    const account = shownAccount(ledger, a.balance.account);
    const own = byAccount.get(account);
    if (own) own.push(a);
    else byAccount.set(account, [a]);
  }
  const order = new Map(ledger.accounts.map((a, i) => [a.id, i]));
  const records = [...byAccount].map(([account, own]): BalanceRecords => {
    const all = own.sort((a, b) => compareText(a.date, b.date));
    return { account, all, failed: all.filter((a) => assertionFailed(ledger, a)) };
  });
  const last = (r: BalanceRecords): string => r.failed.at(-1)?.date ?? "";
  return records.sort(
    (a, b) =>
      compareText(last(b), last(a)) || (order.get(a.account) ?? 0) - (order.get(b.account) ?? 0),
  );
}

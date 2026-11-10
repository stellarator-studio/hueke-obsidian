// Moving around the account hierarchy: where an account is, its breadcrumb, and the obligation it
// is on.

import type { Hueke, Id } from "@hueke/hueke";
import { perLedger } from "./memo";

/** Whether `id` is `account` or one of its sub-accounts, at any depth. */
export function isUnder(id: Id, account: Id): boolean {
  return id === account || isBelow(id, account);
}

/** Whether `id` is one of the sub-accounts of `account`, at any depth. */
export function isBelow(id: Id, account: Id): boolean {
  return id.startsWith(`${account}:`);
}

export interface Crumb {
  readonly name: string; // one segment
  readonly account: Id; // the account up to that segment
}

export function breadcrumb(account: Id): Crumb[] {
  const parts = account === "" ? [] : account.split(":");
  return parts.map((name, i) => ({ name, account: parts.slice(0, i + 1).join(":") }));
}

/**
 * The account a posting is shown on: an obligation (a direct sub-account of an obligation
 * account, such as `Assets:Receivable:lunch-1011`) is shown as its obligation account; it is
 * there to track one debt, not a place of its own. So is anything deeper, which Core reports as
 * `obligation.nested`. Any other account is itself.
 */
export function shownAccount(ledger: Hueke, account: Id): Id {
  return obligationAccounts(ledger).find((o) => isBelow(account, o)) ?? account;
}

/**
 * The obligation an account is on: the direct sub-account of an obligation account that it is or
 * is under, such as `Assets:Receivable:lunch-1011`. Undefined for any other account, the
 * obligation account itself included.
 */
export function obligationOf(ledger: Hueke, account: Id): Id | undefined {
  const parent = obligationAccounts(ledger).find((o) => isBelow(account, o));
  if (parent === undefined) return undefined;
  const [name] = account.slice(parent.length + 1).split(":");
  return `${parent}:${name ?? ""}`;
}

/**
 * An account as the interface writes it. An obligation's own name, such as `lunch-1011`, is the
 * ledger's code for one debt and is never shown: what follows its obligation account is `label`,
 * such as "Repayment history". Any other account is itself.
 */
export function accountText(ledger: Hueke, account: Id, label: string): string {
  return obligationOf(ledger, account) === undefined
    ? account
    : `${shownAccount(ledger, account)}:${label}`;
}

/**
 * The obligation accounts, those declared `obligation receivable` or `payable`, without those
 * inside another. Their sub-accounts, which inherit `obligation` (hueke docs/core/accounts.md),
 * are obligations, not obligation accounts.
 */
export const obligationAccounts = perLedger((ledger: Hueke): readonly Id[] => {
  const declared = ledger.accounts.filter((a) => a.obligation !== undefined).map((a) => a.id);
  return declared.filter((id) => !declared.some((o) => isBelow(id, o)));
});

// Moving around the account hierarchy: where an account is, its breadcrumb, and the obligation it
// is on. Where an account stands among obligations is Core's `obligationPlace`.

import { inAccount, obligationPlace, type Hueke, type Id } from "@hueke/hueke";
import { listedName } from "./format";
import { accountIndex, perLedger } from "./memo";

/** Whether `id` is one of the sub-accounts of `account`, at any depth, not `account` itself. */
export function isBelow(id: Id, account: Id): boolean {
  return id !== account && inAccount(id, account);
}

/**
 * An account's own name, as a level of the hierarchy or where room is short: its display name,
 * else the last segment of its name.
 */
export const accountName = (ledger: Hueke, account: Id): string =>
  listedName(account, accountIndex(ledger).get(account)?.displayName).label;

export interface Crumb {
  readonly name: string; // the level's own name (`accountName`)
  readonly account: Id; // the account up to that level
}

export function breadcrumb(ledger: Hueke, account: Id): Crumb[] {
  const parts = account === "" ? [] : account.split(":");
  return parts.map((_, i) => {
    const level = parts.slice(0, i + 1).join(":");
    return { name: accountName(ledger, level), account: level };
  });
}

/**
 * The account a posting is shown on: an obligation (a direct sub-account of an obligation
 * account, such as `Assets:Receivable:lunch-1011`) is shown as its obligation account; it is
 * there to track one debt, not a place of its own. So is anything deeper, which Core reports as
 * `obligation.nested`. Any other account is itself.
 */
export function shownAccount(ledger: Hueke, account: Id): Id {
  const place = obligationPlace(ledger, account);
  return place === undefined || place.kind === "root" ? account : place.root;
}

/**
 * The obligation an account is on: the direct sub-account of an obligation account that it is or
 * is under, such as `Assets:Receivable:lunch-1011`. Undefined for any other account, the
 * obligation account itself included.
 */
export function obligationOf(ledger: Hueke, account: Id): Id | undefined {
  const place = obligationPlace(ledger, account);
  return place === undefined || place.kind === "root" ? undefined : place.obligation;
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
export const obligationAccounts = perLedger((ledger: Hueke): readonly Id[] =>
  ledger.accounts.filter((a) => obligationPlace(ledger, a.id)?.kind === "root").map((a) => a.id),
);

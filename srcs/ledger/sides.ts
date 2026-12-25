// The two sides of a transaction as a card reads it. By sign: the postings with a negative
// quantity are where the money came from and come first; the others are where it went. Within a
// side, by account type, as a chart of accounts lists them. The headline amount is how much money
// came in or went out to make the transaction, read from the funds: postings on asset and
// liability accounts that are not obligations.

import {
  compareValues,
  negateValue,
  type AccountType,
  type Amount,
  type Hueke,
  type Posting,
} from "@hueke/hueke";
import { sumAmounts } from "./amounts";
import { shownAccount } from "./navigation";
import { accountType } from "./tree";

/**
 * Whether a posting funds the headline by its account. The order and the arrow go by sign instead
 * (`isSource`).
 */
const isFunding = (ledger: Hueke, p: Posting): boolean => isFundingAccount(ledger, p.account);

/** Whether an account holds one's own funds: an asset or liability that is not an obligation. */
export function isFundingAccount(ledger: Hueke, account: string): boolean {
  const type = accountType(ledger, account);
  return (type === "asset" || type === "liability") && shownAccount(ledger, account) === account;
}

/** Whether a posting's quantity is negative: money came from it. */
function isSource(p: Posting): boolean {
  return compareValues(p.amount.value, "0") < 0;
}

/** Account types in the order of a chart of accounts, then a group's shared account. */
const TYPE_ORDER: readonly AccountType[] = [
  "asset",
  "liability",
  "equity",
  "income",
  "expense",
  "shared",
];

/** Where a posting's account type goes in `TYPE_ORDER`; an account with no type goes last. */
function typeRank(ledger: Hueke, p: Posting): number {
  const type = accountType(ledger, p.account);
  return type === undefined ? TYPE_ORDER.length : TYPE_ORDER.indexOf(type);
}

/**
 * The negative postings first, where the money came from, then the others; each side by account
 * type (`TYPE_ORDER`), then in ledger order.
 */
export function postingOrder(ledger: Hueke, postings: readonly Posting[]): Posting[] {
  const byType = (side: readonly Posting[]): Posting[] =>
    side
      .map((p, i) => ({ p, i, rank: typeRank(ledger, p) }))
      .sort((a, b) => a.rank - b.rank || a.i - b.i)
      .map((x) => x.p);
  return [...byType(postings.filter(isSource)), ...byType(postings.filter((p) => !isSource(p)))];
}

/**
 * A transaction's headline: its amounts, with the account whose signs show them, if any; `signed`
 * when the sign says whether money came in or went out, and false for a move between one's own
 * funds, which shows how much moved.
 */
export interface Headline {
  readonly amounts: readonly Amount[];
  readonly account?: string;
  readonly signed: boolean;
  /** In an exchange, what was given for `amounts`, what was received; unsigned. */
  readonly given?: readonly Amount[];
}

/** Postings' amounts added up by commodity, in the order first seen, zeros left out. */
function added(postings: readonly Posting[]): Amount[] {
  return sumAmounts(postings.map((p) => p.amount)).filter((a) => compareValues(a.value, "0") !== 0);
}

/**
 * The headline of a transaction's postings, how much money came in or went out to make it:
 * - With funds (`isFunding`) and other postings, such as a purchase, a salary, a refund or a
 *   friend paying back, what the funds changed by, added up by commodity: negative when money
 *   went out, positive when it came in. A price in another commodity does not matter: a purchase
 *   in JPY paid by a card in TWD is the TWD that left the card.
 * - With funds only, or funds beside postings that add up to nothing, such as paying a card's
 *   bill, what left where it came from (the negative postings), unsigned. When what came in is in
 *   another commodity, an exchange, what came in, with what was given for it.
 * - With no funds, such as spending that a group ledger's other member paid, what the negative
 *   postings hold, with the signs of the first one's account.
 */
export function headline(ledger: Hueke, postings: readonly Posting[]): Headline {
  const funds = postings.filter((p) => isFunding(ledger, p));
  const sources = postings.filter(isSource);
  // Funds that add up to nothing, beside postings of nothing, such as a fee of zero, are a move.
  const moves =
    funds.length > 0 && added(postings.filter((p) => !isFunding(ledger, p))).length === 0;
  if (funds.length > 0 && funds.length < postings.length) {
    const amounts = added(funds);
    if (amounts.length > 0) return { amounts, signed: true };
  }
  if (funds.length === postings.length || moves) {
    const given = added(funds.filter(isSource)).map((a) => ({ ...a, value: negateValue(a.value) }));
    const received = added(funds.filter((p) => !isSource(p)));
    const exchanged = received.some((r) => !given.some((g) => g.commodity === r.commodity));
    return exchanged && given.length > 0
      ? { amounts: received, signed: false, given }
      : { amounts: given, signed: false };
  }
  const first = sources[0];
  return first
    ? { amounts: added(sources), account: first.account, signed: true }
    : { amounts: added(postings), signed: false };
}

/**
 * The postings on the other side of one of a transaction's: where its money went when it is
 * negative (`to`), else where it came from; in the cards' order.
 */
export function otherSide(
  ledger: Hueke,
  postings: readonly Posting[],
  own: Posting,
): { readonly to: boolean; readonly postings: readonly Posting[] } {
  const to = isSource(own);
  return { to, postings: postingOrder(ledger, postings).filter((p) => isSource(p) !== to) };
}

/**
 * Whether a posting keeps its amount in an arrow of several commodities: its commodity is not in
 * the headline, neither its amounts nor what was given for them. In a purchase priced in JPY and
 * paid in TWD, whose headline is the TWD paid, the JPY one keeps it; in an exchange, whose
 * headline shows both commodities, neither does.
 */
export function keepsAmount(p: Posting, top: Headline): boolean {
  const shown = [...top.amounts, ...(top.given ?? [])];
  return !shown.some((a) => a.commodity === p.amount.commodity);
}

/**
 * Postings as an arrow, from where the money came to where it went: `from` the negative ones,
 * `to` the others, zero included, each in the order given, in any commodities. Undefined when a
 * side is empty.
 */
export function arrow(
  postings: readonly Posting[],
): { readonly from: readonly Posting[]; readonly to: readonly Posting[] } | undefined {
  const from = postings.filter(isSource);
  const to = postings.filter((p) => !isSource(p));
  return from.length === 0 || to.length === 0 ? undefined : { from, to };
}

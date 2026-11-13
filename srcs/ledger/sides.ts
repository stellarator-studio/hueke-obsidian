// The two sides of a transaction as a card reads it. By sign: the postings with a negative
// quantity are where the money came from and come first; the others are where it went. The
// headline amount goes by account type instead: postings on asset and liability accounts that are
// not obligations are where it came from, every other posting, such as an expense, an income,
// equity or an obligation, is where it went, and the headline is what went there.

import { compareValues, type Amount, type Hueke, type Posting } from "@hueke/hueke";
import { sumByCommodity } from "./amounts";
import { shownAccount } from "./navigation";
import { accountType } from "./tree";

/**
 * Whether a posting funds the headline by account type: an asset or liability that is not an
 * obligation. The order and the arrow go by sign instead (`isSource`).
 */
function isFunding(ledger: Hueke, p: Posting): boolean {
  const type = accountType(ledger, p.account);
  return (
    (type === "asset" || type === "liability") && shownAccount(ledger, p.account) === p.account
  );
}

/** Whether a posting's quantity is negative: money came from it. */
function isSource(p: Posting): boolean {
  return compareValues(p.amount.value, "0") < 0;
}

/** The negative postings first, where the money came from, then the others; ledger order within. */
export function postingOrder(postings: readonly Posting[]): Posting[] {
  return [...postings.filter(isSource), ...postings.filter((p) => !isSource(p))];
}

/** A transaction's headline: its amounts, and the account whose signs show them, if any. */
export interface Headline {
  readonly amounts: readonly Amount[];
  readonly account?: string;
}

/**
 * The headline of a transaction's postings: what went where the money went, added up by
 * commodity, shown with the signs of its first account. When every posting is on one side, such
 * as a transfer between two banks, the positive amounts added up by commodity, with no account.
 */
export function headline(ledger: Hueke, postings: readonly Posting[]): Headline {
  const went = postings.filter((p) => !isFunding(ledger, p));
  const two = went.length > 0 && went.length < postings.length;
  const counted = two ? went : postings.filter((p) => compareValues(p.amount.value, "0") > 0);
  const amounts = [...sumByCommodity(counted.map((p) => p.amount))].map(([commodity, value]) => ({
    value,
    commodity,
  }));
  const first = went[0];
  return two && first ? { amounts, account: first.account } : { amounts };
}

/**
 * Postings that read as an arrow, from where the money came to where it went: `from` the negative
 * ones, `to` the positive ones, each in ledger order, in any commodities. Undefined when a side is
 * empty, a posting is zero, or both sides have more than one posting.
 */
export function arrow(
  postings: readonly Posting[],
): { readonly from: readonly Posting[]; readonly to: readonly Posting[] } | undefined {
  if (postings.some((p) => compareValues(p.amount.value, "0") === 0)) return undefined;
  const from = postings.filter(isSource);
  const to = postings.filter((p) => !isSource(p));
  if (from.length === 0 || to.length === 0) return undefined;
  if (from.length > 1 && to.length > 1) return undefined;
  return { from, to };
}

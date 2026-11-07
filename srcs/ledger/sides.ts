// The two sides of a transaction as a card reads it: where the money went, then where it came
// from. Postings on asset and liability accounts that are not obligations are where it came from,
// and come last; every other posting, such as an expense, an income, equity or an obligation, is
// where it went. The headline amount of a transaction is what went there.

import { compareValues, sumValues, type Amount, type Hueke, type Posting } from "@hueke/hueke";
import { sumByCommodity } from "./amounts";
import { shownAccount } from "./navigation";
import { accountType } from "./tree";

/** Whether a posting is where money came from: an asset or liability that is not an obligation. */
export function isFunding(ledger: Hueke, p: Posting): boolean {
  const type = accountType(ledger, p.account);
  return (
    (type === "asset" || type === "liability") && shownAccount(ledger, p.account) === p.account
  );
}

/** The postings where the money went first, then where it came from; ledger order within each. */
export function postingOrder(ledger: Hueke, postings: readonly Posting[]): Posting[] {
  return [
    ...postings.filter((p) => !isFunding(ledger, p)),
    ...postings.filter((p) => isFunding(ledger, p)),
  ];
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
 * Two postings that one line can show, `to ← from`: two postings in one commodity that add up to
 * zero, `to` the positive one, where the money went. Undefined for any other postings.
 */
export function oneLine(
  postings: readonly Posting[],
): { readonly to: Posting; readonly from: Posting } | undefined {
  const [a, b] = postings;
  if (postings.length !== 2 || !a || !b) return undefined;
  if (a.amount.commodity !== b.amount.commodity) return undefined;
  if (compareValues(sumValues([a.amount.value, b.amount.value]), "0") !== 0) return undefined;
  return compareValues(a.amount.value, "0") >= 0 ? { to: a, from: b } : { to: b, from: a };
}

// The months of an account without a billing cycle, which is reconciled one calendar month at a
// time. A month's closing, what a Balance asserts and what is not cleared are Core's
// reconciliation as of its end, and its opening is the closing of the day before it
// (hueke docs/core/balance.md, "Reconciliation view"); nothing is worked out here.

import { compareText, query, type Hueke, type ReconcileView } from "@hueke/hueke";
import { addDays, monthOf } from "./calendar";
import { perLedgerKey, transactionIndex } from "./memo";
import { isMarkable } from "./reconciliation";
import { viewsAt } from "./statements";

/** A month an account has something in, "2026-11". */
export interface AccountMonth {
  readonly month: string;
  /** How many of its postings in the month are left to mark cleared. */
  readonly uncleared: number;
}

/** The months the account, sub-accounts included, has a posting in, or a Balance on it. */
const usedMonths = perLedgerKey((ledger: Hueke, account: string): readonly AccountMonth[] => {
  const transactions = transactionIndex(ledger);
  const months = new Map<string, number>();
  const add = (date: string, uncleared: number): void => {
    const month = monthOf(date);
    months.set(month, (months.get(month) ?? 0) + uncleared);
  };
  for (const p of query(ledger).axis("effective").accounts(account).postings()) {
    const tx = transactions.get(p.transaction);
    const left = p.status === "none" && tx !== undefined && isMarkable(ledger, tx, p);
    add(p.effective.localEnd, left ? 1 : 0);
  }
  for (const b of ledger.balances) if (b.account === account) add(b.effective.localEnd, 0);
  return [...months]
    .map(([month, uncleared]) => ({ month, uncleared }))
    .sort((a, b) => compareText(a.month, b.month));
});

/**
 * The months to choose among, earliest first: those the account has something in, and the month
 * of `at`, the one shown. None for an account with nothing at all.
 */
export function monthsOf(ledger: Hueke, account: string, at: string): readonly AccountMonth[] {
  const used = usedMonths(ledger, account);
  const month = monthOf(at);
  if (used.length === 0 || used.some((m) => m.month === month)) return used;
  return [...used, { month, uncleared: 0 }].sort((a, b) => compareText(a.month, b.month));
}

/**
 * An account's reconciliation, by commodity, over the month of a local date up to that date; the
 * key is the account and the date, as `viewsAt` takes them. Its postings are those Core counts by
 * then and not yet by the end of the month before, however many Balances the month has.
 */
export const monthViews = perLedgerKey((ledger: Hueke, key: string): readonly ReconcileView[] => {
  const views = viewsAt(ledger, key);
  if (views.length === 0) return views;
  const [account = "", at = ""] = key.split("\n");
  const before = addDays(`${monthOf(at)}-01`, -1);
  const earlier = new Map(viewsAt(ledger, `${account}\n${before}`).map((v) => [v.commodity, v]));
  const own = query(ledger).axis("effective").accounts(account);
  const counted = new Set(own.until(before).postings());
  const postings = own
    .until(at)
    .postings()
    .filter((p) => !counted.has(p));
  return views.map((v) => {
    const last = earlier.get(v.commodity);
    return {
      ...v,
      range: { ...(last && { after: last.range.until }), until: v.range.until },
      opening: last?.closing ?? { value: "0", commodity: v.commodity },
      postings: postings.filter((p) => p.amount.commodity === v.commodity).map((p) => p.id),
    };
  });
});

// Where each account stands against its bank as of a date: what is left to reconcile, what has
// been, and what never was. The balances' checks, the statements and the marks are Core's (hueke
// docs/core/balance.md, docs/core/cycles.md); here they are only counted up to the date.

import {
  compareText,
  compareValues,
  negateValue,
  sumValues,
  timeOnAxis,
  type Amount,
  type Hueke,
  type Id,
  type Posting,
  type ReconcileView,
  type Transaction,
} from "@hueke/hueke";
import { balanceCheck } from "./assertions";
import { today } from "./calendar";
import { perLedger, perLedgerKey } from "./memo";
import { obligationOf, obligationAccounts } from "./navigation";
import { hasBillingCycle, statementsOf, viewsAt } from "./statements";
import { statusOf } from "./status";
import { accountType } from "./tree";
import { isWritable } from "./write";

/**
 * What is left of an account: something to do, nothing, or it was never reconciled: no Balance,
 * no posting marked cleared, and no billing cycle.
 */
export type StandingState = "todo" | "done" | "never";

export interface Standing {
  readonly account: Id;
  readonly state: StandingState;
  /** Whether a Balance on it does not hold. */
  readonly failed: boolean;
  /** Its last statement closed by then, by label, when no Balance checks it. */
  readonly statement?: string;
  /** How many of its own postings are left to mark cleared (`isMarkable`). */
  readonly uncleared: number;
  /** The date of its last Balance that holds, a local date. */
  readonly held?: string;
}

/**
 * Whether a posting can be marked cleared: one written in the ledger. Those Core generates, such
 * as a pad's, and those converted from a group ledger are never left to check.
 */
export const isMarkable = (ledger: Hueke, tx: Transaction, p: Posting): boolean =>
  p.origin !== undefined && isWritable(ledger, tx);

/** What an account has of its own, by local date, whatever the date asked for. */
interface Marks {
  /** The dates of its postings not marked cleared, earliest first. */
  readonly uncleared: string[];
  /** The date of the first posting marked cleared. */
  cleared?: string;
  /** The date of its first posting or Balance. */
  first?: string;
  readonly held: string[];
  readonly failed: string[];
}

/** The accounts reconciled with a bank: assets and liabilities, without receivables and payables. */
export function isReconciled(ledger: Hueke, account: Id): boolean {
  const type = accountType(ledger, account);
  return (
    (type === "asset" || type === "liability") &&
    obligationOf(ledger, account) === undefined &&
    !obligationAccounts(ledger).includes(account)
  );
}

const marksByAccount = perLedger((ledger: Hueke): ReadonlyMap<Id, Marks> => {
  const accounts = new Map<Id, Marks>();
  const skipped = new Set<Id>();
  const of = (account: Id): Marks | undefined => {
    const own = accounts.get(account);
    if (own || skipped.has(account)) return own;
    if (!isReconciled(ledger, account)) {
      skipped.add(account);
      return undefined;
    }
    const marks: Marks = { uncleared: [], held: [], failed: [] };
    accounts.set(account, marks);
    return marks;
  };
  const earlier = (a: string | undefined, b: string): string => (a === undefined || b < a ? b : a);
  for (const tx of ledger.transactions) {
    if (tx.occurrence !== "occurred") continue;
    for (const p of tx.postings) {
      const marks = of(p.account);
      if (!marks) continue;
      const date = timeOnAxis(tx, p, "effective").localEnd;
      marks.first = earlier(marks.first, date);
      if (statusOf(tx, p) === "cleared") marks.cleared = earlier(marks.cleared, date);
      else if (isMarkable(ledger, tx, p)) marks.uncleared.push(date);
    }
  }
  for (const b of ledger.balances) {
    const marks = of(b.account);
    if (!marks) continue;
    const date = b.effective.localDate;
    const status = balanceCheck(ledger, b)?.status;
    marks.first = earlier(marks.first, date);
    if (status === "mismatch") marks.failed.push(date);
    // One on an entity's part of the account says nothing of the whole.
    else if (b.entity === undefined && (status === "holds" || status === "padded"))
      marks.held.push(date);
  }
  for (const marks of accounts.values())
    for (const dates of [marks.uncleared, marks.held, marks.failed]) dates.sort(compareText);
  return accounts;
});

/** The last statement closed by `at`, by label, when a Balance checks it in no commodity. */
function unchecked(ledger: Hueke, account: Id, at: string): string | undefined {
  if (!hasBillingCycle(ledger, account)) return undefined;
  const closed = statementsOf(viewsAt(ledger, `${account}\n${at}`)).filter((s) =>
    s.views.some((v) => v.progress !== undefined),
  );
  const last = closed.at(-1);
  return last && !last.views.some((v) => v.checked === true) ? last.period.label : undefined;
}

/**
 * Where every account reconciled with a bank stands as of `at`, a local date, those with nothing
 * by then left out. What is left to do comes first: the accounts whose Balance does not hold,
 * then those with a statement to check, then the one reconciled longest ago; the others in the
 * ledger's order.
 */
export const standings = perLedgerKey((ledger: Hueke, at: string): readonly Standing[] => {
  const upTo = (dates: readonly string[]): number => dates.filter((d) => d <= at).length;
  const all: Standing[] = [];
  for (const [account, marks] of marksByAccount(ledger)) {
    if (marks.first === undefined || marks.first > at) continue;
    const held = marks.held[upTo(marks.held) - 1];
    const failed = upTo(marks.failed) > 0;
    const uncleared = upTo(marks.uncleared);
    const statement = unchecked(ledger, account, at);
    const known =
      held !== undefined ||
      failed ||
      (marks.cleared !== undefined && marks.cleared <= at) ||
      hasBillingCycle(ledger, account);
    const left = failed || statement !== undefined || uncleared > 0;
    all.push({
      account,
      state: !known ? "never" : left ? "todo" : "done",
      failed,
      uncleared,
      ...(held !== undefined && { held }),
      ...(statement !== undefined && { statement }),
    });
  }
  const order = new Map(ledger.accounts.map((a, i) => [a.id, i]));
  const rank = (s: Standing): number =>
    s.state !== "todo" ? 3 : s.failed ? 0 : s.statement !== undefined ? 1 : 2;
  return all.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 2 ? compareText(a.held ?? "", b.held ?? "") : 0) ||
      (order.get(a.account) ?? 0) - (order.get(b.account) ?? 0),
  );
});

/** How many accounts are left to reconcile as of the last day of a period, or today if earlier. */
export function leftToReconcile(
  ledger: Hueke,
  last: string,
): { readonly at: string; readonly count: number } {
  const now = today();
  const at = last < now ? last : now;
  return { at, count: standings(ledger, at).filter((s) => s.state === "todo").length };
}

/**
 * The books minus what the bank says, in the view's commodity, as Core takes a Balance's
 * difference: above zero, the books have more than the bank.
 */
export function bankDifference(v: ReconcileView, bank: Amount): Amount {
  return {
    value: sumValues([v.closing.value, negateValue(bank.value)]),
    commodity: v.commodity,
  };
}

/** Whether an amount is zero. */
export const isZero = (a: Amount): boolean => compareValues(a.value, "0") === 0;

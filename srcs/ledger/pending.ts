// What is waiting for something to be done, for the calendar's "To do" part: the planned
// transactions whose days have passed or come within a week, the periods of schedules and
// installment plans nothing is written for whose days have or do, and the statements not settled
// whose due dates have or do. Dates, progress and whether a period or a statement is overdue are Core's.

import {
  compareText,
  plannedTransactions,
  type Account,
  type Amount,
  type Hueke,
  type Transaction,
} from "@hueke/hueke";
import { addDays } from "./calendar";
import { perLedgerKey } from "./memo";
import { rulesOf, type AnyRule } from "./period-list";
import { billingAccounts, viewsAt } from "./statements";

/** How many days ahead of today something is listed. */
const DAYS_AHEAD = 7;

/** A day before any period, however long overdue. */
const EARLIEST = "1900-01-01";

interface Waiting {
  /** A local date: the last day of a planned transaction, or a statement's due date. */
  readonly date: string;
  /** Whether that day has passed. */
  readonly overdue: boolean;
}

interface PlannedTransaction extends Waiting {
  readonly kind: "planned";
  readonly transaction: Transaction;
}

/** A period of a schedule or an installment plan with no transaction. */
interface DuePeriod extends Waiting {
  readonly kind: "period";
  readonly rule: AnyRule;
  /** Whether it posts itself on its day, so nothing has to be done. */
  readonly posts: boolean;
  /** The one planned for it, which is not in the ledger. */
  readonly transaction: Transaction;
}

interface DueStatement extends Waiting {
  readonly kind: "statement";
  readonly account: Account;
  /** The period's label, which names the statement. */
  readonly label: string;
  /** What is left to pay, as Core gives it: positive. */
  readonly remaining: Amount;
}

export type Pending = PlannedTransaction | DuePeriod | DueStatement;

/** What is waiting as of `today`, a local date, by date, so what is overdue comes first. */
export const pendingAt = perLedgerKey((ledger: Hueke, today: string): readonly Pending[] => {
  const last = addDays(today, DAYS_AHEAD);
  const planned = ledger.transactions.flatMap((transaction): Pending[] => {
    const { localDate, localEnd } = transaction.effective;
    if (transaction.occurrence !== "planned" || localDate > last) return [];
    return [{ kind: "planned", date: localEnd, overdue: localEnd < today, transaction }];
  });
  return [
    ...planned,
    ...duePeriods(ledger, today, last),
    ...dueStatements(ledger, today, last),
  ].sort((a, b) => compareText(a.date, b.date));
});

/** Each rule's periods overdue, and its next one when that is due by `last`. */
function duePeriods(ledger: Hueke, today: string, last: string): DuePeriod[] {
  return rulesOf(ledger).flatMap((rule) => {
    const { id } = rule.record;
    // One written, still planned, is among the transactions.
    const found = plannedTransactions(ledger, {
      at: today,
      range: `${EARLIEST}..${last}`,
      schedules: [id],
    }).filter((x) => !x.transaction.origin);
    const next = found.find((x) => x.period.overdue !== true);
    return found
      .filter((x) => x === next || x.period.overdue === true)
      .map(({ period, transaction }) => ({
        kind: "period",
        date: period.date,
        overdue: period.overdue === true,
        rule,
        posts: rule.record.automatic && period.overdue !== true,
        transaction,
      }));
  });
}

/**
 * The closed statements not settled and due by `last`. A statement's amount takes in what the ones
 * before it left unpaid, so only the latest of an account in a commodity is listed.
 */
function dueStatements(ledger: Hueke, today: string, last: string): DueStatement[] {
  return billingAccounts(ledger).flatMap(({ account }) => {
    const latest = new Map<string, DueStatement>();
    for (const v of viewsAt(ledger, `${account.id}\n${today}`)) {
      if (!v.period || !v.progress || v.due === undefined || v.due > last) continue;
      latest.delete(v.commodity);
      if (v.progress.settled) continue;
      latest.set(v.commodity, {
        kind: "statement",
        date: v.due,
        overdue: v.overdue === true,
        account,
        label: v.period.label,
        remaining: v.progress.remaining,
      });
    }
    return [...latest.values()];
  });
}

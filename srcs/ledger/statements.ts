// Billing cycles: the statements of an account with one, as Core's `reconcile` gives them, one view
// per period and commodity, and the closing and due dates of every billing cycle for the calendar
// (hueke docs/core/cycles.md). Every date, range and status is Core's; nothing is worked out here.

import {
  periods,
  reconcile,
  type Account,
  type Hueke,
  type Id,
  type Period,
  type ReconcileView,
} from "@hueke/hueke";
import { addDays, shiftMonth, monthOf } from "./calendar";
import { perLedger, perLedgerKey } from "./memo";

/** An account with a billing cycle, with its anchor, which names its periods. */
export interface BillingAccount {
  readonly account: Account;
  readonly anchor: string;
}

/** The accounts with a billing cycle, in the ledger's order. */
export const billingAccounts = perLedger((ledger: Hueke): readonly BillingAccount[] =>
  ledger.accounts.flatMap((account) =>
    account.statement && account.anchor !== undefined ? [{ account, anchor: account.anchor }] : [],
  ),
);

/** Whether the account has a billing cycle, and so is reconciled one statement at a time. */
export const hasBillingCycle = (ledger: Hueke, account: string): boolean =>
  billingAccounts(ledger).some((b) => b.account.id === account);

/**
 * The statement a period anchor names, such as `card/2026-10` or `card/n10`: the account whose
 * billing cycle the anchor is, and the period as written after the slash. None when the anchor
 * is no billing cycle's period.
 */
export function statementOf(
  ledger: Hueke,
  anchor: string,
): { readonly account: Id; readonly statement: string } | undefined {
  const slash = anchor.indexOf("/");
  if (slash < 1 || slash === anchor.length - 1) return undefined;
  const name = anchor.slice(0, slash);
  const found = billingAccounts(ledger).find((b) => b.anchor === name);
  return found && { account: found.account.id, statement: anchor.slice(slash + 1) };
}

/** One statement: its period, and its view in each commodity the account has by then. */
export interface Statement {
  readonly period: Period;
  readonly views: readonly ReconcileView[];
}

/** Core's views as statements, by period number, each with its commodities in Core's order. */
export function statementsOf(views: readonly ReconcileView[]): Statement[] {
  const byNumber = new Map<number, { period: Period; views: ReconcileView[] }>();
  for (const v of views) {
    if (!v.period) continue;
    const own = byNumber.get(v.period.n);
    if (own) own.views.push(v);
    else byNumber.set(v.period.n, { period: v.period, views: [v] });
  }
  return [...byNumber.values()].sort((a, b) => a.period.n - b.period.n);
}

/**
 * Whether `chosen`, a period label or `n<number>`, names the period. The first period of a month
 * may also be written with its place, `2026-03/1`, which Core's label leaves out.
 */
export const names = (period: Period, chosen: string): boolean =>
  [period.label, `${period.label}/1`, `n${String(period.n)}`].includes(chosen);

/**
 * The statement shown: the one chosen, by label or number, when there is one; else the last one
 * past its closing date, which has progress; else the last.
 */
export function shownStatement(
  statements: readonly Statement[],
  chosen: string,
): Statement | undefined {
  if (chosen !== "") {
    const found = statements.find((s) => names(s.period, chosen));
    if (found) return found;
  }
  const closed = statements.filter((s) => s.views.some((v) => v.progress !== undefined));
  return closed.at(-1) ?? statements.at(-1);
}

/** An account's reconciliation views at a local date, kept per ledger. */
export const viewsAt = perLedgerKey((ledger: Hueke, key: string): readonly ReconcileView[] => {
  const [account = "", at = ""] = key.split("\n");
  return reconcile(ledger, { account, at });
});

/** What a day of the calendar shows of a billing cycle: a statement's closing or due date. */
export interface StatementMark {
  readonly account: Account;
  readonly label: string;
  readonly kind: "closes" | "due";
  /** The day it falls on, a local date. */
  readonly date: string;
  /**
   * The statement's closing date, a local date: Core lists a statement only once the one before
   * has closed, so one to come is opened as of this date.
   */
  readonly closes: string;
  /** On a due date: whether the statement is overdue today. */
  readonly overdue: boolean;
}

/**
 * The closing and due dates of every billing cycle from `first` to `last`, local dates, by date;
 * each date's marks in the order of the accounts, closings first. Periods and their closing
 * dates are judged at `today` or at `last`, whichever is later, so the periods to come are drawn
 * too; due dates come from the statements Core lists by then, and whether one is overdue is judged
 * at `today`. Nothing is drawn from more than two years past today.
 */
export function statementMarks(
  ledger: Hueke,
  first: string,
  last: string,
  today: string,
): ReadonlyMap<string, readonly StatementMark[]> {
  return marksOf(ledger, `${first}\n${last}\n${today}`);
}

/** The first date Core reads in a ledger: a range before it is rejected. */
const FIRST_DATE = "0001-01-01";
/** How many years past today the calendar draws statements. */
const HORIZON_YEARS = 2;

const marksOf = perLedgerKey(
  (ledger: Hueke, key: string): ReadonlyMap<string, readonly StatementMark[]> => {
    const [first = "", last = "", today = ""] = key.split("\n");
    const marks = new Map<string, StatementMark[]>();
    const add = (date: string, mark: StatementMark): void => {
      if (date < first || date > last) return;
      const own = marks.get(date);
      if (own) own.push(mark);
      else marks.set(date, [mark]);
    };
    // Core lists every period up to the date asked for, so far ahead of today nothing is drawn.
    const horizon = `${String(Number(today.slice(0, 4)) + HORIZON_YEARS)}${today.slice(4)}`;
    if (first > horizon || first < FIRST_DATE) return marks;
    const end = last > today ? last : today;
    // A due date comes some time after its closing: the periods of the months before cover it.
    const before = `${shiftMonth(monthOf(first), -3)}-01`;
    const since = before < FIRST_DATE || first < "0001-04" ? FIRST_DATE : before;
    for (const { account, anchor } of billingAccounts(ledger)) {
      const list = periods(ledger, { cycle: anchor, at: end, range: `${since}..${end}` });
      for (const p of list)
        add(p.date, {
          account,
          label: p.label,
          kind: "closes",
          date: p.date,
          closes: p.date,
          overdue: false,
        });
      const overdue = new Set(
        viewsAt(ledger, `${account.id}\n${today}`)
          .filter((v) => v.overdue === true && v.period)
          .map((v) => v.period?.label),
      );
      const due = new Map<string, { date: string; closes: string }>();
      for (const v of viewsAt(ledger, `${account.id}\n${end}`))
        if (v.period && v.due !== undefined)
          due.set(v.period.label, { date: v.due, closes: v.range.until.localEnd });
      for (const [label, { date, closes }] of due)
        add(date, { account, label, kind: "due", date, closes, overdue: overdue.has(label) });
    }
    for (const list of marks.values())
      list.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "closes" ? -1 : 1));
    return marks;
  },
);

/** The first day a statement covers: the day after the previous closing; none for the first. */
export const statementStart = (view: ReconcileView): string | undefined =>
  view.range.after && addDays(view.range.after.localEnd, 1);

// The periods of a schedule or an installment plan one after another: when each happened or will,
// what state it is in, and what it says otherwise than the rule. Draws nothing.

import {
  compareValues,
  negateValue,
  periods,
  plannedTransactions,
  type Amount,
  type Hueke,
  type Installment,
  type Period,
  type Schedule,
  type Transaction,
} from "@hueke/hueke";
import { sumAmounts } from "./amounts";
import { shiftMonth } from "./calendar";
import { perLedgerKey, transactionIndex } from "./memo";
import { referenceText } from "./notes";
import { isPosted, rulePeriod } from "./periods";
import { statusOf, type StatusKind } from "./status";
import { primaryOfKey, tagKey, tagText } from "./tags";

/** Something a period says otherwise than its rule. */
export type Difference =
  | {
      readonly kind: "date" | "description" | "entities" | "tags";
      readonly was: string;
      readonly now: string;
    }
  | {
      readonly kind: "amount";
      readonly account: string;
      readonly was: Amount;
      readonly now: Amount;
    }
  | { readonly kind: "added" | "removed"; readonly account: string };

export interface PeriodRow {
  readonly n: number;
  readonly label: string;
  /** The day of its transaction; without one, the day it is planned for. */
  readonly date: string;
  /** Its transaction's; without one, whether it is skipped, overdue or still to come. */
  readonly state: StatusKind | "skipped" | "overdue" | "upcoming";
  /** Its transaction in the ledger. */
  readonly transaction?: Transaction;
  /** Whether Core posted it, and nothing is written. */
  readonly posted: boolean;
  /** Its transaction, or the one planned; none when it is skipped. */
  readonly says?: Transaction;
  readonly differences: readonly Difference[];
}

/** A period of a schedule or an installment plan with no transaction in the ledger. */
export interface UnwrittenPeriod {
  readonly rule: AnyRule;
  /** The local date it is planned for. */
  readonly date: string;
  /** Whether that day has passed. */
  readonly overdue: boolean;
  /** Whether it posts itself on its day, so nothing has to be done. */
  readonly posts: boolean;
  /** The one planned for it, which is not in the ledger. */
  readonly transaction: Transaction;
}

/**
 * The periods from the day `first` to `last` nothing is written for, judged at the day `today`: by
 * rule, each rule's in order.
 */
export function unwrittenPeriods(
  ledger: Hueke,
  first: string,
  last: string,
  today: string,
): readonly UnwrittenPeriod[] {
  return unwritten(ledger, `${first} ${last} ${today}`);
}

const unwritten = perLedgerKey((ledger: Hueke, key: string): readonly UnwrittenPeriod[] => {
  const [first = "", last = "", at = ""] = key.split(" ");
  return rulesOf(ledger).flatMap((rule) =>
    plannedTransactions(ledger, { at, range: `${first}..${last}`, schedules: [rule.record.id] })
      // One written, still planned, is among the transactions.
      .filter((x) => !x.transaction.origin)
      .map(({ period, transaction }) => ({
        rule,
        date: period.date,
        overdue: period.overdue === true,
        posts: rule.record.automatic && period.overdue !== true,
        transaction,
      })),
  );
});

/** The months of a step of each unit, to look ahead by. */
const MONTHS = { day: 1, week: 1, month: 1, quarter: 3, year: 12 } as const;

/** A schedule or an installment plan, with no period in particular. */
export type AnyRule =
  | { readonly kind: "schedule"; readonly record: Schedule }
  | { readonly kind: "installment"; readonly record: Installment };

/** The schedules, then the installment plans, each in the order declared. */
export const rulesOf = (ledger: Hueke): AnyRule[] => [
  ...ledger.schedules.map((record) => ({ kind: "schedule" as const, record })),
  ...ledger.installments.map((record) => ({ kind: "installment" as const, record })),
];

export const findRule = (ledger: Hueke, id: string): AnyRule | undefined =>
  rulesOf(ledger).find((x) => x.record.id === id);

/**
 * The periods of the rule `id` at the day `at`, in order: all of an installment plan's; of a
 * schedule's, those up to `at` and at most `ahead` after it.
 */
export function periodRows(ledger: Hueke, id: string, at: string, ahead: number): PeriodRow[] {
  const found = periodsOf(ledger, id, at, ahead);
  const last = found.reduce((a, p) => (p.date > a ? p.date : a), at);
  const first = found.reduce((a, p) => (p.date < a ? p.date : a), at);
  const planned = new Map(
    plannedTransactions(ledger, { at, range: `${first}..${last}`, schedules: [id] }).map((x) => [
      x.period.n,
      x.transaction,
    ]),
  );
  const byId = transactionIndex(ledger);
  return found.map((p): PeriodRow => {
    const tx = byId.get(`${id}/${p.label}`) ?? byId.get(`${id}/n${String(p.n)}`);
    const says = tx ?? planned.get(p.n);
    const date = tx?.effective.localDate ?? p.date;
    return {
      n: p.n,
      label: p.label,
      date,
      state: tx ? late(tx, date, at) : stateOf(p),
      posted: tx !== undefined && isPosted(tx),
      ...(tx && { transaction: tx }),
      ...(says && { says }),
      differences: [
        ...(date === p.nominal ? [] : [{ kind: "date" as const, was: p.nominal, now: date }]),
        ...(tx ? differencesOf(ledger, tx) : []),
      ],
    };
  });
}

/** Every period of an installment plan, judged at `at`. */
export function planPeriods(ledger: Hueke, plan: Installment, at: string): readonly Period[] {
  const [first, last] = [plan.periods[0], plan.periods.at(-1)];
  if (!first || !last) return [];
  const range = `${first.label.slice(0, 7)}..${last.label.slice(0, 7)}`;
  return periods(ledger, { cycle: plan.id, at, range });
}

function periodsOf(ledger: Hueke, id: string, at: string, ahead: number): readonly Period[] {
  const rule = findRule(ledger, id);
  if (!rule) return [];
  if (rule.kind === "installment") return planPeriods(ledger, rule.record, at);
  const { segments } = rule.record.cycle;
  const [first] = segments;
  const every = segments.at(-1)?.every;
  if (!first || !every) return [];
  // A period more than asked for, as one near the end of a month may be past.
  const start = first.from > at ? first.from : at;
  const end = shiftMonth(start.slice(0, 7), (ahead + 1) * every.n * MONTHS[every.unit]);
  const all = periods(ledger, { cycle: id, at, range: `${first.from.slice(0, 7)}..${end}` });
  let left = ahead;
  return all.filter((p) => p.date <= at || left-- > 0);
}

const stateOf = (p: Period): PeriodRow["state"] =>
  p.realization === "skipped" ? "skipped" : p.overdue === true ? "overdue" : "upcoming";

/** A transaction still planned after its day is overdue. */
const late = (tx: Transaction, date: string, at: string): PeriodRow["state"] => {
  const status = statusOf(tx);
  return status === "planned" && date < at ? "overdue" : status;
};

/** What a period's transaction says otherwise than its rule, its day apart. */
function differencesOf(ledger: Hueke, tx: Transaction): Difference[] {
  const found = rulePeriod(ledger, tx);
  // One cancelled with nothing but its header takes nothing from the rule: it changes nothing.
  if (!found || isPosted(tx) || tx.postings.length === 0) return [];
  const { rule, lines } = found;
  const { record } = rule;
  const out: Difference[] = [];
  const text = (kind: "description" | "entities" | "tags", was: string, now: string): void => {
    if (was !== now) out.push({ kind, was, now });
  };
  const tagsOf = (x: Pick<Transaction, "primaryTag" | "tags">): string =>
    [
      ...(x.primaryTag === undefined ? [] : [`^${x.primaryTag}`]),
      ...x.tags.filter((g) => primaryOfKey(tagKey(g)) !== undefined).map(tagText),
    ].join(" ");
  text("description", record.description ?? "", tx.description ?? "");
  text("entities", record.refs.map(referenceText).join(" "), tx.refs.map(referenceText).join(" "));
  text("tags", tagsOf(record), tagsOf(tx));
  const left = [...tx.postings];
  for (const { line, amount } of lines) {
    const at = left.findIndex((p) => p.account === line.account);
    const [p] = at < 0 ? [] : left.splice(at, 1);
    if (!p) out.push({ kind: "removed", account: line.account });
    else if (
      p.amount.commodity !== amount.commodity ||
      compareValues(p.amount.value, amount.value) !== 0
    )
      out.push({ kind: "amount", account: p.account, was: amount, now: p.amount });
  }
  for (const p of left) out.push({ kind: "added", account: p.account });
  // The line the rule leaves to Core only follows the others.
  const follows = lines.find((x) => x.line.amount === undefined)?.line.account;
  const amounts = out.filter((d) => d.kind === "amount");
  return amounts.length > 1 ? out.filter((d) => d.kind !== "amount" || d.account !== follows) : out;
}

/**
 * What is paid in a period of an installment plan, principal with interest and fee: what leaves
 * the account it is paid from. `headline` would give the interest alone, as the principal only
 * moves from one account to a debt.
 */
export const paidIn = (tx: Transaction): readonly Amount[] =>
  sumAmounts(
    tx.postings
      .filter((p) => p.amount.value.startsWith("-"))
      .map(({ amount }) => ({ ...amount, value: negateValue(amount.value) })),
  );

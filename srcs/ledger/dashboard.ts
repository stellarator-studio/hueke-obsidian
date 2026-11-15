// The data of a ledger's overviews: the accounts that are not obligations; every account's balance
// under a tab's conditions; every account's change in one period on the accounting axis; the
// cash flow of the asset accounts in a period; income and expense by category in one period, or
// among the members of a primary tag; and income and expense totals by period on the accounting
// axis.

import {
  balance,
  compareValues,
  periodLabel,
  query,
  type AccountTreeRow,
  type AccountType,
  type Amount,
  type Bucket,
  type Hueke,
  type Id,
  type Query,
} from "@hueke/hueke";
import { sumByCommodity } from "./amounts";
import { addDays, monthKey, monthOf, shiftMonth } from "./calendar";
import { perLedger, perLedgerKey } from "./memo";
import { isBelow, obligationAccounts } from "./navigation";
import { filtered, type Filters } from "./filters";
import { byFrequency, compareText, mostFrequent } from "./order";
import { tagTarget } from "./tags";
import { accountType, buildTree, firstRows, withoutObligations } from "./tree";

/**
 * The accounts of the given types whose whole subtree holds no obligation. A query on accounts
 * includes their sub-accounts, so an account with an obligation below it cannot be given: its own
 * postings are left out.
 */
export function plainAccounts(ledger: Hueke, types: readonly AccountType[]): Id[] {
  const obligations = obligationAccounts(ledger);
  return ledger.accounts
    .filter(
      (a) =>
        a.type !== undefined &&
        types.includes(a.type) &&
        a.obligation === undefined &&
        !obligations.some((o) => isBelow(o, a.id)),
    )
    .map((a) => a.id);
}

export const BALANCE_SHEET: readonly AccountType[] = ["asset", "liability", "equity"];

/**
 * Every account's balance under a tab's conditions (`filtered`), as the account tab shows them
 * with no account chosen. With a period, each account's change in it; else the balances up to the
 * date as of which, `today` when none, of the asset, liability and equity accounts only, whose
 * balances mean something. An obligation account is one row, its subtotal, which counts its
 * obligations, settled ones too; they are not listed (`withoutObligations`). Throws on time text
 * Core cannot read.
 */
export function accountBalances(ledger: Hueke, f: Filters, today: string): AccountTreeRow[] {
  const ranged = f.period.trim() !== "";
  const asOf = ranged || f.at.trim() !== "" ? f : { ...f, at: today };
  const rows = withoutObligations(ledger, balance(ledger, filtered(ledger, asOf)));
  if (ranged) return [...rows];
  return rows.filter((r) => {
    const type = accountType(ledger, r.account);
    return type !== undefined && BALANCE_SHEET.includes(type);
  });
}

/**
 * How much each account changed in one period on the accounting axis, receivables and payables
 * included: the period's balances (`balance` within the period) of every account. An obligation
 * account is one row, its subtotal, which counts its obligations, settled ones too; they are not
 * listed (`withoutObligations`).
 */
export function accountChanges(ledger: Hueke, bucket: Bucket, period: string): AccountTreeRow[] {
  return [
    ...withoutObligations(
      ledger,
      balance(ledger, query(ledger).axis("accounting").within(periodTime(bucket, period))),
    ),
  ];
}

/**
 * The totals of the roots of the given types among balance rows, such as the changes of a
 * period, added up by commodity in commodity order: a root's row is its subtotal, which Core
 * works out even when only accounts under it were asked for. A root without a row adds nothing.
 */
export function rootTotals(
  ledger: Hueke,
  rows: readonly AccountTreeRow[],
  types: readonly AccountType[],
): Amount[] {
  const roots = new Set(ledger.roots.filter((r) => types.includes(r.type)).map((r) => r.name));
  // A root has one row, or two when it has postings of its own: the subtotal comes first.
  const first = firstRows();
  return sum(
    rows.filter((r) => r.depth === 1 && roots.has(r.account) && first(r)).flatMap((r) => r.amounts),
  );
}

/**
 * The cash flow of the asset accounts that are not obligations in `period`, time text a query
 * reads, on the effective axis: each one's net change, as Core's recipe for cash flow gives it
 * (hueke docs/core/query.md, "API").
 */
export function cashFlow(ledger: Hueke, period: string): AccountTreeRow[] {
  const accounts = plainAccounts(ledger, ["asset"]);
  if (accounts.length === 0) return [];
  return balance(
    ledger,
    query(ledger)
      .accounts(...accounts)
      .within(period),
  );
}

/**
 * A period label as time text a query reads. Quarters are only group labels in Core, so
 * "2026-Q4" becomes the months it covers, "2026-10..2026-12"; other labels are time text already.
 */
export function periodTime(bucket: Bucket, label: string): string {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(label);
  if (bucket !== "quarter" || !quarter) return label;
  const [, year = "", q = "1"] = quarter;
  const first = (Number(q) - 1) * 3 + 1;
  return `${monthKey(Number(year), first)}..${monthKey(Number(year), first + 2)}`;
}

export type { Bucket };

/** The period lengths the charts offer; a day is too short to compare by. */
export const PERIOD_LENGTHS: readonly Bucket[] = ["week", "month", "quarter", "year"];

/** A local date moved by `n` periods; months, quarters and years move from the 1st. */
export function shiftDate(date: string, bucket: Bucket, n: number): string {
  if (bucket === "day" || bucket === "week") return addDays(date, bucket === "week" ? 7 * n : n);
  const months = bucket === "year" ? 12 : bucket === "quarter" ? 3 : 1;
  return `${shiftMonth(monthOf(date), months * n)}-01`;
}

/**
 * The first and last local dates of the period `date` falls in. A week follows the ledger's first
 * day of the week, as Core labels it.
 */
export function periodDays(
  ledger: Hueke,
  bucket: Bucket,
  date: string,
): { readonly first: string; readonly last: string } {
  if (bucket === "day") return { first: date, last: date };
  if (bucket === "week") {
    const label = periodLabel(ledger, date, bucket);
    const edge = (step: number): string => {
      let d = date;
      for (let i = 0; i < 6 && periodLabel(ledger, addDays(d, step), bucket) === label; i++)
        d = addDays(d, step);
      return d;
    };
    return { first: edge(-1), last: edge(1) };
  }
  const months = bucket === "year" ? 12 : bucket === "quarter" ? 3 : 1;
  const [year = 0, month = 1] = monthOf(date).split("-").map(Number);
  const start = monthKey(year, Math.floor((month - 1) / months) * months + 1);
  return { first: `${start}-01`, last: addDays(`${shiftMonth(start, months)}-01`, -1) };
}

export interface Period {
  readonly label: string; // as Core labels it, such as "2026-11" or "2026-W45"
  readonly date: string; // a local date inside it
}

/** The period a date falls in. */
export function periodOf(ledger: Hueke, bucket: Bucket, date: string): Period {
  return { label: periodLabel(ledger, date, bucket), date };
}

/** The most periods a range gives, so a day chart over many years stays drawable. */
const MAX_PERIODS = 5000;

/** Every period from the one `first` falls in to the one `last` falls in, oldest first. */
export function periodsBetween(
  ledger: Hueke,
  bucket: Bucket,
  first: string,
  last: string,
): Period[] {
  const end = periodLabel(ledger, last, bucket);
  const out: Period[] = [];
  for (let d = first; out.length < MAX_PERIODS; d = shiftDate(d, bucket, 1)) {
    const period = periodOf(ledger, bucket, d);
    if (period.label > end && out.length > 0) break;
    out.push(period);
    if (period.label === end) break;
  }
  return out;
}

/**
 * The local dates the ledger's transactions that occurred cover on the accounting axis, from the
 * earliest to the latest, or undefined for a ledger without any.
 */
export const accountingRange = perLedger(
  (ledger: Hueke): { readonly first: string; readonly last: string } | undefined => {
    let first: string | undefined;
    let last: string | undefined;
    for (const tx of ledger.transactions) {
      // Planned and cancelled transactions are not counted, as Core's queries leave them out.
      if (tx.occurrence !== "occurred") continue;
      if (first === undefined || tx.accounting.localDate < first) first = tx.accounting.localDate;
      if (last === undefined || tx.accounting.localEnd > last) last = tx.accounting.localEnd;
    }
    return first !== undefined && last !== undefined ? { first, last } : undefined;
  },
);

export interface PeriodTotals {
  readonly period: Period;
  readonly income: Amount[]; // as in the ledger: negative when earned
  readonly expense: Amount[]; // as in the ledger: positive when spent
  readonly total: Amount[]; // income and expense together, as in the ledger
}

/**
 * Income and expense by period label on the accounting axis, as Core groups them, kept per
 * ledger and period length: choosing another period draws again without asking Core again.
 */
const flowGroups = perLedgerKey(
  (
    ledger: Hueke,
    bucket: string,
  ): {
    readonly income: ReadonlyMap<string, readonly Amount[]>;
    readonly expense: ReadonlyMap<string, readonly Amount[]>;
  } => {
    const key = bucket as Bucket;
    const byType = (type: "income" | "expense"): Map<string, readonly Amount[]> => {
      const roots = ledger.roots.filter((r) => r.type === type).map((r) => r.name);
      if (roots.length === 0) return new Map();
      const groups = query(ledger)
        .axis("accounting")
        .accounts(...roots)
        .groupBy(key)
        .sum();
      return new Map(
        groups.flatMap((g) => {
          const period = g.key[key];
          return typeof period === "string" ? [[period, g.value] as const] : [];
        }),
      );
    };
    return { income: byType("income"), expense: byType("expense") };
  },
);

/**
 * Totals of income and expense in each period on the accounting axis, with the ledger's signs; a
 * period without postings has no amounts. With commodities, only their amounts are kept.
 */
export function incomeExpense(
  ledger: Hueke,
  bucket: Bucket,
  periods: readonly Period[],
  commodities: readonly string[] = [],
): PeriodTotals[] {
  const { income, expense } = flowGroups(ledger, bucket);
  const only = (amounts: readonly Amount[]): Amount[] =>
    commodities.length === 0
      ? [...amounts]
      : amounts.filter((a) => commodities.includes(a.commodity));
  return periods.map((period) => {
    const earned = only(income.get(period.label) ?? []);
    const spent = only(expense.get(period.label) ?? []);
    return { period, income: earned, expense: spent, total: sum([...earned, ...spent]) };
  });
}

/** A root of each type, to show income, expense and their total with an account's signs. */
export function flowRoots(ledger: Hueke): { readonly income?: Id; readonly expense?: Id } {
  const income = ledger.roots.find((r) => r.type === "income")?.name;
  const expense = ledger.roots.find((r) => r.type === "expense")?.name;
  return { ...(income !== undefined && { income }), ...(expense !== undefined && { expense }) };
}

/** One category's share of income or expense: a top-level account under a root of the type. */
export interface Share {
  /** The category's account; "" for a primary tag's share. */
  readonly account: Id;
  readonly name: string;
  readonly amount: Amount; // as in the ledger: negative when earned
  /** A primary tag's share: the tag's anchor, `trip` for `^trip`. */
  readonly primaryTag?: string;
}

/** The query of one side's postings in one period on the accounting axis; none without accounts. */
function sideQuery(
  ledger: Hueke,
  bucket: Bucket,
  period: string,
  type: "income" | "expense",
): Query | undefined {
  const accounts = plainAccounts(ledger, [type]);
  if (accounts.length === 0) return undefined;
  return query(ledger)
    .axis("accounting")
    .accounts(...accounts)
    .within(periodTime(bucket, period));
}

/**
 * The categories of what `q` matches, in one commodity: each top-level account under a root, and
 * the root itself where it has postings of its own, from Core's `balance`.
 */
function categoriesOf(ledger: Hueke, q: Query, commodity: string): Share[] {
  const tree = buildTree(balance(ledger, q));
  const of = (amounts: readonly Amount[]): Amount | undefined =>
    amounts.find((a) => a.commodity === commodity);
  const out: Share[] = [];
  for (const root of tree) {
    const own = of(root.own);
    if (own) out.push({ account: root.account, name: root.name, amount: own });
    for (const child of root.children) {
      const amount = of(child.total);
      if (amount) out.push({ account: child.account, name: child.name, amount });
    }
  }
  return out;
}

/**
 * The categories of income or expense in one period on the accounting axis, in one commodity:
 * each top-level account under a root of the type, and the root itself where it has postings of
 * its own. Obligation accounts are left out. Each side is queried on its own, so with combined
 * income and expense the merged root's rows count only that side.
 */
export function categoryShares(
  ledger: Hueke,
  bucket: Bucket,
  period: string,
  type: "income" | "expense",
  commodity: string,
): Share[] {
  const q = sideQuery(ledger, bucket, period, type);
  return q ? categoriesOf(ledger, q, commodity) : [];
}

/**
 * The shares of `categoryShares` with the transactions that have a primary tag taken out first:
 * one share per primary tag (Core's `groupBy("primaryTag")`), named by the description of the
 * record that defines its anchor, else `^anchor`; then the categories of the rest, from Core's
 * `balance` on the postings of the transactions without one (kept by ID, as Core has no clause
 * for "no primary tag"). The shares add up to the same total; a share that comes to zero, such as
 * a category all of whose postings went to primary tags, is left out.
 */
export function primaryShares(
  ledger: Hueke,
  bucket: Bucket,
  period: string,
  type: "income" | "expense",
  commodity: string,
): Share[] {
  const q = sideQuery(ledger, bucket, period, type);
  if (!q) return [];
  const tagged: Share[] = [];
  for (const g of q.groupBy("primaryTag").sum()) {
    const tag = g.key.primaryTag;
    const amount = g.value.find((a) => a.commodity === commodity);
    if (typeof tag === "string" && amount)
      tagged.push({
        account: "",
        name: tagName(ledger).get(tag) ?? `^${tag}`,
        amount,
        primaryTag: tag,
      });
  }
  const untagged = [...q]
    .filter((tx) => tx.primaryTag === undefined)
    .flatMap((tx) => tx.postings.map((p) => p.id));
  const rest = untagged.length > 0 ? categoriesOf(ledger, q.ids(...untagged), commodity) : [];
  return [...tagged, ...rest].filter((x) => compareValues(x.amount.value, "0") !== 0);
}

/**
 * The queries of each side's postings in the transactions whose primary tag is `anchor`, such as
 * `trip` for `^trip`, all their postings; a side with no accounts of its type is left out. What
 * carries `#trip` otherwise is not counted: the primary tag is what a project's totals go by.
 */
const primarySideQueries = perLedgerKey(
  (ledger: Hueke, anchor: string): { readonly income?: Query; readonly expense?: Query } => {
    const side = (type: "income" | "expense"): Query | undefined => {
      const accounts = plainAccounts(ledger, [type]);
      return accounts.length === 0
        ? undefined
        : query(ledger)
            .accounts(...accounts)
            .primaryTag(anchor);
    };
    const income = side("income");
    const expense = side("expense");
    return { ...(income && { income }), ...(expense && { expense }) };
  },
);

/**
 * The categories of income or expense in the transactions whose primary tag is `anchor`,
 * whenever they happened, in one commodity, as `categoryShares` has them for a period. Obligation
 * accounts are left out.
 */
export function primaryTagShares(
  ledger: Hueke,
  anchor: string,
  type: "income" | "expense",
  commodity: string,
): Share[] {
  const q = primarySideQueries(ledger, anchor)[type];
  return q ? categoriesOf(ledger, q, commodity) : [];
}

/**
 * The commodities of the income and expense postings in the transactions whose primary tag is
 * `anchor`, the most used first, only those in `chosen` when some are; none when they have no
 * such postings.
 */
export function primaryTagCommodities(
  ledger: Hueke,
  anchor: string,
  chosen: readonly string[],
): string[] {
  const postings = (["income", "expense"] as const).flatMap(
    (type) => primarySideQueries(ledger, anchor)[type]?.postings() ?? [],
  );
  return byFrequency(
    postings
      .map((p) => p.amount.commodity)
      .filter((x) => chosen.length === 0 || chosen.includes(x)),
  );
}

/** Each primary tag's name: the description of the record that defines its anchor, when it has one. */
const tagName = perLedger((ledger: Hueke): ReadonlyMap<string, string> => {
  const byId = new Map(ledger.transactions.map((tx) => [tx.id, tx]));
  const names = new Map<string, string>();
  for (const tx of ledger.transactions) {
    const tag = tx.primaryTag;
    if (tag === undefined || names.has(tag)) continue;
    const target = tagTarget(ledger, `tag:${tag}`);
    const description = target === undefined ? undefined : byId.get(target)?.description;
    if (description !== undefined && description !== "") names.set(tag, description);
  }
  return names;
});

/** Amounts added by commodity, in commodity order. */
function sum(amounts: readonly Amount[]): Amount[] {
  return [...sumByCommodity(amounts)]
    .sort(([x], [y]) => compareText(x, y))
    .map(([commodity, value]) => ({ value, commodity }));
}

/** The commodity that appears most often in the totals, for the chart. */
export function mainCommodity(totals: readonly PeriodTotals[]): string | undefined {
  return mostFrequent(totals.flatMap((t) => [...t.income, ...t.expense].map((a) => a.commodity)));
}

/** A period's place on a chart's axis: a short label, and a marker where a new year (or month) starts. */
export interface AxisTick {
  readonly short: string; // "11", "Q4", "W45", "3", "2026"
  /**
   * Set on the first period and where the year changes, naming the year; for days also where the
   * month changes, naming the month, and the year only when it changes too.
   */
  readonly marker?: { readonly year?: string; readonly month?: string };
}

/**
 * Short labels and year markers for consecutive period labels. Weeks belong to the year of their
 * label, which may differ from the calendar year of their days (2026-12-29 is in 2027-W01).
 */
export function axisTicks(bucket: Bucket, labels: readonly string[]): AxisTick[] {
  return labels.map((label, i) => {
    const year = label.slice(0, 4);
    const before = labels[i - 1];
    const newYear = before === undefined || before.slice(0, 4) !== year;
    switch (bucket) {
      case "year":
        return { short: label };
      case "quarter":
      case "week":
        return { short: label.slice(5), ...(newYear && { marker: { year } }) };
      case "month":
        return { short: String(Number(label.slice(5, 7))), ...(newYear && { marker: { year } }) };
      case "day": {
        const month = label.slice(5, 7);
        const newMonth = newYear || before.slice(5, 7) !== month;
        return {
          short: String(Number(label.slice(8, 10))),
          ...(newMonth && { marker: { month, ...(newYear && { year }) } }),
        };
      }
    }
  });
}

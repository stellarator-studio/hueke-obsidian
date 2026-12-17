// The data of a ledger's overviews: the accounts that are not obligations; every account's balance
// under a tab's conditions; every account's change in one period on the accounting axis; the
// cash flow of the asset accounts in a period; income and expense by category in one period, or
// among the members of a primary tag; and income and expense totals by period on the accounting
// axis.

import {
  compareText,
  balance,
  obligations,
  sumValues,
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
import { sumAmounts } from "./amounts";
import { asList, asWritten, measured, measureKey, measureOf, type Measure } from "./convert";
import { addDays, monthKey, monthOf, shiftMonth } from "./calendar";
import { perLedger, perLedgerKey, transactionIndex } from "./memo";
import { isBelow, obligationAccounts, shownAccount } from "./navigation";
import { filtered, type Filters } from "./filters";
import { byFrequency, mostFrequent } from "./order";
import { keyOfPrimary, tagTarget } from "./tags";
import { sheetBalances, type AccountAmounts } from "./trend";
import { accountType, buildTree, firstRows, withoutObligations, type TreeNode } from "./tree";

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

/** The period lengths the overview offers; a day is too short to compare by. */
export type PeriodLength = Exclude<Bucket, "day">;

export const PERIOD_LENGTHS: readonly PeriodLength[] = ["week", "month", "quarter", "year"];

/** A local date moved by `n` periods; months, quarters and years move from the 1st. */
export function shiftDate(date: string, bucket: PeriodLength, n: number): string {
  if (bucket === "week") return addDays(date, 7 * n);
  const months = bucket === "year" ? 12 : bucket === "quarter" ? 3 : 1;
  return `${shiftMonth(monthOf(date), months * n)}-01`;
}

/**
 * The first and last local dates of the period `date` falls in. A week follows the ledger's first
 * day of the week, as Core labels it.
 */
export function periodDays(
  ledger: Hueke,
  bucket: PeriodLength,
  date: string,
): { readonly first: string; readonly last: string } {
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

/** The most periods a range gives, so a mistyped date far away cannot make the chart endless. */
const MAX_PERIODS = 5000;

/** Every period from the one `first` falls in to the one `last` falls in, oldest first. */
export function periodsBetween(
  ledger: Hueke,
  bucket: PeriodLength,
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
  measure?: Measure,
): PeriodTotals[] {
  const { income, expense } = flowGroups(ledger, bucket);
  const only = (amounts: readonly Amount[]): Amount[] =>
    commodities.length === 0
      ? [...amounts]
      : amounts.filter((a) => commodities.includes(a.commodity));
  return periods.map((period) => {
    // Converted, each side is one amount, at the prices of the period's last day.
    const end = periodEnd(ledger, bucket, period.date);
    const convert = (amounts: Amount[]): Amount[] =>
      measure ? asList(ledger, measure, amounts, end) : amounts;
    const earned = convert(only(income.get(period.label) ?? []));
    const spent = convert(only(expense.get(period.label) ?? []));
    return { period, income: earned, expense: spent, total: sum([...earned, ...spent]) };
  });
}

/** The last day of the period a date falls in. */
export function periodEnd(ledger: Hueke, bucket: Bucket, date: string): string {
  return bucket === "day" ? date : periodDays(ledger, bucket, date).last;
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

/** A share before it is measured: what it adds up to in every commodity. */
interface RawShare {
  readonly account: Id;
  readonly name: string;
  readonly amounts: readonly Amount[];
  readonly primaryTag?: string;
}

/**
 * The categories of what `q` matches, in every commodity: each top-level account under a root, and
 * the root itself where it has postings of its own, from Core's `balance`.
 */
function categoriesOf(ledger: Hueke, q: Query): RawShare[] {
  const out: RawShare[] = [];
  for (const root of buildTree(balance(ledger, q))) {
    out.push({ account: root.account, name: root.name, amounts: root.own });
    for (const child of root.children)
      out.push({ account: child.account, name: child.name, amounts: child.total });
  }
  return out;
}

/**
 * The shares in a measure at the end of `date`. One without the commodity is left out; converted,
 * so is one with nothing that converts.
 */
function measuredShares(
  ledger: Hueke,
  raw: readonly RawShare[],
  m: Measure,
  date: string,
): Share[] {
  const out: Share[] = [];
  for (const r of raw) {
    let amount: Amount | undefined;
    if (!m.converted) amount = r.amounts.find((a) => a.commodity === m.commodity);
    else {
      const a = measured(ledger, m, r.amounts, date);
      if (compareValues(a.value, "0") !== 0) amount = a;
    }
    if (amount)
      out.push({
        account: r.account,
        name: r.name,
        amount,
        ...(r.primaryTag !== undefined && { primaryTag: r.primaryTag }),
      });
  }
  return out;
}

/**
 * The shares of one side in one period before they are measured, by categories alone or with the
 * primary tags first, kept per ledger for a key of the period length, the period, the side and
 * whether the primary tags come first: a redraw, or a period chosen again, does not query again.
 */
const rawShares = perLedgerKey((ledger: Hueke, key: string): RawShare[] => {
  const [bucket, period, type, byPrimary] = JSON.parse(key) as [
    Bucket,
    string,
    "income" | "expense",
    boolean,
  ];
  const q = sideQuery(ledger, bucket, period, type);
  if (!q) return [];
  if (!byPrimary) return categoriesOf(ledger, q);
  const tagged: RawShare[] = [];
  for (const g of q.groupBy("primaryTag").sum()) {
    const tag = g.key.primaryTag;
    if (typeof tag === "string")
      tagged.push({
        account: "",
        name: tagName(ledger).get(tag) ?? `^${tag}`,
        amounts: g.value,
        primaryTag: tag,
      });
  }
  const rest = untagged(q);
  return [...tagged, ...(rest ? categoriesOf(ledger, rest) : [])];
});

/** One part of an account: its own postings, or a sub-account with what it is made of. */
export interface BalancePart {
  readonly name: string;
  readonly amount: Amount; // as in the ledger
  readonly change: Amount; // in the period, as in the ledger
  readonly parts?: readonly BalancePart[];
}

/**
 * An account of the balance sheet at the end of a period on the accounting axis, receivables and
 * payables included: its balance then, how much it changed in the period, and, when it has
 * sub-accounts, what its balance is made of all the way down.
 */
export interface SheetShare {
  readonly account: Id;
  readonly name: string;
  readonly balance: Amount; // as in the ledger: negative for a liability
  readonly change: Amount; // in the period, as in the ledger
  /** The postings of the account itself, apart from its sub-accounts'. */
  readonly own?: true;
  /** What its balance is made of, when it has sub-accounts, or obligations, to look into. */
  readonly parts?: readonly BalancePart[];
  /**
   * The entities of a share of an obligation account's obligations, grouped by their entities;
   * `account` is then the obligation account. Empty for the obligations without one.
   */
  readonly entities?: readonly Id[];
}

/** What the shares of the balance sheet at a period's end are worked out from. */
interface SheetContext {
  /** The balance at the period's end, an obligation account as one account. */
  readonly end: readonly TreeNode[];
  /** Each account's change in the period, by account. */
  readonly changes: ReadonlyMap<Id, TreeNode>;
  /** The balance at the period's end and the change in it of every account, obligations too. */
  readonly endOf: ReadonlyMap<Id, Amount>;
  readonly changeOf: ReadonlyMap<Id, Amount>;
  readonly obligations: ReadonlySet<Id>;
  /** The entities of each obligation, sorted by ID. */
  readonly entitiesOf: ReadonlyMap<Id, readonly Id[]>;
  readonly commodity: string;
}

/**
 * The balance sheet's context for one period and commodity, kept per ledger so the two sides, and
 * a redraw in the same period, do not work it out again.
 */
function sheetContext(
  ledger: Hueke,
  bucket: PeriodLength,
  date: string,
  measure: Measure,
): SheetContext {
  const label = periodOf(ledger, bucket, date).label;
  const end = periodDays(ledger, bucket, date).last;
  return keptSheet(ledger, JSON.stringify([bucket, label, end, measureKey(measure)]));
}

/** The sheet's context kept per ledger and key; the key holds everything its measure counts. */
const keptSheet = perLedgerKey((ledger: Hueke, key: string): SheetContext => {
  const [bucket, label, end, measure] = JSON.parse(key) as [PeriodLength, string, string, string];
  return workSheet(ledger, bucket, label, end, measureOf(measure));
});

/**
 * The balances at the end of the period `label` and the changes in it, Core's (`sheetBalances`),
 * each account's in the measure at the prices of the period's last day. In the trees an
 * obligation account is one account; the maps keep every account, each with what is under it.
 */
function workSheet(
  ledger: Hueke,
  bucket: PeriodLength,
  label: string,
  last: string,
  measure: Measure,
): SheetContext {
  const commodity = measure.commodity;
  const balances = sheetBalances(ledger, JSON.stringify(["accounting", bucket, label]));
  // Converted, every commodity's amounts in it, at the prices of the period's end; else only it.
  const inMeasure = (amounts: AccountAmounts): Map<Id, string> => {
    const out = new Map<Id, string>();
    for (const [account, list] of amounts) {
      const counted = measure.converted ? list : list.filter((a) => a.commodity === commodity);
      if (counted.length > 0) out.set(account, measured(ledger, measure, counted, last).value);
    }
    return out;
  };
  const end = inMeasure(balances.end);
  const change = inMeasure(balances.change);
  const accounts = obligationAccounts(ledger);
  const changes = new Map<Id, TreeNode>();
  const index = (nodes: readonly TreeNode[]): void => {
    for (const n of nodes) {
      changes.set(n.account, n);
      index(n.children);
    }
  };
  index(amountTree(ledger, change, commodity));
  return {
    end: amountTree(ledger, end, commodity),
    changes,
    endOf: subtotals(end, commodity),
    changeOf: subtotals(change, commodity),
    obligations: new Set(accounts),
    entitiesOf: obligationEntities(ledger),
    commodity,
  };
}

/**
 * Each account's amount with what is under it, every account above the ones with an amount
 * included.
 */
function subtotals(amounts: ReadonlyMap<Id, string>, commodity: string): Map<Id, Amount> {
  const lists = new Map<Id, string[]>();
  for (const [account, value] of amounts)
    for (let a = account; ; a = a.slice(0, a.lastIndexOf(":"))) {
      const list = lists.get(a) ?? [];
      list.push(value);
      lists.set(a, list);
      if (!a.includes(":")) break;
    }
  return new Map([...lists].map(([a, v]) => [a, { value: sumValues(v), commodity }] as const));
}

/**
 * Accounts' amounts in one commodity as a tree, as Core's `balance` has it: each account with its
 * own amount and its total, the accounts above them included, children in the order of their
 * IDs. An account under an obligation account counts in the obligation account, which has no
 * children.
 */
function amountTree(
  ledger: Hueke,
  amounts: ReadonlyMap<Id, string>,
  commodity: string,
): TreeNode[] {
  const own = new Map<Id, string[]>();
  for (const [account, value] of amounts) {
    const shown = shownAccount(ledger, account);
    const list = own.get(shown) ?? [];
    list.push(value);
    own.set(shown, list);
  }
  const totals = subtotals(
    new Map([...own].map(([a, v]) => [a, sumValues(v)] as const)),
    commodity,
  );
  type Building = {
    -readonly [K in keyof TreeNode]: K extends "children" ? Building[] : TreeNode[K];
  };
  const nodes = new Map<Id, Building>();
  const roots: Building[] = [];
  for (const account of [...totals.keys()].sort(compareText)) {
    const values = own.get(account);
    const node: Building = {
      account,
      name: account.split(":").pop() ?? account,
      depth: account.split(":").length - 1,
      total: [totals.get(account) ?? { value: "0", commodity }],
      own: values === undefined ? [] : [{ value: sumValues(values), commodity }],
      children: [],
    };
    nodes.set(account, node);
    const parent = account.includes(":")
      ? nodes.get(account.slice(0, account.lastIndexOf(":")))
      : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** The entities of each obligation, sorted by ID, kept per ledger: they do not change by period. */
const obligationEntities = perLedger((ledger: Hueke): ReadonlyMap<Id, readonly Id[]> => {
  const accounts = obligationAccounts(ledger);
  const entitiesOf = new Map<Id, Id[]>();
  if (accounts.length > 0)
    for (const row of obligations(ledger, { accounts, all: true })) {
      const known = entitiesOf.get(row.account) ?? [];
      entitiesOf.set(row.account, [...new Set([...known, ...row.entities])].sort(compareText));
    }
  return entitiesOf;
});

/** One entity's or set of entities' obligations under an obligation account, added up. */
interface EntityGroup {
  readonly entities: readonly Id[];
  readonly balance: Amount;
  readonly change: Amount;
}

/**
 * The obligations directly under an obligation account, grouped by their entities: those with
 * the same entities add up, an obligation with two entities is a group of both, and one without
 * any is a group with none. Groups with neither a balance nor a change are left out.
 */
function entityGroups(x: SheetContext, account: Id): EntityGroup[] {
  const groups = new Map<
    string,
    { entities: readonly Id[]; balance: string[]; change: string[] }
  >();
  const add = (map: ReadonlyMap<Id, Amount>, kind: "balance" | "change"): void => {
    for (const [id, a] of map) {
      if (!isBelow(id, account) || id.slice(account.length + 1).includes(":")) continue;
      const entities = x.entitiesOf.get(id) ?? [];
      const key = entities.join(",");
      const g = groups.get(key) ?? { entities, balance: [], change: [] };
      g[kind].push(a.value);
      groups.set(key, g);
    }
  };
  add(x.endOf, "balance");
  add(x.changeOf, "change");
  const out: EntityGroup[] = [];
  for (const g of groups.values()) {
    const balanceThen = { value: sumValues(g.balance), commodity: x.commodity };
    const change = { value: sumValues(g.change), commodity: x.commodity };
    if (compareValues(balanceThen.value, "0") === 0 && compareValues(change.value, "0") === 0)
      continue;
    out.push({ entities: g.entities, balance: balanceThen, change });
  }
  return out;
}

/**
 * The asset or liability accounts one level down, in one commodity, at the end of the period
 * that `date` is in on the accounting axis: under the roots of the type, or under `account`. Each
 * is its balance at the period's end (Core's `balance` until its last day) and its change in the
 * period; an account with postings of its own and sub-accounts has its own postings apart, as a
 * share of their own. An obligation account is one account, made of its obligations grouped by
 * their entities (`entityGroups`); under it, those groups are the shares, each with its entities.
 * Accounts with neither a balance nor a change are left out.
 */
export function sheetShares(
  ledger: Hueke,
  bucket: PeriodLength,
  date: string,
  type: "asset" | "liability",
  measure: Measure,
  account?: Id,
): SheetShare[] {
  const x = sheetContext(ledger, bucket, date, measure);
  const commodity = measure.commodity;
  if (account !== undefined && x.obligations.has(account))
    return entityGroups(x, account).map((g) => ({
      account,
      name: g.entities.join(", "),
      balance: g.balance,
      change: g.change,
      entities: g.entities,
    }));
  const of = (amounts: readonly Amount[] | undefined): Amount => ({
    value: amounts?.find((a) => a.commodity === commodity)?.value ?? "0",
    commodity,
  });
  const parents =
    account === undefined
      ? x.end.filter((r) => accountType(ledger, r.account) === type)
      : [nodeOf(x.end, account)].filter((n) => n !== undefined);
  const out: SheetShare[] = [];
  for (const parent of parents) {
    const own = of(parent.own);
    if (compareValues(own.value, "0") !== 0)
      out.push({
        account: parent.account,
        name: parent.name,
        balance: own,
        change: of(x.changes.get(parent.account)?.own),
        ...(parent.children.length > 0 && { own: true }),
      });
    for (const child of parent.children) {
      const balanceThen = of(child.total);
      const change = of(x.changes.get(child.account)?.total);
      if (compareValues(balanceThen.value, "0") === 0 && compareValues(change.value, "0") === 0)
        continue;
      const parts = partsOf(x, child);
      out.push({
        account: child.account,
        name: child.name,
        balance: balanceThen,
        change,
        ...(parts !== undefined && { parts }),
      });
    }
  }
  return out;
}

/** What a share is made of: an obligation account's entity groups, else its sub-accounts. */
function partsOf(x: SheetContext, node: TreeNode): BalancePart[] | undefined {
  if (!x.obligations.has(node.account)) return balanceParts(node, x.commodity, x.changes);
  const groups = entityGroups(x, node.account);
  if (groups.length === 0) return undefined;
  return groups.map((g) => ({ name: g.entities.join(", "), amount: g.balance, change: g.change }));
}

/** The node of `account` in a tree, if any. */
function nodeOf(tree: readonly TreeNode[], account: Id): TreeNode | undefined {
  for (const node of tree) {
    if (node.account === account) return node;
    if (isBelow(account, node.account)) return nodeOf(node.children, account);
  }
  return undefined;
}

/**
 * What a node with children is made of in one commodity, all the way down, each part with its
 * change in the period from `changes`; else undefined.
 */
function balanceParts(
  node: TreeNode,
  commodity: string,
  changes: ReadonlyMap<Id, TreeNode>,
): BalancePart[] | undefined {
  if (node.children.length === 0) return undefined;
  const of = (amounts: readonly Amount[]): Amount | undefined =>
    amounts.find((a) => a.commodity === commodity && compareValues(a.value, "0") !== 0);
  const changeOf = (amounts: readonly Amount[] | undefined): Amount => ({
    value: amounts?.find((a) => a.commodity === commodity)?.value ?? "0",
    commodity,
  });
  const out: BalancePart[] = [];
  const own = of(node.own);
  if (own)
    out.push({ name: node.name, amount: own, change: changeOf(changes.get(node.account)?.own) });
  for (const child of node.children) {
    const amount = of(child.total);
    if (!amount) continue;
    const parts = balanceParts(child, commodity, changes);
    out.push({
      name: child.name,
      amount,
      change: changeOf(changes.get(child.account)?.total),
      ...(parts !== undefined && { parts }),
    });
  }
  return out;
}

/** The postings of the transactions without a primary tag that `q` matches; none without any. */
function untagged(q: Query): Query | undefined {
  const ids = [...q]
    .filter((tx) => tx.primaryTag === undefined)
    .flatMap((tx) => tx.postings.map((p) => p.id));
  return ids.length > 0 ? q.ids(...ids) : undefined;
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
  measure: Measure,
  end: string,
): Share[] {
  const raw = rawShares(ledger, JSON.stringify([bucket, period, type, false]));
  return measuredShares(ledger, raw, measure, end);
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
  measure: Measure,
  end: string,
): Share[] {
  const raw = rawShares(ledger, JSON.stringify([bucket, period, type, true]));
  return measuredShares(ledger, raw, measure, end).filter(
    (x) => compareValues(x.amount.value, "0") !== 0,
  );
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
  // Whenever they happened, so in the commodities as written.
  return q ? measuredShares(ledger, categoriesOf(ledger, q), asWritten(commodity), "") : [];
}

/**
 * The commodities of the income or expense postings in the transactions whose primary tag is
 * `anchor`, the most used first, only those in `chosen` when some are; none when they have no
 * such postings.
 */
export function primaryTagCommodities(
  ledger: Hueke,
  anchor: string,
  type: "income" | "expense",
  chosen: readonly string[],
): string[] {
  return byFrequency(
    (primarySideQueries(ledger, anchor)[type]?.postings() ?? [])
      .map((p) => p.amount.commodity)
      .filter((x) => chosen.length === 0 || chosen.includes(x)),
  );
}

/**
 * Each primary tag's name: the description of the record that defines its anchor, when it has one.
 */
const tagName = perLedger((ledger: Hueke): ReadonlyMap<string, string> => {
  const byId = transactionIndex(ledger);
  const names = new Map<string, string>();
  for (const tx of ledger.transactions) {
    const tag = tx.primaryTag;
    if (tag === undefined || names.has(tag)) continue;
    const target = tagTarget(ledger, keyOfPrimary(tag));
    const description = target === undefined ? undefined : byId.get(target)?.description;
    if (description !== undefined && description !== "") names.set(tag, description);
  }
  return names;
});

/** Amounts added by commodity, in commodity order. */
function sum(amounts: readonly Amount[]): Amount[] {
  return sumAmounts(amounts).sort((x, y) => compareText(x.commodity, y.commodity));
}

/** The commodity that appears most often in the totals, for the chart. */
export function mainCommodity(totals: readonly PeriodTotals[]): string | undefined {
  return mostFrequent(totals.flatMap((t) => [...t.income, ...t.expense].map((a) => a.commodity)));
}

/** A period's place on a chart's axis: a short label, and a marker where a new year starts. */
interface AxisTick {
  readonly short: string; // "11", "Q4", "W45", "2026"
  /** Set on the first period and where the year changes, naming the year. */
  readonly marker?: string;
}

/**
 * Short labels and year markers for consecutive period labels. Weeks belong to the year of their
 * label, which may differ from the calendar year of their days (2026-12-29 is in 2027-W01).
 */
export function axisTicks(bucket: PeriodLength, labels: readonly string[]): AxisTick[] {
  return labels.map((label, i) => {
    const year = label.slice(0, 4);
    const before = labels[i - 1];
    const newYear = before === undefined || before.slice(0, 4) !== year;
    switch (bucket) {
      case "year":
        return { short: label };
      case "quarter":
      case "week":
        return { short: label.slice(5), ...(newYear && { marker: year }) };
      case "month":
        return { short: String(Number(label.slice(5, 7))), ...(newYear && { marker: year }) };
    }
  });
}

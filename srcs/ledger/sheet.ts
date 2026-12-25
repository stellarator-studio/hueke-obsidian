// The balance sheet of the overview's treemap: the assets and liabilities at the end of a period on
// the accounting axis, each with its change in the period and what it is made of all the way down,
// an obligation account's obligations by their entities.

import {
  compareText,
  obligations,
  sumValues,
  compareValues,
  type Amount,
  type Hueke,
  type Id,
} from "@hueke/hueke";
import { periodDays, periodOf, type PeriodLength } from "./buckets";
import { measured, measureKey, measureOf, type Measure } from "./convert";
import { perLedger, perLedgerKey } from "./memo";
import { isBelow, obligationAccounts, shownAccount } from "./navigation";
import { sheetBalances, type AccountAmounts } from "./trend";
import { accountType, buildTree, type TreeNode } from "./tree";

/** One part of an account: its own postings, or a sub-account with what it is made of. */
export interface BalancePart {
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
  // As the rows of Core's `balance`: an account's subtotal, then its own row when it has one.
  const rows = [...totals]
    .sort(([a], [b]) => compareText(a, b))
    .flatMap(([account, total]) => {
      const row = { account, depth: account.split(":").length };
      const values = own.get(account);
      return [
        { ...row, subtotal: true, amounts: [total] },
        ...(values === undefined
          ? []
          : [{ ...row, subtotal: false, amounts: [{ value: sumValues(values), commodity }] }]),
      ];
    });
  return buildTree(ledger, rows);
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
  return groups.map((g) => ({ amount: g.balance, change: g.change }));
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
  if (own) out.push({ amount: own, change: changeOf(changes.get(node.account)?.own) });
  for (const child of node.children) {
    const amount = of(child.total);
    if (!amount) continue;
    const parts = balanceParts(child, commodity, changes);
    out.push({
      amount,
      change: changeOf(changes.get(child.account)?.total),
      ...(parts !== undefined && { parts }),
    });
  }
  return out;
}

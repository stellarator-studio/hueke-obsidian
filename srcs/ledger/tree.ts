// Account tree rows from `balance` turned into nested nodes, for a collapsible tree. A parent's
// subtotal row and its own row become one node: the subtotal is the node's total.

import type { AccountTreeRow, AccountType, Amount, Hueke, Id } from "@hueke/hueke";
import { accountIndex, perLedger } from "./memo";
import { accountName, obligationAccounts, shownAccount } from "./navigation";

export interface TreeNode {
  readonly account: Id;
  readonly name: string; // its own name (`accountName`)
  readonly depth: number;
  readonly total: readonly Amount[]; // sub-accounts included
  readonly own: readonly Amount[]; // its own postings only; empty when it has none
  readonly children: readonly TreeNode[];
}

type Building = {
  -readonly [K in keyof TreeNode]: K extends "children" ? Building[] : TreeNode[K];
};

export function buildTree(ledger: Hueke, rows: readonly AccountTreeRow[]): TreeNode[] {
  const nodes = new Map<Id, Building>();
  const roots: Building[] = [];
  for (const r of rows) {
    const node = nodes.get(r.account);
    if (node) {
      // The own row after the subtotal row of the same account.
      if (!r.subtotal) node.own = r.amounts;
      continue;
    }
    const created: Building = {
      account: r.account,
      name: accountName(ledger, r.account),
      depth: r.depth,
      total: r.amounts,
      own: r.subtotal ? [] : r.amounts,
      children: [],
    };
    nodes.set(r.account, created);
    const parent = nodes.get(r.account.split(":").slice(0, -1).join(":"));
    if (parent) parent.children.push(created);
    else roots.push(created);
  }
  return roots;
}

/**
 * The rows without the obligations under obligation accounts: such an account keeps one row, its
 * subtotal, which counts them, even when they are all hidden as settled.
 */
export function withoutObligations(
  ledger: Hueke,
  rows: readonly AccountTreeRow[],
): readonly AccountTreeRow[] {
  const obligations = new Set(obligationAccounts(ledger));
  const first = firstRows();
  return rows.filter((r) => {
    if (shownAccount(ledger, r.account) !== r.account) return false;
    return !obligations.has(r.account) || first(r);
  });
}

/**
 * A filter of balance rows that keeps each account's first row only. An account with postings of
 * its own has two rows, its subtotal first; the own row after it is counted in the subtotal.
 */
export function firstRows(): (row: AccountTreeRow) => boolean {
  const seen = new Set<Id>();
  return (r) => {
    if (seen.has(r.account)) return false;
    seen.add(r.account);
    return true;
  };
}

/** The tree with only the given commodities' amounts; accounts without any are left out. */
export function onlyCommodity(
  nodes: readonly TreeNode[],
  commodities: readonly string[],
): TreeNode[] {
  const kept = (a: Amount): boolean => commodities.includes(a.commodity);
  return nodes.flatMap((n) => {
    const total = n.total.filter(kept);
    if (total.length === 0) return [];
    return [
      {
        ...n,
        total,
        own: n.own.filter(kept),
        children: onlyCommodity(n.children, commodities),
      },
    ];
  });
}

/**
 * The type of an account, which sets the color of its marker: Core's (`Account.type`) for an
 * account of the ledger, untyped ones included. A name Core does not list, such as a parent that
 * only its sub-accounts make, takes the type of its root.
 */
export function accountType(ledger: Hueke, account: Id): AccountType | undefined {
  const accounts = accountIndex(ledger);
  return accounts.has(account)
    ? accounts.get(account)?.type
    : rootTypes(ledger).get(account.split(":")[0] ?? "");
}

/** What an account's marker is colored by: its type, or that it has none. */
export const accountMarker = (ledger: Hueke, account: Id): AccountType | "none" =>
  accountType(ledger, account) ?? "none";

const rootTypes = perLedger(
  (ledger): ReadonlyMap<string, AccountType> => new Map(ledger.roots.map((r) => [r.name, r.type])),
);

// What a ledger has, by kind: its accounts as a tree, its entities, its commodities, as a list and
// as a tree by code, and its metadata keys. No amounts: the catalog only says what there is. The
// tags are `tagList` (`tags.ts`).

import { compareText, type AccountType, type Hueke, type Id } from "@hueke/hueke";
import { entityList } from "./entities";
import { accountIndex, perLedger } from "./memo";
import { obligationAccounts } from "./navigation";
import { writtenCounts } from "./order";
import { accountType } from "./tree";

export interface AccountNode {
  readonly account: Id;
  readonly name: string; // the last segment
  /** Absent for a parent that exists only through its sub-accounts, or that has none. */
  readonly displayName?: string;
  /** The type of its root; absent when the root is unknown. */
  readonly type?: AccountType;
  readonly children: readonly AccountNode[];
}

interface CommodityEntry {
  readonly id: Id;
  readonly item: boolean;
  readonly displayName?: string;
}

/**
 * A commodity code in the tree of codes, by their `:` segments (hueke docs/core/commodities.md,
 * "Commodity hierarchy").
 */
export interface CommodityNode {
  readonly id: Id;
  readonly name: string; // the last segment
  /** Absent for a code that is only above other commodities, not a commodity of the ledger. */
  readonly commodity?: CommodityEntry;
  readonly children: readonly CommodityNode[];
}

/** A metadata key, with how many times it is written. */
interface MetadataKey {
  readonly key: string;
  readonly count: number;
}

export interface Catalog {
  readonly accounts: readonly AccountNode[];
  readonly entities: readonly { readonly id: Id; readonly name: string }[];
  /** In the ledger's order. */
  readonly commodities: readonly CommodityEntry[];
  readonly commodityTree: readonly CommodityNode[];
  readonly metadata: readonly MetadataKey[];
}

export const catalog = perLedger((ledger: Hueke): Catalog => {
  const commodities = ledger.commodities.map((c): CommodityEntry => ({
    id: c.id,
    item: c.item,
    ...(c.displayName !== undefined && { displayName: c.displayName }),
  }));
  return {
    accounts: accountNodes(ledger),
    entities: entityList(ledger),
    commodities,
    commodityTree: commodityNodes(commodities),
    metadata: metadataKeys(ledger),
  };
});

/**
 * The metadata keys written in the ledger, sorted by code point, each with how many times it is
 * written: once for each transaction and each posting that has it (a posting's metadata is its
 * own). What Core generates, such as a pad's transaction, nobody wrote; a transaction converted
 * from a group ledger was written there, with its postings, and counts.
 */
function metadataKeys(ledger: Hueke): MetadataKey[] {
  const counts = writtenCounts(
    ledger,
    (tx) => Object.keys(tx.meta),
    (p) => Object.keys(p.meta),
  );
  return [...counts].sort(([a], [b]) => compareText(a, b)).map(([key, count]) => ({ key, count }));
}

/**
 * Every account as a tree by its name segments, including parents that exist only through their
 * children. Roots follow the ledger's roots; the rest are sorted by code point.
 */
function accountNodes(ledger: Hueke): AccountNode[] {
  const accounts = accountIndex(ledger);
  const ids = new Set<Id>();
  for (const a of ledger.accounts) {
    const parts = a.id.split(":");
    for (let i = 1; i <= parts.length; i++) ids.add(parts.slice(0, i).join(":"));
  }
  const childrenOf = new Map<Id, Id[]>();
  for (const id of ids) {
    const parent = id.includes(":") ? id.slice(0, id.lastIndexOf(":")) : "";
    const list = childrenOf.get(parent) ?? [];
    list.push(id);
    childrenOf.set(parent, list);
  }
  const node = (id: Id): AccountNode => {
    const declared = accounts.get(id);
    const type = accountType(ledger, id);
    return {
      account: id,
      name: id.split(":").pop() ?? id,
      ...(declared?.displayName !== undefined && { displayName: declared.displayName }),
      ...(type !== undefined && { type }),
      children: (childrenOf.get(id) ?? []).sort(compareText).map(node),
    };
  };
  const order = new Map(ledger.roots.map((r, i) => [r.name, i]));
  const rank = (id: Id): number => order.get(id) ?? order.size;
  return (childrenOf.get("") ?? [])
    .sort((a, b) => rank(a) - rank(b) || compareText(a, b))
    .map(node);
}

/**
 * The commodities as a tree by their code's segments, including codes above them that are not
 * commodities of the ledger; each level sorted by code point.
 */
function commodityNodes(commodities: readonly CommodityEntry[]): CommodityNode[] {
  const entries = new Map(commodities.map((c) => [c.id, c]));
  const childrenOf = new Map<Id, Set<Id>>();
  for (const c of commodities) {
    const parts = c.id.split(":");
    for (let i = 1; i <= parts.length; i++) {
      const parent = parts.slice(0, i - 1).join(":");
      const set = childrenOf.get(parent) ?? new Set<Id>();
      set.add(parts.slice(0, i).join(":"));
      childrenOf.set(parent, set);
    }
  }
  const node = (id: Id): CommodityNode => {
    const commodity = entries.get(id);
    return {
      id,
      name: id.slice(id.lastIndexOf(":") + 1),
      ...(commodity && { commodity }),
      children: [...(childrenOf.get(id) ?? [])].sort(compareText).map(node),
    };
  };
  return [...(childrenOf.get("") ?? [])].sort(compareText).map(node);
}

/**
 * The account tree without the obligations: an obligation account (`obligation receivable` or
 * `payable`) keeps no children, as each of its sub-accounts is one obligation, tracked rather
 * than chosen (hueke docs/core/obligations.md, "Concepts").
 */
export const accountsWithoutObligations = perLedger((ledger: Hueke): readonly AccountNode[] => {
  const obligations = new Set(obligationAccounts(ledger));
  const prune = (n: AccountNode): AccountNode =>
    obligations.has(n.account) ? { ...n, children: [] } : { ...n, children: n.children.map(prune) };
  return catalog(ledger).accounts.map(prune);
});

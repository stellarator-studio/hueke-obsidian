// What a ledger has, by kind: its accounts as a tree, its entities, its commodities, as a list and
// as a tree by code, and its metadata keys. No amounts: the catalog only says what there is. The
// tags are `tagList` (`tags.ts`).

import { compareText, type AccountType, type Hueke, type Id } from "@hueke/hueke";
import { entityList } from "./entities";
import { listedName, type ListedName } from "./format";
import { accountIndex, perLedger } from "./memo";
import { obligationAccounts } from "./navigation";
import { metadataKey } from "./metadata";
import { writtenCounts } from "./order";
import { accountType } from "./tree";

export interface AccountNode extends ListedName {
  readonly account: Id;
  /** The type of its root; absent when the root is unknown. */
  readonly type?: AccountType;
  readonly children: readonly AccountNode[];
}

interface CommodityEntry {
  readonly id: Id;
  readonly item: boolean;
  readonly displayName?: string;
  /** The other ways it is written in amounts, such as `$`. */
  readonly aliases: readonly string[];
}

/**
 * A commodity code in the tree of codes, by their `:` segments (hueke docs/core/commodities.md,
 * "Commodity hierarchy").
 */
export interface CommodityNode extends ListedName {
  readonly id: Id;
  /** Absent for a code that is only above other commodities, not a commodity of the ledger. */
  readonly commodity?: CommodityEntry;
  readonly children: readonly CommodityNode[];
}

/** A metadata key, with the name it is declared with and how many times it is written. */
interface MetadataKey {
  readonly key: string;
  readonly displayName?: string;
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
    aliases: c.aliases.map((a) => a.text),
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
 * The metadata keys the ledger writes or declares, sorted by code point, each with how many times
 * it is written: once for each transaction and each posting that has it (a posting's metadata is
 * its own). What Core generates, such as a pad's transaction, nobody wrote; a transaction converted
 * from a group ledger was written there, with its postings, and counts.
 */
function metadataKeys(ledger: Hueke): MetadataKey[] {
  const counts = writtenCounts(
    ledger,
    (tx) => Object.keys(tx.meta),
    (p) => Object.keys(p.meta),
  );
  // One declared can be opened before it is used; the built-in one is listed once it is.
  for (const k of ledger.metadataKeys) if (k.span && !counts.has(k.key)) counts.set(k.key, 0);
  return [...counts]
    .sort(([a], [b]) => compareText(a, b))
    .map(([key, count]) => {
      const displayName = metadataKey(ledger, ledger.root, key)?.displayName;
      return { key, ...(displayName !== undefined && { displayName }), count };
    });
}

/**
 * Names in segments, such as accounts and commodity codes, as a tree, with the names above them
 * that are not among them; each level sorted by code point.
 */
function nested<T>(ids: Iterable<Id>, node: (id: Id, children: readonly T[]) => T): T[] {
  const childrenOf = new Map<Id, Set<Id>>();
  for (const id of ids) {
    const parts = id.split(":");
    for (let i = 1; i <= parts.length; i++) {
      const parent = parts.slice(0, i - 1).join(":");
      const children = childrenOf.get(parent) ?? new Set<Id>();
      children.add(parts.slice(0, i).join(":"));
      childrenOf.set(parent, children);
    }
  }
  const under = (parent: Id): T[] =>
    [...(childrenOf.get(parent) ?? [])].sort(compareText).map((id) => node(id, under(id)));
  return under("");
}

/** Where an account at the top stands: in the order of the ledger's roots, any other after them. */
export function rootRank(ledger: Hueke): (account: Id) => number {
  const order = new Map(ledger.roots.map((r, i) => [r.name, i]));
  return (account) => order.get(account) ?? order.size;
}

/**
 * Every account as a tree by its name segments, including parents that exist only through their
 * children. Roots follow the ledger's roots; the rest are sorted by code point.
 */
function accountNodes(ledger: Hueke): AccountNode[] {
  const accounts = accountIndex(ledger);
  const rank = rootRank(ledger);
  return nested<AccountNode>(accounts.keys(), (account, children) => {
    const type = accountType(ledger, account);
    return {
      account,
      ...listedName(account, accounts.get(account)?.displayName),
      ...(type !== undefined && { type }),
      children,
    };
  }).sort((a, b) => rank(a.account) - rank(b.account));
}

/**
 * The commodities as a tree by their code's segments, including codes above them that are not
 * commodities of the ledger.
 */
function commodityNodes(commodities: readonly CommodityEntry[]): CommodityNode[] {
  const entries = new Map(commodities.map((c) => [c.id, c]));
  return nested<CommodityNode>(entries.keys(), (id, children) => {
    const commodity = entries.get(id);
    return {
      id,
      ...listedName(id, commodity?.displayName),
      ...(commodity && { commodity }),
      children,
    };
  });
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

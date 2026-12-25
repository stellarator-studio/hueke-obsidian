// The tags of a ledger: as written, how often each is, and the record a tag's anchor names.

import {
  compareText,
  anchorKey,
  type Hueke,
  type Id,
  type Query,
  type Tag,
  type Transaction,
  type Posting,
} from "@hueke/hueke";
import { groupOf } from "./groups";
import { perLedger } from "./memo";
import { byUse, writtenCounts } from "./order";

/** The scope of plain tags. */
const PLAIN = "tag:";

/** The scope of a group ledger's anchors, `shared:<name>`, whose key keeps its scope. */
const SHARED = "shared:";

/**
 * A tag in full, as Core's `tags` clause reads it: `tag:travel`, `shared:trip`,
 * `shared:trip:hotel`. An anchor in the `shared` namespace already starts its key with `shared:`
 * (hueke docs/core/anchors.md, "Concepts").
 */
export function tagKey(x: Tag): string {
  const key = anchorKey(x.ref);
  return x.ref.scope === undefined ? `${x.scope}:${key}` : key;
}

/** A tag as written in the ledger: `#travel`, or `#shared:trip:hotel` with a scope of its own. */
export const tagText = (x: Tag): string => textOfKey(tagKey(x));

/**
 * The key of a tag as a person may have written it: `#travel`, `travel` or `tag:travel` are all
 * `tag:travel`; `#shared:trip` is `shared:trip`.
 */
export function keyOfTag(text: string): string {
  const bare = text.trim().replace(/^#/, "");
  return bare.includes(":") ? bare : `${PLAIN}${bare}`;
}

/** A tag key as written in the ledger: `tag:travel` is `#travel`, `shared:trip` `#shared:trip`. */
export function textOfKey(key: string): string {
  return `#${key.startsWith(PLAIN) ? key.slice(PLAIN.length) : key}`;
}

/** The anchor of a tag key, without its scope: `refund:t_taxi` is `t_taxi`. */
export const anchorOfKey = (key: string): string => key.slice(key.indexOf(":") + 1);

export interface TagEntry {
  readonly key: string;
  readonly text: string;
  /** Whether some transaction has it as its primary tag, `^travel`. */
  readonly primary: boolean;
}

/**
 * The key of a primary tag: `^travel` is `tag:travel`; `^shared:trip`, a group ledger's, is
 * `shared:trip`.
 */
export const keyOfPrimary = (anchor: string): string =>
  anchor.startsWith(SHARED) ? anchor : `${PLAIN}${anchor}`;

/**
 * The primary tag a tag key may also be, as `primaryTag` takes it: `tag:travel` is `travel`,
 * `shared:trip` stays `shared:trip`. None for another scope, or for `shared:trip:hotel`, which
 * names a group transaction.
 */
export function primaryOfKey(key: string): string | undefined {
  if (key.startsWith(PLAIN)) return key.slice(PLAIN.length);
  if (key.startsWith(SHARED) && !key.includes(":", SHARED.length)) return key;
  return undefined;
}

/**
 * The query narrowed to the tags `keys`, where a plain tag, `tag:travel`, also matches the
 * transactions whose primary tag is `^travel`, with all their postings; `shared:trip` those whose
 * primary tag is `^shared:trip`. Core's `tags` and
 * `primaryTag` are separate clauses with no "or" between them, so the postings either matches
 * are kept by ID; Core still works out everything from the query.
 */
export function taggedOrPrimary(q: Query, keys: readonly string[]): Query {
  const tagged = q.tags(...keys);
  const primaries = keys.flatMap((k) => primaryOfKey(k) ?? []);
  if (primaries.length === 0) return tagged;
  const ids = new Set(tagged.postings().map((p) => p.id));
  for (const anchor of primaries) for (const p of q.primaryTag(anchor).postings()) ids.add(p.id);
  // With nothing matched, the tags alone already match nothing.
  return ids.size === 0 ? tagged : q.ids(...ids);
}

/**
 * The tags written on the ledger's transactions and postings, once each, by key. A primary tag is
 * the plain tag of the same name: `^travel` is `#travel`, marked as used as a primary tag.
 */
export const tagList = perLedger((ledger: Hueke): readonly TagEntry[] => {
  const tags = new Map<string, string>();
  const primary = new Set<string>();
  for (const tx of ledger.transactions) {
    for (const x of [...tx.tags, ...tx.postings.flatMap((p) => p.tags)])
      tags.set(tagKey(x), tagText(x));
    if (tx.primaryTag !== undefined) {
      const key = keyOfPrimary(tx.primaryTag);
      primary.add(key);
      tags.set(key, textOfKey(key));
    }
  }
  return [...tags]
    .map(([key, text]) => ({ key, text, primary: primary.has(key) }))
    .sort((a, b) => compareText(a.key, b.key));
});

/**
 * The tags from most to least used, by how many times they are written: once for each transaction
 * that carries them, and once more for each posting that writes them itself, even the same tag as
 * its transaction (a posting's tags also hold its transaction's, which are not counted there);
 * then by key. A transaction's primary tag counts as one of its tags, once with them. Planned and
 * cancelled transactions count too; what Core generates, such as a pad's
 * transaction, does not, as nobody wrote it. A posting's own tags are read from what it wrote
 * (`origin`), with the scope `tag` when none is written (hueke docs/core/anchors.md), and only
 * those Core kept: a faulty tag is dropped on loading.
 */
export const tagsByUse = perLedger(
  (ledger: Hueke): readonly (TagEntry & { readonly count: number })[] => {
    // What converting a group ledger's transaction adds to it: `#system:shared`, and the group's
    // `#shared:<name>` or `^shared:<name>`. Nobody wrote them on it.
    const added = (tx: Transaction): ReadonlySet<string> => {
      const group = groupOf(ledger, tx);
      return new Set(group ? ["system:shared", `${SHARED}${group.name}`] : []);
    };
    const counts = writtenCounts(
      ledger,
      (tx) => {
        const skip = added(tx);
        return [
          ...tx.tags.map(tagKey),
          ...(tx.primaryTag === undefined ? [] : [keyOfPrimary(tx.primaryTag)]),
        ].filter((k) => !skip.has(k));
      },
      (p, tx) => {
        const kept = new Set(p.tags.map(tagKey));
        if (p.origin === undefined) {
          // Converted: its own tags are those its transaction does not have.
          const inherited = new Set(tx.tags.map(tagKey));
          return [...kept].filter((k) => !inherited.has(k));
        }
        return p.origin.tags
          .map((x) => tagKey({ scope: x.scope ?? "tag", ref: x.ref }))
          .filter((k) => kept.has(k));
      },
    );
    return byUse(
      tagList(ledger).map((x) => ({ ...x, count: counts.get(x.key) ?? 0 })),
      (x) => x.key,
    );
  },
);

/**
 * The record that defines the anchor of the tag `key`, when one does: Core links the tag to it
 * (`Tag.target`, hueke docs/core/anchors.md), and a primary tag of the same name
 * (`primaryTarget`). Undefined for a plain tag.
 */
export function tagTarget(ledger: Hueke, key: string): Id | undefined {
  return tagTargets(ledger).get(key);
}

/** Each linked tag's record, by key, worked out once per ledger. */
const tagTargets = perLedger((ledger: Hueke): ReadonlyMap<string, Id> => {
  const targets = new Map<string, Id>();
  for (const tx of ledger.transactions) {
    for (const x of [...tx.tags, ...tx.postings.flatMap((p) => p.tags)])
      if (x.target !== undefined && !targets.has(tagKey(x))) targets.set(tagKey(x), x.target);
    if (tx.primaryTag !== undefined && tx.primaryTarget !== undefined) {
      const key = keyOfPrimary(tx.primaryTag);
      if (!targets.has(key)) targets.set(key, tx.primaryTarget);
    }
  }
  return targets;
});

/** Whether some transaction has the tag `key` as its primary tag. */
export const isPrimaryTag = (ledger: Hueke, key: string): boolean =>
  tagList(ledger).some((x) => x.key === key && x.primary);

/** A posting's own tags: Core gives it its transaction's too, shown once above. */
export function ownTags(tx: Pick<Transaction, "tags">, p: Pick<Posting, "tags">): readonly Tag[] {
  const inherited = new Set(tx.tags.map(tagKey));
  return p.tags.filter((x) => !inherited.has(tagKey(x)));
}

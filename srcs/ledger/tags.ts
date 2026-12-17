// The tags of a ledger: as written, how often each is, and the record a tag's anchor names.

import { compareText, anchorKey, type Hueke, type Id, type Query, type Tag } from "@hueke/hueke";
import { perLedger } from "./memo";
import { byUse, writtenCounts } from "./order";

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
  return bare.includes(":") ? bare : `tag:${bare}`;
}

/** A tag key as written in the ledger: `tag:travel` is `#travel`, `shared:trip` `#shared:trip`. */
export function textOfKey(key: string): string {
  return `#${key.startsWith("tag:") ? key.slice("tag:".length) : key}`;
}

/** The anchor of a tag key, without its scope: `refund:t_taxi` is `t_taxi`. */
export const anchorOfKey = (key: string): string => key.slice(key.indexOf(":") + 1);

export interface TagEntry {
  readonly key: string;
  readonly text: string;
  /** Whether some transaction has it as its primary tag, `^travel`. */
  readonly primary: boolean;
}

/** The scope of plain tags, the only one a primary tag has. */
export const PLAIN = "tag:";

/** The key of a primary tag, whose scope is always `tag`: `^travel` is `tag:travel`. */
const primaryKey = (anchor: string): string => `${PLAIN}${anchor}`;

/**
 * The query narrowed to the tags `keys`, where a plain tag, `tag:travel`, also matches the
 * transactions whose primary tag is `^travel`, with all their postings. Core's `tags` and
 * `primaryTag` are separate clauses with no "or" between them, so the postings either matches
 * are kept by ID; Core still works out everything from the query.
 */
export function taggedOrPrimary(q: Query, keys: readonly string[]): Query {
  const tagged = q.tags(...keys);
  const primaries = keys.flatMap((k) => (k.startsWith(PLAIN) ? [k.slice(PLAIN.length)] : []));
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
      const key = primaryKey(tx.primaryTag);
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
    const counts = writtenCounts(
      ledger,
      (tx) => [
        ...tx.tags.map(tagKey),
        ...(tx.primaryTag === undefined ? [] : [primaryKey(tx.primaryTag)]),
      ],
      (p) => {
        const kept = new Set(p.tags.map(tagKey));
        return (p.origin?.tags ?? [])
          .map((x) => `${x.scope ?? "tag"}:${anchorKey(x.ref)}`)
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
      const key = primaryKey(tx.primaryTag);
      if (!targets.has(key)) targets.set(key, tx.primaryTarget);
    }
  }
  return targets;
});

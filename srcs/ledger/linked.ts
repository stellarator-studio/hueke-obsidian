// The records that tags of scopes other than `tag` link, by anchor: every record that carries a tag
// with that anchor in such a scope, such as a refund of the transaction `t_taxi`
// (`#refund:t_taxi`), with the record the anchor names. Today only refunds link records this way;
// other scopes on the same anchor will join the same records. `system` is left out: its tags mark
// what Core generates, such as a pad's transaction (`#system:balance`), and link nothing. One query
// of Core's for every such tag at once, split by the anchors each record carries, kept per ledger:
// a query per tag took most of a second on a ledger of thousands of transactions.

import {
  compareTime,
  compareText,
  timeOnAxis,
  type Amount,
  type Hueke,
  type Id,
  type Posting,
  type Transaction,
} from "@hueke/hueke";
import { filtered, NO_FILTERS, queryFeed } from "./filters";
import { pairedConverted, shownTransaction } from "./groups";
import { perLedger, recordOf } from "./memo";
import { obligationOf } from "./navigation";
import { flatPostings, runningBalances } from "./register";
import { postingRows } from "./rows";
import { anchorOfKey, primaryOfKey, tagKey, tagList, tagTarget, type TagEntry } from "./tags";
import type { FeedItem, Time } from "./timeline";

export interface LinkedRecords {
  readonly anchor: string;
  /** The tags of scopes other than `tag` on the anchor, by key. */
  readonly tags: readonly TagEntry[];
  /**
   * The transaction the anchor names, such as the one a refund refunds; for a posting, its
   * transaction.
   */
  readonly defining?: Transaction;
  /** The transactions and postings that carry any of the tags, once each, in Core's order. */
  readonly items: readonly FeedItem[];
}

/** The records linked on each anchor, by anchor. */
export const linkedRecords = perLedger((ledger: Hueke): ReadonlyMap<string, LinkedRecords> => {
  const tags = tagList(ledger).filter(
    (x) => primaryOfKey(x.key) === undefined && !x.key.startsWith("system:"),
  );
  if (tags.length === 0) return new Map();
  const byAnchor = new Map<string, TagEntry[]>();
  for (const tag of tags) {
    const anchor = anchorOfKey(tag.key);
    byAnchor.set(anchor, [...(byAnchor.get(anchor) ?? []), tag]);
  }
  const linked = new Set(tags.map((x) => x.key));
  const items = new Map<string, FeedItem[]>([...byAnchor.keys()].map((a) => [a, []]));
  const all = queryFeed(ledger, { ...NO_FILTERS, tag: tags.map((x) => x.key).join(",") });
  for (const item of all) {
    // A whole transaction carries its own tags and those its postings carry.
    const carried =
      item.kind === "transaction"
        ? [...item.transaction.tags, ...item.transaction.postings.flatMap((p) => p.tags)]
        : item.row.posting.tags;
    const anchors = new Set(
      carried
        .map(tagKey)
        .filter((k) => linked.has(k))
        .map(anchorOfKey),
    );
    for (const anchor of anchors) items.get(anchor)?.push(item);
  }
  return new Map(
    [...byAnchor].map(([anchor, list]) => {
      const defining = definingTransaction(ledger, list);
      return [
        anchor,
        { anchor, tags: list, ...(defining && { defining }), items: items.get(anchor) ?? [] },
      ];
    }),
  );
});

/** The transaction that defines the anchor of the tags; none when their anchor names nothing. */
function definingTransaction(ledger: Hueke, tags: readonly TagEntry[]): Transaction | undefined {
  const target = tags.map((x) => tagTarget(ledger, x.key)).find((x) => x !== undefined);
  if (target === undefined) return undefined;
  return recordOf(ledger, target)?.transaction;
}

/**
 * What a record's linked records are about: the obligations its postings are on, and the anchors
 * that tags of other scopes link it by. The payment history of an obligation and the records
 * linked by tags are shown together.
 */
export interface LinkedSubject {
  readonly obligations: readonly Id[];
  readonly anchors: readonly string[];
}

/** Whether a subject has anything linked. */
export const isLinked = (s: LinkedSubject): boolean => s.obligations.length + s.anchors.length > 0;

/**
 * The anchors that link each transaction, by its ID: as the record an anchor names (or the
 * transaction of the posting it names), or as one that carries a tag on it, in whole or in a
 * posting.
 */
export const anchorsByTransaction = perLedger(
  (ledger: Hueke): ReadonlyMap<Id, readonly string[]> => {
    const anchors = new Map<Id, string[]>();
    const add = (id: Id, anchor: string): void => {
      const own = anchors.get(id) ?? [];
      if (!own.includes(anchor)) own.push(anchor);
      anchors.set(id, own);
    };
    for (const g of linkedRecords(ledger).values()) {
      if (g.defining) add(g.defining.id, g.anchor);
      for (const x of g.items)
        add(x.kind === "transaction" ? x.transaction.id : x.row.transaction.id, g.anchor);
    }
    return anchors;
  },
);

/**
 * The subject of a transaction, or of some of its postings, such as one on a posting card: the
 * obligations those postings are on, and the anchors that link the transaction.
 */
export function linkedSubject(
  ledger: Hueke,
  tx: Transaction,
  postings: readonly Posting[] = tx.postings,
): LinkedSubject {
  const obligations: Id[] = [];
  for (const p of postings) {
    const o = obligationOf(ledger, p.account);
    if (o !== undefined && !obligations.includes(o)) obligations.push(o);
  }
  return { obligations, anchors: anchorsByTransaction(ledger).get(tx.id) ?? [] };
}

/**
 * A subject without the link between an actual payment and its converted transaction, which are
 * shown as one: the anchor that names the converted transaction, when nothing but that one
 * payment carries its tag. A link to anything else is kept.
 */
export function withoutPair(ledger: Hueke, tx: Transaction, s: LinkedSubject): LinkedSubject {
  const converted = tx.pays !== undefined ? pairedConverted(ledger, tx) : tx;
  if (converted?.payment === undefined) return s;
  const records = linkedRecords(ledger);
  const pair = (a: string): boolean => {
    const g = records.get(a);
    // `tx` may be the pair shown as one (`withPayment`), a copy of the converted transaction.
    if (g?.defining?.id !== converted.id) return false;
    // The payment itself may be among them or not; nothing else is.
    return g.items.every((x) => {
      const id = x.kind === "transaction" ? x.transaction.id : x.row.transaction.id;
      return id === converted.id || id === converted.payment;
    });
  };
  return { ...s, anchors: s.anchors.filter((a) => !pair(a)) };
}

/** A subject's records, as one timeline shows them. */
interface SubjectRecords {
  /**
   * Oldest first: the postings on the obligations, and the records the anchors link, each record
   * once; a transaction shown whole leaves out its postings shown alone. The records the anchors
   * name stand first on their day.
   */
  readonly items: readonly FeedItem[];
  /** The records counted: the items without those the anchors name. */
  readonly members: readonly FeedItem[];
  /** The balance of its obligation after each posting on one. */
  readonly running: ReadonlyMap<Posting, Amount>;
}

export function subjectRecords(ledger: Hueke, s: LinkedSubject): SubjectRecords {
  const named = new Set<Transaction>();
  const whole = new Set<Transaction>();
  const postings: FeedItem[] = [];
  const members: FeedItem[] = [];
  const running = new Map<Posting, Amount>();
  for (const o of s.obligations) {
    const own = flatPostings(ledger, filtered(ledger, NO_FILTERS, [o]), true, "effective");
    for (const [p, a] of runningBalances(own)) running.set(p, a);
    for (const row of postingRows(ledger, own, "effective"))
      postings.push({ kind: "posting", date: row.date, row });
  }
  const groups = s.anchors.flatMap((a) => {
    const g = linkedRecords(ledger).get(a);
    return g ? [g] : [];
  });
  for (const g of groups) if (g.defining) named.add(g.defining);
  const seen = new Set<FeedItem>();
  const alone = new Set<Posting>();
  for (const g of groups)
    for (const x of g.items) {
      // An actual payment is shown whole with the converted transaction it pays: one record.
      const tx =
        x.kind === "transaction" ? shownTransaction(ledger, x.transaction) : x.row.transaction;
      if (seen.has(x) || named.has(tx) || (x.kind === "transaction" && whole.has(tx))) continue;
      seen.add(x);
      if (x.kind === "transaction") whole.add(tx);
      else alone.add(x.row.posting);
      members.push(x);
    }
  const shownWhole = (tx: Transaction): boolean => whole.has(tx) || named.has(tx);
  for (const x of postings)
    if (x.kind === "posting" && !shownWhole(x.row.transaction) && !alone.has(x.row.posting)) {
      alone.add(x.row.posting);
      members.push(x);
    }
  // The named records first, so on a stable sort they stay first among those of their day; an
  // actual payment on its converted transaction's day, which Core gives the pair, where its card
  // is drawn.
  const first: FeedItem[] = [...named].map((tx) => {
    const { effective } = shownTransaction(ledger, tx);
    return { kind: "transaction", date: effective.literal, time: effective, transaction: tx };
  });
  const day = new Set<FeedItem>(first);
  const timeOf = (x: FeedItem): Time =>
    x.kind === "transaction" ? x.time : timeOnAxis(x.row.transaction, x.row.posting, "effective");
  // In Core's order of times, zones and periods included; a named record at the start of its day.
  const items = [...first, ...members]
    .map((x, i) => ({ x, i, time: timeOf(x), named: day.has(x) }))
    .sort((a, b) => {
      if (!a.named && !b.named) return compareTime(a.time, b.time) || a.i - b.i;
      const byDay = compareText(a.time.localDate, b.time.localDate);
      if (byDay !== 0) return byDay;
      return a.named === b.named ? a.i - b.i : a.named ? -1 : 1;
    })
    .map((y) => y.x);
  return { items, members, running };
}

// The obligations listed for a set of conditions. Core's `obligations` takes one entity at most;
// with several, the obligations of any of them are listed: Core is asked once per entity, and the
// rows kept are those of its answer with no entity, so they stay in its order.

import {
  compareTime,
  compareText,
  negateValue,
  obligations,
  sumValues,
  timeOnAxis,
  type Amount,
  type Hueke,
  type Id,
  type ObligationProgress,
  type Posting,
} from "@hueke/hueke";
import { sumAmounts } from "./amounts";
import { perLedger, postingIndex } from "./memo";
import { postingRows, type PostingRow } from "./rows";
import type { Time } from "./timeline";

interface ObligationConditions {
  /** Empty for every obligation account. */
  readonly accounts: readonly Id[];
  /** Empty for everyone's. */
  readonly entities: readonly Id[];
  /** "" for every posting. */
  readonly at: string;
  readonly all: boolean;
}

/** Throws on a time `at` that Core rejects. */
export function obligationRows(ledger: Hueke, c: ObligationConditions): ObligationProgress[] {
  const base = {
    // An empty list of accounts would match none.
    ...(c.accounts.length > 0 && { accounts: c.accounts }),
    ...(c.at !== "" && { at: c.at }),
    all: c.all,
  };
  const rows = obligations(ledger, base);
  if (c.entities.length === 0) return rows;
  const key = (r: ObligationProgress): string => `${r.account}\u0000${r.commodity}`;
  const kept = new Set(
    c.entities.flatMap((entity) => obligations(ledger, { ...base, entity }).map(key)),
  );
  return rows.filter((r) => kept.has(key(r)));
}

/** What writes off the rest of an obligation in one commodity, so that it is settled. */
export interface WriteOff {
  readonly account: Id;
  /** What is moved off the obligation, in the ledger's signs: what it holds, turned. */
  readonly amount: Amount;
  /** Today, or the day of its last posting when that is later. */
  readonly day: string;
}

/** The write-off of one of `obligationRows`, worked out over all its postings. */
export function writeOffOf(ledger: Hueke, r: ObligationProgress, today: string): WriteOff {
  const index = postingIndex(ledger);
  const postings = r.postings
    .flatMap((id) => index.get(id) ?? [])
    .filter((p) => p.amount.commodity === r.commodity);
  const days = postingRows(ledger, postings, "effective").map((x) => rowTime(x).localEnd);
  return {
    account: r.account,
    amount: {
      value: negateValue(sumValues(postings.map((p) => p.amount.value))),
      commodity: r.commodity,
    },
    day: days.reduce((a, b) => (b > a ? b : a), today),
  };
}

/** One obligation, as a row under its entity. */
export interface Obligation {
  readonly account: Id;
  /** Its first posting, with its transaction, which says what it is about. */
  readonly first: PostingRow;
  /** Whether it is settled, in every commodity listed. */
  readonly settled: boolean;
  /** What is left of it, one per commodity, in the ledger's signs as the total. */
  readonly remaining: readonly Amount[];
}

/** One entity's obligations: each of them, their postings, and their total. */
interface EntityObligations {
  /** null for obligations with no entity. */
  readonly entity: Id | null;
  /** The one with the most recent posting first. */
  readonly obligations: readonly Obligation[];
  /**
   * In the ledger's order; a posting of an obligation with several entities is in each group.
   */
  readonly postings: readonly Posting[];
  /** The postings with their transactions, newest first by effective date; a day's in reverse. */
  readonly rows: readonly PostingRow[];
  /**
   * The postings' amounts added up, one per commodity, in the ledger's signs: what is owed to
   * you is positive, what you owe negative.
   */
  readonly total: readonly Amount[];
}

/**
 * The rows grouped by entity, as Core gives each obligation its entities: an obligation with
 * several is in each of their groups. With `only`, just those entities' groups. The group with the
 * most recent posting first; on the same date, by the entities' IDs, with the obligations that
 * have none last.
 */
export function obligationsByEntity(
  ledger: Hueke,
  rows: readonly ObligationProgress[],
  only: readonly Id[] = [],
): EntityObligations[] {
  const index = postingIndex(ledger);
  // The postings of several obligations together, in the order the ledger has them.
  const position = new Map([...index.keys()].map((id, i) => [id, i]));
  const ids = new Map<Id | null, Set<Id>>();
  const progress = new Map<Id, ObligationProgress[]>();
  for (const r of rows) progress.set(r.account, [...(progress.get(r.account) ?? []), r]);
  for (const r of rows)
    for (const entity of r.entities.length === 0 ? [null] : r.entities) {
      if (only.length > 0 && (entity === null || !only.includes(entity))) continue;
      const set = ids.get(entity) ?? new Set<Id>();
      for (const id of r.postings) set.add(id);
      ids.set(entity, set);
    }
  const order = (e: Id | null): string => (e === null ? "\uffff" : e);
  return [...ids]
    .sort(([a], [b]) => compareText(order(a), order(b)))
    .map(([entity, set]): EntityObligations => {
      const postings = [...set]
        .sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0))
        .flatMap((id) => index.get(id) ?? []);
      // In Core's order of their times, zones and periods included; newest first.
      const rows = postingRows(ledger, postings, "effective")
        .sort((a, b) => compareTime(rowTime(a), rowTime(b)))
        .reverse();
      return {
        entity,
        obligations: obligationsIn(rows, progress),
        postings,
        rows,
        total: sumAmounts(postings.map((p) => p.amount)),
      };
    })
    .sort((a, b) => compareLatest(b, a));
}

/** The obligations of an entity's postings, newest first, each where its newest one is. */
function obligationsIn(
  rows: readonly PostingRow[],
  progress: ReadonlyMap<Id, readonly ObligationProgress[]>,
): Obligation[] {
  const byAccount = new Map<Id, PostingRow[]>();
  for (const r of rows) {
    const own = byAccount.get(r.posting.account);
    if (own) own.push(r);
    else byAccount.set(r.posting.account, [r]);
  }
  return [...byAccount].flatMap(([account, own]): Obligation[] => {
    const first = own.at(-1);
    if (!first) return [];
    return [
      {
        account,
        first,
        settled: (progress.get(account) ?? []).every((r) => r.settled),
        remaining: sumAmounts(own.map((r) => r.posting.amount)),
      },
    ];
  });
}

/** A row's time on the effective axis, by which the rows are ordered. */
const rowTime = (r: PostingRow): Time => timeOnAxis(r.transaction, r.posting, "effective");

/**
 * Two groups by their most recent postings' days; the sort above keeps groups of one day in
 * order. A group without postings comes last.
 */
function compareLatest(a: EntityObligations, b: EntityObligations): number {
  const [x] = a.rows;
  const [y] = b.rows;
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  return compareText(rowTime(x).localEnd, rowTime(y).localEnd);
}

/**
 * Whether each obligation is settled, over all its postings, by its account: settled when it is
 * in every commodity it has (hueke docs/core/obligations.md).
 */
export const obligationSettled = perLedger((ledger: Hueke): ReadonlyMap<Id, boolean> => {
  const settled = new Map<Id, boolean>();
  for (const r of obligations(ledger, { all: true }))
    settled.set(r.account, (settled.get(r.account) ?? true) && r.settled);
  return settled;
});

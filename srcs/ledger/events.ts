// Events: transactions with no postings, such as a trip written over its days. One that defines an
// anchor gathers the records having it as their primary tag and those tagged with it, its members,
// counted apart; what they add up to comes from Core's grouping, only added up here by account
// type.

import {
  compareText,
  query,
  type Amount,
  type Hueke,
  type Id,
  type Query,
  type Transaction,
} from "@hueke/hueke";
import { sumAmounts } from "./amounts";
import { perLedgerKey } from "./memo";
import { primaryOfKey } from "./tags";
import { accountType } from "./tree";

/** Whether a transaction is an event: it has no postings. */
export const isEvent = (tx: Transaction): boolean => tx.postings.length === 0;

/**
 * Whether an ID is an anchor written on the record. Hueke numbers the others (`~3`, and
 * `shared:tokyo-2025:~3` converted from a group ledger); those change when records are added before
 * them. So does the number it gives a posting, even of a transaction with an anchor (`t_book.1`):
 * an anchor has no `.` in it.
 */
export const isWrittenId = (id: string): boolean => !/(^|:)~|\./.test(id);

/** The anchor a transaction defines; none for a numbered ID (`~3`, `shared:tokyo-2025:~3`). */
export function definedAnchor(tx: Transaction): string | undefined {
  return isWrittenId(tx.id) ? tx.id : undefined;
}

/** How many local days a time covers, its first and last included. */
export function daysCovered(first: string, last: string): number {
  const day = (d: string): number => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((day(last) - day(first)) / 86_400_000) + 1;
}

/** The members' amounts on accounts of one type, added up by commodity, by commodity name. */
interface TypeTotal {
  readonly type: "expense" | "income";
  /** One of the accounts added up, for how the presenter shows amounts of that type. */
  readonly account: Id;
  readonly amounts: readonly Amount[];
}

/** Members of one kind: how many transactions, and their postings' totals. */
interface MemberGroup {
  readonly count: number;
  /** Expense first, then income; a type with no postings is left out. */
  readonly totals: readonly TypeTotal[];
}

interface Members {
  /** How many `occurred` transactions are members, of either kind, each once. */
  readonly count: number;
  /** The transactions whose primary tag it is (`^trip`), with all their postings. */
  readonly primary: MemberGroup;
  /**
   * What carries the tag (`#trip`), on a transaction or a posting, apart from the transactions
   * whose primary tag it is: on those the tag adds nothing.
   */
  readonly tagged: MemberGroup;
}

/**
 * The members of the tag `key`, such as `tag:trip`, as the query tab finds them, in two kinds
 * counted apart: the transactions whose primary tag it is, and what carries the tag otherwise.
 * Each kind's transactions, and their postings on expense and income accounts added up by
 * commodity (Core's `groupBy("account").sum()`). Only a plain tag, or a group ledger's
 * `shared:<name>`, has primary members.
 */
export const membersOf = perLedgerKey((ledger: Hueke, key: string): Members => {
  const anchor = primaryOfKey(key);
  const primaryQuery = anchor === undefined ? undefined : query(ledger).primaryTag(anchor);
  const primaryTxs = new Set([...(primaryQuery ?? [])].map((tx) => tx.id));
  const primaryPostings = new Set(primaryQuery?.postings().map((p) => p.id));
  // Counted from Core's clause, not from postings: a member with no postings, such as an event
  // tagged with the anchor, matches by its empty posting, which no posting ID names.
  const taggedTxs = new Set(
    [...query(ledger).tags(key)].map((tx) => tx.id).filter((id) => !primaryTxs.has(id)),
  );
  const taggedPostings = query(ledger)
    .tags(key)
    .postings()
    .map((p) => p.id)
    .filter((id) => !primaryPostings.has(id));
  const group = (count: number, q: Query | undefined): MemberGroup => ({
    count,
    totals: q === undefined ? [] : typeTotals(ledger, q),
  });
  return {
    count: primaryTxs.size + taggedTxs.size,
    primary: group(primaryTxs.size, primaryTxs.size > 0 ? primaryQuery : undefined),
    tagged: group(
      taggedTxs.size,
      taggedPostings.length > 0 ? query(ledger).ids(...taggedPostings) : undefined,
    ),
  };
});

/** The postings of `q` on expense and income accounts, added up by type and commodity. */
function typeTotals(ledger: Hueke, q: Query): TypeTotal[] {
  const byAccount = q.groupBy("account").sum();
  const totals: TypeTotal[] = [];
  for (const type of ["expense", "income"] as const) {
    const groups = byAccount.filter((g) => {
      const account = g.key.account;
      return typeof account === "string" && accountType(ledger, account) === type;
    });
    const [first] = groups;
    const account = first?.key.account;
    if (typeof account !== "string") continue;
    totals.push({
      type,
      account,
      amounts: sumAmounts(groups.flatMap((g) => g.value)).sort((a, b) =>
        compareText(a.commodity, b.commodity),
      ),
    });
  }
  return totals;
}

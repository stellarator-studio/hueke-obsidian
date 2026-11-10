// Posting rows laid out on a timeline: by date, and within a date by time of day. A feed puts
// matched transactions and postings on one timeline.

import type { Axis, Hueke, Posting, Transaction } from "@hueke/hueke";
import { postingRows, type PostingRow } from "./rows";

export interface Day<T> {
  readonly date: string; // a local date, "2026-10-12"
  readonly items: readonly T[];
}

/** The local date of a time literal such as "2026-10-12", "2026-10-12T12:30" or "2026-10-12[Asia/Tokyo]". */
export const dateOf = (literal: string): string => literal.slice(0, 10);

/** The time of day of a time literal, "12:30", if it has one. */
export function timeOf(literal: string): string | undefined {
  return /T(\d{2}:\d{2})/.exec(literal)?.[1];
}

/** Rows by date, in their order; consecutive rows of one date share a day. */
export function byDate<T extends { readonly date: string } = PostingRow>(
  rows: readonly T[],
): Day<T>[] {
  const days: { date: string; items: T[] }[] = [];
  for (const r of rows) {
    const date = dateOf(r.date);
    const last = days.at(-1);
    if (last?.date === date) last.items.push(r);
    else days.push({ date, items: [r] });
  }
  return days;
}

/** Days newest first: the days in reverse, and within each day its items in reverse. */
export function newestFirst<T>(days: readonly Day<T>[]): Day<T>[] {
  return days.map((d) => ({ date: d.date, items: [...d.items].reverse() })).reverse();
}

/**
 * One entry of a feed: a transaction that matches as a whole, or a posting that matches on its
 * own in a transaction that does not.
 */
export type FeedItem =
  | { readonly kind: "transaction"; readonly date: string; readonly transaction: Transaction }
  | { readonly kind: "posting"; readonly date: string; readonly row: PostingRow };

/**
 * The matched postings as one feed, in their order: the postings of a transaction for which
 * `whole` holds become that transaction, once, where its first one stands; the others stay
 * postings. A posting is dated on `axis`, a transaction by its effective time.
 */
export function feed(
  ledger: Hueke,
  postings: readonly Posting[],
  whole: (tx: Transaction) => boolean,
  axis: Axis = "effective",
): FeedItem[] {
  const items: FeedItem[] = [];
  const seen = new Set<string>();
  for (const row of postingRows(ledger, postings, axis)) {
    const tx = row.transaction;
    if (!whole(tx)) items.push({ kind: "posting", date: row.date, row });
    else if (!seen.has(tx.id)) {
      seen.add(tx.id);
      items.push({ kind: "transaction", date: tx.effective.literal, transaction: tx });
    }
  }
  return items;
}

/**
 * The days with more items put at the end of their date's day, such as Balance assertions, which
 * hold at the end of their day. A date without a day gets one of its own, before the first day of
 * a later date; `days` are in date order.
 */
export function atEndOfDay<T, U>(
  days: readonly Day<T>[],
  extra: readonly { readonly date: string; readonly item: U }[],
): Day<T | U>[] {
  const out: { date: string; items: (T | U)[] }[] = days.map((d) => ({
    date: d.date,
    items: [...d.items],
  }));
  for (const { date, item } of extra) {
    const day = out.find((d) => d.date === date);
    if (day) {
      day.items.push(item);
      continue;
    }
    const later = out.findIndex((d) => d.date > date);
    out.splice(later < 0 ? out.length : later, 0, { date, items: [item] });
  }
  return out;
}

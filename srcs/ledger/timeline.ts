// Posting rows laid out on a timeline: by date, and within a date by time of day. A feed puts
// matched transactions and postings on one timeline.

import {
  compareTime,
  timeOnAxis,
  timeText,
  type Axis,
  type Hueke,
  type Posting,
  type Transaction,
} from "@hueke/hueke";
import { shownPosting, shownTime, shownTransaction, withPayment } from "./groups";
import { postingRows, type PostingRow } from "./rows";

export interface Day<T> {
  readonly date: string; // a local date, "2026-10-12"
  readonly items: readonly T[];
}

/**
 * The local date of a time literal such as "2026-10-12", "2026-10-12T12:30" or
 * "2026-10-12[Asia/Tokyo]".
 */
export const dateOf = (literal: string): string => literal.slice(0, 10);

/** The time of day of a time as written, "12:30", if it has one. */
export function timeOf(literal: string): string | undefined {
  return /T(\d{2}:\d{2})/.exec(literal)?.[1];
}

/**
 * The zones a time as written names other than `ledgerZone`, in order, each once:
 * "2026-10-20[Asia/Tokyo]" names Asia/Tokyo.
 */
export function zonesOf(literal: string, ledgerZone: string): string[] {
  const zones = [...literal.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1] ?? "");
  return [...new Set(zones)].filter((z) => z !== ledgerZone);
}

/** A time as Core reads it. */
export type Time = Transaction["effective"];

/**
 * A transaction's time on an axis, which dates it on a timeline: its accounting time on the
 * accounting axis, else its effective time.
 */
export const transactionTime = (tx: Transaction, axis: Axis): Time =>
  axis === "accounting" ? tx.accounting : tx.effective;

/**
 * The zones a time is shown with, other than the ledger's: the group ledger's own zone, or one
 * written in the time (Core's `timeText`).
 */
export const timeZones = (ledger: Hueke, time: Time): string[] =>
  zonesOf(timeText(time, ledger.settings.timezone), ledger.settings.timezone);

/** A time as written without its zones: "2026-10-20T19:00[Asia/Tokyo]" is "2026-10-20T19:00". */
export const withoutZones = (literal: string): string => literal.replace(/\[[^\]]*\]/g, "");

/** A zone as its chip names it: the last part of its IANA name, "Tokyo", "New York". */
export const zoneName = (zone: string): string =>
  zone.slice(zone.lastIndexOf("/") + 1).replace(/_/g, " ");

/** The time zones the platform knows, or none where it cannot list them. */
export function knownTimeZones(): readonly string[] {
  const intl = Intl as { supportedValuesOf?: (key: string) => string[] };
  try {
    return intl.supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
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
 * own in a transaction that does not. A transaction's `time` is the one it is dated and ordered
 * by on the feed's axis, which its card shows; `date` is its text.
 */
export type FeedItem =
  | {
      readonly kind: "transaction";
      readonly date: string;
      readonly time: Time;
      readonly transaction: Transaction;
    }
  | { readonly kind: "posting"; readonly date: string; readonly row: PostingRow };

/**
 * The matched postings as one feed, in their order: the postings of a transaction for which
 * `whole` holds become that transaction, once, where its first one stands; the others stay
 * postings. A posting is dated on `axis`, a transaction by its own time on it (`transactionTime`):
 * its accounting time on the accounting axis, else its effective time. An actual payment
 * and its converted transaction are one, the converted one (`shownTransaction`), drawn at its
 * time on `axis`, which Core gives the pair, after the items of the same time, whichever of the
 * two matched. In the same way, a pair's postings that stay
 * postings are as the pair shows them (`shownPosting`), those on the shared account one, each
 * at its time in the pair.
 */
export function feed(
  ledger: Hueke,
  postings: readonly Posting[],
  whole: (tx: Transaction) => boolean,
  axis: Axis = "effective",
): FeedItem[] {
  const items: FeedItem[] = [];
  // Each item's time on `axis`, the one Core ordered it by: its posting's, or its first one's.
  const times: Time[] = [];
  const seen = new Set<string>();
  const rows = postingRows(ledger, postings, axis);
  const paired = new Set<Posting>();
  const moved: { readonly item: FeedItem; readonly time: Time }[] = [];
  for (const row of rows) {
    const tx = row.transaction;
    const time = timeOnAxis(tx, row.posting, axis);
    if (!whole(tx)) {
      const one = shownPosting(ledger, row.posting);
      if (one === undefined) {
        items.push({ kind: "posting", date: row.date, row });
        times.push(time);
        continue;
      }
      if (paired.has(one)) continue;
      paired.add(one);
      const at = shownTime(ledger, one, axis);
      const [shown] = postingRows(ledger, [one], axis);
      if (!shown || !at) continue;
      moved.push({ item: { kind: "posting", date: shown.date, row: shown }, time: at });
      continue;
    }
    const shown = shownTransaction(ledger, tx);
    if (seen.has(shown.id)) continue;
    seen.add(shown.id);
    const pair = withPayment(ledger, shown);
    if (pair !== shown) {
      // Dated by the time it stands at, so on the accounting axis under its accounting day.
      const at = transactionTime(pair, axis);
      moved.push({
        item: { kind: "transaction", date: at.literal, time: at, transaction: shown },
        time: at,
      });
      continue;
    }
    const at = transactionTime(tx, axis);
    items.push({ kind: "transaction", date: at.literal, time: at, transaction: tx });
    times.push(time);
  }
  // After the items of the same time, as a transaction Core generated or wrote later would be.
  for (const { item, time } of moved) {
    const at = times.findIndex((t) => compareTime(t, time) > 0);
    if (at < 0) {
      items.push(item);
      times.push(time);
    } else {
      items.splice(at, 0, item);
      times.splice(at, 0, time);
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

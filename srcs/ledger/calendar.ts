// The calendar view's data: the transactions of one month on the txn-effective axis (hueke
// docs/core/query.md, "Common queries"), by local date, the month laid out in weeks, and how busy
// a day is compared with the rest of the ledger. The calendar is precise to the day: a
// transaction whose time covers several days, such as a month or an interval, and an event, a
// transaction with no postings, are on no day's list; they are bars across their days. Planned
// transactions are there with those that occurred; cancelled ones are not.

import {
  compareTime,
  compareText,
  periodLabel,
  query,
  type Hueke,
  type Transaction,
  type Weekday,
} from "@hueke/hueke";
import { isEvent } from "./events";
import { pairedConverted, withPayment } from "./groups";
import { perLedger } from "./memo";

export const WEEKDAYS: readonly Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

/**
 * Today's local date on this device, "2026-11-03": for a time written with the device's zone. What
 * a ledger shows as of today takes the ledger's (`todayIn`).
 */
export function today(): string {
  const d = new Date();
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The local date of an instant in a time zone. */
export function dayIn(timezone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const of = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return `${of("year").padStart(4, "0")}-${of("month")}-${of("day")}`;
}

/**
 * Today where the ledger is, in its own time zone: the day its schedules post their periods up to,
 * and what every view takes as today.
 */
export const todayIn = (ledger: Hueke): string => dayIn(ledger.settings.timezone, new Date());

/** "2026-11" for the month containing a local date "2026-11-03". */
export const monthOf = (date: string): string => date.slice(0, 7);

/** "2026-11" for a year and a month 1–12. */
export function monthKey(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

/** The month `delta` months after `month`. */
export function shiftMonth(month: string, delta: number): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return monthKey(Math.floor(index / 12), (index % 12) + 1);
}

function daysIn(month: string): number {
  const [y = 0, m = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Monday 0 … Sunday 6. */
function weekdayIndex(date: string): number {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** The weekday of a local date. */
export function weekdayOf(date: string): Weekday {
  return WEEKDAYS[weekdayIndex(date)] ?? "monday";
}

/** The weekday names in the order the ledger's weeks start. */
export function weekdays(weekStart: Weekday): Weekday[] {
  const start = WEEKDAYS.indexOf(weekStart);
  return WEEKDAYS.map((_, i) => WEEKDAYS[(start + i) % 7] ?? "monday");
}

/** A local date moved by `n` days. */
export function addDays(date: string, n: number): string {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * The month laid out in whole weeks starting on the ledger's week start; the first and last week
 * are filled with days of the months around it.
 */
export function monthGrid(month: string, weekStart: Weekday): string[][] {
  const first = `${month}-01`;
  const lead = (weekdayIndex(first) - WEEKDAYS.indexOf(weekStart) + 7) % 7;
  const total = Math.ceil((lead + daysIn(month)) / 7) * 7;
  const weeks: string[][] = [];
  for (let i = 0; i < total; i += 7)
    weeks.push(Array.from({ length: 7 }, (_, j) => addDays(first, i + j - lead)));
  return weeks;
}

/** Whether a transaction's own effective time covers more than one local day. */
export function spansDays(t: Transaction): boolean {
  return t.effective.localEnd !== t.effective.localDate;
}

/** Whether the calendar draws a transaction as a bar: it covers several days, or is an event. */
const onBar = (t: Transaction): boolean => spansDays(t) || isEvent(t);

/**
 * A transaction as the calendar lists it on its day: an actual payment and its converted
 * transaction as one (`withPayment`), on the pair's day, drawn where the payment is; the converted
 * transaction of a pair, nothing. Nothing for one drawn as a bar.
 */
function dayListed(ledger: Hueke, t: Transaction): Transaction | undefined {
  if (t.payment !== undefined && withPayment(ledger, t) !== t) return undefined;
  const converted = pairedConverted(ledger, t);
  if (converted) return withPayment(ledger, converted);
  return onBar(t) ? undefined : t;
}

/** The occurred and planned transactions on the days from `first` to `last`, in Core's order. */
function onDays(ledger: Hueke, first: string, last: string): readonly Transaction[] {
  const days = `${first}..${last}`;
  const all = query(ledger).axis("txn-effective");
  const occurred = [...all.overlaps(days)];
  const planned = [...all.occurrence("planned").overlaps(days)];
  if (planned.length === 0) return occurred;
  return [...occurred, ...planned].sort((a, b) => compareTime(a.effective, b.effective));
}

/**
 * The transactions of one day each from `first` to `last`, by local date, a pair as one
 * (`dayListed`). Those drawn as bars are left out; see `barsBetween`.
 */
export function transactionsBetween(
  ledger: Hueke,
  first: string,
  last: string,
): Map<string, Transaction[]> {
  const days = new Map<string, Transaction[]>();
  for (const found of onDays(ledger, first, last)) {
    const t = dayListed(ledger, found);
    const day = t?.effective.localDate;
    if (!t || day === undefined || day < first || day > last) continue;
    const list = days.get(day);
    if (list) list.push(t);
    else days.set(day, [t]);
  }
  return days;
}

/** A transaction drawn as a bar across its days, in a lane, the row it takes. */
export interface Bar {
  readonly transaction: Transaction;
  readonly first: string;
  readonly last: string;
  /** From 0, the top row; bars in one lane never share a day. */
  readonly lane: number;
}

/**
 * The transactions drawn as bars (`onBar`) that overlap the days from `first` to `last`, such as a
 * week, by their first day, the longer first, each in the lowest lane free over its days. Lanes
 * are laid out for those days alone, so a week's bars start from the top lane.
 */
export function barsBetween(ledger: Hueke, first: string, last: string): Bar[] {
  // An actual payment is drawn with its converted transaction, not as a bar of its own.
  const list = onDays(ledger, first, last)
    .filter((t) => onBar(t) && pairedConverted(ledger, t) === undefined)
    .sort(
      (a, b) =>
        compareText(a.effective.localDate, b.effective.localDate) ||
        compareText(b.effective.localEnd, a.effective.localEnd),
    );
  /** The last day taken in each lane. */
  const ends: string[] = [];
  return list.map((transaction) => {
    const { localDate, localEnd } = transaction.effective;
    let lane = ends.findIndex((end) => compareText(end, localDate) < 0);
    if (lane < 0) lane = ends.length;
    ends[lane] = localEnd;
    return { transaction, first: localDate, last: localEnd, lane };
  });
}

/**
 * How many transactions of one day each local date has over the whole ledger; those drawn as bars,
 * events among them, are not counted.
 */
export const dailyCounts = perLedger((ledger: Hueke): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();
  for (const found of ledger.transactions) {
    const t = dayListed(ledger, found);
    if (!t) continue;
    const day = t.effective.localDate;
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return counts;
});

/**
 * The days, months and years that have a transaction of one day, as `2026-10-12`, `2026-10` and
 * `2026`: the ones a date picker marks. Counted as the calendar counts days (`dailyCounts`).
 */
export const datesWithTransactions = perLedger((ledger: Hueke): ReadonlySet<string> => {
  const dates = new Set<string>();
  for (const day of dailyCounts(ledger).keys()) {
    dates.add(day);
    dates.add(monthOf(day));
    dates.add(day.slice(0, 4));
  }
  return dates;
});

/** A year, a month or a day as a date picker writes it: `2026`, `2026-10`, `2026-10-12`. */
const PICKED = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

/**
 * The two ends of a time as a date picker shows it: a year, a month or a day, or two of the same
 * precision joined by `..`; the same end twice for one. Undefined for any other text, which the
 * picker leaves to Core. Only for drawing the picker: what the text means is Core's.
 */
export function pickedEnds(text: string): readonly [string, string] | undefined {
  const [start = "", end, ...rest] = text.trim().split("..");
  const last = end ?? start;
  if (rest.length > 0 || !PICKED.test(start) || !PICKED.test(last)) return undefined;
  return start.length === last.length ? [start, last] : undefined;
}

/**
 * The last day of a time as a date picker writes it: of a year, a month, or the day itself.
 * Undefined for any other text.
 */
export function lastDayOf(text: string): string | undefined {
  const [, end] = pickedEnds(text) ?? [];
  if (end === undefined) return undefined;
  const month = end.length === 4 ? `${end}-12` : end.slice(0, 7);
  return end.length === 10 ? end : `${month}-${String(daysIn(month)).padStart(2, "0")}`;
}

/**
 * The period between two picks of the same precision, written as a date picker writes it: the
 * earlier first, `start..end`, or one time when both are the same.
 */
export function pickedRange(a: string, b: string): string {
  const [start, end] = compareText(a, b) <= 0 ? [a, b] : [b, a];
  return start === end ? start : `${start}..${end}`;
}

/** A time a date picker offers in one press, such as this month. */
interface QuickTime {
  readonly key: "today" | "thisWeek" | "thisMonth" | "lastMonth" | "thisYear";
  readonly value: string;
}

/**
 * Today, this week, this month, last month and this year, as of `date`, written as Core reads
 * them; the week is Core's, as the ledger's week start makes it (`2026-W45`).
 */
export function quickTimes(ledger: Hueke, date: string): QuickTime[] {
  const month = monthOf(date);
  return [
    { key: "today", value: date },
    { key: "thisWeek", value: periodLabel(ledger, date, "week") },
    { key: "thisMonth", value: month },
    { key: "lastMonth", value: shiftMonth(month, -1) },
    { key: "thisYear", value: date.slice(0, 4) },
  ];
}

/**
 * The percentile rank of a value among `values`, from 0 to 100: the share of values less than
 * it, plus half of those equal to it, by `compare`. Such as a day's count of transactions among
 * the days that have any, or the size of a day's change among the days with one.
 */
export function percentileRank<T>(
  values: Iterable<T>,
  compare: (a: T, b: T) => number,
): (value: T) => number {
  const sorted = [...values].sort(compare);
  /** How many sorted values are less than `value`; with `equal`, those equal to it too. */
  const before = (value: T, equal: boolean): number => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const c = compare(sorted[mid] as T, value);
      if (c < 0 || (equal && c === 0)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (value) => {
    if (sorted.length === 0) return 0;
    const fewer = before(value, false);
    const same = before(value, true) - fewer;
    return ((fewer + same / 2) / sorted.length) * 100;
  };
}

/** The size of a day's mark by its percentile rank: 1 below 25, 2 below 50, 3 below 75, else 4. */
export function rankSize(rank: number): 1 | 2 | 3 | 4 {
  return rank < 25 ? 1 : rank < 50 ? 2 : rank < 75 ? 3 : 4;
}

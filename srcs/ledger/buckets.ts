// The periods amounts are added up by, such as months: Core's labels for them, the days they cover,
// moving from one to another, and their names on a chart's axis.

import { periodLabel, type Amount, type Hueke, type TimeKey } from "@hueke/hueke";
import { addDays, monthKey, monthOf, shiftMonth } from "./calendar";

/**
 * A period label as time text a query reads. Quarters are only group labels in Core, so
 * "2026-Q4" becomes the months it covers, "2026-10..2026-12"; other labels are time text already.
 */
export function periodTime(bucket: TimeKey, label: string): string {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(label);
  if (bucket !== "quarter" || !quarter) return label;
  const [, year = "", q = "1"] = quarter;
  const first = (Number(q) - 1) * 3 + 1;
  return `${monthKey(Number(year), first)}..${monthKey(Number(year), first + 2)}`;
}

/** The period lengths the overview offers; a day is too short to compare by. */
export type PeriodLength = Exclude<TimeKey, "day">;

export const PERIOD_LENGTHS: readonly PeriodLength[] = ["week", "month", "quarter", "year"];

/** A local date moved by `n` periods; months, quarters and years move from the 1st. */
export function shiftDate(date: string, bucket: PeriodLength, n: number): string {
  if (bucket === "week") return addDays(date, 7 * n);
  const months = bucket === "year" ? 12 : bucket === "quarter" ? 3 : 1;
  return `${shiftMonth(monthOf(date), months * n)}-01`;
}

/**
 * The first and last local dates of the period `date` falls in. A week follows the ledger's first
 * day of the week, as Core labels it.
 */
export function periodDays(
  ledger: Hueke,
  bucket: PeriodLength,
  date: string,
): { readonly first: string; readonly last: string } {
  if (bucket === "week") {
    const label = periodLabel(ledger, date, bucket);
    const edge = (step: number): string => {
      let d = date;
      for (let i = 0; i < 6 && periodLabel(ledger, addDays(d, step), bucket) === label; i++)
        d = addDays(d, step);
      return d;
    };
    return { first: edge(-1), last: edge(1) };
  }
  const months = bucket === "year" ? 12 : bucket === "quarter" ? 3 : 1;
  const [year = 0, month = 1] = monthOf(date).split("-").map(Number);
  const start = monthKey(year, Math.floor((month - 1) / months) * months + 1);
  return { first: `${start}-01`, last: addDays(`${shiftMonth(start, months)}-01`, -1) };
}

export interface Period {
  readonly label: string; // as Core labels it, such as "2026-11" or "2026-W45"
  readonly date: string; // a local date inside it
}

/** The period a date falls in. */
export function periodOf(ledger: Hueke, bucket: TimeKey, date: string): Period {
  return { label: periodLabel(ledger, date, bucket), date };
}

/** The most periods a range gives, so a mistyped date far away cannot make the chart endless. */
const MAX_PERIODS = 5000;

/** Every period from the one `first` falls in to the one `last` falls in, oldest first. */
export function periodsBetween(
  ledger: Hueke,
  bucket: PeriodLength,
  first: string,
  last: string,
): Period[] {
  const end = periodLabel(ledger, last, bucket);
  const out: Period[] = [];
  for (let d = first; out.length < MAX_PERIODS; d = shiftDate(d, bucket, 1)) {
    const period = periodOf(ledger, bucket, d);
    if (period.label > end && out.length > 0) break;
    out.push(period);
    if (period.label === end) break;
  }
  return out;
}

/** The last day of the period a date falls in. */
export function periodEnd(ledger: Hueke, bucket: TimeKey, date: string): string {
  return bucket === "day" ? date : periodDays(ledger, bucket, date).last;
}

/** Income and expense in one period. */
export interface PeriodTotals {
  readonly period: Period;
  readonly income: Amount[]; // as in the ledger: negative when earned
  readonly expense: Amount[]; // as in the ledger: positive when spent
  readonly total: Amount[]; // income and expense together, as in the ledger
}

/** A period's place on a chart's axis: a short label, and a marker where a new year starts. */
interface AxisTick {
  readonly short: string; // "11", "Q4", "W45", "2026"
  /** Set on the first period and where the year changes, naming the year. */
  readonly marker?: string;
}

/**
 * Short labels and year markers for consecutive period labels. Weeks belong to the year of their
 * label, which may differ from the calendar year of their days (2026-12-29 is in 2027-W01).
 */
export function axisTicks(bucket: PeriodLength, labels: readonly string[]): AxisTick[] {
  return labels.map((label, i) => {
    const year = label.slice(0, 4);
    const before = labels[i - 1];
    const newYear = before === undefined || before.slice(0, 4) !== year;
    switch (bucket) {
      case "year":
        return { short: label };
      case "quarter":
      case "week":
        return { short: label.slice(5), ...(newYear && { marker: year }) };
      case "month":
        return { short: String(Number(label.slice(5, 7))), ...(newYear && { marker: year }) };
    }
  });
}

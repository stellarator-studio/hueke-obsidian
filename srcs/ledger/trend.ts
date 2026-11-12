// Balances at the end of each period, for the charts of a trend: an account's balance, and the
// balance sheet's assets, liabilities and their net. A balance at the end of a period is the sum
// of everything that has ended by then (hueke docs/core/time.md, "Points and periods"), so the
// amounts of each period are added up in order, those before the first period included.

import {
  periodLabel,
  query,
  sumValues,
  timeOnAxis,
  type Axis,
  type Bucket,
  type Hueke,
  type Posting,
} from "@hueke/hueke";
import type { Period, PeriodTotals } from "./dashboard";
import { perLedger, perLedgerKey } from "./memo";
import { byFrequency, compareText, mostFrequent } from "./order";
import { postingRows } from "./rows";
import { dateOf } from "./timeline";

/**
 * The postings' amounts in one commodity added up by the period in which each ends on `axis`.
 * The labels are Core's, so they sort in time order within one length of period.
 */
export function sumsByPeriod(
  ledger: Hueke,
  postings: readonly Posting[],
  axis: Axis,
  bucket: Bucket,
  commodity: string,
): Map<string, string> {
  const labels = new Map<string, string>();
  const values = new Map<string, string[]>();
  for (const r of postingRows(
    ledger,
    postings.filter((p) => p.amount.commodity === commodity),
    axis,
  )) {
    const end = timeOnAxis(r.transaction, r.posting, axis).localEnd;
    let label = labels.get(end);
    if (label === undefined) {
      label = periodLabel(ledger, end, bucket);
      labels.set(end, label);
    }
    const list = values.get(label) ?? [];
    list.push(r.posting.amount.value);
    values.set(label, list);
  }
  return new Map([...values].map(([label, v]) => [label, sumValues(v)] as const));
}

/**
 * The postings' amounts in one commodity added up by the day each is on along `axis`: the date
 * its time is written with, as a timeline lists it by day (`dateOf`). Days without any are left
 * out; the days come in date order.
 */
export function dailySums(
  ledger: Hueke,
  postings: readonly Posting[],
  axis: Axis,
  commodity: string,
): Map<string, string> {
  const values = new Map<string, string[]>();
  for (const r of postingRows(
    ledger,
    postings.filter((p) => p.amount.commodity === commodity),
    axis,
  )) {
    const date = dateOf(r.date);
    const list = values.get(date) ?? [];
    list.push(r.posting.amount.value);
    values.set(date, list);
  }
  return new Map(
    [...values]
      .sort(([a], [b]) => compareText(a, b))
      .map(([date, v]) => [date, sumValues(v)] as const),
  );
}

/**
 * The balance at the end of each period: the sums of that period and every one before it, those
 * before the first period included.
 */
export function cumulative(
  sums: ReadonlyMap<string, string>,
  periods: readonly Period[],
): string[] {
  const labels = [...sums.keys()].sort();
  let next = 0;
  let total = "0";
  return periods.map((p) => {
    const added: string[] = [];
    for (; next < labels.length && (labels[next] ?? "") <= p.label; next++)
      added.push(sums.get(labels[next] ?? "") ?? "0");
    if (added.length > 0) total = sumValues([total, ...added]);
    return total;
  });
}

/** The commodity the most postings are in, for a chart of one commodity. */
export function mostUsedCommodity(postings: readonly Posting[]): string | undefined {
  return mostFrequent(postings.map((p) => p.amount.commodity));
}

/**
 * The commodities a chart of income, expense and net worth can be drawn in, the most used first:
 * those of the income and expense in `totals` and of the asset and liability postings, counted
 * once for each period's amount and each posting. With commodities chosen, only those.
 */
export function chartCommodities(
  ledger: Hueke,
  totals: readonly PeriodTotals[],
  chosen: readonly string[],
): string[] {
  const { assets, liabilities } = sheetPostings(ledger);
  const all = [
    ...totals.flatMap((p) => [...p.income, ...p.expense].map((a) => a.commodity)),
    ...[...assets, ...liabilities].map((p) => p.amount.commodity),
  ];
  return byFrequency(chosen.length === 0 ? all : all.filter((c) => chosen.includes(c)));
}

/**
 * The postings of the asset and the liability accounts, receivables and payables included: every
 * account under a root of either type.
 */
export const sheetPostings = perLedger(
  (
    ledger: Hueke,
  ): { readonly assets: readonly Posting[]; readonly liabilities: readonly Posting[] } => {
    const of = (type: "asset" | "liability"): Posting[] => {
      const roots = ledger.roots.filter((r) => r.type === type).map((r) => r.name);
      return roots.length === 0
        ? []
        : query(ledger)
            .accounts(...roots)
            .postings();
    };
    return { assets: of("asset"), liabilities: of("liability") };
  },
);

/**
 * The sums by period of the assets and the liabilities, kept per ledger
 * for a key of the axis, the period length and the commodity: choosing a period draws again
 * without adding them up again.
 */
const sheetSums = perLedgerKey(
  (
    ledger: Hueke,
    key: string,
  ): {
    readonly assets: ReadonlyMap<string, string>;
    readonly liabilities: ReadonlyMap<string, string>;
  } => {
    const [axis, bucket, commodity] = JSON.parse(key) as [Axis, Bucket, string];
    const { assets, liabilities } = sheetPostings(ledger);
    return {
      assets: sumsByPeriod(ledger, assets, axis, bucket, commodity),
      liabilities: sumsByPeriod(ledger, liabilities, axis, bucket, commodity),
    };
  },
);

export interface NetWorth {
  /** One value per period, with the ledger's signs: liabilities are negative. */
  readonly assets: readonly string[];
  readonly liabilities: readonly string[];
  /** Assets and liabilities together. */
  readonly net: readonly string[];
}

/**
 * The balances of the assets and the liabilities, receivables and payables included, and their
 * net, at the end of each period on `axis`, in one commodity. Equity is left out.
 */
export function netWorth(
  ledger: Hueke,
  bucket: Bucket,
  periods: readonly Period[],
  commodity: string,
  axis: Axis = "effective",
): NetWorth {
  const sums = sheetSums(ledger, JSON.stringify([axis, bucket, commodity]));
  const a = cumulative(sums.assets, periods);
  const l = cumulative(sums.liabilities, periods);
  return { assets: a, liabilities: l, net: a.map((v, i) => sumValues([v, l[i] ?? "0"])) };
}

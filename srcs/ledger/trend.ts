// Balances at the end of each period, for the charts of a trend: an account's balance, and the
// balance sheet's assets, liabilities and their net. A balance at the end of a period is the sum
// of everything that has ended by then (hueke docs/core/time.md, "Points and periods"), so the
// amounts of each period are added up in order, those before the first period included.

import {
  balance,
  compareText,
  compareValues,
  negateValue,
  periodLabel,
  query,
  sumValues,
  timeOnAxis,
  type Axis,
  type TimeKey,
  type Hueke,
  type Amount,
  type Id,
  type Posting,
  type Query,
} from "@hueke/hueke";
import { convertedValue, measured, type Measure } from "./convert";
import { periodEnd, periodTime, type Period, type PeriodTotals } from "./dashboard";
import { perLedger, perLedgerKey } from "./memo";
import { byFrequency, mostFrequent } from "./order";
import { postingRows, type PostingRow } from "./rows";
import { dateOf } from "./timeline";

/**
 * The postings' amounts in one commodity added up by the period in which each ends on `axis`.
 * The labels are Core's, so they sort in time order within one length of period.
 */
export function sumsByPeriod(
  ledger: Hueke,
  postings: readonly Posting[],
  axis: Axis,
  bucket: TimeKey,
  commodity: string,
): Map<string, string> {
  const labels = new Map<string, string>();
  return sumsBy(ledger, postings, axis, commodity, (r) => {
    const end = timeOnAxis(r.transaction, r.posting, axis).localEnd;
    let label = labels.get(end);
    if (label === undefined) {
      label = periodLabel(ledger, end, bucket);
      labels.set(end, label);
    }
    return label;
  });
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
  const sums = sumsBy(ledger, postings, axis, commodity, (r) => dateOf(r.date));
  return new Map([...sums].sort(([a], [b]) => compareText(a, b)));
}

/**
 * The postings' amounts in one commodity added up by the key `keyOf` gives each as a row on
 * `axis`, in the order each key first comes.
 */
function sumsBy(
  ledger: Hueke,
  postings: readonly Posting[],
  axis: Axis,
  commodity: string,
  keyOf: (r: PostingRow) => string,
): Map<string, string> {
  const values = new Map<string, string[]>();
  for (const r of postingRows(
    ledger,
    postings.filter((p) => p.amount.commodity === commodity),
    axis,
  )) {
    const key = keyOf(r);
    const list = values.get(key) ?? [];
    list.push(r.posting.amount.value);
    values.set(key, list);
  }
  return new Map([...values].map(([key, v]) => [key, sumValues(v)] as const));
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

/** The commodities of the asset and liability postings, by code. */
export const sheetCommodities = perLedger((ledger: Hueke): string[] => {
  const { assets, liabilities } = sheetPostings(ledger);
  return [...new Set([...assets, ...liabilities].map((p) => p.amount.commodity))].sort(compareText);
});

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
    const [axis, bucket, commodity] = JSON.parse(key) as [Axis, TimeKey, string];
    const { assets, liabilities } = sheetPostings(ledger);
    return {
      assets: sumsByPeriod(ledger, assets, axis, bucket, commodity),
      liabilities: sumsByPeriod(ledger, liabilities, axis, bucket, commodity),
    };
  },
);

/** Each asset and liability account's own balance, by account, as Core's `balance` gives it. */
export type AccountAmounts = ReadonlyMap<Id, readonly Amount[]>;

/**
 * Core's balances of the asset and liability accounts on `axis` for the period `label`: each
 * account's own balance at the period's end (`until`), and its change in the period (`within`),
 * receivables and payables included, settled obligations too. Kept per ledger for a key of the
 * axis, the period length and the label, so a period chosen again is not worked out again.
 */
export const sheetBalances = perLedgerKey(
  (
    ledger: Hueke,
    key: string,
  ): { readonly end: AccountAmounts; readonly change: AccountAmounts } => {
    const [axis, bucket, label] = JSON.parse(key) as [Axis, TimeKey, string];
    const roots = ledger.roots
      .filter((r) => r.type === "asset" || r.type === "liability")
      .map((r) => r.name);
    if (roots.length === 0) return { end: new Map(), change: new Map() };
    const time = periodTime(bucket, label);
    const own = (q: Query): AccountAmounts =>
      new Map(
        balance(ledger, q, { all: true })
          .filter((r) => !r.subtotal)
          .map((r) => [r.account, r.amounts] as const),
      );
    const sheet = (): Query =>
      query(ledger)
        .axis(axis)
        .accounts(...roots);
    return { end: own(sheet().until(time)), change: own(sheet().within(time)) };
  },
);

/**
 * The net worth at the end of each period on `axis`, in one commodity: the balances of the assets
 * and the liabilities added up, receivables and payables included, with the ledger's signs
 * (liabilities are negative). Equity is left out.
 */
export function netWorth(
  ledger: Hueke,
  bucket: TimeKey,
  periods: readonly Period[],
  commodity: string,
  axis: Axis = "effective",
): string[] {
  const sums = sheetSums(ledger, JSON.stringify([axis, bucket, commodity]));
  const a = cumulative(sums.assets, periods);
  const l = cumulative(sums.liabilities, periods);
  return a.map((v, i) => sumValues([v, l[i] ?? "0"]));
}

/**
 * The net worth at the end of each period in a measure: in one commodity as `netWorth` has it, or
 * every commodity's converted at the prices of the period's last day and added up.
 */
export function netWorthIn(
  ledger: Hueke,
  bucket: TimeKey,
  periods: readonly Period[],
  measure: Measure,
  axis: Axis = "effective",
): string[] {
  if (!measure.converted) return netWorth(ledger, bucket, periods, measure.commodity, axis);
  const each = sheetCommodities(ledger).map(
    (c) => [c, netWorth(ledger, bucket, periods, c, axis)] as const,
  );
  return periods.map((p, i) => {
    const end = periodEnd(ledger, bucket, p.date);
    return measured(
      ledger,
      measure,
      each.map(([commodity, worth]) => ({ value: worth[i] ?? "0", commodity })),
      end,
    ).value;
  });
}

/** One commodity's share of the net worth at a period's end, and how it changed from the period before. */
export interface CommodityWorth {
  readonly commodity: string;
  /** The assets and liabilities in it at the period's end, as the ledger has them. */
  readonly held: Amount;
  /** `held` in the measure at the period's end; none when it cannot be converted. */
  readonly value?: Amount;
  /** What it was worth in the measure at the end of the period before, at that day's prices. */
  readonly before?: Amount;
  /**
   * How much of the change from `before` to `value` is the change of what is held, at the period
   * end's prices; the rest is the change of the price.
   */
  readonly quantity?: Amount;
}

/**
 * The net worth at the end of the period `at` of `periods` by commodity, receivables and payables
 * included, each in the measure at that day's prices, and against the period before: every
 * commodity held at the end of either, the largest value first, those that cannot be converted
 * last.
 */
export function worthByCommodity(
  ledger: Hueke,
  bucket: TimeKey,
  periods: readonly Period[],
  at: number,
  measure: Measure,
  axis: Axis = "accounting",
): CommodityWorth[] {
  const period = periods[at];
  if (!period) return [];
  const end = periodEnd(ledger, bucket, period.date);
  const prior = at > 0 ? periods[at - 1] : undefined;
  const priorEnd = prior ? periodEnd(ledger, bucket, prior.date) : undefined;
  // Nothing held is worth nothing, with a price or without.
  const inMeasure = (a: Amount, date: string): Amount | undefined =>
    compareValues(a.value, "0") === 0
      ? { value: "0", commodity: measure.commodity }
      : convertedValue(ledger, measure, a, date);
  const out: CommodityWorth[] = [];
  for (const commodity of sheetCommodities(ledger)) {
    const worth = netWorth(ledger, bucket, periods, commodity, axis);
    const held = { value: worth[at] ?? "0", commodity };
    const heldBefore = { value: prior ? (worth[at - 1] ?? "0") : "0", commodity };
    if (compareValues(held.value, "0") === 0 && compareValues(heldBefore.value, "0") === 0)
      continue;
    const value = inMeasure(held, end);
    const before = priorEnd === undefined ? undefined : inMeasure(heldBefore, priorEnd);
    const quantity = inMeasure(
      { value: sumValues([held.value, negateValue(heldBefore.value)]), commodity },
      end,
    );
    out.push({
      commodity,
      held,
      ...(value && { value }),
      ...(before && { before }),
      ...(prior && quantity && { quantity }),
    });
  }
  return out.sort((a, b) => {
    if (a.value === undefined || b.value === undefined)
      return a.value === undefined ? (b.value === undefined ? 0 : 1) : -1;
    return compareValues(b.value.value, a.value.value);
  });
}

/**
 * The commodities the period `label` has something in: a balance at its end that is not zero on
 * an asset or liability account, or a change in it, on `axis`.
 */
export function heldCommodities(
  ledger: Hueke,
  bucket: TimeKey,
  label: string,
  axis: Axis = "accounting",
): string[] {
  const { end, change } = sheetBalances(ledger, JSON.stringify([axis, bucket, label]));
  const held = new Set<string>();
  for (const amounts of [...end.values(), ...change.values()])
    for (const a of amounts) if (compareValues(a.value, "0") !== 0) held.add(a.commodity);
  return sheetCommodities(ledger).filter((c) => held.has(c));
}

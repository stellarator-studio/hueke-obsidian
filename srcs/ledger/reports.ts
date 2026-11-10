// Custom reports: a saved query with grouping, run with Core's `query` and `groupBy`. The
// definitions are kept in the plugin settings; they are presentation, not ledger facts.

import type { Amount, GroupKey, Hueke } from "@hueke/hueke";
import { filtered, filtersFrom, list, type Filters } from "./filters";
import { obligationOf, shownAccount } from "./navigation";
import { savedObject, savedText } from "./saved";

export const GROUP_KEYS = [
  "account",
  "entity",
  "commodity",
  "tag",
  "primaryTag",
  "day",
  "week",
  "month",
  "quarter",
  "year",
] as const;

export type Measure = "sum" | "count";
export type Display = "table" | "bar";

export interface ReportDefinition {
  readonly id: string;
  readonly name: string;
  readonly accounts: string; // comma-separated; empty for every account
  readonly filters: Filters;
  readonly groupBy: readonly string[]; // GROUP_KEYS or "meta:<key>"
  readonly measure: Measure;
  readonly display: Display;
}

export interface ReportRow {
  readonly key: readonly (string | null)[]; // one per group key; null is the "none" group
  readonly amounts: readonly Amount[]; // with "sum"
  readonly count: number; // with "count"
}

export interface ReportResult {
  readonly keys: readonly GroupKey[];
  readonly rows: readonly ReportRow[];
}

function isGroupKey(key: string): key is GroupKey {
  return (GROUP_KEYS as readonly string[]).includes(key) || /^meta:\S+$/.test(key);
}

export function newReport(id: string, name: string): ReportDefinition {
  return {
    id,
    name,
    accounts: "",
    filters: filtersFrom({}),
    groupBy: ["month"],
    measure: "sum",
    display: "table",
  };
}

/** Report definitions read back from saved settings; malformed ones are left out. */
export function reportsFrom(data: unknown): ReportDefinition[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((d: unknown) => {
    const r = savedObject(d);
    if (typeof r.id !== "string" || typeof r.name !== "string") return [];
    return [
      {
        id: r.id,
        name: r.name,
        accounts: savedText(r, "accounts", ""),
        filters: filtersFrom(r.filters),
        groupBy: Array.isArray(r.groupBy)
          ? r.groupBy.filter((k): k is string => typeof k === "string" && isGroupKey(k))
          : [],
        measure: r.measure === "count" ? "count" : "sum",
        display: r.display === "bar" ? "bar" : "table",
      },
    ];
  });
}

/**
 * Runs a report. Grouped by account, it goes no deeper than an obligation account, as an
 * obligation's own name is never shown: the rows under one are replaced by Core's groups of a
 * query on that account, sub-accounts included, by the other keys, in the place of the first.
 * Core counts transactions, so adding the obligations' counts up would count some twice. Throws
 * on time text the API cannot read.
 */
export function runReport(ledger: Hueke, report: ReportDefinition): ReportResult {
  const keys = report.groupBy.filter(isGroupKey);
  const rows = groupRows(ledger, report, list(report.accounts), keys);
  const byAccount = keys.indexOf("account");
  if (byAccount < 0) return { keys, rows };
  // The obligation accounts with a row on one of their obligations.
  const parents = new Set<string>();
  for (const r of rows) {
    const account = r.key[byAccount];
    if (typeof account === "string" && obligationOf(ledger, account) !== undefined)
      parents.add(shownAccount(ledger, account));
  }
  /** The obligation account whose rows a row merges into: its own, or the one it is on. */
  const parentOf = (r: ReportRow): string | undefined => {
    const account = r.key[byAccount];
    if (typeof account !== "string") return undefined;
    const shown = shownAccount(ledger, account);
    return parents.has(shown) ? shown : undefined;
  };
  const others = keys.filter((k) => k !== "account");
  const merged: ReportRow[] = [];
  const done = new Set<string>();
  for (const r of rows) {
    const parent = parentOf(r);
    if (parent === undefined) merged.push(r);
    else if (!done.has(parent)) {
      done.add(parent);
      for (const g of groupRows(ledger, report, [parent], others))
        merged.push({
          ...g,
          key: keys.map((k) => (k === "account" ? parent : (g.key[others.indexOf(k)] ?? null))),
        });
    }
  }
  return { keys, rows: merged };
}

/** Core's groups of the report's query on `accounts`, by `keys`, as rows. */
function groupRows(
  ledger: Hueke,
  report: ReportDefinition,
  accounts: readonly string[],
  keys: readonly GroupKey[],
): ReportRow[] {
  const grouped = filtered(ledger, report.filters, accounts).groupBy(...keys);
  const at = (key: Readonly<Record<string, string | null>>): (string | null)[] =>
    keys.map((k) => key[k] ?? null);
  return report.measure === "count"
    ? grouped.count().map((g) => ({ key: at(g.key), amounts: [], count: g.value }))
    : grouped.sum().map((g) => ({ key: at(g.key), amounts: g.value, count: 0 }));
}

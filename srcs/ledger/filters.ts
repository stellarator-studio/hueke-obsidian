// The filters the views share, turned into one query the way the CLI's filter options are
// (hueke docs/cli.md, "Filters"). Empty text means the filter is not set.

import {
  compareText,
  query,
  type Axis,
  type Hueke,
  type Query,
  type Transaction,
  timeOnAxis,
} from "@hueke/hueke";
import { messageOf } from "./format";
import { transactionIndex } from "./memo";
import { savedObject, savedText } from "./saved";
import { isEvent } from "./events";
import { isChangeable } from "./periods";
import { statusOf, type StatusKind } from "./status";
import { keyOfPrimary, keyOfTag, primaryOfKey, tagKey, taggedOrPrimary } from "./tags";
import { feed, transactionTime, type FeedItem } from "./timeline";

export interface Filters {
  readonly accounts: string; // account arguments, comma-separated
  readonly commodity: string; // only amounts in these commodities, comma-separated; shown, not queried
  readonly involves: boolean; // only transactions with every commodity chosen: Core's `involves`
  readonly period: string; // --period: within
  readonly at: string; // --at: until
  readonly axis: Axis | ""; // "" leaves the default of each API
  readonly who: string; // entities, comma-separated
  readonly tag: string; // tags, comma-separated
  readonly status: StatusKind | ""; // "" is every occurred one, cleared or not
  readonly breakdown: string; // breakdown names, one per line: a name may hold a comma
  readonly all: boolean; // also list settled obligations
  readonly names: boolean; // display names in place of IDs
}

export const NO_FILTERS: Filters = {
  accounts: "",
  commodity: "",
  involves: false,
  period: "",
  at: "",
  axis: "",
  who: "",
  tag: "",
  status: "",
  breakdown: "",
  all: false,
  names: false,
};

export const STATUSES: readonly StatusKind[] = ["pending", "cleared", "planned", "cancelled"];

export const AXES: readonly Axis[] = ["effective", "accounting", "txn-effective"];

/** Filters read back from saved view state; anything unknown falls back to no filter. */
export function filtersFrom(state: unknown): Filters {
  const s = savedObject(state);
  const text = (key: string): string => savedText(s, key, "");
  const axis = text("axis");
  return {
    accounts: text("accounts"),
    commodity: text("commodity"),
    involves: s.involves === true,
    period: text("period"),
    at: text("at"),
    axis: (AXES as readonly string[]).includes(axis) ? (axis as Axis) : "",
    who: text("who"),
    tag: text("tag"),
    status: STATUSES.find((x) => x === s.status) ?? "",
    breakdown: text("breakdown"),
    all: s.all === true,
    names: s.names === true,
  };
}

/**
 * The conditions a view offers, as a person sets them: `time` is the period or the date as of
 * which (`period` and `at`); `involves` keeps the transactions that have every commodity chosen;
 * each other condition is one field.
 */
export type Condition =
  | "accounts"
  | "commodity"
  | "involves"
  | "time"
  | "axis"
  | "who"
  | "tag"
  | "status"
  | "breakdown"
  | "all"
  | "names";

/** The filters' fields a condition sets. */
const FIELDS: Readonly<Record<Condition, readonly (keyof Filters)[]>> = {
  accounts: ["accounts"],
  commodity: ["commodity"],
  involves: ["involves"],
  time: ["period", "at"],
  axis: ["axis"],
  who: ["who"],
  tag: ["tag"],
  status: ["status"],
  breakdown: ["breakdown"],
  all: ["all"],
  names: ["names"],
};

/** The filters with only the given conditions kept; the others are not set. */
export function onlyConditions(f: Filters, conditions: readonly Condition[]): Filters {
  const kept: Record<string, unknown> = { ...NO_FILTERS };
  for (const c of conditions) for (const k of FIELDS[c]) kept[k] = f[k];
  return kept as unknown as Filters;
}

/** The filters with one condition no longer set. */
export function withoutCondition(f: Filters, condition: Condition): Filters {
  const cleared: Record<string, unknown> = { ...f };
  // Every commodity chosen in one transaction means nothing without commodities.
  const fields =
    condition === "commodity" ? [...FIELDS.commodity, ...FIELDS.involves] : FIELDS[condition];
  for (const k of fields) cleared[k] = NO_FILTERS[k];
  return cleared as unknown as Filters;
}

/** Whether a condition is set; `involves` only with commodities chosen. */
export function isSet(f: Filters, condition: Condition): boolean {
  if (condition === "involves") return f.involves && list(f.commodity).length > 0;
  return FIELDS[condition].some((k) => f[k] !== NO_FILTERS[k]);
}

/**
 * Whether anything narrows what is listed. Settled obligations and display names change how a
 * listing is shown, not what it is of, so they alone do not count.
 */
export function hasConditions(f: Filters): boolean {
  return (
    ["accounts", "commodity", "time", "axis", "who", "tag", "status", "breakdown"] as const
  ).some((c) => isSet(f, c));
}

/**
 * The time condition as it is set: the date as of which (`at`), or a period (`period`), written
 * `start..end` or as one time, such as a month. `ranged` is which of the two.
 */
export interface TimeCondition {
  readonly ranged: boolean;
  readonly text: string;
}

export function timeCondition(f: Filters): TimeCondition {
  const period = f.period.trim();
  return period === "" ? { ranged: false, text: f.at.trim() } : { ranged: true, text: period };
}

export function withTime(f: Filters, time: TimeCondition): Filters {
  const text = time.text.trim();
  return time.ranged ? { ...f, at: "", period: text } : { ...f, at: text, period: "" };
}

/** What a time alone finds, or why Core cannot read it. */
export type TimeCheck =
  { readonly ok: true; readonly count: number } | { readonly ok: false; readonly message: string };

/**
 * Checks a time as the condition `time` would use it, on `axis` (the default when ""), and counts
 * the transactions it finds alone, with no other condition. Core reads the text and counts; the
 * plugin does not read time text itself. Undefined for an empty time.
 */
export function checkTime(
  ledger: Hueke,
  time: TimeCondition,
  axis: Axis | "",
): TimeCheck | undefined {
  const text = time.text.trim();
  if (text === "") return undefined;
  try {
    let q = query(ledger);
    if (axis !== "") q = q.axis(axis);
    q = time.ranged ? q.within(text) : q.until(text);
    return { ok: true, count: [...q].length };
  } catch (e) {
    return { ok: false, message: messageOf(e) };
  }
}

/**
 * Whether an amount's commodity is among those chosen; every commodity is when none is. The
 * condition is a comma-separated list.
 */
export function inCommodities(f: Filters): (commodity: string) => boolean {
  const chosen = new Set(list(f.commodity));
  return (commodity) => chosen.size === 0 || chosen.has(commodity);
}

/** The breakdown names of a condition, one per line, as written apart from the line's ends. */
export const lines = (text: string): string[] =>
  text
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s !== "");

export const list = (text: string): string[] =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

/**
 * The query for the filters, on the given accounts, else on the filters' own. Throws on time text
 * the API cannot read.
 */
export function filtered(ledger: Hueke, f: Filters, accounts: readonly string[] = []): Query {
  const q = untagged(ledger, f, accounts);
  const tags = list(f.tag).map(keyOfTag);
  return tags.length > 0 ? taggedOrPrimary(q, tags) : q;
}

/** The query for the filters apart from their tags. */
function untagged(ledger: Hueke, f: Filters, accounts: readonly string[]): Query {
  let q = query(ledger);
  if (f.axis !== "") q = q.axis(f.axis);
  const on = accounts.length > 0 ? accounts : list(f.accounts);
  if (on.length > 0) q = q.accounts(...on);
  if (f.at.trim() !== "") q = q.until(f.at.trim());
  if (f.period.trim() !== "") q = q.within(f.period.trim());
  const who = list(f.who);
  if (who.length > 0) q = q.entities(...who);
  if (f.status === "planned" || f.status === "cancelled") q = q.occurrence(f.status);
  else if (f.status !== "") q = q.status(f.status === "cleared" ? "cleared" : "none");
  const names = lines(f.breakdown);
  if (names.length > 0) q = q.breakdown(...names);
  // Every commodity chosen, in the same transaction, such as both sides of an exchange.
  const commodities = list(f.commodity);
  if (f.involves && commodities.length > 0) q = q.involves(...commodities);
  return q;
}

/**
 * Whether a transaction the query matched counts under the status chosen: those that cannot be
 * marked cleared, such as a pad's, are not left to clear.
 */
export const countsInStatus = (ledger: Hueke, f: Filters, tx: Transaction): boolean =>
  f.status !== "pending" || isChangeable(ledger, tx);

/** Whether a transaction's primary tag is one of the tags `keys`. */
export function hasPrimaryTag(tx: Transaction, keys: readonly string[]): boolean {
  return tx.primaryTag !== undefined && keys.includes(keyOfPrimary(tx.primaryTag));
}

/**
 * What the filters match as one feed, in Core's order, dated on their axis. With no account chosen,
 * a transaction that itself names one of the entities chosen and carries one of the tags chosen, or
 * has one as its primary tag (each only when that condition is set), is one entry, with all its
 * postings, when all of them are in the status chosen; so is every transaction matched under time
 * or commodity alone. The other postings matched, and every posting under accounts, stay postings.
 * Only entries in the commodities chosen.
 * An event, a transaction with no postings, has no postings to match: Core matches it as one empty
 * posting, which no account, commodity or breakdown condition matches, so it is an entry of its
 * own, first on its day, only without those conditions. Throws on time text the API cannot read.
 */
export function queryFeed(ledger: Hueke, f: Filters): FeedItem[] {
  const accounts = list(f.accounts);
  const who = list(f.who);
  const tags = list(f.tag).map(keyOfTag);
  const whole = (tx: Transaction): boolean =>
    accounts.length === 0 &&
    (who.length === 0 || tx.refs.some((r) => who.includes(r.entity))) &&
    (tags.length === 0 ||
      tx.tags.some((x) => tags.includes(tagKey(x))) ||
      hasPrimaryTag(tx, tags)) &&
    (f.status === "" || tx.postings.every((p) => statusOf(tx, p) === f.status));
  const chosen = inCommodities(f);
  const axis = f.axis === "" ? "effective" : f.axis;
  const transactions = transactionIndex(ledger);
  const matched = filtered(ledger, f)
    .postings()
    .filter((p) => {
      const tx = transactions.get(p.transaction);
      return tx !== undefined && countsInStatus(ledger, f, tx);
    });
  const items = feed(ledger, matched, whole, axis).filter((x) =>
    x.kind === "transaction"
      ? x.transaction.postings.some((p) => chosen(p.amount.commodity))
      : chosen(x.row.posting.amount.commodity),
  );
  if (accounts.length > 0 || list(f.commodity).length > 0 || lines(f.breakdown).length > 0)
    return items;
  // By the local date each starts on: a week or a month as written does not compare with a date.
  const startOf = (x: FeedItem): string =>
    (x.kind === "transaction" ? x.time : timeOnAxis(x.row.transaction, x.row.posting, axis))
      .localDate;
  for (const tx of matchedEvents(ledger, f, tags)) {
    const time = transactionTime(tx, axis);
    const at = items.findIndex((x) => compareText(startOf(x), time.localDate) >= 0);
    const entry: FeedItem = { kind: "transaction", date: time.literal, time, transaction: tx };
    if (at < 0) items.push(entry);
    else items.splice(at, 0, entry);
  }
  return items;
}

/**
 * The events the filters match: with tags, those that carry one of them or have one as their
 * primary tag. In Core's order.
 */
function matchedEvents(ledger: Hueke, f: Filters, tags: readonly string[]): Transaction[] {
  const q = untagged(ledger, f, []);
  if (tags.length === 0) return [...q].filter(isEvent);
  const primaries = tags.flatMap((k) => primaryOfKey(k) ?? []);
  const found = new Set<Transaction>([...q.tags(...tags)]);
  for (const anchor of primaries) for (const tx of q.primaryTag(anchor)) found.add(tx);
  return [...q].filter((tx) => isEvent(tx) && found.has(tx));
}

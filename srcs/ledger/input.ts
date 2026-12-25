// What is typed in one field of a form, read as the ledger would read it: whether Core can, and
// why not. Draws nothing.

import {
  check,
  compareValues,
  Hueke,
  negateValue,
  parse,
  serialize,
  type Amount,
  type ItemData,
  type ModuleData,
  type PostingData,
  type TransactionData,
} from "@hueke/hueke";
import { messageOf } from "./format";
import { metaRecord } from "./lines";
import { perLedger } from "./memo";
import { billingAccounts } from "./statements";

const ROOT = "form.hueke";
const FIELD = "field.hueke";

/**
 * What Core finds only with the rest of the ledger, or of the record, such as its date, which a
 * field is read without.
 */
const ELSEWHERE: ReadonlySet<string> = new Set([
  "balance.mismatch",
  "statement.close-out-of-range",
  "tag.wrong-target",
]);

/** What has been read on a ledger: a form asks for the same few texts again and again. */
const read = new WeakMap<Hueke, Map<string, string | undefined>>();

/**
 * Why Core cannot read a short record, such as a transaction with only the field's value; none
 * when it can. Read by itself, with the options and commodities the ledger's root declares, and
 * what has periods when it names one, so it is quick; what depends on the rest, such as whether a
 * tag names a record, is left to the check before writing. `lost` is said where Core finds no record in the text at all,
 * or would take the end of it for a comment.
 */
export function inputProblem(ledger: Hueke, record: string, lost: string): string | undefined {
  let known = read.get(ledger);
  if (!known) read.set(ledger, (known = new Map<string, string | undefined>()));
  if (!known.has(record)) known.set(record, problemOf(ledger, record, lost));
  return known.get(record);
}

function problemOf(ledger: Hueke, record: string, lost: string): string | undefined {
  if (record.includes(";")) return lost;
  try {
    const { trial } = trialOf(ledger, record);
    const found = check(trial).find(
      (d) => d.severity === "error" && d.source === FIELD && !ELSEWHERE.has(d.code),
    );
    if (!found) return undefined;
    return found.code === "parse.orphan-line" ? lost : found.message;
  } catch (e) {
    return messageOf(e);
  }
}

/** A ledger of one record, with the options and commodities of `ledger`, and the record's module. */
function trialOf(ledger: Hueke, record: string): { trial: Hueke; field: ModuleData } {
  const trial = new Hueke();
  const field = parse(FIELD, `${record}\n`);
  trial.load(ROOT, NAMES_PERIOD.test(record) ? withCycles(ledger) : settingsOf(ledger));
  trial.load(FIELD, field);
  trial.init(ROOT);
  return { trial, field };
}

/** A root module of the ledger's options and commodities, which includes the field's. */
const settingsOf = perLedger((ledger: Hueke): ModuleData => {
  const include = parse(ROOT, `include ${FIELD}\n`);
  const kept = (item: ItemData): boolean => item.kind === "option" || item.kind === "commodity";
  return {
    ...include,
    items: [...(ledger.data.get(ledger.root)?.items.filter(kept) ?? []), ...include.items],
  };
});

/** A period after an anchor, as in `%rent/2026-11`: whether it can be there depends on the anchor. */
const NAMES_PERIOD = /%[^\s/]+\//;

/** The same with what has periods: the schedules, installment plans and accounts with statements. */
const withCycles = perLedger((ledger: Hueke): ModuleData => {
  const settings = settingsOf(ledger);
  const names = new Set([
    ...ledger.schedules.map((x) => x.id),
    ...ledger.installments.map((x) => x.id),
    ...billingAccounts(ledger).map((x) => x.anchor),
  ]);
  const kept = [...ledger.data.values()]
    .flatMap((m) => m.items)
    .filter(
      (x) =>
        (x.kind === "schedule" || x.kind === "installment" || x.kind === "account") &&
        x.anchor !== undefined &&
        names.has(x.anchor.name),
    );
  return { ...settings, items: [...kept, ...settings.items] };
});

/** Text as typed with full-width digits, letters and signs, as the ledger writes them. */
export function halfWidth(text: string): string {
  return text.normalize("NFKC").trim();
}

/**
 * An amount as written, split into its number and its commodity: the code or suffix alias after
 * the number as written; for a prefix alias before it, such as `NT$180`, the commodity it names,
 * since a form writes the commodity after the number.
 */
export function amountParts(
  amount: string | undefined,
  commodity: string | undefined,
): { number: string; commodity: string } {
  if (amount === undefined) return { number: "", commodity: "" };
  const text = amount.trim();
  const after = /^(-?(?:\(.*\)|[\d.,'_]+))\s?(.*)$/.exec(text);
  if (after) return { number: after[1] ?? "", commodity: (after[2] ?? "").trim() };
  const before = /^(-?)\S*?\s?(\(.*\)|[\d.,'_]+)$/.exec(text);
  if (before && commodity !== undefined)
    return { number: `${before[1] ?? ""}${before[2] ?? ""}`, commodity };
  return { number: text, commodity: "" };
}

/**
 * An amount as typed in a number field, with the commodity typed with it, if any: `180 NTD` is
 * `180` of `NTD`. One before the number, such as `NT$180`, stays with it, for Core to read. What
 * is no commodity, such as `/3` in `1000/3`, stays in the number, for Core to say so.
 */
export function typedAmount(text: string): { number: string; commodity: string | undefined } {
  const typed = halfWidth(text);
  if (/^-?[^\s\d().,'_+\-*/;]+\s?[\d(]/.test(typed)) return { number: typed, commodity: "" };
  const { number, commodity } = amountParts(typed, undefined);
  if (commodity === "") return { number, commodity: undefined };
  return /^[+\-*/().,'_;\d]/.test(commodity)
    ? { number: typed, commodity: undefined }
    : { number, commodity };
}

/** A time as a form asks for it; a part that is not there is empty. */
export interface TimeParts {
  /** The date, or a month or a period; a time that is none of these parts, whole. */
  readonly date: string;
  readonly clock: string;
  readonly zone: string;
}

export const NO_TIME: TimeParts = { date: "", clock: "", zone: "" };

/** Splits a time as written into its parts; one it cannot split is all in the date. */
export function timeParts(time: string): TimeParts {
  const m = /^([^T[\]]+)(?:T(\d{2}:\d{2}(?::\d{2})?))?(?:\[([^\]]+)\])?$/.exec(time);
  return m
    ? { date: m[1] ?? "", clock: m[2] ?? "", zone: m[3] ?? "" }
    : { date: time, clock: "", zone: "" };
}

/** A time as written, from its parts; empty when none is there. */
export function timeText({ date, clock, zone }: TimeParts): string {
  // A time typed whole in the date says the rest itself.
  if (/[T[]/.test(date)) return date;
  return `${date}${clock === "" ? "" : `T${clock}`}${zone === "" ? "" : `[${zone}]`}`;
}

/**
 * A time of day as typed, in 24 hours, as the ledger writes it: `930`, `9:30` and `９：３０` are
 * `09:30`, `9` is `09:00`. One it cannot read stays as typed, for Core to say why.
 */
export function readClock(text: string): string {
  const typed = halfWidth(text);
  const m =
    /^(\d{1,2})(?::(\d{2})(?::(\d{2}))?)?$/.exec(typed) ??
    /^(\d{1,2})(\d{2})$/.exec(typed) ??
    /^(\d{2})(\d{2})(\d{2})$/.exec(typed);
  if (!m) return typed;
  const [, hour = "", minute = "00", second] = m;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second ?? 0) > 59) return typed;
  return [hour.padStart(2, "0"), minute, ...(second === undefined ? [] : [second])].join(":");
}

/** The time of day now, to the minute, as the ledger writes it. */
export function clockNow(): string {
  const d = new Date();
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * The zone to write with the time of day now: the device's, where its clock shows another time
 * than the ledger's zone has, as on a trip; else none, as the time reads the same without.
 */
export function zoneNow(
  ledgerZone: string,
  here: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
  now: Date = new Date(),
): string {
  const at = (timeZone: string): string =>
    new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "short", timeStyle: "short" }).format(
      now,
    );
  try {
    return at(here) === at(ledgerZone) ? "" : here;
  } catch {
    // A zone the platform does not know.
    return "";
  }
}

/** Whether Core writes a transaction's metadata `key: value` so that it reads back as it is. */
export function isWritableMeta(ledger: Hueke, key: string, value: string): boolean {
  const { items, diagnostics } = parse(FIELD, serialize(ledger, metaRecord(key, value)));
  const [item] = items;
  const line = item?.kind === "transaction" ? item.lines[0] : undefined;
  return (
    diagnostics.length === 0 &&
    line?.kind === "note" &&
    line.note.kind === "meta" &&
    line.note.key === key &&
    line.note.value === value
  );
}

/** Values with how often each is used, those used most first. */
const byCount = (counts: ReadonlyMap<string, number>): readonly (readonly [string, number])[] =>
  [...counts].sort((a, b) => b[1] - a[1]);

/** The metadata of the ledger's transactions and postings: each key's values, with their counts. */
const metaUses = perLedger((ledger: Hueke): ReadonlyMap<string, ReadonlyMap<string, number>> => {
  const uses = new Map<string, Map<string, number>>();
  for (const tx of ledger.transactions)
    for (const { meta } of [tx, ...tx.postings])
      for (const [key, value] of Object.entries(meta)) {
        const values = uses.get(key) ?? new Map<string, number>();
        values.set(value, (values.get(value) ?? 0) + 1);
        uses.set(key, values);
      }
  return uses;
});

/** The metadata keys the ledger uses, with how often, those used most first. */
export const metaKeys = perLedger((ledger: Hueke) =>
  byCount(
    new Map(
      [...metaUses(ledger)].map(([key, values]) => [
        key,
        [...values.values()].reduce((a, b) => a + b, 0),
      ]),
    ),
  ),
);

/** The values the ledger gives a metadata key, with how often, those used most first. */
export function metaValues(ledger: Hueke, key: string): readonly (readonly [string, number])[] {
  return byCount(metaUses(ledger).get(key) ?? new Map<string, number>());
}

/** The ledger's commodities, with how many postings are in each, those used most first. */
export const commoditiesByUse = perLedger((ledger: Hueke) => {
  const uses = new Map(ledger.commodities.map((c) => [c.id, 0]));
  for (const tx of ledger.transactions)
    for (const { amount } of tx.postings)
      uses.set(amount.commodity, (uses.get(amount.commodity) ?? 0) + 1);
  return byCount(uses);
});

/**
 * A number as typed with its sign turned: `180` is `-180`, and `-(10/3)` is `(10/3)`. What is
 * typed on an income or expense account shown with its sign flipped, as the ledger writes it, and
 * back.
 */
export function turnedNumber(number: string): string {
  // Half typed: there is nothing to turn yet.
  if (number === "" || number === "-") return number;
  return number.startsWith("-") ? number.slice(1) : `-${number}`;
}

/** What balancing needs of a posting; without an amount, Core fills it in. */
export type Weighed = Pick<PostingData, "amount" | "cost" | "price">;

/** How a transaction's postings add up. With none of these, they balance. */
interface BalanceState {
  /** The amount Core fills in for the posting that has none, which then balances. */
  readonly filled?: Amount;
  /** What is left to balance, without its sign. */
  readonly left?: Amount;
  /** Why it cannot be filled in or told in one amount, in Core's words. */
  readonly problem?: string;
}

/**
 * How postings add up, worked out by Core with their prices and costs; at most one may have no
 * amount. Undefined while one of them cannot be read, which is said where it is typed.
 */
export function balanceOf(ledger: Hueke, postings: readonly Weighed[]): BalanceState | undefined {
  const found = weigh(ledger, postings);
  if (!found) return undefined;
  const { amounts, problem } = found;
  const empty = postings.findIndex((p) => p.amount === undefined);
  if (empty >= 0) {
    if (problem !== undefined) return { problem };
    const filled = amounts[empty];
    return filled && { filled };
  }
  if (problem === undefined) return {};
  // One more posting without an amount gets what is left, when that is in one commodity.
  const left = weigh(ledger, [...postings, {}])?.amounts[postings.length];
  if (!left) return { problem };
  return {
    left: compareValues(left.value, "0") < 0 ? { ...left, value: negateValue(left.value) } : left,
  };
}

/** The amounts Core gives the postings, and why they do not balance; undefined for a misreading. */
function weigh(
  ledger: Hueke,
  postings: readonly Weighed[],
): { amounts: readonly (Amount | undefined)[]; problem?: string } | undefined {
  const record: TransactionData = {
    kind: "transaction",
    effective: "2000-01-01",
    refs: [],
    tags: [],
    lines: [],
    // Where they are does not matter, nor whether the account is chosen yet.
    postings: postings.map(({ amount, cost, price }, i) => ({
      cleared: false,
      account: `A:P${String(i)}`,
      ...(amount !== undefined && { amount }),
      ...(cost && { cost }),
      ...(price && { price }),
      refs: [],
      tags: [],
      lines: [],
    })),
  };
  let text: string;
  try {
    text = serialize(ledger, record);
  } catch {
    // Such as an amount half typed.
    return undefined;
  }
  const { trial, field } = trialOf(ledger, text);
  const [item] = field.items;
  if (item?.kind !== "transaction") return undefined;
  const errors = check(trial).filter((d) => d.severity === "error" && d.source === FIELD);
  if (errors.some((d) => !d.code.startsWith("txn."))) return undefined;
  const amounts: (Amount | undefined)[] = item.postings.map(() => undefined);
  for (const p of trial.transactions[0]?.postings ?? [])
    if (p.origin) amounts[item.postings.indexOf(p.origin)] = p.amount;
  const [first] = errors;
  return { amounts, ...(first && { problem: first.message }) };
}

/**
 * An amount typed into a field as Core reads it, such as what a bank says an account holds;
 * undefined while it cannot be read.
 */
export function readAmount(ledger: Hueke, number: string, commodity: string): Amount | undefined {
  if (number.trim() === "") return undefined;
  // Against a posting that takes what is left, so any amount balances.
  return weigh(ledger, [{ amount: `${number} ${commodity}`.trim() }, {}])?.amounts[0];
}

/** A value as a number is written in the ledger: its decimal mark, a fraction as an expression. */
export function numberText(value: string, ledger: Hueke): string {
  if (value.includes("/")) return `(${value})`;
  return value.replace(".", ledger.settings.decimalMark);
}

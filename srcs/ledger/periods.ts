// The periods of schedules and installment plans (hueke docs/core/schedules.md): what the rule says
// of one, those Core posts by itself, of which nothing is written, and what is written when one
// changes. While it is not cleared, that is only what differs from the rule, and the rest follows
// it; cleared, it is written in full, and later changes of the rule leave it as it is. Draws
// nothing.

import {
  addRecords,
  addTransaction,
  markStatus,
  periods,
  plannedTransactions,
  replaceTransaction,
  setOccurrence,
  type Amount,
  type DeclarationData,
  type Hueke,
  type Installment,
  type ItemChild,
  type Note,
  type Occurrence,
  type Posting,
  type PostingData,
  type PropertyLine,
  type Schedule,
  type Status,
  type TextPatch,
  type TemplatePosting,
  type Transaction,
  type TransactionData,
} from "@hueke/hueke";
import { movedDocument } from "./documents";
import { isFileKey } from "./metadata";
import { amountParts, balanceOf, readAmount } from "./input";
import { isWritable } from "./write";

/** Whether Core posted a transaction for a period nothing is written for. */
export const isPosted = (tx: Transaction): boolean =>
  tx.origin === undefined &&
  tx.tags.some(
    (g) => g.scope === "system" && (g.ref.name === "schedule" || g.ref.name === "installment"),
  );

/** What a transaction is a period of: the schedule or installment plan, and the period. */
export type Rule =
  | { readonly kind: "schedule"; readonly record: Schedule; readonly period: string }
  | { readonly kind: "installment"; readonly record: Installment; readonly period: string };

/** The rule a transaction is a period of, whether Core posted it or it is written; else none. */
export function ruleOf(ledger: Hueke, tx: Transaction): Rule | undefined {
  const slash = tx.id.indexOf("/");
  if (slash < 1) return undefined;
  const name = tx.id.slice(0, slash);
  const period = tx.id.slice(slash + 1);
  const schedule = ledger.schedules.find((x) => x.id === name);
  if (schedule) return { kind: "schedule", record: schedule, period };
  const plan = ledger.installments.find((x) => x.id === name);
  return plan && { kind: "installment", record: plan, period };
}

/**
 * Whether a transaction can be changed, and its postings marked cleared: one written in the ledger,
 * or a period Core posted. A pad's, and one converted from a group ledger, are never left to check.
 */
export const isChangeable = (ledger: Hueke, tx: Transaction): boolean =>
  isWritable(ledger, tx) || isPosted(tx);

function withoutSlot(line: PostingData): PostingData {
  const out: { -readonly [K in keyof PostingData]: PostingData[K] } = { ...line };
  delete out.slot;
  return out;
}

/** A line of the rule, and what Core makes of it: its amount, worked out where none is written. */
interface RuleLine {
  readonly line: PostingData;
  readonly amount: Amount;
}

/** What a rule says of one period: its transaction in full, not marked. */
export interface RulePeriod {
  readonly rule: Rule;
  readonly record: TransactionData;
  /** Those of `record.postings`, in their order. */
  readonly lines: readonly RuleLine[];
}

/** A period as its rule has it: its number, its day with its overrides, and its lines. */
interface Ruled {
  readonly date: string;
  readonly postings: readonly TemplatePosting[];
}

/** What the rule gives a period; none when it no longer has the period. */
function ruled(ledger: Hueke, { kind, record, period }: Rule, at: string): Ruled | undefined {
  if (kind === "installment") {
    const found = record.periods.find((x) => x.label === period || `n${String(x.n)}` === period);
    return found && { date: found.date ?? found.nominal, postings: found.postings };
  }
  const range = /^\d{4}(-\d{2})?/.exec(period)?.[0];
  if (range === undefined) return undefined;
  const found = periods(ledger, { cycle: record.id, at, range }).find((x) => x.label === period);
  if (!found) return undefined;
  const names = [found.label, `n${String(found.n)}`];
  const moved = record.cycle.overrides.filter(
    (o) => o.date !== undefined && names.includes(o.from),
  );
  const { n } = found;
  const change = record.changes?.find((c) => c.first <= n && (c.last === undefined || n <= c.last));
  return {
    date: moved.at(-1)?.date ?? found.nominal,
    postings: (change ?? record).postings,
  };
}

/** The transaction planned for the period `id` on `day`; none once the ledger has one for it. */
export const plannedPeriod = (ledger: Hueke, id: string, day: string): Transaction | undefined =>
  plannedTransactions(ledger, {
    at: day,
    range: `${day}..${day}`,
    schedules: [id.slice(0, id.indexOf("/"))],
  }).find((x) => x.transaction.id === id)?.transaction;

/** The declaration of a rule, as written. */
export const declarationOf = (
  ledger: Hueke,
  { kind, record }: Pick<Rule, "kind" | "record">,
): DeclarationData | undefined =>
  ledger.data
    .get(record.source)
    ?.items.find((x): x is DeclarationData => x.kind === kind && x.anchor?.name === record.id);

/** The value of a declaration's first property of that name. */
export const propertyOf = (d: DeclarationData, key: string): string | undefined =>
  d.lines.find((l): l is PropertyLine => l.kind === "property" && l.key === key)?.value.trim();

/** A line that leaves periods out, or says something else of them. */
type Exception = PropertyLine & { readonly key: "skip" | "override" };

export const isException = (l: ItemChild): l is Exception =>
  l.kind === "property" && (l.key === "skip" || l.key === "override");

/** An exception in its parts; a `skip` has only the periods. */
export function overrideOf(
  line: PropertyLine,
): readonly [selector: string, param: string, value: string] {
  const [selector = "", param = "", ...value] = line.value.trim().split(/\s+/);
  return [selector, param, line.key === "skip" ? "" : value.join(" ")];
}

/** The lines rewritten for another module, by that module: the same object every time. */
const linesIn = new WeakMap<PostingData, Map<string, PostingData>>();

/** A rule's line as the module at `to` writes it: the files it names are found from there. */
function lineIn(ledger: Hueke, line: PostingData, from: string, to: string): PostingData {
  const known = linesIn.get(line)?.get(to);
  if (known) return known;
  const moved = (note: Note): Note =>
    note.kind === "meta" && isFileKey(ledger, from, note.key)
      ? { ...note, value: movedDocument(from, to, note.value, () => true) }
      : note;
  const next: PostingData = {
    ...line,
    ...(line.trailer && { trailer: moved(line.trailer) }),
    lines: line.lines.map((l) => (l.kind === "note" ? { ...l, note: moved(l.note) } : l)),
  };
  // The line itself while nothing of it changes.
  if (JSON.stringify(next) === JSON.stringify(line)) return line;
  linesIn.set(line, (linesIn.get(line) ?? new Map<string, PostingData>()).set(to, next));
  return next;
}

/**
 * What the rule of a transaction says of its period, as written in the transaction's module, or in
 * `file` while nothing is written of it; undefined when it is no period of one.
 */
export function rulePeriod(ledger: Hueke, tx: Transaction, file?: string): RulePeriod | undefined {
  const rule = ruleOf(ledger, tx);
  if (!rule) return undefined;
  const declared = declarationOf(ledger, rule);
  const made = ruled(ledger, rule, tx.effective.localDate);
  if (!declared || !made) return undefined;
  const from = rule.record.source;
  const to = tx.origin ? tx.source : (file ?? from);
  const base = rule.kind === "schedule" ? rule.record.postings : [];
  const sameLine =
    (line: PostingData) =>
    (x: TemplatePosting): boolean =>
      x.span !== undefined && x.span.start === line.span?.start;
  // A line for interest or a fee is not in a period without one.
  const lines = declared.postings.flatMap((line): RuleLine[] => {
    const p = made.postings.find(sameLine(line));
    if (!p) return [];
    const usual = base.find(sameLine(line))?.amount ?? p.amount;
    const changed =
      line.amount !== undefined &&
      (usual.value !== p.amount.value || usual.commodity !== p.amount.commodity);
    const own = lineIn(ledger, line, from, to);
    if (!line.slot && !changed) return [{ line: own, amount: p.amount }];
    const value = p.amount.value.replace(".", ledger.settings.decimalMark);
    const amount = `${value.includes("/") ? `(${value})` : value} ${p.amount.commodity}`;
    return [{ line: { ...withoutSlot(own), amount }, amount: p.amount }];
  });
  return {
    rule,
    lines,
    record: {
      kind: "transaction",
      effective: made.date,
      anchor: { name: rule.record.id, period: rule.period },
      ...(declared.tail ?? { refs: [], tags: [] }),
      lines: [],
      postings: lines.map((x) => x.line),
    },
  };
}

/**
 * The transaction of a period Core posted, or of one only planned, as it would be written in full,
 * not marked.
 */
const writtenPeriod = (
  ledger: Hueke,
  tx: Transaction,
  file: string | undefined,
): TransactionData | undefined =>
  isPosted(tx) || (!tx.origin && tx.occurrence === "planned")
    ? rulePeriod(ledger, tx, file)?.record
    : undefined;

/** Whether a transaction is written with only what differs from its rule, and Core took the rest. */
const isPartial = (tx: Transaction): boolean =>
  tx.origin !== undefined && tx.postings.some((p) => !p.origin);

/**
 * What a transaction is written as; for a period Core posted, what it would be written as; and for
 * one that writes only what differs from its rule, the whole of it. `file` is the module a period
 * not written yet goes to.
 */
export function recordOf(
  ledger: Hueke,
  tx: Transaction,
  file?: string,
): TransactionData | undefined {
  const { origin } = tx;
  if (!origin) return writtenPeriod(ledger, tx, file);
  if (!isPartial(tx)) return origin;
  const rule = rulePeriod(ledger, tx)?.record;
  if (!rule) return origin;
  const description = origin.description ?? rule.description;
  const primaryTag = origin.primaryTag ?? rule.primaryTag;
  return {
    ...origin,
    ...(description !== undefined && { description }),
    refs: origin.refs.length > 0 ? origin.refs : rule.refs,
    ...(primaryTag && { primaryTag }),
    tags: origin.tags.length > 0 ? origin.tags : rule.tags,
    postings: rule.postings.map((l) => origin.postings.find((p) => p.account === l.account) ?? l),
  };
}

/** What is written, whatever the order of its fields and wherever it is. */
const saying = (x: unknown): string =>
  JSON.stringify(x, (key, value: unknown) =>
    key === "span"
      ? undefined
      : typeof value === "object" && value !== null && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
        : value,
  );

/** Whether two postings say the same; `15000 NTD` is `15,000 NTD`. */
function samePosting(ledger: Hueke, a: PostingData, b: PostingData): boolean {
  const amount = (p: PostingData): unknown => {
    if (p.amount === undefined) return undefined;
    const { number, commodity } = amountParts(p.amount, undefined);
    return readAmount(ledger, number, commodity) ?? p.amount;
  };
  if (saying(a) === saying(b)) return true;
  return saying({ ...a, amount: amount(a) }) === saying({ ...b, amount: amount(b) });
}

/**
 * What to write of a period for it to say `record`: only what differs from the rule while it is
 * not cleared; in full when it is, and when what differs would not read back as `record`, such as
 * with an account the rule has not.
 */
export function periodRecord(
  ledger: Hueke,
  { record: rule }: RulePeriod,
  record: TransactionData,
): TransactionData {
  const cleared = record.mark === "*" || record.postings.some((p) => p.cleared);
  if (cleared || saying(record.anchor) !== saying(rule.anchor)) return record;
  const once = (lines: readonly PostingData[], account: string): boolean =>
    lines.filter((p) => p.account === account).length === 1;
  const ruled = rule.postings;
  if (
    record.postings.length !== ruled.length ||
    !ruled.every((l) => once(ruled, l.account) && once(record.postings, l.account))
  )
    return record;
  // What the rule says and the record does not cannot be left out: Core would take the rule's.
  if (
    (record.description === undefined && rule.description !== undefined) ||
    (record.refs.length === 0 && rule.refs.length > 0) ||
    (record.primaryTag === undefined && rule.primaryTag !== undefined) ||
    (record.tags.length === 0 && rule.tags.length > 0)
  )
    return record;
  const postings = record.postings.filter((p) => {
    const line = ruled.find((l) => l.account === p.account);
    return !line || !samePosting(ledger, p, line);
  });
  // Two lines that say everything by themselves are read as the whole.
  if (
    postings.length === ruled.length ||
    (postings.length > 1 &&
      (postings.some((p) => p.amount === undefined) || balances(ledger, postings)))
  )
    return record;
  const { description, primaryTag, ...rest } = record;
  return {
    ...rest,
    ...(description !== undefined && description !== rule.description && { description }),
    refs: saying(record.refs) === saying(rule.refs) ? [] : record.refs,
    ...(primaryTag && saying(primaryTag) !== saying(rule.primaryTag) && { primaryTag }),
    tags: saying(record.tags) === saying(rule.tags) ? [] : record.tags,
    postings,
  };
}

function balances(ledger: Hueke, postings: readonly PostingData[]): boolean {
  const state = balanceOf(ledger, postings);
  return state?.problem === undefined && state?.left === undefined;
}

function add(ledger: Hueke, source: string, transaction: TransactionData): TextPatch[] {
  return [addTransaction(ledger, { source, transaction })];
}

function period(ledger: Hueke, tx: Transaction, file: string): TransactionData {
  const written = recordOf(ledger, tx, file);
  if (!written) throw new Error(`${tx.id} is no longer a period of its rule`);
  return written;
}

/** A period's record in full with some of its postings cleared; its lines are in their order. */
const withCleared = (
  record: TransactionData,
  tx: Transaction,
  postings: readonly Posting[],
): TransactionData => {
  const at = new Set(postings.map((p) => tx.postings.indexOf(p)));
  return {
    ...record,
    postings: record.postings.map((p, i) => (at.has(i) ? { ...p, cleared: true } : p)),
  };
};

/**
 * The patches that mark a transaction, or one posting of it, cleared or not. A period Core posted
 * is written to the module `file`; one that writes only what differs from its rule is written in
 * full in its place.
 */
export function markPatches(
  ledger: Hueke,
  file: string,
  tx: Transaction,
  posting: Posting | undefined,
  status: Status,
): TextPatch[] {
  const posted = isPosted(tx);
  if (!posted && !(isPartial(tx) && status === "cleared")) {
    // Postings taken from the rule have no mark of their own: all go with their transaction.
    const id = posting && !isPartial(tx) ? posting.id : tx.id;
    return markStatus(ledger, { ids: [id], status });
  }
  if (status === "none") return [];
  const record = period(ledger, tx, file);
  const transaction: TransactionData =
    posting === undefined ? { ...record, mark: "*" } : withCleared(record, tx, [posting]);
  return posted
    ? add(ledger, file, transaction)
    : [replaceTransaction(ledger, { id: tx.id, transaction })];
}

/**
 * The patches that mark several postings cleared at once. Periods Core posted are written to the
 * module `file`, each once however many of its postings are marked.
 */
export function clearPatches(
  ledger: Hueke,
  file: string,
  rows: readonly { readonly transaction: Transaction; readonly posting: Posting }[],
): TextPatch[] {
  const ids: string[] = [];
  const ruled = new Map<Transaction, Posting[]>();
  for (const { transaction: tx, posting } of rows)
    if (isPosted(tx) || isPartial(tx)) ruled.set(tx, [...(ruled.get(tx) ?? []), posting]);
    else ids.push(posting.id);
  const posted: TransactionData[] = [];
  const patches = ids.length === 0 ? [] : markStatus(ledger, { ids, status: "cleared" });
  for (const [tx, postings] of ruled) {
    const transaction = withCleared(period(ledger, tx, file), tx, postings);
    if (isPosted(tx)) posted.push(transaction);
    else patches.push(replaceTransaction(ledger, { id: tx.id, transaction }));
  }
  if (posted.length > 0) patches.push(addRecords(ledger, { source: file, records: posted }));
  return patches;
}

/** The patches that make a transaction occurred, planned or cancelled. */
export function occurrencePatches(
  ledger: Hueke,
  file: string,
  tx: Transaction,
  occurrence: Occurrence,
): TextPatch[] {
  if (!isPosted(tx)) return setOccurrence(ledger, { id: tx.id, occurrence });
  if (occurrence === "occurred") return [];
  return add(ledger, file, {
    ...period(ledger, tx, file),
    mark: occurrence === "planned" ? "!" : "#",
  });
}

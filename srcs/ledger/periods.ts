// The periods of schedules and installment plans (hueke docs/core/schedules.md): what the rule says
// of one, and those Core posts by itself, of which nothing is written. Draws nothing.

import {
  periods,
  type Amount,
  type DeclarationData,
  type Hueke,
  type Installment,
  type ItemChild,
  type PostingData,
  type PropertyLine,
  type Schedule,
  type TemplatePosting,
  type Transaction,
  type TransactionData,
} from "@hueke/hueke";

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

/** What the rule of a transaction says of its period; undefined when it is no period of one. */
export function rulePeriod(ledger: Hueke, tx: Transaction): RulePeriod | undefined {
  const rule = ruleOf(ledger, tx);
  if (!rule) return undefined;
  const declared = declarationOf(ledger, rule);
  const made = ruled(ledger, rule, tx.effective.localDate);
  if (!declared || !made) return undefined;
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
    if (!line.slot && !changed) return [{ line, amount: p.amount }];
    const value = p.amount.value.replace(".", ledger.settings.decimalMark);
    const amount = `${value.includes("/") ? `(${value})` : value} ${p.amount.commodity}`;
    return [{ line: { ...withoutSlot(line), amount }, amount: p.amount }];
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

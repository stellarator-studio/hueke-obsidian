// A schedule or an installment plan as its form holds it, and what is written for it (hueke
// docs/core/ledger.md, "Writing records"). A change is from one period on, unless the rule is
// changed as it was from the start: another day or step begins a segment, another rate or fee is
// an override from that period on, and other amounts of a schedule end it and begin another, since
// a schedule has one template. What is written of a period keeps naming that period. Draws nothing.

import {
  addRecords,
  periods,
  replaceRule,
  replaceTransaction,
  serialize,
  type Cycle,
  type DeclarationData,
  type Hueke,
  type ItemChild,
  type Period,
  type PostingData,
  type PropertyLine,
  type Schedule,
  type TextPatch,
  type TransactionData,
} from "@hueke/hueke";
import { shiftMonth } from "./calendar";
import { amountParts } from "./input";
import { findRule, planPeriods, type AnyRule } from "./period-list";
import { declarationOf, isException, overrideOf, propertyOf } from "./periods";
import { fileEdits, ledgerWith } from "./write";
import { editedNames, noWords, wordsOf, type Words } from "./record-words";

type Unit = Cycle["segments"][number]["every"]["unit"];
type SlotName = NonNullable<PostingData["slot"]>["name"];

export interface AmountText {
  number: string;
  commodity: string;
}

/** A line of the template: an account with an amount, a slot of a plan, or neither. */
export interface TemplateLine extends AmountText {
  account: string;
  readonly slot?: SlotName;
  readonly origin?: PostingData;
}

export interface RuleDraft {
  readonly kind: AnyRule["kind"];
  /** The number of the period it changes from; none when it changes from the start, or is new. */
  readonly since?: number;
  /** Its anchor is `words.anchor`. */
  words: Words;
  description: string;
  automatic: boolean;
  /** The day of the first period it is about, and the step from there. */
  from: string;
  n: string;
  unit: Unit;
  end: "none" | "until" | "count";
  until: string;
  count: string;
  /** The anchor of the card a plan follows, in place of a cycle of its own. */
  follows: string;
  principal: AmountText;
  method: "zero-rate" | "amortized";
  /** As written: `6%`. */
  rate: string;
  fee: AmountText;
  absorb: "last" | "first";
  lines: TemplateLine[];
  /** The `skip` and `override` lines. */
  exceptions: PropertyLine[];
}

const NO_AMOUNT: AmountText = { number: "", commodity: "" };

const property = (key: string, value: string): PropertyLine => ({ kind: "property", key, value });

/** The form of a new schedule or plan, whose first period is on `from`. */
export function newRule(kind: RuleDraft["kind"], from: string, commodity: string): RuleDraft {
  const line = (slot?: SlotName): TemplateLine => ({
    account: "",
    number: "",
    commodity,
    ...(slot && { slot }),
  });
  return {
    kind,
    words: noWords(),
    description: "",
    automatic: true,
    from,
    n: "1",
    unit: "month",
    end: kind === "installment" ? "count" : "none",
    until: "",
    count: "",
    follows: "",
    principal: { number: "", commodity },
    method: "zero-rate",
    rate: "",
    fee: { number: "", commodity },
    absorb: "last",
    lines:
      kind === "schedule"
        ? [line(), line()]
        : [line("amount"), line("interest"), line("fee"), line()],
    exceptions: [],
  };
}

/** The periods of a rule by number: a plan's all; a schedule's for five years after `at`. */
export function rulePeriods(ledger: Hueke, { record }: AnyRule, at: string): readonly Period[] {
  if ("periods" in record) return planPeriods(ledger, record, at);
  const first = record.cycle.segments[0]?.from ?? at;
  const start = first > at ? first : at;
  const range = `${first.slice(0, 7)}..${shiftMonth(start.slice(0, 7), 60)}`;
  return periods(ledger, { cycle: record.id, at, range });
}

/** The periods a change can start from: those after `at`, unless nothing is before them. */
export function changeable(ledger: Hueke, rule: AnyRule, at: string): readonly Period[] {
  return rulePeriods(ledger, rule, at).filter((p) => p.nominal > at && p.n > 1);
}

/** The number of the period a selector's end names. */
function numberOf(all: readonly Period[], name: string): number | undefined {
  return all.find((p) => p.label === name || `n${String(p.n)}` === name || `${name}/1` === p.label)
    ?.n;
}

/** The numbers of the first and last period a selector names; without an end, `2027-01..`, infinity. */
function ends(all: readonly Period[], selector: string): readonly [number, number] | undefined {
  const [a = "", b = a] = selector.split("..");
  const [first, last] = [numberOf(all, a), b === "" ? Infinity : numberOf(all, b)];
  return first === undefined || last === undefined ? undefined : [first, last];
}

/** A selector of periods: by label on a schedule, by number on a plan, as each is told apart. */
function selectorOf(rule: AnyRule, all: readonly Period[], first: number, last: number): string {
  const name = (n: number): string =>
    rule.kind === "installment"
      ? `n${String(n)}`
      : (all.find((p) => p.n === n)?.label ?? `n${String(n)}`);
  if (first === last) return name(first);
  return `${name(first)}..${last === Infinity ? "" : name(last)}`;
}

/** The numbers of the periods that exceptions leave out or give another day. */
export function excepted(
  all: readonly Period[],
  exceptions: readonly PropertyLine[],
): ReadonlySet<number> {
  return new Set(
    exceptions.flatMap((line) => {
      const [selector, param] = overrideOf(line);
      const range = line.key === "skip" || param === "date" ? ends(all, selector) : undefined;
      return range ? all.filter((p) => p.n >= range[0] && p.n <= range[1]).map((p) => p.n) : [];
    }),
  );
}

const withSelector = (line: PropertyLine, selector: string): PropertyLine => {
  const [, param, value] = overrideOf(line);
  return { ...line, value: [selector, param, value].filter((x) => x !== "").join(" ") };
};

/**
 * What a plan sets for a period: by the last line for several periods it is among, else by its
 * property. One for that period alone is an exception, which a change leaves.
 */
function setFor(
  declared: DeclarationData,
  all: readonly Period[],
  param: "rate" | "fee",
  n: number | undefined,
): string {
  const lines = n === undefined ? [] : declared.lines.filter(isException);
  const found = lines.filter((l) => coversFrom(all, l, param, n ?? 0)).at(-1);
  return found ? overrideOf(found)[2] : (propertyOf(declared, param) ?? "");
}

function coversFrom(all: readonly Period[], line: PropertyLine, param: string, n: number): boolean {
  const [selector, name] = overrideOf(line);
  const range = line.key === "override" && name === param ? ends(all, selector) : undefined;
  return range !== undefined && range[0] < range[1] && range[0] <= n && n <= range[1];
}

/** The periods a line gives a schedule's template other amounts in, by their first and last. */
const amountRange = (
  all: readonly Period[],
  line: PropertyLine,
): readonly [number, number] | undefined => {
  const [selector, param] = overrideOf(line);
  return line.key === "override" && param === "posting" ? ends(all, selector) : undefined;
};

/** The amount of a template line in period `n`, as written; `n` is undefined at the start. */
function amountFrom(
  declared: DeclarationData,
  all: readonly Period[],
  { account, amount }: PostingData,
  n: number | undefined,
): string | undefined {
  if (n === undefined) return amount;
  const lines = declared.lines.filter(isException).filter((l) => {
    const range = amountRange(all, l);
    return range !== undefined && range[0] <= n && n <= range[1];
  });
  const values = lines.map((l) => overrideOf(l)[2].split(" "));
  return (
    values
      .filter(([on]) => on === account)
      .at(-1)
      ?.slice(1)
      .join(" ") ?? amount
  );
}

/** What a rule says, for its form to change from the period numbered `since`, or from the start. */
export function ruleDraft(
  ledger: Hueke,
  rule: AnyRule,
  at: string,
  since?: number,
): RuleDraft | undefined {
  const declared = declarationOf(ledger, rule);
  if (!declared) return undefined;
  const { record } = rule;
  const all = rulePeriods(ledger, rule, at);
  const cycle = record.cycle;
  const start = since === undefined ? undefined : all.find((p) => p.n === since);
  const segment =
    (start && cycle?.segments.filter((s) => s.from <= start.nominal).at(-1)) ?? cycle?.segments[0];
  const amount = (text: string | undefined): AmountText =>
    text === undefined || text === ""
      ? { ...NO_AMOUNT, commodity: "principal" in record ? record.principal.commodity : "" }
      : amountParts(text, "principal" in record ? record.principal.commodity : undefined);
  const { tail } = declared;
  const until = propertyOf(declared, "until") ?? "";
  const count = propertyOf(declared, "count") ?? "";
  return {
    kind: rule.kind,
    ...(start && { since: start.n }),
    words: wordsOf({ ...(tail ?? { refs: [], tags: [] }), anchor: { name: record.id } }),
    description: tail?.description ?? "",
    automatic: record.automatic,
    from: start?.nominal ?? segment?.from ?? "",
    n: segment ? String(segment.every.n) : "1",
    unit: segment?.every.unit ?? "month",
    end: count !== "" ? "count" : until !== "" ? "until" : "none",
    until,
    count,
    follows: propertyOf(declared, "follows") ?? "",
    principal: amount(propertyOf(declared, "principal")),
    method: propertyOf(declared, "method") === "amortized" ? "amortized" : "zero-rate",
    rate: setFor(declared, all, "rate", start?.n),
    fee: amount(setFor(declared, all, "fee", start?.n)),
    absorb: propertyOf(declared, "absorb") === "first" ? "first" : "last",
    lines: declared.postings.map((p, i) => ({
      account: p.account,
      ...amountParts(
        amountFrom(declared, all, p, start?.n),
        "postings" in record ? record.postings[i]?.amount.commodity : undefined,
      ),
      ...(p.slot && { slot: p.slot.name }),
      origin: p,
    })),
    exceptions: declared.lines.filter(isException),
  };
}

const amountOf = ({ number, commodity }: AmountText): string =>
  number.trim() === "" ? "" : `${number.trim()} ${commodity.trim()}`.trim();

/** `6` is taken as `6%`. */
const rateOf = (text: string): string => {
  const rate = text.trim();
  return rate === "" || rate.endsWith("%") ? rate : `${rate}%`;
};

const everyOf = (d: RuleDraft): string => `${d.n.trim()} ${d.unit}`;

function header(
  d: RuleDraft,
  origin: DeclarationData | undefined,
  lost: string,
): Pick<DeclarationData, "anchor" | "mark" | "tail"> {
  const { anchor, ...names } = editedNames(
    d.words,
    origin && {
      ...(origin.tail ?? { refs: [], tags: [] }),
      ...(origin.anchor && { anchor: origin.anchor }),
    },
    lost,
  );
  const description = d.description.trim();
  return {
    ...(anchor && { anchor }),
    ...(!d.automatic && { mark: "!" as const }),
    tail: { ...names, ...(description !== "" && { description }) },
  };
}

/** The template as the form holds it. A plan's lines without an account are of figures it has not. */
function template(d: RuleDraft, noAccount: string): PostingData[] {
  return d.lines.flatMap((l): PostingData[] => {
    const amount = amountOf(l);
    const account = l.account.trim();
    if (account === "") {
      if (amount === "" && (d.kind === "schedule" || !needs(d, l.slot))) return [];
      throw new Error(noAccount);
    }
    if (!l.origin && l.slot && !needs(d, l.slot)) return [];
    const from: PostingData = l.origin ?? {
      cleared: false,
      account,
      refs: [],
      tags: [],
      lines: [],
    };
    const rest: { -readonly [K in keyof PostingData]: PostingData[K] } = { ...from };
    delete rest.amount;
    return [
      {
        ...rest,
        account,
        ...(l.slot ? !from.slot && { slot: { name: l.slot, negated: false } } : {}),
        ...(amount !== "" && { amount }),
      },
    ];
  });
}

/** Whether a plan has something for a line: interest with a rate, a fee with one. */
export const needs = (d: RuleDraft, slot: SlotName | undefined): boolean =>
  slot === "interest" ? d.method === "amortized" : slot === "fee" ? amountOf(d.fee) !== "" : true;

/** Whether a line says how interest is worked out, or what it is in some periods. */
const isOfInterest = (l: ItemChild): boolean =>
  l.kind === "property" &&
  (l.key === "periodic-rate" ||
    (l.key === "override" && ["rate", "interest"].includes(overrideOf(l)[1])));

/** The lines with the first of `key` given another value, or one more, or none of it. */
function withProperty(
  lines: readonly ItemChild[],
  key: string,
  value: string,
): readonly ItemChild[] {
  const at = lines.findIndex((l) => l.kind === "property" && l.key === key);
  if (value === "") return lines.filter((_, i) => i !== at);
  const now = lines[at];
  if (now?.kind !== "property") return [...lines, property(key, value)];
  return lines.map((l, i) => (i === at ? { ...now, value } : l));
}

/** The lines of a rule written for the first time, or from the start again. */
function properties(d: RuleDraft): readonly ItemChild[] {
  const own =
    d.follows === ""
      ? [property("from", d.from.trim()), property("every", everyOf(d))]
      : [property("follows", d.follows)];
  const given = (key: string, value: string): PropertyLine[] =>
    value === "" ? [] : [property(key, value)];
  if (d.kind === "schedule")
    return [
      ...own,
      ...(d.end === "count" ? given("count", d.count.trim()) : []),
      ...(d.end === "until" ? given("until", d.until.trim()) : []),
      ...d.exceptions,
    ];
  return [
    property("principal", amountOf(d.principal)),
    property("count", d.count.trim()),
    property("method", d.method),
    ...(d.method === "amortized" ? given("rate", rateOf(d.rate)) : []),
    ...(d.absorb === "first" ? [property("absorb", "first")] : []),
    ...given("fee", amountOf(d.fee)),
    ...own,
    ...d.exceptions,
  ];
}

/** What a form says in words when what it holds is no rule. */
interface RuleWords {
  readonly unreadable: string;
  readonly noAccount: string;
}

/** The patches of a form, and the text they write. */
export interface RuleEdit {
  readonly patches: readonly TextPatch[];
  readonly text: string;
}

/** What is written for a new schedule or plan. */
export function addedRule(ledger: Hueke, d: RuleDraft, words: RuleWords): RuleEdit {
  const declaration: DeclarationData = {
    kind: d.kind,
    args: [],
    ...header(d, undefined, words.unreadable),
    lines: properties(d),
    postings: template(d, words.noAccount),
  };
  return {
    patches: [addRecords(ledger, { source: ledger.root, records: [declaration] })],
    text: serialize(ledger, declaration),
  };
}

/**
 * The first periods a new rule would have, by its days alone: whatever else its form holds, or not
 * yet, does not matter. None while its days, or a plan's count, cannot be read.
 */
export function periodsOfNew(
  ledger: Hueke,
  d: RuleDraft,
  at: string,
  count: number,
): readonly Period[] {
  const name = nextAnchor(ledger, "new-rule");
  const commodity = "X";
  const lines = newRule(d.kind, d.from, commodity).lines.map((l, i) => ({
    ...l,
    account: `A:${String(i)}`,
    number: d.kind === "schedule" && i === 0 ? "1" : "",
  }));
  const stub: RuleDraft = {
    ...d,
    words: { ...noWords(), anchor: name },
    description: "",
    principal: { number: "1", commodity },
    method: "zero-rate",
    fee: { number: "", commodity },
    lines,
    exceptions: [],
  };
  try {
    const { patches } = addedRule(ledger, stub, { unreadable: "", noAccount: "" });
    const trial = ledgerWith(ledger, fileEdits(ledger, patches));
    const rule = findRule(trial, name);
    return rule ? rulePeriods(trial, rule, at).slice(0, count) : [];
  } catch {
    return [];
  }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const stepChanged = (d: RuleDraft, was: RuleDraft): boolean =>
  d.from.trim() !== was.from || everyOf(d) !== everyOf(was);

const templateChanged = (d: RuleDraft, was: RuleDraft): boolean =>
  !same(
    d.lines.map((l) => [l.account.trim(), amountOf(l)]),
    was.lines.map((l) => [l.account, amountOf(l)]),
  );

/**
 * The lines with the amounts set for some periods on the accounts the form now has: on the new one
 * where a template line changed its account, and left out where the line is gone.
 */
function onAccounts<T extends ItemChild>(
  lines: readonly T[],
  origin: DeclarationData,
  d: RuleDraft,
): T[] {
  const now = new Map(
    origin.postings.map((p) => [p.account, d.lines.find((l) => l.origin === p)?.account.trim()]),
  );
  return lines.flatMap((l) => {
    if (!isException(l) || l.key !== "override") return [l];
    const [selector, param, value] = overrideOf(l);
    const [account = "", ...amount] = value.split(" ");
    if (param !== "posting" || !now.has(account)) return [l];
    const to = now.get(account);
    if (to === account) return [l];
    return to ? [{ ...l, value: [selector, param, to, ...amount].join(" ") }] : [];
  });
}

/** Whether the change ends the schedule and begins another. */
export const splits = (d: RuleDraft, was: RuleDraft): boolean =>
  d.kind === "schedule" && d.since !== undefined && templateChanged(d, was);

/** What is written for a rule changed from `was`, the form as it was filled. */
export function changedRule(
  ledger: Hueke,
  id: string,
  was: RuleDraft,
  d: RuleDraft,
  at: string,
  words: RuleWords,
): RuleEdit | undefined {
  const rule = findRule(ledger, id);
  const origin = rule && declarationOf(ledger, rule);
  if (!rule || !origin) return undefined;
  const all = rulePeriods(ledger, rule, at);
  const kept = new Set<ItemChild>(d.exceptions);
  let lines: readonly ItemChild[] = [
    ...origin.lines.filter((l) => !isException(l) || kept.has(l)),
    ...d.exceptions.filter((l) => !origin.lines.includes(l)),
  ];
  const head = header(d, origin, words.unreadable);
  const next = d.since === undefined ? undefined : all.find((p) => p.n === d.since);
  if (next && rule.kind === "schedule" && splits(d, was))
    return split(ledger, rule.record, origin, { d, was, lines, head, all, next }, words);

  if (rule.kind === "schedule" || d.since === undefined) {
    if (d.end !== was.end || d.until.trim() !== was.until || d.count.trim() !== was.count) {
      lines = withProperty(lines, "until", d.end === "until" ? d.until.trim() : "");
      lines = withProperty(lines, "count", d.end === "count" ? d.count.trim() : "");
    }
  }
  const moved = d.follows === "" && stepChanged(d, was);
  if (moved) {
    lines = next ? segmentFrom(lines, next, d) : restarted(lines, d);
    // Told by what does not change with the first day: a schedule's label, a plan's number.
    if (!next)
      lines = lines.map((l) => {
        const range = isException(l) ? ends(all, overrideOf(l)[0]) : undefined;
        return range && isException(l) ? withSelector(l, selectorOf(rule, all, ...range)) : l;
      });
  }
  if (rule.kind === "installment") {
    const last = all.at(-1)?.n ?? 0;
    const set = (param: "rate" | "fee", value: string, before: string): void => {
      if (value === before) return;
      lines = next
        ? overriddenFrom(rule, all, lines, param, value, next.n, last)
        : withProperty(lines, param, value);
    };
    if (!next) {
      if (amountOf(d.principal) !== amountOf(was.principal))
        lines = withProperty(lines, "principal", amountOf(d.principal));
      if (d.method !== was.method) {
        lines = withProperty(lines, "method", d.method);
        if (d.method === "zero-rate") lines = lines.filter((l) => !isOfInterest(l));
      }
      if (d.absorb !== was.absorb) lines = withProperty(lines, "absorb", d.absorb);
      if (d.follows !== was.follows && d.follows !== "")
        lines = withProperty(lines, "follows", d.follows);
    }
    set("rate", d.method === "amortized" ? rateOf(d.rate) : "", was.rate);
    set("fee", amountOf(d.fee), amountOf(was.fee));
  }
  const declaration: DeclarationData = {
    ...withoutHead(origin),
    ...head,
    lines: onAccounts(lines, origin, d),
    postings: templateChanged(d, was) ? template(d, words.noAccount) : origin.postings,
  };
  const renumbered = moved && !next ? written(ledger, id) : [];
  return {
    patches: [
      replaceRule(ledger, { id, declaration }),
      // Core writes each with the name of its period that stays.
      ...renumbered.flatMap((x) => {
        const n = numberOf(all, x.period);
        const period = n === undefined ? undefined : selectorOf(rule, all, n, n);
        return period === undefined || period === x.period
          ? []
          : [replaceTransaction(ledger, { id: x.id, transaction: x.origin })];
      }),
    ],
    text: serialize(ledger, declaration),
  };
}

/** A declaration without what its header says, for another in its place. */
const withoutHead = (d: DeclarationData): Pick<DeclarationData, "kind" | "args" | "trailer"> => ({
  kind: d.kind,
  args: d.args,
  ...(d.trailer && { trailer: d.trailer }),
});

/** The transactions written for periods of a rule. */
function written(
  ledger: Hueke,
  id: string,
): { readonly id: string; readonly period: string; readonly origin: TransactionData }[] {
  return ledger.transactions.flatMap((t) => {
    const { origin } = t;
    const period = origin?.anchor?.name === id ? origin.anchor.period : undefined;
    return origin && period !== undefined && ledger.modules.includes(t.source)
      ? [{ id: t.id, period, origin }]
      : [];
  });
}

const commodityOf = ({ record }: AnyRule): string =>
  "principal" in record ? record.principal.commodity : "";

/** The first segment with another day or step. */
function restarted(lines: readonly ItemChild[], d: RuleDraft): readonly ItemChild[] {
  // The first by its day, which need not be written first.
  const froms = lines.flatMap((l, i) =>
    l.kind === "property" && l.key === "from" ? [{ i, value: l.value.trim() }] : [],
  );
  const [first] = froms.sort((a, b) => (a.value < b.value ? -1 : 1));
  if (!first) return [...lines, property("from", d.from.trim()), property("every", everyOf(d))];
  return withStep(lines, first.i, d);
}

/** The `from` at `at` and the `every` after it with the form's. */
function withStep(lines: readonly ItemChild[], at: number, d: RuleDraft): readonly ItemChild[] {
  const step = lines.findIndex((l, i) => i > at && l.kind === "property" && l.key === "every");
  return lines.map((l, i) =>
    l.kind !== "property"
      ? l
      : i === at
        ? { ...l, value: d.from.trim() }
        : i === step
          ? { ...l, value: everyOf(d) }
          : l,
  );
}

/** A segment from the period on; one that starts with it is changed instead. */
function segmentFrom(
  lines: readonly ItemChild[],
  next: Period,
  d: RuleDraft,
): readonly ItemChild[] {
  const at = lines.findIndex(
    (l) => l.kind === "property" && l.key === "from" && l.value.trim() === next.nominal,
  );
  if (at >= 0) return withStep(lines, at, d);
  return [...lines, property("from", d.from.trim()), property("every", everyOf(d))];
}

/**
 * The lines with `param` set from period `n` on: the line for several periods that covers it is
 * cut there, and the new one goes on to its end; without one, it goes before the others, which are
 * for some later periods or one alone, and stay as they are.
 */
function overriddenFrom(
  rule: AnyRule,
  all: readonly Period[],
  lines: readonly ItemChild[],
  param: string,
  value: string,
  n: number,
  last: number,
): readonly ItemChild[] {
  const given = value !== "" ? value : param === "rate" ? "0%" : `0 ${commodityOf(rule)}`;
  const line = (from: number, to: number, v: string): PropertyLine =>
    property("override", `${selectorOf(rule, all, from, to)} ${param} ${v}`);
  const at = lines.reduce(
    (found, l, i) => (isException(l) && coversFrom(all, l, param, n) ? i : found),
    -1,
  );
  const now = lines[at];
  if (now && isException(now)) {
    const [selector, , before] = overrideOf(now);
    const [first, end] = ends(all, selector) ?? [n, last];
    return [
      ...lines.slice(0, at),
      ...(first < n ? [{ ...now, value: line(first, n - 1, before).value }] : []),
      first < n ? line(n, end, given) : { ...now, value: line(n, end, given).value },
      ...lines.slice(at + 1),
    ];
  }
  const before = lines.findIndex((l) => isException(l) && l.key === "override");
  const place = before < 0 ? lines.length : before;
  return [...lines.slice(0, place), line(n, last, given), ...lines.slice(place)];
}

/** An anchor for the schedule that goes on from another: `rent-2`, `rent-3`. */
export function nextAnchor(ledger: Hueke, id: string): string {
  const base = id.replace(/-\d+$/, "");
  const taken = new Set([
    ...ledger.schedules.map((x) => x.id),
    ...ledger.installments.map((x) => x.id),
    ...ledger.transactions.map((x) => x.id),
    ...ledger.accounts.flatMap((x) => (x.anchor === undefined ? [] : [x.anchor])),
  ]);
  let k = base === id ? 2 : Number(id.slice(base.length + 1)) + 1;
  while (taken.has(`${base}-${String(k)}`)) k++;
  return `${base}-${String(k)}`;
}

interface Split {
  readonly d: RuleDraft;
  readonly was: RuleDraft;
  readonly lines: readonly ItemChild[];
  readonly head: Pick<DeclarationData, "anchor" | "mark" | "tail">;
  readonly all: readonly Period[];
  readonly next: Period;
}

/**
 * The schedule ended with the period before `next`, and another from there with the new template.
 * Its exceptions, and the transactions already written, from there on go with it, each still for
 * the same period: the label of a period does not change with the schedule it is of.
 */
function split(
  ledger: Hueke,
  record: Schedule,
  origin: DeclarationData,
  { d, was, lines, head, all, next }: Split,
  words: RuleWords,
): RuleEdit {
  const rule: AnyRule = { kind: "schedule", record };
  const { id } = record;
  const before = all.find((p) => p.n === next.n - 1);
  if (!before) throw new Error(words.unreadable);
  /** An exception's part among the periods from `a` to `b`. */
  const part = (l: PropertyLine, a: number, b: number): PropertyLine[] => {
    const range = ends(all, overrideOf(l)[0]);
    if (!range) return a === 1 ? [l] : [];
    const [first, end] = [Math.max(range[0], a), Math.min(range[1], b)];
    return first > end ? [] : [withSelector(l, selectorOf(rule, all, first, end))];
  };
  const isSegment = (l: ItemChild): boolean =>
    l.kind === "property" && (l.key === "from" || l.key === "every");
  // Those from `next` on are no part of what ends before it.
  let past = false;
  const old = lines.flatMap((l): ItemChild[] => {
    if (isException(l)) return part(l, 1, before.n);
    if (l.kind === "note") return [l];
    if (l.key === "from") past = l.value.trim() >= next.nominal;
    if (isSegment(l)) return past ? [] : [l];
    return l.key === "until" || l.key === "count" ? [] : [l];
  });
  const count = d.end === "count" ? String(Number(d.count) - before.n) : "";
  const later = record.cycle.segments.filter((s) => s.from > next.nominal);
  const name = nextAnchor(ledger, id);
  const ended: DeclarationData = {
    ...origin,
    lines: [...old, property("until", before.nominal)],
  };
  const begun: DeclarationData = {
    kind: "schedule",
    args: [],
    ...head,
    anchor: { name },
    lines: [
      property("from", d.from.trim()),
      property("every", everyOf(d)),
      ...(stepChanged(d, was) ? [] : resumed(record.cycle, all, next)),
      ...later.flatMap((s) => [
        property("from", s.from),
        property("every", `${String(s.every.n)} ${s.every.unit}`),
      ]),
      ...(d.end === "until" ? [property("until", d.until.trim())] : []),
      ...(count === "" ? [] : [property("count", count)]),
      // The new template already has the amounts set for periods that began before it.
      ...onAccounts(lines.filter(isException), origin, d)
        .filter((l) => (amountRange(all, l)?.[0] ?? Infinity) > next.n)
        .flatMap((l) => part(l, next.n, Infinity)),
      ...lines.filter((l) => l.kind === "note" && l.note.kind === "meta"),
    ],
    // Comments stay with what ends: the last ones may be about the record after it.
    postings: template(d, words.noAccount).map((p) => ({
      ...p,
      lines: p.lines.filter((l) => l.kind !== "note" || l.note.kind !== "comment"),
    })),
  };
  // Core writes a period's name by the schedule it is of, which the ledger has not yet.
  const after = {
    root: ledger.root,
    modules: ledger.modules,
    data: ledger.data,
    settings: ledger.settings,
    commodities: ledger.commodities,
    accounts: ledger.accounts,
    installments: ledger.installments,
    transactions: ledger.transactions,
    schedules: [...ledger.schedules, { ...record, id: name }],
  };
  const moved = written(ledger, id).flatMap((x) => {
    const n = numberOf(all, x.period);
    if (n === undefined || n < next.n) return [];
    const period = selectorOf(rule, all, n, n);
    const transaction = { ...x.origin, anchor: { name, period } };
    return [replaceTransaction(after, { id: x.id, transaction })];
  });
  return {
    patches: [
      replaceRule(ledger, { id, declaration: ended }),
      addRecords(ledger, { source: ledger.root, records: [begun] }),
      ...moved,
    ],
    text: [serialize(ledger, ended), serialize(ledger, begun)].join("\n"),
  };
}

/**
 * A schedule on the 31st that goes on from the 28th of February is on the 31st again after it: the
 * segment that says so, or none where the day is the segment's own.
 */
function resumed(cycle: Cycle, all: readonly Period[], next: Period): PropertyLine[] {
  const segment = cycle.segments.filter((s) => s.from <= next.nominal).at(-1);
  const day = segment?.from.slice(8) ?? "";
  if (!segment || !["month", "quarter", "year"].includes(segment.every.unit)) return [];
  if (next.nominal.slice(8) >= day) return [];
  const later = cycle.segments.find((s) => s.from > next.nominal)?.from;
  const again = all.find((p) => p.n > next.n && p.nominal.slice(8) === day);
  if (!again || (later !== undefined && again.nominal >= later)) return [];
  const { n, unit } = segment.every;
  return [property("from", again.nominal), property("every", `${String(n)} ${unit}`)];
}

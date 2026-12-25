// What a schedule or an installment plan says, in words: how it repeats, from when until when, what
// each period comes to, how a plan's interest is worked out, and the periods it skips or changes.

import type { Cycle, CycleSegment, PostingData, PropertyLine } from "@hueke/hueke";
import { t } from "../../i18n";
import { weekdayOf } from "../../ledger/calendar";
import { amountParts, readAmount } from "../../ledger/input";
import { shownAccount } from "../../ledger/navigation";
import type { AnyRule } from "../../ledger/period-list";
import { declarationOf, isException, overrideOf, propertyOf } from "../../ledger/periods";
import { placeOf } from "../../ledger/place";
import { billingAccounts } from "../../ledger/statements";
import { accountMarker } from "../../ledger/tree";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { accountLink } from "../host";
import { amountText, factList } from "./controls";
import type { PageContext } from "./context";
import { tagChips, entityTexts, primaryChip, sourceLink } from "./read-form";
import { ownTags } from "../../ledger/tags";

/** How a cycle repeats from one of its starts: `Every month on day 5`. */
function stepText({ from, every }: CycleSegment): string {
  const [, month = 1, day = 1] = from.split("-").map(Number);
  const n = every.unit === "quarter" ? every.n * 3 : every.n;
  const count = String(n);
  // Core keeps to the end of a month without that day.
  const on = t(day > 28 ? "step.dayOrLast" : "step.day", { day: String(day) });
  switch (every.unit) {
    case "day":
      return n === 1 ? t("step.daily") : t("step.days", { n: count });
    case "week": {
      const weekday = t(`weekday.${weekdayOf(from)}`);
      return n === 1 ? t("step.weekly", { weekday }) : t("step.weeks", { n: count, weekday });
    }
    case "month":
    case "quarter":
      return n === 1 ? t("step.monthly", { day: on }) : t("step.months", { n: count, day: on });
    case "year": {
      const date = `${String(month)}/${String(day)}`;
      return n === 1 ? t("step.yearly", { date }) : t("step.years", { n: count, date });
    }
  }
}

/** The start of a cycle that a day is under: the last one by then, else its first. */
const segmentAt = (cycle: Cycle, at: string): CycleSegment | undefined =>
  cycle.segments.filter((s) => s.from <= at).at(-1) ?? cycle.segments[0];

/** How a rule repeats at a day, in short; of a plan that follows a card, that it does. */
export function repeats(c: PageContext, { kind, record }: AnyRule, at: string): string {
  if (record.cycle) {
    const segment = segmentAt(record.cycle, at);
    return segment ? stepText(segment) : "";
  }
  const follows = kind === "installment" ? record.follows : undefined;
  const card = billingAccounts(c.ledger).find((b) => b.anchor === follows?.anchor)?.account;
  if (!card) return "";
  const segment = card.statement && segmentAt(card.statement.cycle, at);
  return [t("step.follows", { account: card.id }), ...(segment ? [stepText(segment)] : [])].join(
    " · ",
  );
}

/** Everything the rule says, a line for each thing. */
export function ruleFacts(c: PageContext, el: HTMLElement, rule: AnyRule, at: string): void {
  const { ledger, show } = c;
  const { record } = rule;
  const declared = declarationOf(ledger, rule);
  const fact = factList(createEl(el, "dl", { cls: "hueke-facts hueke-rule-facts" }));
  const list = (name: string, lines: readonly string[]): void => {
    if (lines.length === 0) return;
    fact(name, undefined, (dd) => {
      for (const text of lines) createDiv(dd, { text });
    });
  };
  const segments = record.cycle?.segments ?? [];
  list(
    t("ruleFact.repeats"),
    segments.length > 1
      ? segments.map((s) => t("ruleFact.since", { date: s.from, step: stepText(s) }))
      : [repeats(c, rule, at)],
  );
  list(t("ruleFact.span"), [spanText(rule)]);
  fact(t("ruleFact.posting"), t(record.automatic ? "rule.automatic" : "rule.byHand"));
  if (rule.kind === "installment") {
    const plan = rule.record;
    fact(t("ruleFact.principal"), show.amount(plan.principal));
    const rate = declared && propertyOf(declared, "rate");
    fact(
      t("ruleFact.interest"),
      plan.method === "zero-rate" || rate === undefined
        ? t("ruleFact.noInterest")
        : [
            t("ruleFact.rate", { rate }),
            t("ruleFact.amortized"),
            ...(plan.periodicRate === "effective" ? [t("ruleFact.effective")] : []),
          ].join(" · "),
    );
    if (plan.fee) fact(t("ruleFact.fee"), t("ruleFact.each", { amount: show.amount(plan.fee) }));
    fact(
      t("ruleFact.rounding"),
      [t(`ruleFact.round.${plan.rounding}`), t(`ruleFact.absorb.${plan.absorb}`)].join(" · "),
    );
  }
  if (record.refs.length > 0)
    fact(t("transaction.entities"), undefined, (dd) => {
      entityTexts(c, dd, record.refs);
    });
  if (record.primaryTag !== undefined || record.tags.length > 0)
    fact(t("transaction.tags"), undefined, (dd) => {
      if (record.primaryTag !== undefined) primaryChip(c, dd, record.primaryTag);
      tagChips(c, dd, record.tags);
    });
  if (declared && declared.postings.length > 0)
    fact(t("ruleFact.lines"), undefined, (dd) => {
      declared.postings.forEach((p, i) => {
        templateLine(c, dd, rule, p, i);
      });
    });
  list(
    t("ruleFact.changes"),
    (declared?.lines ?? []).filter(isException).map((line) => exceptionText(c, line)),
  );
  const place = placeOf(ledger, record.source, record.span);
  if (place)
    fact(t("transaction.source"), undefined, (dd) => {
      sourceLink(c, dd, place);
    });
}

/**
 * A line of the template, as a transaction's: its account after the dot of its type, and its
 * amount, or in words what an installment plan works out there; under them its own entities and
 * tags.
 */
function templateLine(
  c: PageContext,
  el: HTMLElement,
  { kind, record }: AnyRule,
  written: PostingData,
  i: number,
): void {
  const { ledger, show } = c;
  const line = createDiv(el, { cls: "hueke-rule-line" });
  const id = shownAccount(ledger, written.account);
  const account = createDiv(line, { cls: "hueke-rule-account hueke-link" });
  createSpan(account, { cls: `hueke-tree-marker hueke-type-${accountMarker(ledger, id)}` });
  account.append(id);
  activatable(account, () => {
    c.open(accountLink(id));
  });
  // A plan's lines are in its periods, without those of zero.
  const read =
    kind === "schedule"
      ? record.postings[i]
      : record.periods.flatMap((x) => x.postings).find((x) => x.account === written.account);
  if (written.slot) word(line, t(`ruleFact.slot.${written.slot.name}`));
  else if (read && (kind === "schedule" || written.amount !== undefined))
    amountText(line, show, read.amount, read.account, { cls: "hueke-amount" });
  else word(line, t("ruleFact.rest"));
  if (!read) return;
  const own = createDiv(line, { cls: "hueke-rule-own" });
  entityTexts(c, own, read.refs);
  tagChips(c, own, ownTags(record, read));
  if (own.childElementCount === 0) own.remove();
}

const word = (el: HTMLElement, text: string): void => {
  createSpan(el, { cls: "hueke-rule-word", text });
};

/** From its first period until its last, and how many there are; or that it has no end. */
function spanText(rule: AnyRule): string {
  const { record } = rule;
  const periods = rule.kind === "installment" ? rule.record.periods : [];
  const last = periods.at(-1);
  const from = record.cycle?.segments[0]?.from ?? periods[0]?.nominal ?? "";
  const until = record.cycle?.until ?? last?.date ?? last?.nominal;
  const count = rule.kind === "installment" ? rule.record.count : record.cycle?.count;
  return [
    until !== undefined
      ? `${from} – ${until}`
      : count === undefined
        ? t("ruleFact.noEnd", { date: from })
        : t("ruleFact.from", { date: from }),
    ...(count === undefined ? [] : [t("cycle.count", { count: String(count) })]),
  ].join(" · ");
}

/** `n7..n12` as the numbers of periods; labels as they are. A range may have no end: `2027-01..`. */
function selectorText(selector: string): string {
  const [from = "", to] = selector.split("..");
  const n = (x: string): string | undefined => /^n(\d+)$/.exec(x)?.[1];
  const first = n(from);
  if (first === undefined) return to === undefined ? from : `${from} – ${to}`.trim();
  const last = to === undefined ? undefined : (n(to) ?? "");
  return t("rule.number", { n: last === undefined ? first : `${first}–${last}` });
}

/** An amount as written, as the page shows amounts. */
function amountOf(c: PageContext, text: string): string {
  const { number, commodity } = amountParts(text, undefined);
  const amount = readAmount(c.ledger, number, commodity);
  return amount ? c.show.amount(amount) : text;
}

/** A `skip` or `override` line in words: `2027-01: moved to 2027-01-08`. */
export function exceptionText(c: PageContext, line: PropertyLine): string {
  const [selector, param, value] = overrideOf(line);
  const periods = selectorText(selector);
  const change = line.key === "skip" ? t("period.skipped") : changeText(c, param, value);
  return t("ruleFact.change", { periods, change });
}

function changeText(c: PageContext, param: string, value: string): string {
  switch (param) {
    case "date":
      return t("ruleFact.to.date", { value });
    case "rate":
      return t("ruleFact.rate", { rate: value });
    case "amount":
    case "interest":
    case "fee":
      return `${t(`ruleFact.slot.${param}`)} ${amountOf(c, value)}`;
    case "posting": {
      const [account = "", ...amount] = value.split(" ");
      return `${shownAccount(c.ledger, account)} ${amountOf(c, amount.join(" "))}`;
    }
    default:
      return `${param} ${value}`;
  }
}

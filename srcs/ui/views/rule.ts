// A schedule or an installment plan with its periods: what it says, how much of a plan is repaid,
// and each period, the latest first, with its number and label, the day it happened or will, its
// state, its amount, and what it says otherwise than the rule. A period with a transaction opens
// it. And the lists of them, one for each kind. Both are on the planning tab.

import { installments, type Transaction } from "@hueke/hueke";
import { t } from "../../i18n";
import { todayIn } from "../../ledger/calendar";
import {
  findRule,
  paidIn,
  periodRows,
  rulesOf,
  type AnyRule,
  type Difference,
  type PeriodRow,
} from "../../ledger/period-list";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { button } from "./controls";
import { headlineFigure } from "./feed";
import type { PageContext } from "./context";
import { repeats, ruleFacts } from "./rule-facts";
import { statusIcon } from "./status";
import { drawInSteps } from "./steps";
import { figure, kindChip, type Figure } from "./timeline";

/** How many periods still to come are shown at first, and how many are drawn at a time. */
const AHEAD = 3;
const STEP = 24;
/** How many more of a schedule's are shown once asked for. */
const FURTHER = 12;

export const ruleName = ({ record }: AnyRule): string => record.description ?? `%${record.id}`;

/** One rule with its periods. */
export class RulePeriods {
  #id = "";
  #ahead = AHEAD;
  #shown = 0;

  render(c: PageContext, el: HTMLElement, id: string): void {
    const { ledger } = c;
    if (id !== this.#id) {
      this.#id = id;
      this.#ahead = AHEAD;
      this.#shown = 0;
    }
    const rule = findRule(ledger, id);
    if (!rule) {
      createDiv(el, { cls: "hueke-empty", text: t("rule.gone") });
      return;
    }
    const at = todayIn(ledger);
    el = createDiv(el, { cls: `is-${rule.kind}` });
    if (rule.kind === "installment") progress(c, el, id, at);
    ruleFacts(c, el, rule, at);

    const later = rule.kind === "installment" ? rule.record.count : this.#ahead;
    const all = periodRows(ledger, id, at, later);
    const coming = all.filter((r) => r.date > at);
    const kept = new Set(coming.slice(this.#ahead));
    const rows = all.filter((r) => !kept.has(r)).reverse();
    createEl(el, "h4", { text: t("rule.periods") });
    if (kept.size > 0 || (rule.kind === "schedule" && coming.length >= this.#ahead))
      button(el, t("rule.later"), () => {
        this.#ahead = rule.kind === "installment" ? rule.record.count : this.#ahead + FURTHER;
        c.redraw();
      }).classList.add("hueke-rule-later");
    const list = createDiv(el, { cls: "hueke-periods" });
    const next = nextOf(coming, at);
    drawInSteps(
      list,
      rows,
      (r) => {
        row(c, list, rule.kind, r, r === next);
      },
      {
        step: STEP,
        shown: this.#shown,
        onShown: (n) => (this.#shown = n),
        more: (left) => t("rule.earlier", { count: String(left) }),
      },
    );
  }
}

/** What is repaid of a plan and what is left, over a bar. */
function progress(c: PageContext, el: HTMLElement, id: string, at: string): void {
  const [plan] = installments(c.ledger, { at, installments: [id] });
  if (!plan) return;
  const done =
    Number(plan.original.value) === 0 ? 0 : Number(plan.repaid.value) / Number(plan.original.value);
  const bar = createDiv(el, { cls: "hueke-rule-bar" });
  createDiv(bar).style.width = `${String(Math.min(Math.max(done, 0), 1) * 100)}%`;
  const line = createDiv(el, { cls: "hueke-rule-progress" });
  createSpan(line, { text: t("rule.repaid", { amount: c.show.amount(plan.repaid) }) });
  createSpan(line, { text: t("rule.remaining", { amount: c.show.amount(plan.remaining) }) });
}

/** What a period comes to: a schedule's as its card shows it, a plan's what is paid in all. */
export const periodFigure = (
  c: PageContext,
  kind: AnyRule["kind"],
  says: Transaction,
): Figure | undefined =>
  kind === "installment"
    ? {
        text: paidIn(says)
          .map((x) => c.show.amount(x))
          .join("\n"),
        negative: false,
      }
    : headlineFigure(c, says);

function periodAmount(
  c: PageContext,
  el: HTMLElement,
  kind: AnyRule["kind"],
  r: PeriodRow | undefined,
): void {
  const amount = r?.says && periodFigure(c, kind, r.says);
  if (amount) figure(el, amount, "hueke-period-amount");
  else createSpan(el, { cls: "hueke-amount", text: "–" });
}

/** The first period still to come that is to happen. */
const nextOf = (rows: readonly PeriodRow[], at: string): PeriodRow | undefined =>
  rows.find((r) => r.date > at && r.state !== "skipped" && r.state !== "cancelled");

/** The button that records a period, with the form filled in with what is planned for it. */
export const recordButton = (
  c: PageContext,
  el: HTMLElement,
  { id, effective }: Transaction,
): HTMLButtonElement =>
  button(el, t("rule.record"), () => {
    c.popup({ kind: "form", seed: { mode: "edit", id, planned: effective.localDate } });
  });

/** A period; one overdue or `next`, with no transaction yet, has the button that records it. */
function row(
  c: PageContext,
  list: HTMLElement,
  kind: AnyRule["kind"],
  r: PeriodRow,
  next: boolean,
): void {
  const el = createDiv(list, {
    cls: `hueke-period is-${r.state}`,
    attr: { "data-period": r.label },
  });
  const { transaction } = r;
  if (transaction) {
    el.classList.add("is-clickable");
    activatable(
      el,
      () => {
        c.popup({ kind: "transaction", id: transaction.id });
      },
      "button",
    );
  }
  const name = createDiv(el, { cls: "hueke-period-name" });
  // Dashed, as the chip of a period Core posted, while nothing is written for it.
  const written = transaction !== undefined && !r.posted;
  const number = t("rule.number", { n: String(r.n) });
  kindChip(name, {
    text: String(r.n),
    cls: `hueke-kind-period is-${kind} hueke-period-number${written ? "" : " is-posted"}`,
    title: number,
  }).setAttribute("aria-label", number);
  createSpan(name, { cls: "hueke-period-label", text: r.label });
  periodAmount(c, el, kind, r);
  const about = createDiv(el, { cls: "hueke-period-about" });
  createSpan(about, { text: r.date });
  const state = createSpan(about, { cls: "hueke-period-state" });
  const { state: s } = r;
  if (s === "skipped" || s === "overdue" || s === "upcoming") state.textContent = t(`period.${s}`);
  else {
    statusIcon(state, s);
    state.append(t(`status.${s}`));
  }
  if (r.posted)
    kindChip(about, { text: t("period.posted"), cls: `hueke-kind-period is-${kind} is-posted` });
  const { says } = r;
  if (!transaction && says && (next || s === "overdue"))
    recordButton(c, about, says).classList.add("hueke-period-record");
  if (r.differences.length === 0) return;
  const changes = createDiv(el, { cls: "hueke-period-changes" });
  for (const d of r.differences) createDiv(changes, { text: differenceText(c, d) });
}

/** What differs, with what the rule says first: `Amount 15,000 NTD → 15,800 NTD`. */
function differenceText(c: PageContext, d: Difference): string {
  const change = (name: string, was: string, now: string): string =>
    t("period.change", { name, was: was === "" ? "–" : was, now: now === "" ? "–" : now });
  switch (d.kind) {
    case "amount":
      return change(d.account, c.show.amount(d.was, d.account), c.show.amount(d.now, d.account));
    case "added":
      return t("period.added", { account: d.account });
    case "removed":
      return t("period.removed", { account: d.account });
    case "date":
      return change(t("transaction.time"), d.was, d.now);
    case "description":
      return change(t("form.description"), d.was, d.now);
    case "entities":
      return change(t("transaction.entities"), d.was, d.now);
    case "tags":
      return change(t("transaction.tags"), d.was, d.now);
  }
}

/**
 * The ledger's schedules, or its installment plans, as a section: each with its next period, or
 * what is overdue.
 */
export function ruleList(c: PageContext, parent: HTMLElement, kind: AnyRule["kind"]): void {
  const { ledger } = c;
  const rules = rulesOf(ledger).filter((x) => x.kind === kind);
  const el = createDiv(parent, { cls: "hueke-section" });
  const head = createDiv(el, { cls: "hueke-rules-head" });
  createEl(head, "h4", { text: t(`rule.list.${kind}`) });
  button(head, t(`ruleForm.new.${kind}`), () => {
    c.popup({ kind: "ruleForm", seed: { kind } });
  }).classList.add("hueke-rule-new");
  if (rules.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: t(`rule.none.${kind}`) });
    return;
  }
  const at = todayIn(ledger);
  const list = createDiv(el, { cls: `hueke-periods is-${kind}` });
  for (const rule of rules) {
    const { id } = rule.record;
    const rows = periodRows(
      ledger,
      id,
      at,
      rule.kind === "installment" ? rule.record.count : FURTHER,
    );
    const overdue = rows.filter((r) => r.state === "overdue");
    const next = overdue[0] ?? nextOf(rows, at);
    // The next one has not happened: grey, as among the periods.
    const cls = `hueke-period is-clickable${overdue.length > 0 ? " is-overdue" : " is-next"}`;
    const item = createDiv(list, { cls, attr: { "data-rule": id } });
    activatable(
      item,
      () => {
        c.open({ tab: "planning", rule: id });
      },
      "button",
    );
    const name = createDiv(item, { cls: "hueke-period-name" });
    createSpan(name, { cls: "hueke-period-label", text: ruleName(rule) });
    periodAmount(c, item, rule.kind, next);
    createDiv(item, { cls: "hueke-period-about", text: repeats(c, rule, at) });
    const about = createDiv(item, { cls: "hueke-period-about" });
    if (overdue.length > 0) {
      createSpan(about, {
        cls: "hueke-period-state",
        text: t("rule.overdue", { count: String(overdue.length), date: overdue[0]?.date ?? "" }),
      });
    } else
      createSpan(about, { text: next ? t("rule.next", { date: next.date }) : t("rule.ended") });
    if (rule.kind === "installment")
      createSpan(about, {
        text: `${String(rows.filter((r) => r.transaction?.occurrence === "occurred").length)}/${String(rule.record.count)}`,
      });
  }
}

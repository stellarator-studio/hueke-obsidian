// What the rule of a period says, over the form of its transaction (forms/transaction.ts): the schedule or
// installment plan, its day, accounts and amounts; and what the form holds instead, each with the
// way back to the rule's. Laid out by form.css.

import { t } from "../../i18n";
import { isPosted, type RulePeriod } from "../../ledger/periods";
import { placeOf } from "../../ledger/place";
import { transactionIndex } from "../../ledger/memo";
import { activatable, clear, createDiv, createSpan } from "../dom";
import { button } from "./controls";
import { periodChip } from "./feed";
import type { PageContext } from "./context";
import { ruleName } from "./rule";
import { repeats } from "./rule-facts";
import { kindChip } from "./timeline";

/** One thing a form holds otherwise than the rule: which field, and how it goes back. */
export interface RuleChange {
  readonly name: string;
  readonly back: () => void;
}

/** The rule's block; what it returns says what the form changed, as the form changes. */
export function ruleBlock(
  c: PageContext,
  el: HTMLElement,
  id: string,
  { rule, record, lines }: RulePeriod,
): (changes: readonly RuleChange[]) => void {
  const { ledger, show } = c;
  const box = createDiv(el, { cls: `hueke-form-rule is-${rule.kind}` });
  const head = createDiv(box, { cls: "hueke-form-rule-head" });
  const tx = transactionIndex(ledger).get(id);
  kindChip(head, periodChip(rule.kind, id, !tx || isPosted(tx)));
  createSpan(head, { cls: "hueke-form-rule-name", text: ruleName(rule) });
  const place = placeOf(ledger, rule.record.source, rule.record.span);
  if (place)
    activatable(createSpan(head, { cls: "hueke-link", text: t("rule.open") }), () => {
      c.host.reveal(place);
    });
  const about = [repeats(c, rule, record.effective), t("rule.period", { period: rule.period })];
  createDiv(box, { cls: "hueke-form-rule-about", text: about.join(" · ") });
  const says = createDiv(box, { cls: "hueke-form-rule-says" });
  const say = (name: string, value: string): void => {
    createSpan(says, { cls: "hueke-form-rule-field", text: name });
    createSpan(says, { cls: "hueke-amount", text: value });
  };
  say(t("transaction.time"), record.effective);
  for (const { line, amount } of lines) say(line.account, show.amount(amount, line.account));
  const foot = createDiv(box, { cls: "hueke-form-rule-foot" });
  return (changes) => {
    clear(foot);
    createSpan(foot, {
      text:
        changes.length === 0
          ? t("rule.same")
          : t("rule.changed", { fields: [...new Set(changes.map((x) => x.name))].join(", ") }),
    });
    if (changes.length > 0)
      button(foot, t("rule.followAll"), () => {
        for (const x of changes) x.back();
      });
  };
}

/** Under a field: what the rule says in its place, and the way back to it; empty when the same. */
export function ruleNote(el: HTMLElement, was: string | undefined, back: () => void): void {
  clear(el);
  if (was === undefined) return;
  createSpan(el, { text: t("rule.was", { value: was === "" ? "–" : was }) });
  activatable(createSpan(el, { cls: "hueke-link", text: t("rule.follow") }), back);
}

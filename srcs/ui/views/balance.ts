// One Balance assertion whose pad generated no transaction, in a dialog over the page, as a
// transaction's details show one: when it is asserted, whether it holds and what Core reported,
// its entity, metadata and where it is written; then, with no postings, the asserted account,
// which opens the account's tab at this Balance, with the asserted amount and the difference.

import { t } from "../../i18n";
import { assertionDifference, assertions } from "../../ledger/assertions";
import { NO_FILTERS } from "../../ledger/filters";
import { shownAccount } from "../../ledger/navigation";
import { placeOf } from "../../ledger/place";
import { createDiv, createEl, createSpan } from "../dom";
import { balanceLink } from "../host";
import { accountType } from "../../ledger/tree";
import { amountText } from "./controls";
import type { PageContext, PopupContent } from "./page";
import { inlineFacts, noteBlock, readForm, readRow, timeInto } from "./read-form";
import { entityTexts, sourceLink } from "./transaction";

export class BalanceDetails implements PopupContent {
  /** `index` is the Balance's place in the ledger's Balances. */
  constructor(readonly index: number) {}

  title(): string {
    return t("popup.transaction");
  }

  /** "Transaction |" small and faint, the `balance` chip, then the kind of assertion. */
  heading(c: PageContext, el: HTMLElement): void {
    const b = c.ledger.balances[this.index];
    if (!b) return;
    el.textContent = "";
    createSpan(el, { cls: "hueke-dialog-context", text: `${this.title()} |` });
    createSpan(el, { cls: "hueke-chip hueke-kind hueke-kind-balance", text: "balance" });
    createSpan(el, {
      cls: "hueke-dialog-subject",
      text: t(b.mode === "pad" ? "assertion.pad" : "assertion.hard"),
    });
  }

  render(c: PageContext, el: HTMLElement): void {
    const b = c.ledger.balances[this.index];
    const [a] = b ? assertions(c.ledger, c.diagnostics, (x) => x === b) : [];
    if (!b || !a) {
      // Such as after the ledger changed while the dialog was open.
      createDiv(el, { cls: "hueke-empty", text: t("transaction.none") });
      return;
    }
    const { show } = c;
    const failed = a.diagnostics.some((d) => d.severity !== "info");
    const { ledger } = c;
    const form = readForm(el);
    // What Core reported reads as the explanation, under the title.
    noteBlock(
      form,
      a.diagnostics.map((d) => d.message),
    );
    readRow(form, (field) => {
      timeInto(field(t("filter.time")), b.effective, ledger);
      const { accounting } = b;
      if (accounting !== undefined && accounting.literal !== b.effective.literal)
        timeInto(field(t("transaction.accounting")), accounting, ledger);
    });
    readRow(form, (field) => {
      createSpan(field(t("transaction.status")), {
        cls: `hueke-chip hueke-kind hueke-kind-balance${failed ? " is-failed" : ""}`,
        text: t(failed ? "assertion.failed" : "assertion.holds"),
      });
    });
    const { entity } = b;
    if (entity !== undefined)
      readRow(form, (field) => {
        entityTexts(c, field(t("transaction.entities")), [{ role: "person", entity }]);
      });
    const meta = Object.entries(b.meta);
    if (meta.length > 0)
      readRow(form, (field) => {
        const facts = inlineFacts(field(t("form.meta")));
        for (const [key, value] of meta) facts.text(key, value);
      });

    // No postings: the asserted account in their place, opening it at this Balance.
    createEl(form, "h4", { text: t("transaction.postings") });
    createDiv(form, { cls: "hueke-empty", text: t("event.noPostings") });
    const box = createDiv(createDiv(form, { cls: "hueke-postings" }), { cls: "hueke-posting" });
    const head = createDiv(box, { cls: "hueke-card-head" });
    const account = shownAccount(ledger, b.account);
    const name = createDiv(head, { cls: "hueke-card-title hueke-link" });
    createSpan(name, {
      cls: `hueke-tree-marker hueke-type-${accountType(ledger, b.account) ?? "none"}`,
    });
    name.append(account);
    name.addEventListener("click", () => {
      c.open(balanceLink(account, NO_FILTERS, this.index));
    });
    amountText(head, show, b.amount, b.account, { tag: "div", cls: "hueke-amount" });
    const facts = inlineFacts(box);
    amountText(facts.fact(t("reconcile.asserted")), show, b.amount, b.account);
    amountText(
      facts.fact(t("reconcile.difference")),
      show,
      assertionDifference(ledger, a),
      b.account,
    );

    const place = placeOf(ledger, b.source, b.span);
    if (!place) return;
    createEl(form, "h4", { text: t("transaction.other") });
    sourceLink(c, inlineFacts(form).fact(t("transaction.source")), place);
  }
}

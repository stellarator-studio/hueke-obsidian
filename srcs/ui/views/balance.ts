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
import { entityChips } from "./feed";
import { amountText, entityChip, factList, timeFact } from "./controls";
import type { PageContext, PopupContent } from "./page";
import { notes, sourceLink } from "./transaction";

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
    // What Core reported reads as the explanation, under the title.
    notes(
      el,
      a.diagnostics.map((d) => d.message),
    );
    const fact = factList(createEl(el, "dl", { cls: "hueke-facts" }));
    fact(t("transaction.effective"), undefined, (dd) => {
      timeFact(dd, b.effective, c.ledger);
    });
    const accounting = b.accounting;
    if (accounting !== undefined && accounting.literal !== b.effective.literal)
      fact(t("transaction.accounting"), undefined, (dd) => {
        timeFact(dd, accounting, c.ledger);
      });
    fact(t("transaction.status"), undefined, (dd) => {
      createSpan(dd, {
        cls: `hueke-chip hueke-kind hueke-kind-balance${failed ? " is-failed" : ""}`,
        text: t(failed ? "assertion.failed" : "assertion.holds"),
      });
    });
    const { entity } = b;
    if (entity !== undefined)
      fact(t("transaction.entities"), undefined, (dd) => {
        // With its display name, as a card's entity chips.
        for (const chip of entityChips(c, [{ role: "person", entity }])) entityChip(dd, chip);
      });
    for (const [key, value] of Object.entries(b.meta)) fact(key, value);
    const place = placeOf(c.ledger, b.source, b.span);
    if (place)
      fact(t("transaction.source"), undefined, (dd) => {
        sourceLink(c, dd, place);
      });

    // No postings: the asserted account in their place, opening it at this Balance.
    createEl(el, "h4", { text: t("transaction.postings") });
    createDiv(el, { cls: "hueke-empty", text: t("event.noPostings") });
    const list = createDiv(el, { cls: "hueke-postings" });
    const box = createDiv(list, { cls: "hueke-posting" });
    const head = createDiv(box, { cls: "hueke-card-head" });
    const account = shownAccount(c.ledger, b.account);
    const name = createDiv(head, { cls: "hueke-card-title hueke-link", text: account });
    name.addEventListener("click", () => {
      c.open(balanceLink(account, NO_FILTERS, this.index));
    });
    amountText(head, show, b.amount, b.account, { tag: "div", cls: "hueke-amount" });
    const facts = factList(createEl(box, "dl", { cls: "hueke-facts hueke-posting-facts" }));
    facts(t("reconcile.asserted"), undefined, (dd) => {
      amountText(dd, show, b.amount, b.account);
    });
    facts(t("reconcile.difference"), undefined, (dd) => {
      amountText(dd, show, assertionDifference(c.ledger, a), b.account);
    });
  }
}

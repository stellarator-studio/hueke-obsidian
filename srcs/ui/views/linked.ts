// The linked records of a record, in a dialog over the page: the payment history of the
// obligations its postings are on, and the records that tags of scopes other than `tag` link it
// to by their anchors, such as a refund and the transaction it refunds (`#refund:t_taxi` on
// `t_taxi`). First each obligation's repayment, as Core works it out, and each refund's progress,
// per account and commodity; then one timeline, oldest first: the records the anchors name, the
// postings on the obligations with their balance, and the transactions and postings that carry
// the tags.

import { t } from "../../i18n";
import { todayIn } from "../../ledger/calendar";
import { linkedRecords, subjectRecords, type LinkedSubject } from "../../ledger/linked";
import { obligationRows, writeOffOf } from "../../ledger/obligations";
import { isRefundKey, refundProgress, type RefundState } from "../../ledger/refunds";
import { shownAccount } from "../../ledger/navigation";
import { createDiv, createEl, createSpan } from "../dom";
import { amountInto, amountText, button, entityChip, factList, timeFact } from "./controls";
import { accountLink } from "../host";
import { entityChips, feedCounts, feedTimeline } from "./feed";
import type { PageContext, PopupContent } from "./context";

export class LinkedRecords implements PopupContent {
  /** Days of the timeline drawn, kept so a redraw shows as much again. */
  #shown = 0;

  constructor(readonly subject: LinkedSubject) {}

  title(): string {
    return t("popup.linked");
  }

  render(c: PageContext, el: HTMLElement): void {
    const s = this.subject;
    for (const o of s.obligations) obligationSection(c, el, o);
    for (const anchor of s.anchors)
      for (const tag of linkedRecords(c.ledger).get(anchor)?.tags ?? [])
        if (isRefundKey(tag.key)) refundSection(c, el, tag.key);
    const { items, members, running } = subjectRecords(c.ledger, s);
    if (items.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("linked.empty") });
      return;
    }
    const section = createDiv(el, { cls: "hueke-section" });
    createEl(section, "h4", { text: t("feed.count", feedCounts(members)) });
    feedTimeline(
      c,
      section,
      items,
      (account) => {
        c.open(accountLink(account));
      },
      {
        shown: this.#shown,
        onShown: (count) => {
          this.#shown = count;
        },
      },
      "asc",
      { current: s, running },
    );
  }
}

/**
 * The repayment of the obligation `obligation`, settled or not, as Core works it out
 * (hueke docs/core/obligations.md): one row per commodity, with what remains the most visible, and
 * while something does, the button that writes it off.
 */
function obligationSection(c: PageContext, el: HTMLElement, obligation: string): void {
  const { show } = c;
  const rows = obligationRows(c.ledger, {
    accounts: [obligation],
    entities: [],
    at: "",
    all: true,
  }).filter((r) => r.account === obligation);
  if (rows.length === 0) return;
  const section = createDiv(el, { cls: "hueke-section hueke-obligation-progress" });
  createEl(section, "h4", { text: t("obligation.progress") });
  for (const r of rows) {
    const box = createDiv(section, { cls: "hueke-obligation-summary" });
    const head = createDiv(box, { cls: "hueke-obligation-remaining" });
    createSpan(head, { cls: "hueke-sub", text: t("obligation.remaining") });
    amountText(head, show, r.remaining, obligation, { cls: "hueke-amount" });
    createSpan(head, {
      cls: `hueke-chip hueke-obligation-state${r.settled ? " is-settled" : ""}`,
      text: t(r.settled ? "obligation.settled" : "obligation.open"),
    });
    const fact = factList(createEl(box, "dl", { cls: "hueke-facts" }));
    fact(t("obligation.account"), shownAccount(c.ledger, obligation));
    fact(t("obligation.original"), undefined, (dd) => {
      amountInto(dd, show.amount(r.original, obligation));
    });
    fact(t("obligation.repaid"), undefined, (dd) => {
      amountInto(dd, show.amount(r.repaid, obligation));
    });
    const repaid = r.lastRepaid;
    if (repaid)
      fact(t("obligation.lastRepaid"), undefined, (dd) => {
        timeFact(dd, repaid, c.ledger);
      });
    if (!r.settled) {
      const actions = createDiv(box, { cls: "hueke-obligation-actions" });
      button(actions, t("obligation.writeOff"), () => {
        const { account, amount, day } = writeOffOf(c.ledger, r, todayIn(c.ledger));
        const none = { value: "0", commodity: amount.commodity };
        c.popup({ kind: "balanceForm", seed: { account, day, amount: none, writeOff: amount } });
      });
    }
    if (r.entities.length > 0)
      fact(t("transaction.entities"), undefined, (dd) => {
        // With their display names, as a card's entity chips.
        const refs = r.entities.map((entity) => ({ role: "person", entity }));
        for (const chip of entityChips(c, refs)) entityChip(dd, chip);
      });
  }
}

/**
 * How far the transaction a refund tag names is refunded: the state as a whole, then each income
 * and expense account and commodity with its original and refunded amounts, both as positive.
 */
function refundSection(c: PageContext, el: HTMLElement, key: string): void {
  const progress = refundProgress(c.ledger, key);
  if (!progress) return;
  const { show } = c;
  const section = createDiv(el, { cls: "hueke-section hueke-refund-progress" });
  createEl(section, "h4", { text: t("refund.progress") });
  stateChip(createDiv(section, { cls: "hueke-refund-state" }), progress.state);
  const several = progress.lines.length > 1;
  for (const line of progress.lines) {
    const box = createDiv(section, { cls: "hueke-refund-line" });
    const head = createDiv(box, { cls: "hueke-refund-account" });
    createSpan(head, { text: shownAccount(c.ledger, line.account) });
    if (several) stateChip(head, line.state);
    const fact = factList(createEl(box, "dl", { cls: "hueke-facts" }));
    fact(t("refund.original"), undefined, (dd) => {
      amountInto(dd, show.amount(line.original));
    });
    fact(t("refund.refunded"), undefined, (dd) => {
      amountInto(dd, show.amount(line.refunded));
    });
  }
}

/** A refund state as a chip, in the colors of a state. */
function stateChip(el: HTMLElement, state: RefundState): void {
  createSpan(el, {
    cls: `hueke-chip hueke-link-mark is-refund-${state}`,
    text: t(`refund.state.${state}`),
  });
}

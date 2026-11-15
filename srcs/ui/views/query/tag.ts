// What the query tab shows first for one plain tag, when it is the one tag chosen: the record
// that defines the tag's anchor, such as `%travel` on a transaction, as its transaction's card.
// When that record is an event, a transaction with no postings, it is the event's summary: its
// card, and what its members add up to by account type and commodity. For a primary tag, its
// members' income and expense by category, as two donuts.

import type { Transaction } from "@hueke/hueke";
import { t } from "../../../i18n";
import { flowRoots, primaryTagCommodities, primaryTagShares } from "../../../ledger/dashboard";
import { isEvent, membersOf } from "../../../ledger/events";
import { list, type Filters } from "../../../ledger/filters";
import { anchorOfKey, tagList, tagTarget } from "../../../ledger/tags";
import { createDiv, createEl, createSpan } from "../../dom";
import { accountLink } from "../../host";
import { commodityMenu, factList } from "../controls";
import { shareDonut } from "../shares";
import { eventCard, transactionCard, type Period } from "../feed";
import type { PageContext } from "../page";
import { timeline } from "../timeline";

/**
 * The transaction that defines the tag `key`, whatever the conditions; a posting's, its
 * transaction. Only for plain tags: a scope such as `refund` names its record for another reason.
 * Returns the days of an event, for the timeline to note the days outside them.
 */
export function tagAnchor(c: PageContext, el: HTMLElement, key: string): Period | undefined {
  const target = key.startsWith("tag:") ? tagTarget(c.ledger, key) : undefined;
  if (target === undefined) return undefined;
  const defining = c.ledger.transactions.find(
    (tx) => tx.id === target || tx.postings.some((p) => p.id === target),
  );
  if (!defining) return undefined;
  const top = createDiv(el, { cls: "hueke-section hueke-tag-anchor" });
  if (!isEvent(defining)) {
    createEl(top, "h4", { text: t("tag.anchor") });
    transactionCard(c, timeline(top), defining);
    return undefined;
  }
  return eventSummary(c, top, defining, key);
}

/**
 * An event's card, which opens its details here, then its members' totals, the transactions whose
 * primary tag it is apart from what carries the tag otherwise, each under its tag: expense, then
 * income, each in its commodities, and how many records they are. A kind with no members is left
 * out; with none at all, the count alone.
 */
function eventSummary(c: PageContext, el: HTMLElement, tx: Transaction, key: string): Period {
  createEl(el, "h4", { text: t("event.kind") });
  eventCard(c, timeline(el), tx, { details: true });
  const members = membersOf(c.ledger, key);
  const anchor = anchorOfKey(key);
  const kinds = [
    { group: members.primary, name: `^${anchor}`, cls: "hueke-primary-tag" },
    { group: members.tagged, name: `#${anchor}`, cls: "" },
  ].filter((x) => x.group.count > 0);
  if (kinds.length === 0) {
    factList(createEl(el, "dl", { cls: "hueke-facts hueke-event-totals" }))(
      t("event.memberCount"),
      t("event.members", { count: 0 }),
    );
  }
  for (const { group, name, cls } of kinds) {
    createSpan(createDiv(el, { cls: "hueke-event-kind" }), {
      cls: `hueke-chip ${cls}`,
      text: name,
    });
    const fact = factList(createEl(el, "dl", { cls: "hueke-facts hueke-event-totals" }));
    for (const total of group.totals)
      fact(
        t(total.type === "expense" ? "event.expense" : "event.income"),
        total.amounts.map((x) => c.show.amount(x, total.account)).join(", "),
      );
    fact(t("event.memberCount"), t("event.members", { count: group.count }));
  }
  return { first: tx.effective.localDate, last: tx.effective.localEnd };
}

/**
 * For a tag some transaction has as its primary tag, those transactions' income and expense by
 * category, whatever the other conditions; what carries the tag otherwise is not counted. A donut
 * for each side, one above the other, with its total in the hole, in one commodity: the one
 * switched to, while they have it, else the one seen most, among those chosen when some are.
 * With several, a menu over the donuts switches with `onSwitch`. A category opens its account
 * under the query's conditions. Nothing for another tag, or when they have neither side.
 */
export function tagDonuts(
  c: PageContext,
  el: HTMLElement,
  key: string,
  f: Filters,
  switched: string | undefined,
  onSwitch: (commodity: string) => void,
): void {
  const { ledger } = c;
  if (!tagList(ledger).some((x) => x.key === key && x.primary)) return;
  const anchor = anchorOfKey(key);
  const choices = primaryTagCommodities(ledger, anchor, list(f.commodity));
  const commodity = switched !== undefined && choices.includes(switched) ? switched : choices[0];
  if (commodity === undefined) return;
  const roots = flowRoots(ledger);
  const box = createDiv(el, { cls: "hueke-section hueke-share hueke-tag-shares" });
  commodityMenu(c.host, ledger, box, choices, commodity, onSwitch);
  // What carries the tag without it as the primary tag is in the timeline, not here.
  createDiv(box, { cls: "hueke-note", text: t("event.primaryOnly", { tag: `^${anchor}` }) });
  for (const side of ["income", "expense"] as const)
    shareDonut(
      c,
      createDiv(box, { cls: "hueke-share-part" }),
      primaryTagShares(ledger, anchor, side, commodity),
      side,
      commodity,
      roots[side],
      (s) => {
        c.open(accountLink(s.account, f));
      },
    );
}

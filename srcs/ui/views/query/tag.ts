// What the query tab shows first for one plain tag, or a group ledger's `shared:<name>`, when it is
// the one tag chosen: the record that defines the tag's anchor, such as `%travel` on a transaction,
// as its transaction's card. When that record is an event, a transaction with no postings, it is
// the event's summary: its card, and what its members add up to by account type and commodity. For
// a primary tag, its members' income or expense by category, a donut for each commodity.

import type { Transaction } from "@hueke/hueke";
import { t } from "../../../i18n";
import { flowRoots, primaryTagCommodities, primaryTagShares } from "../../../ledger/dashboard";
import { isEvent, membersOf } from "../../../ledger/events";
import { recordOf } from "../../../ledger/memo";
import { list, type Filters } from "../../../ledger/filters";
import { isPrimaryTag, primaryOfKey, tagTarget, textOfKey } from "../../../ledger/tags";
import { createDiv, createEl, createSpan } from "../../dom";
import { accountLink } from "../../host";
import { factList, tabStrip } from "../controls";
import { shareDonut } from "../share-donut";
import { eventCard, transactionCard, type Period } from "../feed";
import type { PageContext } from "../context";
import { timeline } from "../timeline";

/**
 * The transaction that defines the tag `key`, a posting's its transaction. Only for plain tags and
 * a group ledger's `shared:<name>`: a scope such as `refund` names its record for another reason.
 */
function definingRecord(c: PageContext, key: string): Transaction | undefined {
  if (primaryOfKey(key) === undefined) return undefined;
  const target = tagTarget(c.ledger, key);
  return target === undefined ? undefined : recordOf(c.ledger, target)?.transaction;
}

/** The days of the event that defines the tag `key`, when an event does. */
export function tagPeriod(c: PageContext, key: string): Period | undefined {
  const defining = definingRecord(c, key);
  return defining && isEvent(defining)
    ? { first: defining.effective.localDate, last: defining.effective.localEnd }
    : undefined;
}

/**
 * What the query tab shows first for the tag `key`: the transaction that defines it, whatever the
 * conditions (`definingRecord`), then its members' totals. The totals are shown for an event, and
 * for any tag some transaction has as its primary tag, whether or not a record defines its anchor.
 * Returns the days of an event, for the timeline to note the days outside them.
 */
export function tagAnchor(c: PageContext, el: HTMLElement, key: string): Period | undefined {
  if (primaryOfKey(key) === undefined) return undefined;
  const defining = definingRecord(c, key);
  const primary = isPrimaryTag(c.ledger, key);
  if (!defining && !primary) return undefined;
  const top = createDiv(el, { cls: "hueke-section hueke-tag-anchor" });
  if (defining && isEvent(defining)) return eventSummary(c, top, defining, key, primary);
  if (defining) {
    createEl(top, "h4", { text: t("tag.anchor") });
    transactionCard(c, timeline(top), defining);
  }
  if (primary) memberTotals(c, top, key, true);
  return undefined;
}

/** An event's card, which opens its details here, then its members' totals. */
function eventSummary(
  c: PageContext,
  el: HTMLElement,
  tx: Transaction,
  key: string,
  primary: boolean,
): Period {
  createEl(el, "h4", { text: t("event.kind") });
  eventCard(c, timeline(el), tx, { details: true });
  memberTotals(c, el, key, primary);
  return { first: tx.effective.localDate, last: tx.effective.localEnd };
}

/**
 * The totals of the members of the tag `key`: the transactions whose primary tag it is apart from
 * what carries the tag otherwise, each under its tag: expense, then income, each in its
 * commodities, and how many records they are. With `both`, both kinds are shown, an empty one
 * with its count of none; otherwise a kind with no members is left out, and with none at all, the
 * count alone.
 */
function memberTotals(c: PageContext, el: HTMLElement, key: string, both: boolean): void {
  const members = membersOf(c.ledger, key);
  const kinds = [
    { group: members.primary, name: `^${primaryOfKey(key) ?? ""}`, cls: "hueke-primary-tag" },
    { group: members.tagged, name: textOfKey(key), cls: "" },
  ].filter((x) => both || x.group.count > 0);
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
}

/** A side of the flows: income or expense. */
export type Side = "income" | "expense";

/**
 * For a tag some transaction has as its primary tag, those transactions' income or expense by
 * category, whatever the other conditions; what carries the tag otherwise is not counted. Tabs
 * choose the side, one for each side they have: the one switched to, while they have it, else
 * expense when they have it; `onSwitch` switches. Under the tabs, a donut for each commodity of
 * that side, the most used first, among those chosen when some are, each with its total in the
 * hole. A category opens its account under the query's conditions. Nothing for another tag, or
 * when they have neither side.
 */
export function tagDonuts(
  c: PageContext,
  el: HTMLElement,
  key: string,
  f: Filters,
  switched: Side | undefined,
  onSwitch: (side: Side) => void,
): void {
  const { ledger } = c;
  if (!isPrimaryTag(ledger, key)) return;
  const anchor = primaryOfKey(key);
  if (anchor === undefined) return;
  const chosen = list(f.commodity);
  // Each side with its donuts, a commodity whose categories add up to nothing left out.
  const sides = (["expense", "income"] as const)
    .map((side) => ({
      side,
      donuts: primaryTagCommodities(ledger, anchor, side, chosen)
        .map((commodity) => ({
          commodity,
          shares: primaryTagShares(ledger, anchor, side, commodity),
        }))
        .filter((d) => d.shares.length > 0),
    }))
    .filter((x) => x.donuts.length > 0);
  const shown = sides.find((x) => x.side === switched) ?? sides[0];
  if (!shown) return;
  const roots = flowRoots(ledger);
  const box = createDiv(el, { cls: "hueke-section hueke-share hueke-tag-shares" });
  // Income first, as the overview's table and donuts have it.
  tabStrip(
    box,
    [...sides].reverse().map((x) => [x.side, t(`col.${x.side}`)] as const),
    shown.side,
    (x) => {
      onSwitch(x === "income" ? "income" : "expense");
    },
  );
  // What carries the tag without it as the primary tag is in the timeline, not here.
  createDiv(box, { cls: "hueke-note", text: t("event.primaryOnly", { tag: `^${anchor}` }) });
  for (const { commodity, shares } of shown.donuts)
    shareDonut(
      c,
      createDiv(box, { cls: "hueke-share-part" }),
      shares,
      shown.side,
      commodity,
      roots[shown.side],
      (s) => {
        c.open(accountLink(s.account, f));
      },
    );
}

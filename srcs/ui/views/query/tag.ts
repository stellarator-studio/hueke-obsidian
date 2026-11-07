// What the query tab shows first for one plain tag, when it is the one tag chosen: the record
// that defines the tag's anchor, such as `%travel` on a transaction, as its transaction's card.

import { t } from "../../../i18n";
import { tagTarget } from "../../../ledger/tags";
import { createDiv, createEl } from "../../dom";
import { transactionCard } from "../feed";
import type { PageContext } from "../page";
import { timeline } from "../timeline";

/**
 * The transaction that defines the tag `key`, whatever the conditions; a posting's, its
 * transaction. Only for plain tags: a scope such as `refund` names its record for another reason.
 */
export function tagAnchor(c: PageContext, el: HTMLElement, key: string): void {
  const target = key.startsWith("tag:") ? tagTarget(c.ledger, key) : undefined;
  if (target === undefined) return;
  const defining = c.ledger.transactions.find(
    (tx) => tx.id === target || tx.postings.some((p) => p.id === target),
  );
  if (!defining) return;
  const top = createDiv(el, { cls: "hueke-section hueke-tag-anchor" });
  createEl(top, "h4", { text: t("tag.anchor") });
  transactionCard(c, timeline(top), defining);
}

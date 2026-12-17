// What the query tab says of one entity, when it is the one entity chosen: its ID, display name
// and metadata as declared, and where it is declared, which opens the file there.

import { t } from "../../../i18n";
import { entityIndex } from "../../../ledger/memo";
import { entityPlace, placeText } from "../../../ledger/place";
import { createEl, createSpan } from "../../dom";
import { factList, linkTo } from "../controls";
import type { PageContext } from "../page";

/** The entity's declaration; an entity only used is said to be undeclared. Unknown, nothing. */
export function entityFacts(c: PageContext, el: HTMLElement, id: string): void {
  const entity = entityIndex(c.ledger).get(id);
  if (!entity) return;
  const fact = factList(createEl(el, "dl", { cls: "hueke-facts hueke-entity-facts" }));
  fact(t("transaction.id"), `@${entity.id}`);
  fact(t("entity.displayName"), entity.displayName);
  for (const [key, value] of Object.entries(entity.meta)) fact(key, value);
  const place = entityPlace(c.ledger, entity);
  fact(t("transaction.source"), undefined, (dd) => {
    if (!place) {
      dd.textContent = t("entity.undeclared");
      return;
    }
    const link = createSpan(dd, { text: placeText(place) });
    linkTo(link, c.host, place);
  });
}

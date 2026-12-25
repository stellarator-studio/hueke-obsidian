// What the query tab says of one entity, when it is the one entity chosen: its ID, display name
// and metadata as declared, and where it is declared, which opens the file there.

import { t } from "../../../i18n";
import { entityIndex } from "../../../ledger/memo";
import { metadataName } from "../../../ledger/metadata";
import { entityPlace } from "../../../ledger/place";
import { createEl } from "../../dom";
import { declaredFact, factList } from "../controls";
import { metadataValue } from "../metadata";
import type { PageContext } from "../context";

/** The entity's declaration; an entity only used is said to be undeclared. Unknown, nothing. */
export function entityFacts(c: PageContext, el: HTMLElement, id: string): void {
  const entity = entityIndex(c.ledger).get(id);
  if (!entity) return;
  const fact = factList(createEl(el, "dl", { cls: "hueke-facts hueke-entity-facts" }));
  fact(t("transaction.id"), `@${entity.id}`);
  fact(t("entity.displayName"), entity.displayName);
  for (const [key, value] of Object.entries(entity.meta))
    fact(metadataName(c.ledger, c.ledger.root, key), undefined, (dd) => {
      metadataValue(c, dd, c.ledger.root, key, value);
    });
  const place = entityPlace(c.ledger, entity);
  declaredFact(fact, c.host, t("transaction.source"), place, t("entity.undeclared"), () => {
    c.popup({ kind: "declareForm", seed: { kind: "entity", id } });
  });
}

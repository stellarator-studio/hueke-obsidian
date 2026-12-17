// The entities of a ledger: with their display names, and how often each is written.

import { compareText, type Hueke, type Id } from "@hueke/hueke";
import { perLedger } from "./memo";
import { byUse, writtenCounts } from "./order";

/** The entities of the ledger with their display names, by ID. */
export const entityList = perLedger(
  (ledger: Hueke): readonly { readonly id: Id; readonly name: string }[] =>
    ledger.entities
      .map((e) => ({ id: e.id, name: e.displayName ?? e.id }))
      .sort((a, b) => compareText(a.id, b.id)),
);

/**
 * The entities from most to least used, by how many times they are written: once for each
 * transaction that names them, and once more for each posting that names them itself; then by
 * ID. Planned and cancelled transactions count too: this is how often a name was written, not
 * what a query matches; what Core generates, such as a pad's transaction, does not. Entities
 * never written come last.
 */
export const entitiesByUse = perLedger(
  (
    ledger: Hueke,
  ): readonly { readonly id: Id; readonly name: string; readonly count: number }[] => {
    // An entity named twice in one place, in two roles, is written there once.
    const entities = (refs: readonly { readonly entity: Id }[]): Id[] => refs.map((r) => r.entity);
    const counts = writtenCounts(
      ledger,
      (tx) => entities(tx.refs),
      (p) => entities(p.refs),
    );
    return byUse(
      entityList(ledger).map((e) => ({ ...e, count: counts.get(e.id) ?? 0 })),
      (e) => e.id,
    );
  },
);

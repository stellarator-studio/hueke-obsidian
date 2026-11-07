// What a transaction or posting says besides its fields: its comments, as written. A posting has
// no description of its own in the ledger format; its comments serve as one. They are read from
// the Raw record the derived one came from (`origin`), so generated records have none.

import type { Hueke, Note, Posting, Reference, Transaction } from "@hueke/hueke";
import { perLedger } from "./memo";
import { HIDDEN } from "./display";

const comment = (note: Note | undefined): string[] =>
  note?.kind === "comment" && note.text.trim() !== "" ? [note.text.trim()] : [];

/** The comments of a transaction: at the end of its header, and on lines before its postings. */
export function transactionNotes(tx: Transaction): string[] {
  const origin = tx.origin;
  if (!origin) return [];
  return [
    ...comment(origin.trailer),
    ...origin.lines.flatMap((l) => (l.kind === "note" ? comment(l.note) : [])),
  ];
}

/** The comments of a posting: at the end of its line, and on lines under it. */
export function postingNotes(p: Posting): string[] {
  const origin = p.origin;
  if (!origin) return [];
  return [
    ...comment(origin.trailer),
    ...origin.lines.flatMap((l) => (l.kind === "note" ? comment(l.note) : [])),
  ];
}

/**
 * A posting's cost and price as written, such as "{{67,340 NTD}} @@ 71,420 NTD" or
 * "@ 32.10 NTD"; undefined when it has neither. A unit price stays a unit price, as written,
 * rather than the total Core stores. Generated postings, such as a pad's, have no written form
 * and so give none. With amounts `hidden`, each amount is `HIDDEN`, keeping only its kind.
 */
export function priceText(p: Posting, hidden: boolean): string | undefined {
  const origin = p.origin;
  if (!origin) return undefined;
  const written = (amount: string): string => (hidden ? HIDDEN : amount);
  const parts: string[] = [];
  if (origin.cost)
    parts.push(
      origin.cost.kind === "unit"
        ? `{${written(origin.cost.amount)}}`
        : `{{${written(origin.cost.amount)}}}`,
    );
  if (origin.price)
    parts.push(`${origin.price.kind === "unit" ? "@" : "@@"} ${written(origin.price.amount)}`);
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * What a posting card says under its description: the posting's own comments, then its
 * transaction's, which tell what the whole transaction was about.
 */
export function postingCardNotes(tx: Transaction, p: Posting): string[] {
  return [...postingNotes(p), ...transactionNotes(tx)];
}

/** An entity reference as written: `@NAT`, or `@payer:acme` with a role other than `person`. */
export const referenceText = (r: Reference): string =>
  r.role === "person" ? `@${r.entity}` : `@${r.role}:${r.entity}`;

/** A reference as a chip shows it: a mark, and the entity's display name beside it. */
export interface ReferenceLabel {
  readonly text: string;
  readonly name?: string;
}

/**
 * A reference as a card shows it. With a display name, the chip is in two parts: `@`, with a role
 * other than "person" after it (`@payer`), then the name. Without one, the `@id` alone, after
 * such a role (`payer: @KEN`). `referenceText` gives the reference as written.
 */
export function referenceLabel(ledger: Hueke, r: Reference): ReferenceLabel {
  const name = displayNames(ledger).get(r.entity);
  const role = r.role === "person" ? "" : r.role;
  if (name !== undefined) return { text: `@${role}`, name };
  return { text: role === "" ? `@${r.entity}` : `${role}: @${r.entity}` };
}

/** The entities' display names by ID, for those that have one. */
const displayNames = perLedger(
  (ledger: Hueke): ReadonlyMap<string, string> =>
    new Map(
      ledger.entities.flatMap((e) =>
        e.displayName === undefined ? [] : [[e.id, e.displayName] as const],
      ),
    ),
);

/** The entities a posting names, or its transaction's when it names none. */
export function postingReferences(tx: Transaction, p: Posting): readonly Reference[] {
  return p.refs.length > 0 ? p.refs : tx.refs;
}

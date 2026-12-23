// What a transaction or posting says besides its fields: its comments, as written. A posting has
// no description of its own in the ledger format; its comments serve as one. They are read from
// the Raw record the derived one came from (`origin`), so generated records have none. A
// transaction converted from a group ledger, and its postings, have none either; their comments
// are read from the group ledger's Raw model, by their spans.

import type {
  Hueke,
  Note,
  Posting,
  PostingData,
  Reference,
  Transaction,
  TransactionData,
} from "@hueke/hueke";
import { entityIndex, perLedger, transactionIndex } from "./memo";
import { HIDDEN } from "./display";

const comment = (note: Note | undefined): string[] =>
  note?.kind === "comment" && note.text.trim() !== "" ? [note.text.trim()] : [];

/** The comments of a record: at the end of its line, and on lines under it; none without one. */
const commentsOf = (origin: TransactionData | PostingData | undefined): string[] =>
  origin === undefined
    ? []
    : [
        ...comment(origin.trailer),
        ...origin.lines.flatMap((l) => (l.kind === "note" ? comment(l.note) : [])),
      ];

/** Each module's transactions as written, by where their text starts. */
const writtenTransactions = perLedger((ledger): Map<string, Map<number, TransactionData>> => {
  const all = new Map<string, Map<number, TransactionData>>();
  for (const [path, module] of ledger.data) {
    const byStart = new Map<number, TransactionData>();
    for (const item of module.items)
      if (item.kind === "transaction" && item.span) byStart.set(item.span.start, item);
    all.set(path, byStart);
  }
  return all;
});

/**
 * The Raw record of a transaction: its `origin`; for one converted from a group ledger, which has
 * none, the group transaction it came from, the one at its span in its source.
 */
function writtenTransaction(ledger: Hueke, tx: Transaction): TransactionData | undefined {
  if (tx.origin) return tx.origin;
  if (!tx.span) return undefined;
  const found = writtenTransactions(ledger).get(tx.source)?.get(tx.span.start);
  return found?.span?.end === tx.span.end ? found : undefined;
}

/**
 * The comments of a transaction: at the end of its header, and on lines before its postings; for
 * one converted from a group ledger, those written there.
 */
export function transactionNotes(ledger: Hueke, tx: Transaction): string[] {
  return commentsOf(writtenTransaction(ledger, tx));
}

/**
 * The Raw record of a posting: its `origin`; for one converted from a group ledger, which has
 * none, the group posting it came from, the one at its span in its transaction's Raw record. The
 * postings conversion adds on the shared account have no span, and so none.
 */
function writtenPosting(ledger: Hueke, p: Posting): PostingData | undefined {
  if (p.origin) return p.origin;
  const { span } = p;
  const tx = span && transactionIndex(ledger).get(p.transaction);
  const written = tx && writtenTransaction(ledger, tx);
  return written?.postings.find((q) => q.span?.start === span?.start && q.span?.end === span?.end);
}

/**
 * The comments of a posting: at the end of its line, and on lines under it; for one converted
 * from a group ledger, those written there.
 */
export function postingNotes(ledger: Hueke, p: Posting): string[] {
  return commentsOf(writtenPosting(ledger, p));
}

/** What is written before and after the amount of a price or cost, for each unit or in total. */
export const RATE_MARKS = {
  price: { unit: ["@ ", ""], total: ["@@ ", ""] },
  cost: { unit: ["{", "}"], total: ["{{", "}}"] },
} as const;

/** A price or cost as it is written: `@ 32.10 NTD`, `{{67,340 NTD}}`. */
export function rateText(what: "price" | "cost", kind: "unit" | "total", amount: string): string {
  const [before, after] = RATE_MARKS[what][kind];
  return `${before}${amount}${after}`;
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
  const parts = (["cost", "price"] as const).flatMap((what) => {
    const rate = origin[what];
    return rate ? [rateText(what, rate.kind, written(rate.amount))] : [];
  });
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * What a posting card says under its description: the posting's own comments, then its
 * transaction's, which tell what the whole transaction was about.
 */
export function postingCardNotes(ledger: Hueke, tx: Transaction, p: Posting): string[] {
  return [...postingNotes(ledger, p), ...transactionNotes(ledger, tx)];
}

/** An entity reference as written: `@NAT`, or `@payer:acme` with a role other than `person`. */
export const referenceText = (r: Reference): string =>
  r.role === "person" ? `@${r.entity}` : `@${r.role}:${r.entity}`;

/** A reference as a chip shows it: a mark, and the entity's display name beside it. */
interface ReferenceLabel {
  readonly text: string;
  readonly name?: string;
}

/**
 * A reference as a card shows it. With a display name, the chip is in two parts: `@`, with a role
 * other than "person" after it (`@payer`), then the name. Without one, the `@id` alone, after
 * such a role (`payer: @KEN`). `referenceText` gives the reference as written.
 */
export function referenceLabel(ledger: Hueke, r: Reference): ReferenceLabel {
  const name = entityIndex(ledger).get(r.entity)?.displayName;
  const role = r.role === "person" ? "" : r.role;
  if (name !== undefined) return { text: `@${role}`, name };
  return { text: role === "" ? `@${r.entity}` : `${role}: @${r.entity}` };
}

/** The entities a posting names, or its transaction's when it names none. */
export function postingReferences(tx: Transaction, p: Posting): readonly Reference[] {
  return p.refs.length > 0 ? p.refs : tx.refs;
}

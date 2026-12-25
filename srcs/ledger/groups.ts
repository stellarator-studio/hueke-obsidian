// Group ledgers (hueke docs/core/group-ledgers.md): files of shared spending that a shared account
// refers to. Core converts each group transaction into one of this ledger; such a transaction
// carries `system:shared`, and its source is the group ledger's file.

import {
  compareTime,
  pairedPostings as pairsOf,
  timeOnAxis,
  type Axis,
  type Diagnostic,
  type GroupRow,
  type GroupLedger,
  Hueke,
  type Id,
  type ModuleData,
  type Posting,
  type Transaction,
} from "@hueke/hueke";
import { perLedger, perLedgerKey, transactionIndex } from "./memo";

type Time = Transaction["effective"];

/** The group ledger a transaction was converted from; none for any other transaction. */
export function groupOf(ledger: Hueke, tx: Transaction): GroupLedger | undefined {
  if (tx.origin !== undefined) return undefined;
  if (!tx.tags.some((t) => t.scope === "system" && t.ref.name === "shared")) return undefined;
  return ledger.groups.find((g) => g.path === tx.source);
}

/** The group ledger whose group is the tag `key`, `shared:<name>`; none for another tag. */
export const groupOfTag = (ledger: Hueke, key: string): GroupLedger | undefined =>
  ledger.groups.find((g) => `shared:${g.name}` === key);

/**
 * The rows of a group ledger's table in the order of their times, as far as each is written, in
 * Core's order of times; rows of one time stay in written order.
 */
export const groupRowsByTime = (g: GroupLedger): GroupRow[] =>
  [...g.rows].sort((a, b) => compareTime(a.effective, b.effective));

/** A day of the group table: the rows listed under it, each with its time of day if written. */
interface GroupDay {
  /** The day as written, such as `2026-10-18`; a time that is no single day, as written. */
  readonly day: string;
  readonly rows: readonly { readonly row: GroupRow; readonly clock?: string }[];
}

/**
 * The rows of a group ledger's table by day, in the order of `groupRowsByTime`: consecutive rows
 * of one day share it. The day and time of day are as written, without zones:
 * `2026-10-18T19:30` is listed under `2026-10-18` at `19:30`.
 */
export function groupDays(g: GroupLedger): GroupDay[] {
  const days: { day: string; rows: { row: GroupRow; clock?: string }[] }[] = [];
  for (const row of groupRowsByTime(g)) {
    // Without zones, as `withoutZones` in ./timeline, which imports this module.
    const written = row.effective.literal.replace(/\[[^\]]*\]/g, "");
    const match = /^(\d{4}-\d{2}-\d{2})(?:T(.+))?$/.exec(written);
    const day = match?.[1] ?? written;
    const clock = match?.[2];
    const item = clock === undefined ? { row } : { row, clock };
    const last = days.at(-1);
    if (last?.day === day) last.rows.push(item);
    else days.push({ day, rows: [item] });
  }
  return days;
}

/** Core's diagnostics on a group transaction of the group table: in its group ledger, within it. */
export function groupRowDiagnostics(
  diagnostics: readonly Diagnostic[],
  g: GroupLedger,
  row: GroupRow,
): Diagnostic[] {
  const { span } = row;
  if (!span) return [];
  return diagnostics.filter(
    (d) =>
      d.source === g.path &&
      d.span !== undefined &&
      d.span.start >= span.start &&
      d.span.start < span.end,
  );
}

/** Whether a module is a group ledger: its first record is a `module` declaration. */
export const isGroupModule = (module: ModuleData): boolean => module.items[0]?.kind === "module";

/**
 * The converted transaction an actual payment is shown with: the one whose money it replaced
 * (Core's `pays`), when it is in the ledger.
 */
export function pairedConverted(ledger: Hueke, tx: Transaction): Transaction | undefined {
  return tx.pays === undefined ? undefined : transactionIndex(ledger).get(tx.pays);
}

/** The actual payment that replaced a converted transaction's money (Core's `payment`). */
export function pairedPayment(ledger: Hueke, tx: Transaction): Transaction | undefined {
  return tx.payment === undefined ? undefined : transactionIndex(ledger).get(tx.payment);
}

/**
 * The transaction a card or a dialog shows for `tx`: an actual payment paired with a converted
 * transaction is shown as that one; any other transaction as itself.
 */
export const shownTransaction = (ledger: Hueke, tx: Transaction): Transaction =>
  pairedConverted(ledger, tx) ?? tx;

/**
 * A converted transaction with its actual payment as one: the converted transaction, with its
 * postings and then the payment's, those on the shared account one per commodity where the first
 * of them stands (Core's `pairedPostings`). Core gives the converted transaction the payment's
 * time. Any other transaction as it is.
 */
export function withPayment(ledger: Hueke, tx: Transaction): Transaction {
  const kept = merged(ledger);
  const known = kept.get(tx.id);
  if (known) return known;
  const payment = pairedPayment(ledger, tx);
  if (!payment || !groupOf(ledger, tx)) return tx;
  const one = { ...tx, postings: pairsOf(ledger, [...tx.postings, ...payment.postings]) };
  kept.set(tx.id, one);
  return one;
}

/** Each pair as one, by the converted transaction's ID, so a merged posting is one object. */
const merged = perLedger((): Map<Id, Transaction> => new Map());

/**
 * The one posting a pair has on the shared account in `p`'s commodity (Core's `pairedPostings`),
 * when `p` is one of a pair's postings there; the same object every time. None for any other
 * posting, which is shown as it is.
 */
export function shownPosting(ledger: Hueke, p: Posting): Posting | undefined {
  const [one] = pairsOf(ledger, [p]);
  return one === p ? undefined : one;
}

/** A posting's time on `axis`, in the transaction Core gives it, a pair's posting included. */
export function shownTime(ledger: Hueke, p: Posting, axis: Axis): Time | undefined {
  const tx = transactionIndex(ledger).get(p.transaction);
  return tx && timeOnAxis(tx, p, axis);
}

/**
 * Postings as one account's list shows them: the postings of a pair as `shownPosting` gives
 * them, so its postings on the shared account are one per commodity, a posting that behaves as
 * any other; each of them stands where its time on `axis` puts it (`shownTime`), after the
 * postings of the same time, whether the converted transaction's postings are listed or only
 * the payment's. Other postings as they are, in their order.
 */
export function pairedPostings(
  ledger: Hueke,
  postings: readonly Posting[],
  axis: Axis = "effective",
): Posting[] {
  const done = new Set<Posting>();
  const out: Posting[] = [];
  const moved: Posting[] = [];
  for (const p of postings) {
    const one = shownPosting(ledger, p);
    if (!one) out.push(p);
    else if (!done.has(one)) {
      done.add(one);
      moved.push(one);
    }
  }
  if (moved.length === 0) return out;
  const timeOf = (p: Posting): Time | undefined => shownTime(ledger, p, axis);
  for (const one of moved) {
    const time = timeOf(one);
    const at =
      time === undefined
        ? -1
        : out.findIndex((p) => {
            const t = timeOf(p);
            return t !== undefined && compareTime(t, time) > 0;
          });
    if (at < 0) out.push(one);
    else out.splice(at, 0, one);
  }
  return out;
}

/**
 * The ledger whose names the module at `source` is written with: this one for its own modules; for
 * a group ledger's, that group ledger by itself, as its accounts and entities are its own.
 * Undefined for a module of neither.
 */
export const ledgerOfModule = perLedgerKey((ledger: Hueke, source: string): Hueke | undefined => {
  if (ledger.modules.includes(source)) return ledger;
  for (const { path } of ledger.groups) {
    const own = new Hueke();
    for (const [at, module] of ledger.data) own.load(at, module);
    own.init(path);
    if (own.modules.includes(source)) return own;
  }
  return undefined;
});

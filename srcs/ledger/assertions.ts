// Balance assertions as the timelines show them: each with the transaction its pad generated, if
// any, and the diagnostics reported on it (hueke docs/core/balance.md).
//
// Core does not link a generated transaction to its Balance. It gives the transaction the
// Balance's source and point, and puts the padding on the asserted account in the asserted
// commodity. Pads at one point on one account in one commodity conflict and generate nothing, so
// those four find at most one transaction.

import {
  negateValue,
  query,
  sumValues,
  timeOnAxis,
  type Amount,
  type Balance,
  type Diagnostic,
  type Hueke,
  type Transaction,
} from "@hueke/hueke";
import { filtered, NO_FILTERS, type Filters } from "./filters";
import { perLedger } from "./memo";
import { obligationOf } from "./navigation";
import { postingRows } from "./rows";

/** Whether Core generated a transaction for a `pad` Balance: it carries `system:balance`. */
export function isPadTransaction(tx: Transaction): boolean {
  return tx.origin === undefined && tx.tags.some((t) => isPadTag(t.scope, t.ref.name));
}

const isPadTag = (scope: string, name: string): boolean => scope === "system" && name === "balance";

export interface Assertion {
  readonly balance: Balance;
  /** The local date of its point. */
  readonly date: string;
  /** The transaction its pad generated. */
  readonly padding?: Transaction;
  /** What Core reported on it, such as `balance.mismatch`. */
  readonly diagnostics: readonly Diagnostic[];
}

const key = (
  source: string | undefined,
  point: string,
  account: string,
  commodity: string,
): string => [source ?? "", point, account, commodity].join("\u0000");

/** The transactions pads generated, by the Balance each was generated for. */
const paddings = perLedger((ledger: Hueke): ReadonlyMap<Balance, Transaction> => {
  const generated = new Map<string, Transaction>();
  for (const tx of ledger.transactions) {
    if (!isPadTransaction(tx)) continue;
    for (const p of tx.postings)
      generated.set(key(tx.source, tx.effective.literal, p.account, p.amount.commodity), tx);
  }
  const out = new Map<Balance, Transaction>();
  for (const b of ledger.balances) {
    if (b.mode !== "pad") continue;
    const tx = generated.get(key(b.source, b.effective.literal, b.account, b.amount.commodity));
    if (tx) out.set(b, tx);
  }
  return out;
});

/**
 * The ledger's Balances for which `keep` holds, with their padding and diagnostics, in the
 * ledger's order of Balances. A diagnostic is the Balance's when Core reported it at the
 * Balance's place.
 */
export function assertions(
  ledger: Hueke,
  diagnostics: readonly Diagnostic[],
  keep: (b: Balance) => boolean,
): Assertion[] {
  const padded = paddings(ledger);
  return ledger.balances.filter(keep).map((balance) => {
    const padding = padded.get(balance);
    const own = diagnostics.filter(
      (d) =>
        d.source === balance.source && d.span !== undefined && d.span.start === balance.span?.start,
    );
    return {
      balance,
      date: balance.effective.localDate,
      ...(padding && { padding }),
      diagnostics: own,
    };
  });
}

/**
 * Whether a Balance's local date meets a time condition, as the postings of the same day would.
 * A date as of which, written as a day, holds up to that day. Any other time holds between the
 * first and the last day of the ledger's postings it matches on the effective axis: the plugin
 * does not read time text itself, and a Balance needs postings around it to tell anything.
 */
export function balanceTime(ledger: Hueke, f: Filters): (date: string) => boolean {
  const period = f.period.trim();
  const at = f.at.trim();
  if (period === "" && at === "") return () => true;
  if (period === "" && /^\d{4}-\d{2}-\d{2}$/.test(at)) return (date) => date <= at;
  let first: string | undefined;
  let last: string | undefined;
  const q = filtered(ledger, { ...NO_FILTERS, period, at, axis: "effective" });
  for (const r of postingRows(ledger, q.postings(), "effective")) {
    const date = timeOnAxis(r.transaction, r.posting, "effective").localDate;
    if (first === undefined || date < first) first = date;
    if (last === undefined || date > last) last = date;
  }
  return (date) => first !== undefined && last !== undefined && date >= first && date <= last;
}

/** Each Balance's place in the ledger's Balances, as links to one name it. */
export const balanceIndex = perLedger(
  (ledger: Hueke): ReadonlyMap<Balance, number> => new Map(ledger.balances.map((b, i) => [b, i])),
);

/**
 * A Balance's difference, as its card shows it: the padding its pad generated, on the asserted
 * account; when it fails, the recorded balance, plus the padding when it is written, minus the
 * asserted one, as Core's `balance.mismatch` reports it (hueke docs/core/balance.md): the
 * occurred postings on the account and under it up to its day, on the effective axis, limited to
 * its entity when it has one, except on an obligation, which an entity never narrows; otherwise
 * zero.
 */
export function assertionDifference(ledger: Hueke, a: Assertion): Amount {
  const { balance: b, padding } = a;
  const { commodity } = b.amount;
  const padded = padding?.postings.find(
    (p) => p.account === b.account && p.amount.commodity === commodity,
  );
  if (padded) return padded.amount;
  if (!a.diagnostics.some((d) => d.severity !== "info")) return { value: "0", commodity };
  let q = query(ledger).axis("effective").accounts(b.account).until(b.effective.literal);
  if (b.entity !== undefined && obligationOf(ledger, b.account) === undefined)
    q = q.entities(b.entity);
  const recorded = q
    .postings()
    .filter((p) => p.amount.commodity === commodity)
    .map((p) => p.amount.value);
  const written = b.pad?.commodity === commodity ? [b.pad.value] : [];
  return { value: sumValues([...recorded, ...written, negateValue(b.amount.value)]), commodity };
}

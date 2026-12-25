// Balance assertions as the timelines show them: each with the transaction its pad generated, if
// any, and the diagnostics reported on it (hueke docs/core/balance.md).
//
// Core does not link a generated transaction to its Balance. It gives the transaction the
// Balance's source and point, and puts the padding on the asserted account in the asserted
// commodity. Pads at one point on one account in one commodity conflict and generate nothing, so
// those four find at most one transaction.

import {
  balanceChecks,
  timeOnAxis,
  type Amount,
  type Balance,
  type BalanceCheck,
  type Diagnostic,
  type Hueke,
  type Transaction,
} from "@hueke/hueke";
import { filtered, NO_FILTERS, type Filters } from "./filters";
import { perLedger } from "./memo";
import { postingRows } from "./rows";
import { diagnosticsAt } from "./place";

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
    return {
      balance,
      date: balance.effective.localDate,
      ...(padding && { padding }),
      diagnostics: diagnosticsAt(diagnostics, balance.source, balance.span),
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

/** Each Balance's check by Core (`balanceChecks`), which gives them in the ledger's order. */
const checks = perLedger((ledger: Hueke): ReadonlyMap<Balance, BalanceCheck> => {
  const found = balanceChecks(ledger);
  return new Map(ledger.balances.flatMap((b, i) => (found[i] ? [[b, found[i]] as const] : [])));
});

/** Core's check of a Balance of the ledger. */
export function balanceCheck(ledger: Hueke, balance: Balance): BalanceCheck | undefined {
  return checks(ledger).get(balance);
}

/**
 * Whether it does not hold, or its pad could not be checked, by Core's check of it: a warning on
 * something else written there, such as its metadata, is no failure.
 */
export function assertionFailed(ledger: Hueke, a: Assertion): boolean {
  const status = checks(ledger).get(a.balance)?.status;
  return status === "mismatch" || status === "unchecked";
}

/**
 * A Balance's difference, as its card shows it, from Core's check of it (hueke
 * docs/core/balance.md, "Balance checks"): the padding its pad generated, on the asserted
 * account; zero when it holds; otherwise the recorded balance, plus the padding written, minus
 * the asserted one, as `balance.mismatch` reports it.
 */
export function assertionDifference(ledger: Hueke, a: Assertion): Amount {
  const found = checks(ledger).get(a.balance);
  if (found?.padding) return found.padding;
  if (!found || found.status === "holds")
    return { value: "0", commodity: a.balance.amount.commodity };
  return found.difference;
}

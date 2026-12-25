// What the account dialog shows about one account: Core's account as it is (hueke
// docs/core/accounts.md), where it is declared, the metadata keys its postings show, and the
// diagnostics on its declaration. Also the metadata a posting card shows for those keys,
// and how often each account is written.

import type { Account, Diagnostic, Hueke, Posting, Transaction } from "@hueke/hueke";
import { accountIndex, perLedger } from "./memo";
import { byUse, writtenCounts } from "./order";
import { accountPlace, diagnosticsAt, type Place } from "./place";

/**
 * The metadata key that names the keys an account's postings show, by the convention Core's CLI
 * specifies (hueke docs/cli.md, "Metadata columns").
 */
const VIEW_META = "view_meta";

interface AccountDetails {
  readonly account: Account;
  /** Where it is declared; absent for an account used without a declaration. */
  readonly place?: Place;
  /** The keys its `view_meta` names, in order; empty without one. */
  readonly viewMeta: readonly string[];
  /** The diagnostics Core reports on its declaration. */
  readonly diagnostics: readonly Diagnostic[];
}

/** The details of an account of the ledger, or undefined when the ledger has no such account. */
export function accountDetails(
  ledger: Hueke,
  diagnostics: readonly Diagnostic[],
  id: string,
): AccountDetails | undefined {
  const account = accountIndex(ledger).get(id);
  if (!account) return undefined;
  const place = accountPlace(ledger, account);
  return {
    account,
    ...(place && { place }),
    viewMeta: viewMetaKeys(account),
    diagnostics: place ? diagnosticsAt(diagnostics, place.source, account.span) : [],
  };
}

/**
 * The keys an account's `view_meta` names (`;; view_meta: summary,memo`): comma-separated, each
 * trimmed, without empty or repeated keys. Only the account's own declaration counts, not those of
 * the accounts above it, by the convention Core's CLI specifies (hueke docs/cli.md, "Metadata
 * columns").
 */
export function viewMetaKeys(account: Account | undefined): string[] {
  if (!account || !Object.hasOwn(account.meta, VIEW_META)) return [];
  const value = account.meta[VIEW_META] ?? "";
  return [
    ...new Set(
      value
        .split(",")
        .map((k) => k.trim())
        .filter((k) => k !== ""),
    ),
  ];
}

/** The `view_meta` keys of an account of the ledger by its ID; empty when it has none. */
export function accountViewMeta(ledger: Hueke, id: string): string[] {
  return viewMetaKeys(accountIndex(ledger).get(id));
}

/** One metadata value a card shows. */
interface MetaField {
  readonly key: string;
  readonly value: string;
}

/**
 * The values of `keys` for a posting, in order: the posting's own, else its transaction's (hueke
 * docs/core/query.md, "Matched postings"). A key with neither is left out.
 */
export function metaFields(
  tx: Transaction,
  posting: Posting,
  keys: readonly string[],
): MetaField[] {
  // Own keys only: a key such as `constructor` is not one an object inherits.
  const own = (meta: Readonly<Record<string, string>>, key: string): string | undefined =>
    Object.hasOwn(meta, key) ? meta[key] : undefined;
  return keys.flatMap((key) => {
    const value = own(posting.meta, key) ?? own(tx.meta, key);
    return value === undefined ? [] : [{ key, value }];
  });
}

/** The ledger's accounts, with how many postings are written on each, those used most first. */
export const accountsByUse = perLedger(
  (ledger: Hueke): readonly { readonly account: Account; readonly count: number }[] => {
    const counts = writtenCounts(
      ledger,
      () => [],
      (p) => [p.account],
    );
    return byUse(
      ledger.accounts.map((account) => ({ account, count: counts.get(account.id) ?? 0 })),
      (x) => x.account.id,
    );
  },
);

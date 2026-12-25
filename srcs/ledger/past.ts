// The descriptions a ledger's transactions were written with, and what one written again starts
// from: the last transaction of the same description, as a copy of it would.

import { compareTime, type Hueke, type PostingData, type Transaction } from "@hueke/hueke";
import { perLedger } from "./memo";
import { obligationOf } from "./navigation";
import { ruleOf } from "./periods";
import { isRefundKey } from "./refunds";
import { isFundingAccount } from "./sides";
import { tagKey } from "./tags";
import { isWritable } from "./write";

/** The transactions of one description, the latest first; of the same time, the one written last. */
type Past = readonly [Transaction, ...Transaction[]];

/**
 * Whether a transaction is one to write again: written here, with postings, and not cancelled. Nor
 * one that belongs with another record, which a new one would be added to or taken for: a refund,
 * the payment of a group transaction, a period of a rule, or one on an obligation, a single debt.
 */
const isRepeatable = (ledger: Hueke, tx: Transaction): boolean =>
  isWritable(ledger, tx) &&
  tx.postings.length > 0 &&
  tx.occurrence !== "cancelled" &&
  tx.pays === undefined &&
  !tx.tags.some((x) => isRefundKey(tagKey(x))) &&
  !tx.postings.some((p) => obligationOf(ledger, p.account) !== undefined) &&
  !ruleOf(ledger, tx);

/** The descriptions of the ledger's transactions, those used most first, then the latest. */
export const pastDescriptions = perLedger((ledger: Hueke): ReadonlyMap<string, Past> => {
  const found = new Map<string, [Transaction, ...Transaction[]]>();
  const latest = [...ledger.transactions]
    .reverse()
    .sort((a, b) => compareTime(b.effective, a.effective));
  for (const tx of latest) {
    const text = tx.description?.trim() ?? "";
    if (text === "" || !isRepeatable(ledger, tx)) continue;
    const same = found.get(text);
    if (same) same.push(tx);
    else found.set(text, [tx]);
  }
  return new Map([...found].sort(([, a], [, b]) => b.length - a.length));
});

/** A posting to write again, on the same account or on the one chosen in its place. */
interface PastPosting {
  readonly from: PostingData;
  readonly account: string;
}

/**
 * The transaction to start from with `accounts` chosen already: the latest that has them all;
 * else the latest, with the one account chosen in place of its own where both are the only one
 * that holds one's funds. Without either, its postings are left out: they are not what was chosen.
 */
export function pastFor(
  ledger: Hueke,
  past: Past,
  accounts: readonly string[],
): { readonly transaction: Transaction; readonly postings?: readonly PastPosting[] } {
  const written = (tx: Transaction): readonly PostingData[] => tx.origin?.postings ?? [];
  const same = past.find((tx) => accounts.every((a) => written(tx).some((p) => p.account === a)));
  if (same)
    return {
      transaction: same,
      postings: written(same).map((from) => ({ from, account: from.account })),
    };
  const [transaction] = past;
  const [account = ""] = accounts;
  const funds = written(transaction).filter((p) => isFundingAccount(ledger, p.account));
  if (accounts.length !== 1 || !isFundingAccount(ledger, account) || funds.length !== 1)
    return { transaction };
  return {
    transaction,
    postings: written(transaction).map((from) => ({
      from,
      account: from === funds[0] ? account : from.account,
    })),
  };
}

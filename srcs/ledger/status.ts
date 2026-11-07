// The state of a transaction or posting: cleared, not yet cleared, planned or cancelled.

import type { Posting, Transaction } from "@hueke/hueke";

export type StatusKind = "cleared" | "pending" | "planned" | "cancelled";

/** The state shown for a transaction, or for one of its postings. */
export function statusOf(tx: Transaction, p?: Posting): StatusKind {
  if (tx.occurrence === "planned") return "planned";
  if (tx.occurrence === "cancelled") return "cancelled";
  return (p ?? tx).status === "cleared" ? "cleared" : "pending";
}

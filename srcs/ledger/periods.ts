// The periods of schedules and installment plans (hueke docs/core/schedules.md): which transactions
// they are, and those Core posts by itself, of which nothing is written. Draws nothing.

import type { Hueke, Installment, Schedule, Transaction } from "@hueke/hueke";

/** Whether Core posted a transaction for a period nothing is written for. */
export const isPosted = (tx: Transaction): boolean =>
  tx.origin === undefined &&
  tx.tags.some(
    (g) => g.scope === "system" && (g.ref.name === "schedule" || g.ref.name === "installment"),
  );

/** What a transaction is a period of: the schedule or installment plan, and the period. */
export type Rule =
  | { readonly kind: "schedule"; readonly record: Schedule; readonly period: string }
  | { readonly kind: "installment"; readonly record: Installment; readonly period: string };

/** The rule a transaction is a period of, whether Core posted it or it is written; else none. */
export function ruleOf(ledger: Hueke, tx: Transaction): Rule | undefined {
  const slash = tx.id.indexOf("/");
  if (slash < 1) return undefined;
  const name = tx.id.slice(0, slash);
  const period = tx.id.slice(slash + 1);
  const schedule = ledger.schedules.find((x) => x.id === name);
  if (schedule) return { kind: "schedule", record: schedule, period };
  const plan = ledger.installments.find((x) => x.id === name);
  return plan && { kind: "installment", record: plan, period };
}

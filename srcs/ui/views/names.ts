// What the views call things in the interface language: periods, statements, and the types of accounts
// and of metadata keys.

import type { AccountType, MetadataType } from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import type { PeriodLength } from "../../ledger/buckets";

/**
 * A period's name, from Core's label: "2026 年", "2026 年第 3 季", "2026 年 11 月", "2026 年第 46
 * 禮拜" in the interface language. A month is written as the calendar's title writes it.
 */
export function periodName(bucket: PeriodLength, label: string): string {
  const year = label.slice(0, 4);
  switch (bucket) {
    case "year":
      return t("period.year", { year });
    case "quarter":
      return t("period.quarter", { year, quarter: String(Number(label.slice(6))) });
    case "month":
      return t("calendar.month", { year, month: String(Number(label.slice(5, 7))) });
    case "week":
      return t("period.week", { year, week: String(Number(label.slice(6))) });
  }
}

/**
 * The name of a cycle's period, from Core's label: its month as `periodName` writes it
 * (`2026-03`), and from the second period of a month on, its place there too (`2026-03/2`).
 */
export function labelName(label: string): string {
  const [own = "", n] = label.split("/");
  const month = periodName("month", own);
  return n === undefined ? month : t("period.inMonth", { month, n });
}

/** A statement's name: its period's, as the overview names periods, as a statement. */
export const statementName = (label: string): string =>
  t("statement.name", { period: labelName(label) });

/** The name of each account type. */
export const ACCOUNT_TYPES: Readonly<Record<AccountType, MessageKey>> = {
  asset: "accountInfo.type.asset",
  liability: "accountInfo.type.liability",
  equity: "accountInfo.type.equity",
  income: "accountInfo.type.income",
  expense: "accountInfo.type.expense",
  shared: "accountInfo.type.shared",
};

/** The name of each type of a key's values. */
export const METADATA_TYPE_NAMES: Readonly<Record<MetadataType, MessageKey>> = {
  date: "metadataInfo.type.date",
  number: "metadataInfo.type.number",
  file: "metadataInfo.type.file",
  url: "metadataInfo.type.url",
  choice: "metadataInfo.type.choice",
};

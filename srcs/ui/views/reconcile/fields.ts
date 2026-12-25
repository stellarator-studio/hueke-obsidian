// The fields over a reconciliation, laid out as the transaction form's: each with its name right
// above its value. The date as of which is the first of them, in the list of accounts, on one
// account and over the obligations alike.

import { t } from "../../../i18n";
import { datesWithTransactions, lastDayOf, quickTimes, todayIn } from "../../../ledger/calendar";
import { createDiv } from "../../dom";
import { formField, formRow } from "../forms/foot";
import type { PageContext } from "../context";
import { dateField } from "../pickers/date";

/** The date as of which: the local date kept, "" for today, and how to change it. */
export interface AsOf {
  readonly at: string;
  readonly set: (at: string) => void;
}

/** Draws the row of fields with the date as of which in it; returns the row, for the others. */
export function asOfFields(c: PageContext, el: HTMLElement, o: AsOf): HTMLElement {
  const row = formRow(createDiv(el, { cls: "hueke-form hueke-reconcile-fields" }));
  const field = formField(row, t("filter.at"));
  const now = todayIn(c.ledger);
  const shown = o.at === "" ? now : o.at;
  let typed = shown;
  dateField(createDiv(field.row, { cls: "hueke-form-date" }), {
    value: shown,
    placeholder: now,
    weekStart: c.ledger.settings.weekStart,
    label: t("filter.at"),
    today: () => now,
    quick: () =>
      quickTimes(c.ledger, now)
        .filter((q) => q.key === "today")
        .map((q) => [t(`date.${q.key}`), q.value] as const),
    marked: datesWithTransactions(c.ledger),
    onInput: (value) => {
      typed = value;
    },
    note: (value) =>
      value.trim() === "" || lastDayOf(value) !== undefined
        ? undefined
        : { text: t("form.unreadable"), error: true },
    onCommit: () => {
      // A month or a year is its last day; emptied, today.
      const at = typed.trim() === "" ? now : lastDayOf(typed);
      if (at === undefined || at === shown) return;
      // Today is kept as none, so the view goes on with the days.
      o.set(at === now ? "" : at);
    },
  });
  return row;
}

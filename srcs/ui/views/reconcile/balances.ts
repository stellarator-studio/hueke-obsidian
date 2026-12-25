// The reconcile tab's Balance records: the accounts whose Balance assertions have a problem as of
// the date, and folded, those whose assertions have none; on an account, all its Balance
// assertions up to the date on a timeline.

import { t } from "../../../i18n";
import { assertionDifference } from "../../../ledger/assertions";
import { balanceRecords, type BalanceRecords } from "../../../ledger/balance-records";
import { todayIn } from "../../../ledger/calendar";
import { byDate, newestFirst } from "../../../ledger/timeline";
import { accountMarker } from "../../../ledger/tree";
import { activatable, createDiv, createEl, createSpan } from "../../dom";
import { calendarLink } from "../../host";
import type { PageContext, TabOrder } from "../context";
import { amountText } from "../controls";
import { assertionCard } from "../feed";
import { cardOnTimeline, dayMarker, lazyDays, timeline } from "../timeline";
import { TimelineState, type TimelineSaved } from "../timeline-state";
import { asOfFields, type AsOf } from "./fields";

export class BalanceRecordsView {
  /** Whether the accounts with no problem are listed; not saved. */
  #open = false;
  /** An account's timeline; it has no conditions. */
  readonly #timeline = new TimelineState([]);

  get order(): TabOrder {
    return this.#timeline.order;
  }

  parse(state: Readonly<Record<string, unknown>>): TimelineSaved {
    return this.#timeline.parse(state);
  }

  save(): TimelineSaved {
    return this.#timeline.save();
  }

  restore(state: TimelineSaved): void {
    this.#timeline.restore(state);
  }

  /** Starts the timeline from its first step, for another account. */
  restart(): void {
    this.#timeline.restart();
  }

  /** The accounts. */
  list(
    c: PageContext,
    el: HTMLElement,
    o: AsOf & { readonly choose: (account: string) => void },
  ): void {
    asOfFields(c, el, o);
    const all = recordsAt(c, o.at);
    if (all.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("reconcile.balances.none") });
      return;
    }
    const failed = all.filter((r) => r.failed.length > 0);
    const fine = all.filter((r) => r.failed.length === 0);
    if (failed.length === 0)
      createDiv(el, { cls: "hueke-empty", text: t("reconcile.balances.clear") });
    else {
      const section = createDiv(el, { cls: "hueke-section" });
      createEl(section, "h4", { text: t("reconcile.todo") });
      for (const r of failed) accountRow(c, section, r, o.choose);
    }
    if (fine.length === 0) return;
    const fold = createEl(el, "details", { cls: "hueke-reconcile-group" });
    fold.open = this.#open;
    const name = createEl(fold, "summary", { text: t("reconcile.balances.fine") });
    createSpan(name, { cls: "hueke-catalog-note", text: `(${String(fine.length)})` });
    for (const r of fine) accountRow(c, fold, r, o.choose);
    fold.addEventListener("toggle", () => {
      this.#open = fold.open;
    });
  }

  /**
   * All the Balance assertions of one account, scrolled to `focus`, by its place in the ledger's
   * Balances; `onFocused` is called once that was tried, whether it was there or not.
   */
  account(
    c: PageContext,
    el: HTMLElement,
    account: string,
    o: AsOf & { readonly focus?: number; readonly onFocused?: () => void },
  ): void {
    asOfFields(c, el, o);
    const all = recordsAt(c, o.at).find((r) => r.account === account)?.all ?? [];
    if (all.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("reconcile.balances.none") });
      o.onFocused?.();
      return;
    }
    const section = createDiv(el, { cls: "hueke-section" });
    const head = createEl(section, "h4", { text: t("reconcile.view.balances") });
    createSpan(head, { cls: "hueke-catalog-note", text: `(${String(all.length)})` });
    const line = timeline(section);
    const days = this.order.get() === "desc" ? newestFirst(byDate(all)) : byDate(all);
    const reveal = lazyDays(
      line,
      days,
      (day) => {
        dayMarker(line, day.date, undefined, (d) => {
          c.open(calendarLink(d));
        });
        for (const a of day.items) assertionCard(c, line, a, { details: true });
      },
      this.#timeline.lazy,
    );
    if (o.focus === undefined) return;
    const target = c.ledger.balances[o.focus];
    // Drawing the days up to its day first, if they are not yet.
    const index = days.findIndex((d) => d.items.some((a) => a.balance === target));
    if (index === -1) {
      o.onFocused?.();
      return;
    }
    reveal(index);
    cardOnTimeline(line, `[data-balance="${String(o.focus)}"]`, () => {
      o.onFocused?.();
    });
  }
}

const recordsAt = (c: PageContext, at: string): BalanceRecords[] =>
  balanceRecords(c.ledger, c.diagnostics, at === "" ? todayIn(c.ledger) : at);

/**
 * An account: its name over how many of its Balances have a problem, how many it has and the
 * day of the last; with a problem, the day and the difference of the last such at the end.
 */
function accountRow(
  c: PageContext,
  el: HTMLElement,
  r: BalanceRecords,
  choose: (account: string) => void,
): void {
  const row = createDiv(el, { cls: "hueke-reconcile-account hueke-link" });
  activatable(row, () => {
    choose(r.account);
  });
  const text = createDiv(row, { cls: "hueke-reconcile-what" });
  const name = createDiv(text, { cls: "hueke-reconcile-name" });
  createSpan(name, { cls: `hueke-tree-marker hueke-type-${accountMarker(c.ledger, r.account)}` });
  createSpan(name, { text: r.account });
  const note = createDiv(text, { cls: "hueke-reconcile-note" });
  if (r.failed.length > 0) {
    createSpan(note, {
      cls: "hueke-error",
      text: t("reconcile.balances.failed", { count: r.failed.length }),
    });
    note.append(" · ");
  }
  note.append(t("reconcile.balances.count", { count: r.all.length }));
  const last = r.all.at(-1);
  if (last) note.append(` · ${t("reconcile.balances.last", { date: last.date })}`);
  const problem = r.failed.at(-1);
  if (!problem) return;
  const figures = createDiv(row, { cls: "hueke-tree-amounts" });
  createDiv(figures, {
    cls: "hueke-reconcile-note",
    text: `${problem.date} ${t("reconcile.difference")}`,
  });
  amountText(figures, c.show, assertionDifference(c.ledger, problem), problem.balance.account, {
    tag: "div",
    cls: "hueke-amount",
  });
}

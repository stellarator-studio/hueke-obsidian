// The reconcile tab with no account chosen: every asset and liability account, in three groups by
// where it stands as of the date: something left to do, reconciled, and never reconciled. The last
// two are folded. Each account says in a few words what is left, with its balance in the books at
// the end, to be held against the bank's; it opens its reconciliation.

import type { Amount, Hueke } from "@hueke/hueke";
import { t } from "../../../i18n";
import { todayIn } from "../../../ledger/calendar";
import { accountBalances } from "../../../ledger/dashboard";
import { NO_FILTERS } from "../../../ledger/filters";
import { standings, type Standing, type StandingState } from "../../../ledger/reconciliation";
import { accountMarker } from "../../../ledger/tree";
import { activatable, createDiv, createEl, createSpan } from "../../dom";
import { amountText } from "../controls";
import type { PageContext } from "../context";
import { statementName } from "./account";
import { asOfFields, type AsOf } from "./fields";

const GROUPS: readonly StandingState[] = ["todo", "done", "never"];

export class ReconcileList {
  /** The groups opened, beside what is left to do, which always is; not saved. */
  readonly #open = new Set<StandingState>();

  render(
    c: PageContext,
    el: HTMLElement,
    o: AsOf & { readonly choose: (account: string) => void },
  ): void {
    const { ledger } = c;
    asOfFields(c, el, o);
    const at = o.at === "" ? todayIn(ledger) : o.at;
    // Core reads the date first, so one it cannot read is told instead of matching nothing.
    const books = balancesAt(ledger, at);
    const all = standings(ledger, at);
    if (all.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("reconcile.none") });
      return;
    }
    for (const state of GROUPS) {
      const own = all.filter((s) => s.state === state);
      if (state === "todo") {
        if (own.length === 0) createDiv(el, { cls: "hueke-empty", text: t("reconcile.clear") });
        else {
          const section = createDiv(el, { cls: "hueke-section" });
          createEl(section, "h4", { text: t("reconcile.todo") });
          for (const s of own) accountRow(c, section, s, books, o.choose);
        }
        continue;
      }
      if (own.length === 0) continue;
      const fold = createEl(el, "details", { cls: "hueke-reconcile-group" });
      fold.open = this.#open.has(state);
      const name = createEl(fold, "summary", { text: t(`reconcile.${state}`) });
      createSpan(name, { cls: "hueke-catalog-note", text: `(${String(own.length)})` });
      for (const s of own) accountRow(c, fold, s, books, o.choose);
      fold.addEventListener("toggle", () => {
        if (fold.open) this.#open.add(state);
        else this.#open.delete(state);
      });
    }
  }
}

/** Every account's balance in the books as of `at`, sub-accounts included, as reconciled. */
function balancesAt(ledger: Hueke, at: string): ReadonlyMap<string, readonly Amount[]> {
  return new Map(
    accountBalances(ledger, { ...NO_FILTERS, at }, at).map((r) => [r.account, r.amounts]),
  );
}

/** An account: its name over what is left to do on it, and its balance in the books. */
function accountRow(
  c: PageContext,
  el: HTMLElement,
  s: Standing,
  books: ReadonlyMap<string, readonly Amount[]>,
  choose: (account: string) => void,
): void {
  const row = createDiv(el, { cls: "hueke-reconcile-account hueke-link" });
  activatable(row, () => {
    choose(s.account);
  });
  const text = createDiv(row, { cls: "hueke-reconcile-what" });
  const name = createDiv(text, { cls: "hueke-reconcile-name" });
  createSpan(name, {
    cls: `hueke-tree-marker hueke-type-${accountMarker(c.ledger, s.account)}`,
  });
  createSpan(name, { text: s.account });
  const note = createDiv(text, { cls: "hueke-reconcile-note" });
  const parts = [
    ...(s.failed ? [{ text: t("reconcile.failed"), cls: "hueke-error" }] : []),
    ...(s.statement !== undefined ? [{ text: statementName(s.statement), cls: "" }] : []),
    ...(s.held !== undefined ? [{ text: t("reconcile.held", { date: s.held }), cls: "" }] : []),
    ...(s.uncleared > 0
      ? [{ text: t("reconcile.uncleared", { count: s.uncleared }), cls: "" }]
      : []),
  ];
  parts.forEach((p, i) => {
    if (i > 0) note.append(" · ");
    createSpan(note, { cls: p.cls, text: p.text });
  });
  if (parts.length === 0) note.remove();
  const figures = createDiv(row, { cls: "hueke-tree-amounts" });
  for (const a of books.get(s.account) ?? [])
    amountText(figures, c.show, a, s.account, { tag: "div", cls: "hueke-amount" });
}

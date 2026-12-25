// The obligations of the reconcile tab (`obligations`), as of the tab's date, grouped by entity, as
// a tree: each entity with the total left of its obligations, opening to them, one a row: when it
// began and what about, as its first transaction says, whether it is settled, and what is left. An
// obligation with several entities is under each; the most recent first. Their conditions: the
// accounts, the entities, settled ones, and display names. A click on an obligation opens its
// linked records, its payment history among them.

import { t } from "../../../i18n";
import { todayIn } from "../../../ledger/calendar";
import {
  filtersFrom,
  list,
  onlyConditions,
  type Condition,
  type Filters,
} from "../../../ledger/filters";
import { shownName } from "../../../ledger/format";
import { obligationRows, obligationsByEntity, type Obligation } from "../../../ledger/obligations";
import { linkedSubject } from "../../../ledger/linked";
import { savedObject } from "../../../ledger/saved";
import { dateOf, zonesOf } from "../../../ledger/timeline";
import { activatable, createDiv, createSpan } from "../../dom";
import { amountText, zoneChip } from "../controls";
import { keptConditions } from "../conditions";
import { transactionTitle } from "../feed";
import { twisty } from "../tree";
import type { PageContext } from "../context";
import { asOfFields, type AsOf } from "./fields";

const CONDITIONS: readonly Condition[] = ["accounts", "who", "all", "names"];

/** What is saved of them. */
export interface ObligationsState {
  readonly filters: Filters;
}

export class ObligationsList {
  /** The entities whose obligations are shown; "" for obligations with no entity. Not saved. */
  readonly #open = new Set<string>();

  readonly conditions = keptConditions(CONDITIONS);

  parse(state: unknown): ObligationsState {
    return { filters: onlyConditions(filtersFrom(savedObject(state).filters), CONDITIONS) };
  }

  save(): ObligationsState {
    return { filters: this.conditions.get() };
  }

  restore(state: ObligationsState): void {
    this.conditions.set(state.filters);
  }

  render(c: PageContext, el: HTMLElement, o: AsOf): void {
    const { ledger, show } = c;
    asOfFields(c, el, o);
    const at = o.at === "" ? todayIn(ledger) : o.at;
    const rows = obligationRows(ledger, {
      accounts: list(this.conditions.get().accounts),
      entities: list(this.conditions.get().who),
      at,
      all: this.conditions.get().all,
    });
    if (rows.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("obligations.empty") });
      return;
    }
    const name = shownName(ledger, this.conditions.get().names);
    const tree = createDiv(el, { cls: "hueke-tree hueke-obligation-tree" });
    for (const g of obligationsByEntity(ledger, rows, list(this.conditions.get().who))) {
      const key = g.entity ?? "";
      const wrap = createDiv(tree, { cls: "hueke-tree-node" });
      const row = createDiv(wrap, { cls: "hueke-tree-row hueke-depth-1 is-clickable" });
      const drawTwisty = twisty(
        createSpan(row, { cls: "hueke-tree-twisty hueke-tree-toggle" }),
        row,
      );
      const label = createDiv(row, { cls: "hueke-tree-label" });
      createSpan(label, {
        cls: g.entity === null ? "hueke-tree-name hueke-sub" : "hueke-tree-name",
        text: g.entity === null ? t("obligations.noEntity") : name.entity(g.entity),
      });
      createSpan(label, {
        cls: "hueke-catalog-note",
        text: `(${String(g.obligations.length)})`,
      });
      const figures = createDiv(row, { cls: "hueke-tree-amounts" });
      // The total and what is left of each in the ledger's signs alike, whichever root the obligation
      // is under: what is owed to you is positive.
      for (const a of g.total)
        amountText(figures, show, a, undefined, { tag: "div", cls: "hueke-amount" });
      // Opening or closing draws or removes only this entity's obligations, so the view stays put.
      let children: HTMLElement | undefined;
      const draw = (): void => {
        const open = this.#open.has(key);
        drawTwisty(open);
        if (open && !children) {
          children = createDiv(wrap, { cls: "hueke-tree-children" });
          for (const o of g.obligations) obligationRow(c, children, o);
        } else if (!open && children) {
          children.remove();
          children = undefined;
        }
      };
      activatable(
        row,
        () => {
          if (this.#open.has(key)) this.#open.delete(key);
          else this.#open.add(key);
          draw();
        },
        "button",
      );
      draw();
    }
  }
}

/**
 * One obligation, which opens its linked records. Its own name, the last part of its account, is
 * never shown.
 */
function obligationRow(c: PageContext, el: HTMLElement, o: Obligation): void {
  const { ledger, show } = c;
  const { date, transaction, posting } = o.first;
  const row = createDiv(el, { cls: "hueke-tree-row hueke-obligation-row is-clickable" });
  activatable(row, () => {
    c.popup({ kind: "linked", subject: linkedSubject(ledger, transaction, [posting]) });
  });
  const text = createDiv(row, { cls: "hueke-tree-label" });
  for (const zone of zonesOf(date, ledger.settings.timezone)) zoneChip(text, zone);
  createSpan(text, { cls: "hueke-obligation-date", text: dateOf(date) });
  const title = transactionTitle(ledger, transaction);
  createSpan(text, {
    cls: `hueke-obligation-description${title === "" ? " is-untitled" : ""}`,
    text: title || t("transaction.untitled"),
  });
  createSpan(text, {
    cls: `hueke-chip hueke-obligation-state${o.settled ? " is-settled" : ""}`,
    text: t(o.settled ? "obligation.settled" : "obligation.open"),
  });
  const figures = createDiv(row, { cls: "hueke-tree-amounts" });
  for (const a of o.remaining)
    amountText(figures, show, a, undefined, { tag: "div", cls: "hueke-amount" });
}

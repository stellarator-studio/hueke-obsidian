// The obligations tab: obligations (`obligations`) grouped by entity, as a tree: each entity with
// the total of its obligations' postings, opening to those postings; an obligation with several
// entities is under each; the most recent first. Its conditions: the accounts, the entities, the
// date as of which, settled ones, and display names. A click on a posting opens its transaction; on
// its title, its obligation's linked records.

import { t } from "../../i18n";
import {
  filtersFrom,
  list,
  onlyConditions,
  type Condition,
  type Filters,
} from "../../ledger/filters";
import { shownName } from "../../ledger/format";
import { obligationRows, obligationsByEntity } from "../../ledger/obligations";
import { obligationOf } from "../../ledger/navigation";
import { linkedSubject } from "../../ledger/linked";
import { savedObject } from "../../ledger/saved";
import { dateOf, timeOf, zonesOf } from "../../ledger/timeline";
import { activatable, createDiv, createSpan } from "../dom";
import { amountText, zoneChip } from "./controls";
import { keptConditions } from "./conditions";
import { transactionTitle } from "./feed";
import { twisty } from "./tree";
import type { PageContext, PageTab } from "./page";

const CONDITIONS: readonly Condition[] = ["accounts", "who", "at", "all", "names"];

interface ObligationsState {
  readonly filters: Filters;
}

export class ObligationsTab implements PageTab<ObligationsState> {
  /** The entities whose postings are shown; "" for obligations with no entity. Not saved. */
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

  render(c: PageContext, el: HTMLElement): void {
    const { ledger, show } = c;
    const at = this.conditions.get().at.trim();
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
        text: `(${String(g.postings.length)})`,
      });
      const figures = createDiv(row, { cls: "hueke-tree-amounts" });
      // The total and its postings in the ledger's signs alike, whichever root the obligation
      // is under: what is owed to you is positive.
      for (const a of g.total) amountText(figures, show, a, undefined, { tag: "div" });
      // Opening or closing draws or removes only this entity's postings, so the view stays put.
      let children: HTMLElement | undefined;
      const draw = (): void => {
        const open = this.#open.has(key);
        drawTwisty(open);
        if (open && !children) {
          children = createDiv(wrap, { cls: "hueke-tree-children" });
          for (const p of g.rows) {
            const line = createDiv(children, {
              cls: "hueke-tree-row hueke-obligation-posting is-clickable",
            });
            activatable(line, () => {
              c.popup({ kind: "transaction", id: p.transaction.id });
            });
            const text = createDiv(line, { cls: "hueke-tree-label" });
            // Its zone when not the ledger's, the date, and after it, smaller, the time when one
            // is written.
            for (const zone of zonesOf(p.date, c.ledger.settings.timezone)) zoneChip(text, zone);
            const when = createSpan(text, { cls: "hueke-obligation-date", text: dateOf(p.date) });
            const time = timeOf(p.date);
            if (time !== undefined) createSpan(when, { cls: "hueke-obligation-time", text: time });
            // The title opens the obligation's linked records, its payment history among them;
            // the rest of the row, the transaction. The obligation's own name is never shown. A
            // posting on the obligation account itself, which Core reports, is on no obligation:
            // its title opens nothing more.
            const obligation = obligationOf(ledger, p.posting.account);
            const title = createSpan(text, {
              cls: "hueke-obligation-description",
              text: transactionTitle(ledger, p.transaction),
            });
            if (obligation !== undefined) {
              title.classList.add("hueke-link");
              title.setAttribute("title", t("obligation.history"));
              title.addEventListener("click", (ev) => {
                ev.stopPropagation();
                c.popup({
                  kind: "linked",
                  subject: linkedSubject(ledger, p.transaction, [p.posting]),
                });
              });
            }
            amountText(line, show, p.posting.amount, undefined, {
              tag: "div",
              cls: "hueke-tree-amounts",
            });
          }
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

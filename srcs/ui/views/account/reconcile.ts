// The account tab's reconcile mode: one account's reconciliation (`reconcile`) in one commodity at
// a time: opening, the postings since the last Balance, closing, the asserted amount and the
// difference, then the postings not yet cleared. The account is the tab's; under its
// breadcrumb, a tab for each commodity when there are several. The view's sort button sets the
// order of the dates. Its one condition is the date as of which, its own. A click on a posting
// opens its transaction.

import {
  compareValues,
  reconcile,
  sumValues,
  type Amount,
  type Hueke,
  type Id,
  type Posting,
  type ReconcileView,
} from "@hueke/hueke";
import { t } from "../../../i18n";
import { today } from "../../../ledger/calendar";
import { filtersFrom, onlyConditions, type Condition, type Filters } from "../../../ledger/filters";
import { postingIndex } from "../../../ledger/memo";
import { postingRows, type PostingRow } from "../../../ledger/rows";
import { savedObject } from "../../../ledger/saved";
import { statusOf } from "../../../ledger/status";
import { createDiv, createEl } from "../../dom";
import { amountsCell, table, tabStrip } from "../controls";
import { orderFrom, type Order, type PageContext, type TabOrder } from "../page";
import { keptConditions } from "../conditions";
import { statusIcon } from "../status";

const CONDITIONS: readonly Condition[] = ["at"];

export interface ReconcileState {
  readonly filters: Filters;
  /** The commodity shown; "" for the first. */
  readonly commodity: string;
  readonly order: Order;
}

export class Reconciliation {
  #commodity = "";
  /** Oldest first, with the opening on top, by default; newest first puts the closing on top. */
  #order: Order = "asc";

  readonly order: TabOrder = {
    get: () => this.#order,
    set: (order) => {
      this.#order = order;
    },
  };
  /** The last reconciliation worked out, for the header and the body of one drawing. */
  #last:
    | {
        readonly ledger: Hueke;
        readonly account: string;
        readonly at: string;
        readonly views: readonly ReconcileView[];
      }
    | undefined;

  readonly conditions = keptConditions(CONDITIONS);

  parse(state: unknown): ReconcileState {
    const s = savedObject(state);
    return {
      filters: onlyConditions(filtersFrom(s.filters), CONDITIONS),
      commodity: typeof s.commodity === "string" ? s.commodity : "",
      order: orderFrom(s.order, "asc"),
    };
  }

  save(): ReconcileState {
    return { filters: this.conditions.get(), commodity: this.#commodity, order: this.#order };
  }

  restore(state: ReconcileState): void {
    this.conditions.set(state.filters);
    this.#commodity = state.commodity;
    this.#order = state.order;
  }

  /** The account's reconciliation as of the date set, worked out once per drawing. */
  #views(ledger: Hueke, account: string): readonly ReconcileView[] {
    const at = this.conditions.get().at.trim() || today();
    const last = this.#last;
    if (last?.ledger === ledger && last.account === account && last.at === at) return last.views;
    const views = reconcile(ledger, { account, at });
    this.#last = { ledger, account, at, views };
    return views;
  }

  /** The commodity shown: the one chosen when the account has it, else its first. */
  #shown(views: readonly ReconcileView[]): ReconcileView | undefined {
    return views.find((v) => v.commodity === this.#commodity) ?? views[0];
  }

  /** Into `row`, under the breadcrumb, the account's commodities as tabs, when there are several. */
  header(c: PageContext, row: HTMLElement, account: string): void {
    if (account === "") return;
    // A date Core rejects is reported by the body; the header stays, so the condition's chip can
    // still be removed.
    let views: readonly ReconcileView[];
    try {
      views = this.#views(c.ledger, account);
    } catch {
      return;
    }
    const shown = this.#shown(views);
    if (!shown || views.length < 2) return;
    tabStrip(
      row,
      views.map((v) => [v.commodity, v.commodity] as const),
      shown.commodity,
      (commodity) => {
        this.#commodity = commodity;
        c.redraw();
      },
    );
  }

  /** The account's reconciliation; "" for none chosen, which says to choose one. */
  render(c: PageContext, el: HTMLElement, account: string): void {
    const { ledger, show } = c;
    if (account === "") {
      createDiv(el, { cls: "hueke-empty", text: t("reconcile.choose") });
      return;
    }
    const v = this.#shown(this.#views(ledger, account));
    if (!v) {
      createDiv(el, { cls: "hueke-empty", text: t("reconcile.empty") });
      return;
    }
    const desc = this.#order === "desc";
    const index = postingIndex(ledger);
    const pick = (ids: readonly Id[]): Posting[] => ids.flatMap((id) => index.get(id) ?? []);
    const amount = (a: Amount): string => show.amount(a, account);
    const opens = (row: HTMLElement, p: PostingRow): void => {
      row.classList.add("hueke-link");
      row.addEventListener("click", () => {
        c.popup({ kind: "transaction", id: p.transaction.id });
      });
    };
    const inOrder = <T>(rows: readonly T[]): readonly T[] => (desc ? [...rows].reverse() : rows);
    const headers = [t("col.date"), "", t("col.description"), t("col.amount")];

    const section = createDiv(el, { cls: "hueke-section" });
    createEl(section, "h4", {
      text: `${v.range.after?.literal ?? t("reconcile.start")} .. ${v.range.until.literal}`,
    });
    const body = table(section, [...headers, t("col.running")], "", [3, 4]);
    const figure = (label: string, value: string, cls = ""): void => {
      const row = createEl(body, "tr", { cls: `hueke-figure ${cls}`.trim() });
      createEl(row, "td", { text: label, attr: { colspan: "3" } });
      createEl(row, "td");
      createEl(row, "td", { cls: "hueke-amount", text: value });
    };
    // The running balance is worked out oldest first, whichever way the rows are shown.
    let running = v.opening.value;
    const rows = postingRows(ledger, pick(v.postings), "effective").map((p) => {
      running = sumValues([running, p.posting.amount.value]);
      return { p, running };
    });
    const opening = (): void => {
      figure(t("reconcile.opening"), amount(v.opening));
    };
    const closing = (): void => {
      figure(t("reconcile.closing"), amount(v.closing));
      if (v.asserted) figure(t("reconcile.asserted"), amount(v.asserted));
      if (v.difference)
        figure(
          t("reconcile.difference"),
          amount(v.difference),
          // As written: a difference that rounds to zero is not marked.
          compareValues(c.show.rounded(v.difference).value, "0") === 0 ? "" : "hueke-error",
        );
    };
    if (desc) closing();
    else opening();
    for (const { p, running: after } of inOrder(rows)) {
      const cleared = statusOf(p.transaction, p.posting) === "cleared";
      const row = createEl(body, "tr", { cls: cleared ? "" : "hueke-uncleared" });
      opens(row, p);
      createEl(row, "td", { text: p.date });
      statusIcon(createEl(row, "td", { cls: "hueke-mark" }), statusOf(p.transaction, p.posting));
      createEl(row, "td", { text: p.transaction.description ?? "" });
      amountsCell(row, show, [p.posting.amount], account);
      amountsCell(row, show, [{ value: after, commodity: v.commodity }], account);
    }
    if (desc) opening();
    else closing();

    const uncleared = postingRows(ledger, pick(v.uncleared), "effective");
    if (uncleared.length === 0) return;
    createEl(section, "h5", { text: t("status.pending") });
    const rest = table(section, headers, "", [3]);
    for (const p of inOrder(uncleared)) {
      const row = createEl(rest, "tr");
      opens(row, p);
      createEl(row, "td", { text: p.date });
      statusIcon(createEl(row, "td", { cls: "hueke-mark" }), statusOf(p.transaction, p.posting));
      createEl(row, "td", { text: p.transaction.description ?? "" });
      amountsCell(row, show, [p.posting.amount], account);
    }
  }
}

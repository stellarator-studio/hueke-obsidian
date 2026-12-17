// The account tab's reconcile mode: one account's reconciliation (`reconcile`) in one commodity at
// a time: opening, the postings since the last Balance, closing, the asserted amount and the
// difference, then the postings not yet cleared. The account is the tab's; under its
// breadcrumb, a tab for each commodity when there are several. The view's sort button sets the
// order of the dates. Its one condition is the date as of which, its own. A click on a posting
// opens its transaction.
//
// An account with a billing cycle is reconciled one statement at a time: the statement is chosen
// above the table, between the one before and the one after, with its dates, its status and, once
// it has closed, what is owed on it and what has been paid.

import {
  compareValues,
  markStatus,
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
import { runningBalances } from "../../../ledger/register";
import { postingRows, type PostingRow } from "../../../ledger/rows";
import { savedObject, savedText } from "../../../ledger/saved";
import {
  hasBillingCycle,
  shownStatement,
  statementsOf,
  statementStart,
  viewsAt,
  type Statement,
} from "../../../ledger/statements";
import { statusOf } from "../../../ledger/status";
import { activatable, createDiv, createEl, createSpan } from "../../dom";
import { icon } from "../../icons";
import { labelName } from "../chart";
import { amountsCell, amountText, button, iconButton, table, tabStrip } from "../controls";
import { isWritable } from "../../../ledger/write";
import { WriteFlow } from "../write";
import { orderCell, orderFrom, type Order, type PageContext, type TabOrder } from "../page";
import { keptConditions } from "../conditions";
import { statusIcon } from "../status";

const CONDITIONS: readonly Condition[] = ["at"];

export interface ReconcileState {
  readonly filters: Filters;
  /** The commodity shown; "" for the first. */
  readonly commodity: string;
  readonly order: Order;
  /** On an account with a billing cycle, the statement shown, by label; "" for the default. */
  readonly statement: string;
  /** The account the statement was chosen on; on another account, the default is shown. */
  readonly statementOf: string;
}

/** A statement's name: its period's, as the overview names periods, as a statement. */
export const statementName = (label: string): string =>
  t("statement.name", { period: labelName(label) });

/** What one drawing shows: the views to choose a commodity among, and the statements, if any. */
interface Shown {
  /** The views of the statement shown on a billing cycle; else every view. */
  readonly views: readonly ReconcileView[];
  /** On a billing cycle, its statements, and the one shown; none when there is none yet. */
  readonly statements?: readonly Statement[];
  readonly statement?: Statement;
}

export class Reconciliation {
  /** Marking a posting cleared or not. */
  readonly #flow = new WriteFlow();
  #commodity = "";
  #statement = "";
  #statementOf = "";
  /** Oldest first, with the opening on top, by default; newest first puts the closing on top. */
  readonly order: TabOrder = orderCell("asc");

  readonly conditions = keptConditions(CONDITIONS);

  parse(state: unknown): ReconcileState {
    const s = savedObject(state);
    return {
      filters: onlyConditions(filtersFrom(s.filters), CONDITIONS),
      commodity: typeof s.commodity === "string" ? s.commodity : "",
      order: orderFrom(s.order, "asc"),
      statement: savedText(s, "statement", ""),
      statementOf: savedText(s, "statementOf", ""),
    };
  }

  save(): ReconcileState {
    return {
      filters: this.conditions.get(),
      commodity: this.#commodity,
      order: this.order.get(),
      statement: this.#statement,
      statementOf: this.#statementOf,
    };
  }

  restore(state: ReconcileState): void {
    this.conditions.set(state.filters);
    this.#commodity = state.commodity;
    this.order.set(state.order);
    this.#statement = state.statement;
    this.#statementOf = state.statementOf;
  }

  /** The account's reconciliation as of the date set, kept per ledger. */
  #shown(ledger: Hueke, account: string): Shown {
    const at = this.conditions.get().at.trim() || today();
    const views = viewsAt(ledger, `${account}\n${at}`);
    if (!hasBillingCycle(ledger, account)) return { views };
    const statements = statementsOf(views);
    const chosen = this.#statementOf === account ? this.#statement : "";
    const statement = shownStatement(statements, chosen);
    return { views: statement?.views ?? [], statements, ...(statement && { statement }) };
  }

  /** The commodity shown: the one chosen when there is one, else the first. */
  #view(views: readonly ReconcileView[]): ReconcileView | undefined {
    return views.find((v) => v.commodity === this.#commodity) ?? views[0];
  }

  /**
   * Into `row`, under the breadcrumb, the commodities as tabs, when there are several: the
   * account's, or on a billing cycle, the statement's.
   */
  header(c: PageContext, row: HTMLElement, account: string): void {
    if (account === "") return;
    // A date Core rejects is reported by the body; the header stays, so the condition's chip can
    // still be removed.
    let views: readonly ReconcileView[];
    try {
      views = this.#shown(c.ledger, account).views;
    } catch {
      return;
    }
    const shown = this.#view(views);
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
    const shown = this.#shown(ledger, account);
    const v = this.#view(shown.views);
    if (!v) {
      createDiv(el, { cls: "hueke-empty", text: t("reconcile.empty") });
      return;
    }
    const section = createDiv(el, { cls: "hueke-section" });
    this.#flow.draw(section);
    if (shown.statements && shown.statement)
      this.#statementHead(c, section, shown.statements, shown.statement, v);
    else
      createEl(section, "h4", {
        text: `${v.range.after?.literal ?? t("reconcile.start")} .. ${v.range.until.literal}`,
      });

    const desc = this.order.get() === "desc";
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

    const body = table(section, [...headers, t("col.running")], "", [3, 4]);
    const figure = (label: string, value: string, cls = ""): void => {
      const row = createEl(body, "tr", { cls: `hueke-figure ${cls}`.trim() });
      createEl(row, "td", { text: label, attr: { colspan: "3" } });
      createEl(row, "td");
      createEl(row, "td", { cls: "hueke-amount", text: value });
    };
    // The running balance is worked out oldest first, from the opening balance, whichever way the
    // rows are shown.
    const postings = pick(v.postings);
    const balances = runningBalances(postings, [v.opening]);
    const rows = postingRows(ledger, postings, "effective").map((p) => ({
      p,
      running: balances.get(p.posting) ?? v.opening,
    }));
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
      this.#mark(c, createEl(row, "td", { cls: "hueke-mark" }), p);
      createEl(row, "td", { text: p.transaction.description ?? "" });
      amountsCell(row, show, [p.posting.amount], account);
      amountsCell(row, show, [after], account);
    }
    if (desc) opening();
    else closing();
    // The balance the account closes with, as a Balance assertion to write.
    const balance = button(section, t("reconcile.writeBalance"), () => {
      c.popup({
        kind: "balanceForm",
        seed: { account: v.account, day: v.range.until.literal, amount: v.closing },
      });
    });
    balance.classList.add("hueke-reconcile-balance");

    const uncleared = postingRows(ledger, pick(v.uncleared), "effective");
    if (uncleared.length === 0) return;
    createEl(section, "h5", { text: t("status.pending") });
    const rest = table(section, headers, "", [3]);
    for (const p of inOrder(uncleared)) {
      const row = createEl(rest, "tr");
      opens(row, p);
      createEl(row, "td", { text: p.date });
      this.#mark(c, createEl(row, "td", { cls: "hueke-mark" }), p);
      createEl(row, "td", { text: p.transaction.description ?? "" });
      amountsCell(row, show, [p.posting.amount], account);
    }
  }

  /**
   * A posting's state; for a posting written in the ledger, a button that marks it cleared, or
   * not, without opening its transaction. While a mark is written, every one is disabled.
   */
  #mark(c: PageContext, cell: HTMLElement, p: PostingRow): void {
    const state = statusOf(p.transaction, p.posting);
    if (!p.posting.origin || !isWritable(c.ledger, p.transaction)) {
      statusIcon(cell, state);
      return;
    }
    const cleared = state === "cleared";
    const toggle = createEl(cell, "button", {
      cls: "clickable-icon hueke-mark-toggle",
      attr: {
        "aria-label": t(cleared ? "transaction.unmark" : "transaction.mark"),
        "aria-pressed": String(cleared),
      },
    });
    statusIcon(toggle, state);
    toggle.disabled = this.#flow.busy;
    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.#flow.run(
        c,
        () => markStatus(c.ledger, { ids: [p.posting.id], status: cleared ? "none" : "cleared" }),
        { check: false },
      );
    });
  }

  /**
   * The statement shown, between buttons to the one before and the one after, as a menu button of
   * every statement, newest first; under it, its days and due date, its status as chips, and once
   * it has closed, what is owed on it, what has been paid and what is left, as Core gives them.
   * Moving between statements is no step back undoes, as the overview's periods are not.
   */
  #statementHead(
    c: PageContext,
    el: HTMLElement,
    statements: readonly Statement[],
    statement: Statement,
    v: ReconcileView,
  ): void {
    const head = createDiv(el, { cls: "hueke-statement-head" });
    const steps = createDiv(head, { cls: "hueke-statement-steps" });
    const choose = (s: Statement): void => {
      this.#statement = s.period.label;
      this.#statementOf = v.account;
      c.redraw();
    };
    const at = statements.indexOf(statement);
    const step = (name: string, label: string, to: Statement | undefined): void => {
      const b = iconButton(steps, name, label, () => {
        if (to) choose(to);
      });
      if (!to) b.disabled = true;
    };
    step("chevron-left", t("statement.previous"), statements[at - 1]);
    const title = createEl(steps, "button", {
      cls: "hueke-menu-button",
      text: statementName(statement.period.label),
      attr: { "aria-label": t("statement.pick"), "aria-haspopup": "menu" },
    });
    icon(createSpan(title, { cls: "hueke-menu-chevron" }), "chevron-down");
    title.addEventListener("click", () => {
      c.host.showMenu(
        [...statements].reverse().map((s) => ({
          title: statementName(s.period.label),
          note: [
            t("statement.closes", { date: s.period.date }),
            ...(s.views.some((x) => x.overdue === true) ? [t("statement.overdue")] : []),
          ].join(" · "),
          inline: true,
          icon: "receipt",
          checked: s === statement,
          onClick: () => {
            choose(s);
          },
        })),
        title,
      );
    });
    step("chevron-right", t("statement.next"), statements[at + 1]);

    const days = `${statementStart(v) ?? t("reconcile.start")} – ${statement.period.date}`;
    createDiv(head, {
      cls: "hueke-statement-days",
      text: [days, ...(v.due !== undefined ? [t("statement.due", { date: v.due })] : [])].join(
        " · ",
      ),
    });

    const chips = createDiv(head, { cls: "hueke-chips" });
    const closed = statement.period.realization === "fulfilled";
    const state = createSpan(chips, {
      cls: "hueke-chip hueke-statement-state",
      text: t(closed ? "statement.closed" : "statement.notClosed"),
    });
    const closing = statement.period.transaction;
    if (closing !== undefined) {
      state.classList.add("hueke-link");
      activatable(state, () => {
        c.popup({ kind: "transaction", id: closing });
      });
    }
    if (v.checked === true)
      createSpan(chips, { cls: "hueke-chip hueke-statement-state", text: t("statement.checked") });
    if (v.progress?.settled === true)
      createSpan(chips, {
        cls: "hueke-chip hueke-statement-state is-settled",
        text: t("statement.settled"),
      });
    if (v.overdue === true)
      createSpan(chips, {
        cls: "hueke-chip hueke-statement-state is-overdue",
        text: t("statement.overdue"),
      });

    const progress = v.progress;
    if (!progress) return;
    const figures = createDiv(head, { cls: "hueke-statement-figures" });
    const figure = (label: string, a: Amount): void => {
      const box = createDiv(figures, { cls: "hueke-statement-figure" });
      createDiv(box, { cls: "hueke-statement-figure-label", text: label });
      // As Core gives them, made positive: never flipped.
      amountText(box, c.show, a, undefined, { tag: "div", cls: "hueke-amount" });
    };
    figure(t("statement.amount"), progress.original);
    figure(t("obligation.repaid"), progress.repaid);
    figure(t("obligation.remaining"), progress.remaining);
  }
}

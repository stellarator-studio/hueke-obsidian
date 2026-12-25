// One account's reconciliation (`reconcile`) in one commodity at a time. First the fields, as the
// transaction form has them: the date as of which, what the bank says the account holds, what the
// books say, and the difference, worked out again as the bank's balance is typed. Under them, what
// the difference leads to: a transaction left out, or the Balance assertion that closes the period.
// Then the opening, the postings of the period, the closing and what a Balance asserted, and the
// postings not yet cleared from before, a few at a time. Each posting is marked cleared by its circle, and
// shows the metadata its account's `view_meta` names, such as the bank's own text; elsewhere a
// click opens its transaction. The view's sort button sets the order of the dates.
//
// An account is reconciled one period at a time, chosen above the fields, between the one before
// and the one after, with its dates. With a billing cycle it is a statement, with its status and,
// once it has closed, what is owed on it and what has been paid. Without one it is a calendar
// month: that of the date as of which, so choosing a month moves the date.

import {
  compareValues,
  type Amount,
  type Hueke,
  type Id,
  type Posting,
  type ReconcileView,
} from "@hueke/hueke";
import { t } from "../../../i18n";
import type { Order, PageContext, TabOrder } from "../context";
import { accountViewMeta, metaFields } from "../../../ledger/account";
import { lastDayOf, monthOf, todayIn } from "../../../ledger/calendar";
import { halfWidth, readAmount, turnedNumber } from "../../../ledger/input";
import { postingIndex, transactionIndex } from "../../../ledger/memo";
import { monthsOf, monthViews, type AccountMonth } from "../../../ledger/months";
import { clearPatches, isChangeable, markPatches } from "../../../ledger/periods";
import { bankDifference, isZero } from "../../../ledger/reconciliation";
import { targetFile } from "../../../ledger/write";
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
import { dateOf, timeOf } from "../../../ledger/timeline";
import { accountType } from "../../../ledger/tree";
import { activatable, clear, createDiv, createEl, createSpan, pressable } from "../../dom";
import type { MenuItem } from "../../host";
import { icon } from "../../icons";
import { labelName } from "../chart";
import {
  amountInto,
  amountsCell,
  amountText,
  button,
  iconButton,
  table,
  tabStrip,
} from "../controls";
import { numberText } from "../balance-form";
import { amountChip } from "../chips";
import { transactionTitle } from "../feed";
import { formField } from "../form-foot";
import { commodityItems } from "../form-items";
import { WriteFlow } from "../write";
import { orderCell, orderFrom } from "../timeline-state";
import { statusIcon } from "../status";
import { drawInSteps } from "../steps";
import { asOfFields, type AsOf } from "./fields";

export interface ReconciliationState {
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

/** An amount as typed: its number and its commodity. */
interface TypedAmount {
  readonly number: string;
  readonly commodity: string;
}

/** How many of the postings not cleared from before are drawn at a time. */
const ROWS_PER_STEP = 50;

/** What one drawing shows: the views to choose a commodity among, and the periods. */
interface Shown {
  /** The views of the statement shown on a billing cycle; else those of the month. */
  readonly views: readonly ReconcileView[];
  /** Without a billing cycle, the months to choose among, and the last day shown. */
  readonly months?: readonly AccountMonth[];
  readonly until?: string;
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
  /**
   * The bank's balances as typed, by ledger, account, commodity and period; kept while the
   * view is open, and written nowhere until a Balance is.
   */
  readonly #bank = new Map<string, TypedAmount>();
  /** How many of the postings not cleared from before are drawn, and on what; not saved. */
  #drawn = { of: "", count: 0 };

  parse(state: unknown): ReconciliationState {
    const s = savedObject(state);
    return {
      commodity: typeof s.commodity === "string" ? s.commodity : "",
      order: orderFrom(s.order, "asc"),
      statement: savedText(s, "statement", ""),
      statementOf: savedText(s, "statementOf", ""),
    };
  }

  save(): ReconciliationState {
    return {
      commodity: this.#commodity,
      order: this.order.get(),
      statement: this.#statement,
      statementOf: this.#statementOf,
    };
  }

  restore(state: ReconciliationState): void {
    this.#commodity = state.commodity;
    this.order.set(state.order);
    this.#statement = state.statement;
    this.#statementOf = state.statementOf;
  }

  /** The account's reconciliation as of a date, today for "", kept per ledger. */
  #shown(ledger: Hueke, account: string, at: string): Shown {
    const until = at === "" ? todayIn(ledger) : at;
    const key = `${account}\n${until}`;
    if (!hasBillingCycle(ledger, account))
      return { views: monthViews(ledger, key), months: monthsOf(ledger, account, until), until };
    const statements = statementsOf(viewsAt(ledger, key));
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
  header(c: PageContext, row: HTMLElement, account: string, at: string): void {
    // A date Core rejects is reported by the body; the header stays.
    let views: readonly ReconcileView[];
    try {
      views = this.#shown(c.ledger, account, at).views;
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

  /** The account's reconciliation. */
  render(c: PageContext, el: HTMLElement, account: string, asOf: AsOf): void {
    const { ledger, show } = c;
    const section = createDiv(el, { cls: "hueke-section hueke-reconcile" });
    let shown: Shown;
    try {
      shown = this.#shown(ledger, account, asOf.at);
    } catch (e) {
      // The date stays to be corrected, over what Core says of it.
      asOfFields(c, section, asOf);
      throw e;
    }
    if (shown.months && shown.until !== undefined)
      this.#monthHead(c, section, shown.months, shown.until, asOf);
    const v = this.#view(shown.views);
    if (!v) {
      asOfFields(c, section, asOf);
      createDiv(section, { cls: "hueke-empty", text: t("reconcile.empty") });
      return;
    }
    if (shown.statements && shown.statement)
      this.#statementHead(c, section, shown.statements, shown.statement, v);
    const period = shown.statement?.period.label ?? monthOf(v.range.until.localDate);
    this.#bankFields(c, section, v, period, asOf);
    this.#flow.draw(section);

    const desc = this.order.get() === "desc";
    const index = postingIndex(ledger);
    const pick = (ids: readonly Id[]): Posting[] => ids.flatMap((id) => index.get(id) ?? []);
    const amount = (a: Amount): string => show.amount(a, account);
    const open = (p: PostingRow): void => {
      c.popup({ kind: "transaction", id: p.transaction.id });
    };
    const opens = (row: HTMLElement, p: PostingRow): void => {
      row.classList.add("hueke-link");
      row.addEventListener("click", () => {
        open(p);
      });
    };
    // What the posting is, and under it what its account's `view_meta` names, such as the bank's
    // own text.
    const keys = accountViewMeta(ledger, account);
    const what = (row: HTMLElement, p: PostingRow): void => {
      const cell = createEl(row, "td");
      const title = transactionTitle(ledger, p.transaction);
      const name = createDiv(cell, {
        cls: title === "" ? "hueke-sub" : "",
        text: title === "" ? t("transaction.untitled") : title,
      });
      // The whole row takes a click; from the keyboard it is opened from its title.
      pressable(name, () => {
        open(p);
      });
      const fields = metaFields(p.transaction, p.posting, keys);
      if (fields.length === 0) return;
      const text = fields.map((f) => f.value.replace(/\s*\n\s*/g, " ")).join(" · ");
      createDiv(cell, { cls: "hueke-reconcile-meta", text, attr: { title: text } });
    };
    /** The day, and after it, small, the time of day when one is written. */
    const when = (row: HTMLElement, p: PostingRow): void => {
      const cell = createEl(row, "td", { cls: "hueke-reconcile-date", text: dateOf(p.date) });
      const time = timeOf(p.date);
      if (time === undefined) return;
      cell.append(" ");
      createSpan(cell, { cls: "hueke-reconcile-time", text: time });
    };
    const inOrder = <T>(rows: readonly T[]): readonly T[] => (desc ? [...rows].reverse() : rows);
    const status = { text: "", title: t("transaction.status") };
    const headers = [t("col.date"), status, t("col.description"), t("col.amount")];

    const body = table(section, [...headers, t("col.running")], "hueke-reconcile-table", [3, 4]);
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
      when(row, p);
      this.#mark(c, createEl(row, "td", { cls: "hueke-mark" }), p);
      what(row, p);
      amountsCell(row, show, [p.posting.amount], account);
      amountsCell(row, show, [after], account);
    }
    if (desc) opening();
    else closing();

    // Those of the period have their circle above; those after it are not of this statement.
    const own = new Set(v.postings);
    const until = v.range.until.localEnd;
    const uncleared = postingRows(
      ledger,
      pick(v.uncleared).filter((p) => !own.has(p.id)),
      "effective",
    ).filter((p) => dateOf(p.date) <= until && isChangeable(ledger, p.transaction));
    if (uncleared.length === 0) return;
    const heading = createEl(section, "h5", { text: t("status.pending") });
    createSpan(heading, { cls: "hueke-catalog-note", text: `(${String(uncleared.length)})` });
    const box = createDiv(section);
    const rest = table(box, headers, "hueke-reconcile-table", [3]);
    const drawn = [c.root, account, v.commodity, period].join("\n");
    const draw = (p: PostingRow): void => {
      const row = createEl(rest, "tr");
      opens(row, p);
      when(row, p);
      this.#mark(c, createEl(row, "td", { cls: "hueke-mark" }), p);
      what(row, p);
      amountsCell(row, show, [p.posting.amount], account);
    };
    // There may be thousands, on an account never reconciled.
    drawInSteps(box, inOrder(uncleared), draw, {
      shown: this.#drawn.of === drawn ? this.#drawn.count : 0,
      onShown: (count) => {
        this.#drawn = { of: drawn, count };
      },
      step: ROWS_PER_STEP,
      more: (count) => t("list.more", { count }),
    });
  }

  /**
   * The fields over the postings: the date, the bank's balance, the books' and the difference,
   * then the buttons for what to do about it, one of which marks every posting of the period
   * cleared. Typing the bank's balance changes the difference in place. It starts from what a
   * Balance on the date asserts already, if any.
   */
  #bankFields(c: PageContext, el: HTMLElement, v: ReconcileView, period: string, asOf: AsOf): void {
    const { ledger, show } = c;
    const key = [c.root, v.account, v.commodity, period].join("\n");
    const turned = show.flips(v.account);
    const typed = (): TypedAmount =>
      this.#bank.get(key) ?? {
        number: v.asserted ? numberText(show.shown(v.asserted, v.account).value, ledger) : "",
        commodity: v.commodity,
      };
    /** What the bank says, as Core reads it; undefined while there is none to compare. */
    const bank = (): Amount | undefined => {
      const { number, commodity } = typed();
      const written = halfWidth(number);
      const read = readAmount(ledger, turned ? turnedNumber(written) : written, commodity);
      return read?.commodity === v.commodity ? read : undefined;
    };
    const row = asOfFields(c, el, asOf);
    const field = formField(row, t("reconcile.bank"));
    amountChip(field.row, {
      ...typed(),
      commodities: () => commodityItems(ledger),
      usual: v.commodity,
      sheet: t("reconcile.bank"),
      onChange: (number, commodity) => {
        this.#bank.set(key, { number, commodity });
        follow();
      },
    });
    if (accountType(ledger, v.account) === "liability")
      field.row.setAttribute("title", t("reconcile.bank.owed"));
    const books = formField(row, t("reconcile.books"));
    amountText(
      createDiv(books.row, { cls: "hueke-reconcile-figure" }),
      show,
      v.closing,
      v.account,
      {
        cls: "hueke-amount",
      },
    );
    const difference = createDiv(formField(row, t("reconcile.difference")).row, {
      cls: "hueke-reconcile-figure",
    });
    const buttons = createDiv(el, { cls: "hueke-reconcile-buttons" });
    button(buttons, t("reconcile.add"), () => {
      c.popup({
        kind: "form",
        seed: { mode: "new", account: v.account, day: v.range.until.localDate },
      });
    });
    const write = button(buttons, t("reconcile.writeBalance"), () => {
      c.popup({
        kind: "balanceForm",
        seed: {
          account: v.account,
          day: v.range.until.localDate,
          amount: bank() ?? v.closing,
        },
      });
    });
    const uncleared = v.postings.flatMap((id) => {
      const posting = postingIndex(ledger).get(id);
      const transaction = posting && transactionIndex(ledger).get(posting.transaction);
      return posting &&
        transaction &&
        isChangeable(ledger, transaction) &&
        statusOf(transaction, posting) === "pending"
        ? [{ transaction, posting }]
        : [];
    });
    if (uncleared.length > 0)
      button(buttons, t("reconcile.markAll", { count: uncleared.length }), () => {
        void this.#flow.run(
          c,
          () =>
            clearPatches(ledger, targetFile(ledger, c.host.settings().transactionFile), uncleared),
          { check: false },
        );
      }).disabled = this.#flow.busy;
    const follow = (): void => {
      const said = bank();
      clear(difference);
      difference.classList.remove("is-zero", "is-off");
      write.classList.remove("mod-cta");
      if (!said) {
        difference.textContent = "—";
        return;
      }
      const left = bankDifference(v, said);
      // As written: one that rounds to zero is none.
      const none = isZero(show.rounded(left));
      difference.classList.add(none ? "is-zero" : "is-off");
      amountInto(createSpan(difference, { cls: "hueke-amount" }), show.amount(left, v.account));
      write.classList.toggle("mod-cta", none);
    };
    follow();
  }

  /**
   * A posting's state; for a posting written in the ledger, a button that marks it cleared, or
   * not, without opening its transaction. While a mark is written, every one is disabled.
   */
  #mark(c: PageContext, cell: HTMLElement, p: PostingRow): void {
    const state = statusOf(p.transaction, p.posting);
    if (!isChangeable(c.ledger, p.transaction)) {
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
        () =>
          markPatches(
            c.ledger,
            targetFile(c.ledger, c.host.settings().transactionFile),
            p.transaction,
            p.posting,
            cleared ? "none" : "cleared",
          ),
        { check: false },
      );
    });
  }

  /**
   * The month shown, between the one before and the one after that the account has something in;
   * under it, its days. Choosing one moves the date as of which to its last day, or to today in
   * the month that is not over.
   */
  #monthHead(
    c: PageContext,
    el: HTMLElement,
    months: readonly AccountMonth[],
    until: string,
    asOf: AsOf,
  ): void {
    if (months.length === 0) return;
    const head = createDiv(el, { cls: "hueke-statement-head" });
    const month = monthOf(until);
    const at = months.findIndex((m) => m.month === month);
    const choose = (to: AccountMonth): void => {
      asOf.set(to.month === monthOf(todayIn(c.ledger)) ? "" : (lastDayOf(to.month) ?? ""));
    };
    periodSteps(c, head, months, at, {
      names: [t("calendar.previous"), t("calendar.pick"), t("calendar.next")],
      item: (m) => ({
        title: labelName(m.month),
        ...(m.uncleared > 0 && { note: t("reconcile.uncleared", { count: m.uncleared }) }),
        icon: "calendar",
      }),
      choose,
    });
    createDiv(head, { cls: "hueke-statement-days", text: `${month}-01 – ${until}` });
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
    periodSteps(c, head, statements, statements.indexOf(statement), {
      names: [t("statement.previous"), t("statement.pick"), t("statement.next")],
      item: (s) => ({
        title: statementName(s.period.label),
        note: [
          t("statement.closes", { date: s.period.date }),
          ...(s.views.some((x) => x.overdue === true) ? [t("statement.overdue")] : []),
        ].join(" · "),
        icon: "receipt",
      }),
      choose: (s) => {
        this.#statement = s.period.label;
        this.#statementOf = v.account;
        c.redraw();
      },
    });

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

/**
 * The period shown, the one at `at` of `periods`, as a menu button of them all, newest first,
 * between buttons to the one before and the one after.
 */
function periodSteps<T>(
  c: PageContext,
  el: HTMLElement,
  periods: readonly T[],
  at: number,
  o: {
    /** The names of the buttons: the one before, choosing one, the one after. */
    readonly names: readonly [string, string, string];
    readonly item: (period: T) => Pick<MenuItem, "title" | "note" | "icon">;
    readonly choose: (period: T) => void;
  },
): void {
  const steps = createDiv(el, { cls: "hueke-statement-steps" });
  const [previous, pick, next] = o.names;
  const step = (name: string, label: string, to: T | undefined): void => {
    const b = iconButton(steps, name, label, () => {
      if (to !== undefined) o.choose(to);
    });
    if (to === undefined) b.disabled = true;
  };
  step("chevron-left", previous, periods[at - 1]);
  const shown = periods[at];
  const name = shown === undefined ? "" : o.item(shown).title;
  const title = createEl(steps, "button", {
    cls: "hueke-menu-button",
    text: name,
    attr: { "aria-label": name === "" ? pick : `${name}, ${pick}`, "aria-haspopup": "menu" },
  });
  icon(createSpan(title, { cls: "hueke-menu-chevron" }), "chevron-down");
  title.addEventListener("click", () => {
    c.host.showMenu(
      [...periods].reverse().map((p) => ({
        ...o.item(p),
        inline: true,
        checked: p === shown,
        onClick: () => {
          o.choose(p);
        },
      })),
      title,
    );
  });
  step("chevron-right", next, periods[at + 1]);
}

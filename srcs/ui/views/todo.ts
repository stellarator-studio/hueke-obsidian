// The calendar's "To do" part (`pendingAt`): a row for each planned transaction whose day has
// passed or is near, with the button that says it occurred, for each such period of a schedule or
// an installment plan with nothing written, with the button that records it, and for each statement
// to pay. A row opens its transaction, its rule in the planning tab, or its statement in the reconcile
// tab. The part is one line, saying how many wait and how many of them are overdue, until it is
// pressed. Nothing is drawn when nothing waits.

import { setOccurrence, type TextPatch, type Transaction } from "@hueke/hueke";
import { t } from "../../i18n";
import { todayIn } from "../../ledger/calendar";
import { transactionIndex } from "../../ledger/memo";
import { accountName } from "../../ledger/navigation";
import { pendingAt, type Pending } from "../../ledger/pending";
import type { UnwrittenPeriod } from "../../ledger/period-list";
import { isWritable } from "../../ledger/write";
import { activatable, createDiv, createSpan } from "../dom";
import { statementLink } from "../host";
import { icon } from "../icons";
import { amountText, button } from "./controls";
import { headlineFigure, periodChip, periodKind, transactionTitle } from "./feed";
import type { PageContext } from "./context";
import { statementName } from "./reconcile/account";
import { periodFigure, recordButton, ruleName } from "./rule";
import { drawFigure, kindChip } from "./timeline";
import { WriteFlow } from "./write";

/** The most rows drawn until the rest are asked for. */
const MAX_ROWS = 5;

/**
 * A period with no transaction, here and in the calendar's list of a day: its day, its rule, what
 * it comes to, and unless it posts itself, the button that records it. It opens its rule in the
 * planning tab.
 */
export function periodRow(c: PageContext, el: HTMLElement, p: UnwrittenPeriod): void {
  const { rule, posts, transaction } = p;
  const row = createDiv(el, { cls: "hueke-todo-row" });
  const open = createDiv(row, { cls: "hueke-todo-open hueke-link" });
  const what = createDiv(open, { cls: "hueke-todo-what" });
  createDiv(what, { cls: "hueke-todo-title", text: ruleName(rule) });
  const note = createDiv(what, { cls: "hueke-todo-note" });
  createSpan(note, { cls: p.overdue ? "hueke-error" : "", text: p.date });
  kindChip(note, periodChip(rule.kind, transaction.id, posts));
  if (posts) createSpan(note, { text: t("period.posted") });
  const figure = periodFigure(c, rule.kind, transaction);
  if (figure) drawFigure(open, figure);
  activatable(open, () => {
    c.open({ tab: "planning", rule: rule.record.id });
  });
  if (!posts) recordButton(c, row, transaction);
}

export class TodoList {
  /** Whether the rows are drawn under the line; not saved. */
  #open = false;
  /** Whether every row is drawn; not saved. */
  #all = false;
  /** The transaction being said to have occurred, with its record then, as JSON. */
  #asked: { readonly id: string; readonly origin: string } | undefined;
  readonly #flow = new WriteFlow();

  render(c: PageContext, el: HTMLElement): void {
    this.#settle(c);
    const pending = pendingAt(c.ledger, todayIn(c.ledger));
    if (pending.length === 0) return;
    const section = createDiv(el, { cls: "hueke-todo" });
    this.#line(c, section, pending);
    if (!this.#open) return;
    const shown = this.#all ? pending : pending.slice(0, MAX_ROWS);
    for (const p of shown) this.#row(c, section, p);
    if (shown.length === pending.length) return;
    const more = createDiv(section, {
      cls: "hueke-todo-more hueke-link",
      text: t("calendar.todo.more", { count: pending.length - shown.length }),
    });
    activatable(
      more,
      () => {
        this.#all = true;
        c.redraw();
      },
      "button",
    );
  }

  /** The line that opens and closes the rows; faint when all that waits posts itself. */
  #line(c: PageContext, el: HTMLElement, pending: readonly Pending[]): void {
    const quiet = pending.every((p) => p.kind === "period" && p.posts);
    const line = createDiv(el, {
      cls: `hueke-todo-line hueke-link${quiet ? " is-quiet" : ""}`,
      attr: { "aria-expanded": String(this.#open) },
    });
    createSpan(line, { cls: "hueke-todo-name", text: t("calendar.todo") });
    createSpan(line, { text: t("calendar.todo.count", { count: pending.length }) });
    const overdue = pending.filter((p) => p.overdue).length;
    if (overdue > 0)
      createSpan(line, {
        cls: "hueke-error",
        text: t("calendar.todo.overdue", { count: overdue }),
      });
    icon(
      createSpan(line, { cls: "hueke-todo-chevron" }),
      this.#open ? "chevron-up" : "chevron-down",
    );
    activatable(
      line,
      () => {
        this.#open = !this.#open;
        this.#all = false;
        c.redraw();
      },
      "button",
    );
  }

  #row(c: PageContext, el: HTMLElement, p: Pending): void {
    if (p.kind === "period") {
      periodRow(c, el, p);
      return;
    }
    const row = createDiv(el, { cls: "hueke-todo-row" });
    const open = createDiv(row, { cls: "hueke-todo-open hueke-link" });
    const what = createDiv(open, { cls: "hueke-todo-what" });
    const title = createDiv(what, { cls: "hueke-todo-title" });
    const note = createDiv(what, { cls: "hueke-todo-note" });
    createSpan(note, { cls: p.overdue ? "hueke-error" : "", text: p.date });
    if (p.kind === "statement") {
      title.textContent = t("calendar.due", { account: accountName(c.ledger, p.account.id) });
      createSpan(note, { text: statementName(p.label) });
      amountText(open, c.show, p.remaining, undefined, { cls: "hueke-amount" });
      activatable(open, () => {
        c.open(statementLink(p.account.id, p.label));
      });
      return;
    }
    const tx = p.transaction;
    const { kind } = periodKind(c.ledger, tx);
    if (kind) kindChip(note, kind);
    const name = transactionTitle(c.ledger, tx);
    title.textContent = name || t("transaction.untitled");
    title.classList.toggle("is-untitled", name === "");
    const figure = headlineFigure(c, tx);
    if (figure) drawFigure(open, figure);
    activatable(open, () => {
      c.popup({ kind: "transaction", id: tx.id });
    });
    if (!isWritable(c.ledger, tx)) return;
    button(row, t("transaction.occurrence.occurred"), () => {
      this.#asked = { id: tx.id, origin: JSON.stringify(tx.origin) };
      this.#flow.reset();
      this.#write(c, tx);
    }).disabled = this.#flow.busy;
    if (this.#asked?.id === tx.id) this.#waiting(c, el, tx);
  }

  /** Writes it at once when the check finds nothing; else what it found is shown under the row. */
  #write(c: PageContext, tx: Transaction): void {
    const make = (): readonly TextPatch[] | TextPatch =>
      setOccurrence(c.ledger, { id: tx.id, occurrence: "occurred" });
    void this.#flow.run(c, make, {
      check: true,
      onWritten: () => {
        this.#asked = undefined;
      },
    });
  }

  /** Under its row: what the check found, with what goes on with it. */
  #waiting(c: PageContext, el: HTMLElement, tx: Transaction): void {
    const box = createDiv(el, { cls: "hueke-todo-waiting" });
    this.#flow.draw(box);
    if (this.#flow.busy) return;
    const buttons = createDiv(box, { cls: "hueke-form-buttons" });
    if (this.#flow.found)
      button(buttons, t("write.anyway"), () => {
        this.#write(c, tx);
      }).classList.add("mod-cta");
    button(buttons, t("form.cancel"), () => {
      this.#asked = undefined;
      this.#flow.reset();
      c.redraw();
    });
  }

  /** After a reload the ID may name another transaction: what was asked of it is dropped. */
  #settle(c: PageContext): void {
    if (!this.#asked || this.#flow.busy) return;
    const now = transactionIndex(c.ledger).get(this.#asked.id);
    if (now?.occurrence === "planned" && JSON.stringify(now.origin) === this.#asked.origin) return;
    this.#asked = undefined;
    this.#flow.reset();
  }
}

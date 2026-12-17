// The calendar's "To do" part (`pendingAt`): a row for each planned transaction whose day has
// passed or is near, with the button that says it occurred, and for each statement to pay. A row
// opens its transaction, or its statement in the reconcile tab. Nothing is drawn when nothing
// waits.

import { setOccurrence, type TextPatch, type Transaction } from "@hueke/hueke";
import { t } from "../../i18n";
import { today } from "../../ledger/calendar";
import { transactionIndex } from "../../ledger/memo";
import { pendingAt, type Pending } from "../../ledger/pending";
import { isWritable } from "../../ledger/write";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { statementLink } from "../host";
import { amountText, button } from "./controls";
import { headlineFigure, transactionTitle } from "./feed";
import type { PageContext } from "./page";
import { statementName } from "./reconcile/account";
import { drawFigure } from "./timeline";
import { WriteFlow } from "./write";

/** The most rows drawn until the rest are asked for. */
const MAX_ROWS = 5;

/** An account's name where room is short: its display name, else its last segment. */
export const shortAccount = (account: {
  readonly id: string;
  readonly displayName?: string;
}): string => account.displayName ?? account.id.split(":").at(-1) ?? account.id;

export class TodoList {
  /** Whether every row is drawn; not saved. */
  #all = false;
  /** The transaction being said to have occurred, with its record then, as JSON. */
  #asked: { readonly id: string; readonly origin: string } | undefined;
  readonly #flow = new WriteFlow();

  render(c: PageContext, el: HTMLElement): void {
    this.#settle(c);
    const pending = pendingAt(c.ledger, today());
    if (pending.length === 0) return;
    const section = createDiv(el, { cls: "hueke-section hueke-todo" });
    createEl(section, "h4", { text: t("calendar.todo") });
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

  #row(c: PageContext, el: HTMLElement, p: Pending): void {
    const row = createDiv(el, { cls: "hueke-todo-row" });
    const open = createDiv(row, { cls: "hueke-todo-open hueke-link" });
    const what = createDiv(open, { cls: "hueke-todo-what" });
    const title = createDiv(what, { cls: "hueke-todo-title" });
    const note = createDiv(what, { cls: "hueke-todo-note" });
    createSpan(note, { cls: p.overdue ? "hueke-error" : "", text: p.date });
    if (p.kind === "statement") {
      title.textContent = t("calendar.due", { account: shortAccount(p.account) });
      note.append(` · ${statementName(p.label)}`);
      amountText(open, c.show, p.remaining, undefined, { cls: "hueke-amount" });
      activatable(open, () => {
        c.open(statementLink(p.account.id, p.label));
      });
      return;
    }
    const tx = p.transaction;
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

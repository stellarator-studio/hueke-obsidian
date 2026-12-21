// What the forms that write to the ledger share: the dialog's title, the form itself, inert while
// it checks or writes, its fields, each under its name, and its foot: a line of what is worth
// knowing, the file it writes to, the text Core will write, folded, why it cannot be written, and
// the buttons.

import type { Hueke, TextPatch } from "@hueke/hueke";
import { t } from "../../i18n";
import { inputProblem } from "../../ledger/input";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { button } from "./controls";
import { highlighted } from "./module";
import type { PageContext } from "./page";
import { isTouch } from "./pickers/sheet";
import { WriteFlow } from "./write";

interface FootOptions {
  /** The module written to; none for a change, which stays in its own. */
  readonly file?: string;
  /** Another module chosen; without it the file is only told. */
  readonly onFile?: (file: string) => void;
  /** A line about what the form holds, such as that its account exists; empty for none. */
  hint?(): string;
  /** Runs after each change, for what else in the form follows it. */
  follow?(): void;
  /** The text to be written; throws with why Core refuses it. */
  text(): string;
  /** Reads each field by itself and tells its problem under it; whether any has one. */
  read?(): boolean;
  /** Whether the form is not filled in yet: there is nothing to write, nor to say about it. */
  unfilled?(): boolean;
  patch(): TextPatch;
  /** Runs once it is written and the form closed, such as to use what was added. */
  written?(): void;
  /**
   * Empties the form for the next one, in place of closing it: with it, there is a second button
   * that writes and goes on.
   */
  readonly again?: () => void;
}

/** The dialog's title: what is written, small and faint, then what is done, in parentheses. */
export function formHeading(el: HTMLElement, what: string, action: string): void {
  el.textContent = "";
  createSpan(el, { cls: "hueke-dialog-context", text: `${what} |` });
  createSpan(el, { cls: "hueke-dialog-subject", text: `(${action})` });
}

/** A row of fields side by side, onto the next line where they do not fit. */
export function formRow(form: HTMLElement): HTMLElement {
  return createDiv(form, { cls: "hueke-form-fields" });
}

/** Where a field is, and the line under it that says why Core cannot read what is in it. */
export interface Field {
  readonly row: HTMLElement;
  /** Says it in red, or nothing once it can be read. */
  readonly tell: (problem: string | undefined) => void;
}

/** The line under `marked`, which is outlined in red with it. */
export function problemLine(parent: HTMLElement, marked: HTMLElement): Field["tell"] {
  const line = createDiv(parent, { cls: "hueke-form-problem", attr: { role: "alert" } });
  return (problem) => {
    if (line.textContent !== (problem ?? "")) line.textContent = problem ?? "";
    marked.classList.toggle("has-problem", problem !== undefined);
  };
}

/**
 * A field: its name, right under it the row its chips go in, then its problem, if any. One that is
 * `optional` is there only while it has a value or is being filled in.
 */
export function formField(row: HTMLElement, name: string, optional = false): Field {
  const field = createDiv(row, {
    cls: `hueke-form-field${optional ? " is-optional" : ""}`,
    attr: { role: "group", "aria-label": name },
  });
  createDiv(field, { cls: "hueke-form-label", text: name });
  const chips = createDiv(field, { cls: "hueke-form-row" });
  return { row: chips, tell: problemLine(field, field) };
}

/** Why Core cannot read a record of a field alone (`inputProblem`). */
export function recordProblem(ledger: Hueke, record: string): string | undefined {
  return inputProblem(ledger, record, t("form.unreadable"));
}

/** Why an account cannot be named so; none when it can, or while it is empty. */
export function accountProblem(ledger: Hueke, account: string): string | undefined {
  if (account === "") return undefined;
  // Core would take what follows a space for the amount.
  if (/\s/.test(account)) return t("form.noSpaces");
  return recordProblem(ledger, `2000-01-01\n    ${account}  1 X\n    A:B`);
}

/** Why an amount cannot be read; none when it can, or while it is left empty. */
export function amountProblem(
  ledger: Hueke,
  number: string,
  commodity: string,
): string | undefined {
  if (number === "") return undefined;
  return recordProblem(ledger, `2000-01-01\n    A:B  ${`${number} ${commodity}`.trim()}\n    A:C`);
}

/** How long typing stops before the fields are read, in milliseconds. */
const READ_PAUSE = 400;

/** How long a phone's keyboard takes to come up, in milliseconds. */
const KEYBOARD_PAUSE = 350;

export class FormFoot {
  readonly #flow = new WriteFlow();
  /** Whether the preview is unfolded, kept as the form is drawn again. */
  #unfolded = false;
  #refresh: (() => void) | undefined;
  /** Reads the fields, and says why the whole cannot be written where no field does. */
  #read: (() => void) | undefined;
  #reading: number | undefined;

  get busy(): boolean {
    return this.#flow.busy;
  }

  /** The form's element: while checking or writing, what is written is what it held when asked. */
  form(el: HTMLElement): HTMLElement {
    const form = createDiv(el, { cls: `hueke-form${this.busy ? " is-busy" : ""}` });
    if (this.busy) form.setAttribute("inert", "");
    // A phone's keyboard comes over the page: what is typed in is brought above it.
    form.addEventListener("focusin", (e) => {
      const field = e.target as HTMLElement;
      // A read-only one, such as a date, opens a sheet: nothing is typed in it.
      if (!isTouch(form) || !field.matches("input:not([readonly]), textarea")) return;
      window.setTimeout(() => {
        if (field.isConnected) field.scrollIntoView({ block: "center" });
      }, KEYBOARD_PAUSE);
    });
    return form;
  }

  /** After a change in the form: forgets what a check found, and follows what the form holds. */
  changed(): void {
    this.#flow.reset();
    this.#refresh?.();
    // Half-typed is no mistake yet: what is wrong is told once typing pauses.
    window.clearTimeout(this.#reading);
    this.#reading = window.setTimeout(() => {
      this.#read?.();
    }, READ_PAUSE);
  }

  draw(c: PageContext, form: HTMLElement, o: FootOptions): void {
    const hint = createDiv(form, { cls: "hueke-form-hint" });
    if (o.file !== undefined) this.#file(c, form, o.file, o.onFile);
    const fold = createEl(form, "details", { cls: "hueke-form-fold" });
    fold.open = this.#unfolded;
    createEl(fold, "summary", { text: t("form.preview") });
    fold.addEventListener("toggle", () => {
      this.#unfolded = fold.open;
    });
    const preview = createEl(fold, "pre", { cls: "hueke-form-preview" });
    const problem = createDiv(form, { cls: "hueke-write-note hueke-form-problem" });
    const flow = createDiv(form, { cls: "hueke-form-flow" });
    const buttons = createDiv(form, { cls: "hueke-form-buttons" });
    const writing = (onWritten: () => void) => (): void => {
      void this.#flow.run(c, () => o.patch(), { check: true, onWritten });
    };
    const write = button(
      buttons,
      "",
      writing(() => {
        c.close();
        o.written?.();
      }),
    );
    write.classList.add("mod-cta");
    const { again } = o;
    const next =
      again &&
      button(
        buttons,
        t("form.writeAgain"),
        writing(() => {
          again();
        }),
      );
    button(buttons, t("form.cancel"), () => {
      c.close();
    });
    /** Why Core refuses the whole, as it is now. */
    let refused: string | undefined;
    this.#refresh = () => {
      o.follow?.();
      hint.textContent = o.hint?.() ?? "";
      preview.textContent = "";
      flow.textContent = "";
      refused = undefined;
      try {
        highlighted(preview, o.text().trimEnd(), false);
      } catch (e) {
        refused = e instanceof Error ? e.message : String(e);
      }
      // What is written now may be readable again: what was wrong is not said longer than it is.
      if (refused === undefined) problem.textContent = "";
      this.#flow.draw(flow);
      write.textContent = t(this.#flow.found ? "write.anyway" : "form.write");
      write.disabled = this.busy || o.unfilled?.() === true;
      if (next) next.disabled = write.disabled;
    };
    this.#read = () => {
      if (!form.isConnected) return;
      const told = o.read?.() === true;
      // Said once: under its field, or by the flow when asked to write.
      const said = told || this.#flow.message !== undefined || o.unfilled?.() === true;
      problem.textContent = said ? "" : (refused ?? "");
    };
    this.#refresh();
    this.#read();
  }

  /** The file as a line of text; pressing it opens the ledger's modules as a menu. */
  #file(
    c: PageContext,
    form: HTMLElement,
    file: string,
    onFile: ((file: string) => void) | undefined,
  ): void {
    const line = createDiv(form, { cls: "hueke-form-file" });
    let now = file;
    const text = createSpan(line, { attr: { title: now } });
    const say = (): void => {
      text.textContent = t("form.writeTo", { file: now.slice(now.lastIndexOf("/") + 1) });
      text.setAttribute("title", now);
    };
    say();
    const modules = c.ledger.modules;
    if (!onFile || modules.length < 2) return;
    line.classList.add("is-choice");
    icon(createSpan(line, { cls: "hueke-picker-chevron" }), "chevron-down");
    line.setAttribute("aria-haspopup", "menu");
    activatable(
      line,
      () => {
        c.host.showMenu(
          modules.map((m) => ({
            title: m,
            icon: "file-text",
            checked: m === now,
            onClick: () => {
              now = m;
              say();
              onFile(m);
              this.changed();
            },
          })),
          line,
        );
      },
      "button",
    );
  }
}

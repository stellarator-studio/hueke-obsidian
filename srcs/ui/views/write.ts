// Writing to the ledger from a view: Core's patches are checked first, by loading the ledger with
// them applied, and only what that would newly report is shown, with the button then writing all
// the same; with nothing new, they are written at once. The platform writes them as one, reloads,
// and offers to undo.

import type { Diagnostic, TextPatch } from "@hueke/hueke";
import { t } from "../../i18n";
import { messageOf } from "../../ledger/format";
import { fileEdits, newProblems, type FileEdit } from "../../ledger/write";
import { createDiv } from "../dom";
import type { PageContext } from "./page";

export interface WriteOptions {
  /**
   * Whether to check first: false for a change of marks alone, which Core keeps valid, for a
   * setting, whose diagnostics are on its row, and for a price.
   */
  readonly check: boolean;
  /** Runs once the patches are written, such as closing the dialog. */
  onWritten?(): void;
}

/** One write in a view: whether it is under way, and what it found against it. */
export class WriteFlow {
  /** Set while checking or writing; the controls are disabled. */
  busy = false;
  /**
   * What loading the result would newly report, once checked: writing then goes ahead, all the
   * same when it found any.
   */
  problems: readonly Diagnostic[] | undefined;
  /** Why the last write did not happen. */
  message: string | undefined;
  /** Whether the check itself failed: the button then writes without it. */
  #failed = false;

  /** Forgets what was found, such as after the form changed. */
  reset(): void {
    this.problems = undefined;
    this.message = undefined;
    this.#failed = false;
  }

  /** Whether the check found anything, which the button then writes all the same. */
  get found(): boolean {
    return (this.problems?.length ?? 0) > 0 || this.#failed;
  }

  /**
   * Checks the patches without writing them, such as before asking whether to remove: what it
   * finds is shown with the question, and `run` then writes without checking again.
   */
  async check(c: PageContext, make: () => TextPatch | readonly TextPatch[]): Promise<void> {
    if (this.busy) return;
    const patches = this.#make(c, make);
    if (!patches) return;
    this.problems = await this.#check(c, fileEdits(c.ledger, patches));
    c.redraw();
  }

  /**
   * Makes the patches and writes them: first checked, unless the problems found are shown
   * already, which writes them all the same. Core refusing the record says why.
   */
  async run(
    c: PageContext,
    make: () => TextPatch | readonly TextPatch[],
    options: WriteOptions,
  ): Promise<void> {
    if (this.busy) return;
    const patches = this.#make(c, make);
    if (!patches) return;
    if (patches.length === 0) {
      options.onWritten?.();
      c.redraw();
      return;
    }
    const edits = fileEdits(c.ledger, patches);
    if (options.check && this.problems === undefined) {
      const found = await this.#check(c, edits);
      if (found.length > 0 || this.#failed) {
        this.problems = found;
        c.redraw();
        return;
      }
    }
    this.busy = true;
    this.problems = undefined;
    c.redraw();
    const files = edits.map((e) => e.path).join(", ");
    let result: "applied" | "changed";
    try {
      result = await c.host.applyEdits(edits, t("write.done", { file: files }));
    } catch {
      result = "changed";
    } finally {
      this.busy = false;
    }
    if (result === "changed") {
      this.message = t("options.changed");
      c.redraw();
      return;
    }
    options.onWritten?.();
    // The ledgers reloaded while this was still busy: what stays open is drawn again, done.
    c.redraw();
  }

  /** Core's patches; on Core refusing the record, none, with why as the message. */
  #make(
    c: PageContext,
    make: () => TextPatch | readonly TextPatch[],
  ): readonly TextPatch[] | undefined {
    try {
      const made = make();
      this.message = undefined;
      // A patch that puts back the text it replaces, such as an edit that changed nothing, is
      // left out.
      return ("source" in made ? [made] : made).filter((p) => p.text !== p.expect);
    } catch (e) {
      this.problems = undefined;
      this.message = messageOf(e);
      c.redraw();
      return undefined;
    }
  }

  /** What loading the ledger with the edits would newly report; busy meanwhile. */
  async #check(c: PageContext, edits: readonly FileEdit[]): Promise<readonly Diagnostic[]> {
    this.busy = true;
    c.redraw();
    // The check loads the whole ledger: the busy state is drawn first.
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    try {
      return newProblems(c.ledger, edits, c.diagnostics, c.host.settings().strict);
    } catch (e) {
      this.#failed = true;
      this.message = t("write.checkFailed", { message: messageOf(e) });
      return [];
    } finally {
      this.busy = false;
    }
  }

  /** Under the form, before its buttons: why it was not written, or what the check found. */
  draw(el: HTMLElement): void {
    if (this.busy) createDiv(el, { cls: "hueke-write-note", text: t("options.writing") });
    if (this.message !== undefined)
      createDiv(el, { cls: "hueke-write-note hueke-error", text: this.message });
    const problems = this.problems;
    if (!problems || problems.length === 0) return;
    const box = createDiv(el, { cls: "hueke-write-problems" });
    createDiv(box, { cls: "hueke-write-note", text: t("write.problems") });
    for (const d of problems)
      createDiv(box, {
        cls: `hueke-option-diagnostic hueke-${d.severity}`,
        text: `${d.code}: ${d.message}`,
      });
  }
}

// The ledgers found, to choose one, to hide or show each in the settings menu, and to create
// another. The ledger page shows it while no ledger is chosen, and when asked from that menu.

import { t } from "../../i18n";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import type { Host } from "../host";
import { ICON } from "../icon";
import { icon } from "../icons";
import { ledgerOption, type LedgerOption } from "../panel";
import { hiddenWith } from "../settings";
import { button } from "./controls";
import { openNewLedger } from "./forms/new-ledger";

/** What the manager asks of the page. */
interface LedgerMoves {
  /** The ledger the page shows, if one is chosen. */
  shown(): string | undefined;
  /** Shows a ledger, also one just created. */
  choose(root: string): void;
  /** Told of each ledger hidden, before it is saved. */
  hidden(root: string): void;
}

export class LedgerManager {
  /** Whether the hidden ledgers are unfolded, kept as they are drawn again. */
  #unfolded = false;

  constructor(
    private readonly host: Host,
    private readonly moves: LedgerMoves,
  ) {}

  /**
   * Draws the button that creates a ledger, the ledgers listed in the menu, then the hidden ones,
   * folded. Returns what to press first: the first ledger, else that button.
   */
  draw(parent: HTMLElement): HTMLElement {
    const el = createDiv(parent, { cls: "hueke-ledgers" });
    const hidden = new Set(this.host.settings().hiddenLedgers);
    const all = [...this.host.store.roots.values()].map(ledgerOption);
    const bar = createDiv(el, { cls: "hueke-ledger-bar" });
    if (all.length > 0) createDiv(bar, { cls: "hueke-form-kept", text: t("manageLedgers.desc") });
    const create = button(bar, t("newLedger.title"), () => {
      openNewLedger(this.host, (path) => {
        this.moves.choose(path);
      });
    });
    create.classList.add("mod-cta");
    if (all.length === 0) {
      // There may be ledgers the scope does not look at.
      button(bar, t("page.settings.more"), () => {
        this.host.openSettings();
      });
      return create;
    }
    const rows = (parent: HTMLElement, options: readonly LedgerOption[]): HTMLElement[] => {
      const list = createDiv(parent, { cls: "hueke-ledger-list" });
      return options.map((o) => this.#row(list, o, !hidden.has(o.root)));
    };
    const listed = rows(
      el,
      all.filter((o) => !hidden.has(o.root)),
    );
    const others = all.filter((o) => hidden.has(o.root));
    if (others.length > 0) {
      const fold = createEl(el, "details", { cls: "hueke-form-fold" });
      fold.open = this.#unfolded;
      createEl(fold, "summary", { text: t("manageLedgers.hidden", { count: others.length }) });
      fold.addEventListener("toggle", () => {
        this.#unfolded = fold.open;
      });
      rows(fold, others);
    }
    return listed[0] ?? create;
  }

  /** One ledger: pressing it chooses it; its switch, beside that, hides or shows it. */
  #row(list: HTMLElement, o: LedgerOption, on: boolean): HTMLElement {
    const current = o.root === this.moves.shown();
    const row = createDiv(list, {
      cls: `hueke-ledger-option${current ? " is-current" : ""}${on ? "" : " is-hidden"}`,
    });
    const name = createDiv(row, {
      cls: "hueke-ledger-name",
      attr: { title: o.root, ...(current && { "aria-current": "true" }) },
    });
    icon(createSpan(name, { cls: "hueke-ledger-icon" }), ICON);
    const text = createDiv(name, { cls: "hueke-ledger-text" });
    pathLines(text, o.root);
    createDiv(text, { cls: "hueke-ledger-note", text: o.note });
    activatable(
      name,
      () => {
        this.moves.choose(o.root);
      },
      "button",
    );
    // The platform's own switch, by its classes.
    const toggle = createEl(row, "label", {
      cls: `checkbox-container hueke-ledger-switch${on ? " is-enabled" : ""}`,
    });
    const input = createEl(toggle, "input", {
      type: "checkbox",
      attr: { "aria-label": `${t("manageLedgers.show")}: ${o.root}` },
    });
    input.checked = on;
    input.addEventListener("change", () => {
      toggle.classList.toggle("is-enabled", input.checked);
      this.#show(o.root, input.checked);
    });
    return name;
  }

  /** Saves whether a ledger is listed in the menu; the page is then drawn again. */
  #show(root: string, on: boolean): void {
    if (!on) this.moves.hidden(root);
    const settings = this.host.settings();
    const hiddenLedgers = hiddenWith(settings, root, !on);
    // Hidden, it is not what a new page opens on either.
    const forgotten = !on && settings.lastLedger === root;
    void this.host.update({ hiddenLedgers, ...(forgotten && { lastLedger: "" }) }, false);
  }
}

/**
 * A path as its folder, small, over the file's name. Where the folder does not fit, its first part
 * is cut short, as the last folder tells ledgers with the same file name apart.
 */
function pathLines(el: HTMLElement, path: string): void {
  const parts = path.split("/");
  const file = parts.pop() ?? path;
  const last = parts.pop();
  if (last !== undefined) {
    const folder = createDiv(el, { cls: "hueke-ledger-folder" });
    if (parts.length > 0) {
      createSpan(folder, { cls: "hueke-ledger-above", text: parts.join("/") });
      createSpan(folder, { text: "/" });
    }
    createSpan(folder, { cls: "hueke-ledger-last", text: last });
  }
  createDiv(el, { cls: "hueke-ledger-file", text: file });
}

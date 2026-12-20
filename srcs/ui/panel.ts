// What every ledger view shares: a choice of ledger, controls that stay while the ledgers reload,
// a body drawn again on every change, and the message shown when there is no ledger. A panel is
// drawn into an element the platform gives it, such as an Obsidian view's content.
//
// Drawing again keeps the scroll position; a step of navigation starts at the top. The ledger
// shown is not part of the history: going back or forward moves between tabs and accounts but
// stays on the ledger last chosen.

import { presenter, type Presenter } from "../ledger/display";
import { formatLocale, t } from "../i18n";
import { clear, createDiv, errorBox } from "./dom";
import type { Host, MenuItem, TitlePart } from "./host";
import { savedObject } from "../ledger/saved";
import type { LedgerEntry, LedgerRoot, StoreProblem } from "../ledger/store";

export abstract class LedgerPanel {
  /** Called when the panel's own state changes, for the platform to save it. */
  onStateChange: () => void = () => {
    // Nothing to save until the platform asks.
  };
  /**
   * Moves the panel to a new state as one step of navigation, such as another tab or account. A
   * platform with history records the step, so going back returns to the state before it.
   * Without one, the panel just takes the new state.
   */
  onNavigate: (state: Record<string, unknown>) => void = (state) => {
    this.setState(state);
    this.onStateChange();
  };
  /** The chosen ledger's root; "" while none is chosen. */
  #root: string;
  /**
   * Counts the changes of ledger. It is saved with the state, so a state saved before the last
   * change, such as an earlier step of the history, does not bring back the ledger it showed. At
   * 0 the ledger is the one the panel started on, which nobody chose in it.
   */
  #rootVersion = 0;
  /** Set by a step of navigation: the next drawing starts at the top. */
  #toTop = false;
  // Created when the panel is mounted; state can be set before that.
  #container: HTMLElement | undefined;
  #controlsEl: HTMLElement | undefined;
  #bodyEl: HTMLElement | undefined;

  /** `root` is the ledger chosen at first, until a state names another; none without it. */
  constructor(
    protected readonly host: Host,
    root = "",
  ) {
    this.#root = root;
  }

  /**
   * Whether moving around inside the panel is navigation, kept in the platform's history (back
   * and forward). A platform may then also open other things in its place, as it does for notes.
   */
  readonly navigable: boolean = false;

  /**
   * Whether the controls are a header that stays above the scrolling body, as in a sidebar view.
   * The platform then gives `mount` a place for them outside the scrolling container.
   */
  readonly fixedHeader: boolean = false;

  /** A name for the kind of view, unique among the panels. */
  abstract readonly type: string;
  /** The icon's name (see `icons.ts`). */
  abstract readonly icon: string;
  abstract title(): string;

  /**
   * What the title is part of, shown before it as a path is, such as the page whose tab the title
   * names; empty for a panel whose title stands alone.
   */
  titlePath(): readonly TitlePart[] {
    return [];
  }

  /** What the title opens as a menu, such as the tabs of a page; empty when it opens nothing. */
  titleMenu(): readonly MenuItem[] {
    return [];
  }

  /** Buttons beside the panel's menu, such as a filter; `checked` marks one as active. */
  actions(): readonly MenuItem[] {
    return [];
  }

  /** Draws the controls once; call `refresh` when they change. */
  protected abstract buildControls(el: HTMLElement): void;

  /** Draws the body from the ledger. It may throw, such as on time text the API rejects. */
  protected abstract render(entry: LedgerEntry, el: HTMLElement): void;

  /** Draws something in place of the ledger, such as the list of them; whether it did. */
  protected renderInstead(_el: HTMLElement): boolean {
    return false;
  }

  /**
   * Called when there is no ledger to draw: it is loading, it failed, or there is none. `el` is the
   * body, after the text that says why.
   */
  protected withoutLedger(_el: HTMLElement): void {
    // Nothing by default.
  }

  /** The panel's own state, saved by the platform. */
  protected viewState(): Record<string, unknown> {
    return {};
  }

  protected applyState(_state: Record<string, unknown>): void {
    // Panels without state of their own keep nothing.
  }

  /** Called when a ledger is opened, the one shown too; not when a saved state is taken back. */
  protected ledgerChosen(_root: string): void {
    // Nothing by default.
  }

  /** The entries of the panel's own menu. */
  menu(): readonly MenuItem[] {
    return [];
  }

  getState(): Record<string, unknown> {
    return { ...this.viewState(), ledger: this.#root, ledgerVersion: this.#rootVersion };
  }

  /**
   * Follows the chosen ledger to its new path when its file is renamed, also in the states saved
   * before; it is drawn once the store has found it there. Whether it was this panel's.
   */
  renamed(old: string, path: string): boolean {
    if (this.#root === "" || this.#root !== old) return false;
    this.#root = path;
    this.#rootVersion++;
    return true;
  }

  setState(state: unknown): void {
    this.#apply(state);
    this.rebuild();
  }

  #apply(state: unknown): void {
    const s = savedObject(state);
    const { ledger, ledgerVersion: version } = s;
    // A state saved while none was chosen names none: the ledger stays.
    if (typeof ledger === "string" && ledger !== "") {
      if (typeof version !== "number") {
        this.#open(ledger);
        this.ledgerChosen(ledger);
      } else if (version > this.#rootVersion) {
        // Saved by a panel there before this one, on a ledger chosen in it.
        this.#root = ledger;
        this.#rootVersion = version;
      }
    }
    this.applyState(s);
  }

  /** Takes a ledger as the one chosen, also the one the panel started on. */
  #open(root: string): void {
    if (root === this.#root && this.#rootVersion > 0) return;
    this.#root = root;
    this.#rootVersion++;
  }

  /**
   * Navigates: `change` edits the panel's state, and the new state goes to the platform as one
   * step. The panel is put back as it was first, so the platform sees where the step started.
   */
  protected navigate(change: () => void): void {
    const before = this.getState();
    change();
    const after = this.getState();
    this.#apply(before);
    this.#toTop = true;
    this.onNavigate(after);
  }

  /**
   * Draws the panel into `container`, which scrolls, and follows the store; returns a function
   * that stops it. With a `header`, outside the scrolling container, the controls go there.
   */
  mount(container: HTMLElement, header?: HTMLElement): () => void {
    clear(container);
    container.classList.add("hueke-view");
    this.#container = container;
    if (header) clear(header);
    this.#controlsEl = createDiv(header ?? container, { cls: "hueke-controls" });
    this.#bodyEl = createDiv(container, { cls: "hueke-body" });
    this.buildControls(this.#controlsEl);
    const off = this.host.store.on(() => {
      this.refresh();
    });
    this.refresh();
    return off;
  }

  /** Rebuilds the controls, for state set after the panel was mounted. */
  rebuild(): void {
    if (!this.#controlsEl) return;
    clear(this.#controlsEl);
    this.buildControls(this.#controlsEl);
    this.refresh();
  }

  refresh(): void {
    const body = this.#bodyEl;
    if (!body) return;
    const top = this.#toTop ? 0 : this.scrollPosition();
    this.#toTop = false;
    clear(body);
    if (this.renderInstead(body)) {
      this.scrollTo(top);
      return;
    }
    const entry = this.entry();
    if (!entry) {
      createDiv(body, { cls: "hueke-empty", text: this.#waiting() });
      this.withoutLedger(body);
      this.scrollTo(top);
      return;
    }
    try {
      this.render(entry, body);
    } catch (e) {
      clear(body);
      errorBox(body, e);
    }
    // Clearing the body shortened it, which moved the view up; back to where it was.
    this.scrollTo(top);
  }

  /** The root of the ledger to show, loaded or not: the chosen one, if it is there. */
  protected rootToShow(): string | undefined {
    return this.host.store.roots.has(this.#root) ? this.#root : undefined;
  }

  /** The ledger shown, once it is loaded; asking for it is left to drawing. */
  protected entry(): LedgerEntry | undefined {
    const root = this.rootToShow();
    return root === undefined ? undefined : this.host.store.ledgers.get(root);
  }

  /** Whether a ledger is chosen, also while it is not found, as before the files are read. */
  protected get chosen(): boolean {
    return this.#root !== "";
  }

  /** The root of the ledger shown, loaded or not, if there is one. */
  shownRoot(): string | undefined {
    return this.rootToShow();
  }

  /**
   * What is said instead of the ledger: why it failed, or that it is loading, asking the store
   * for it; else that none is chosen, or why there is none.
   */
  #waiting(): string {
    const { store } = this.host;
    const root = this.rootToShow();
    if (root === undefined)
      return store.roots.size > 0 ? t("store.unchosen") : problemText(store.problem);
    const failed = store.failures.get(root);
    if (failed !== undefined) return t("store.failed", { message: failed });
    store.want(root);
    return t("store.loading");
  }

  /** How amounts are shown in a ledger, by the display settings. */
  protected presenter(entry: LedgerEntry): Presenter {
    const settings = this.host.settings();
    // Large figures follow the interface language unless the setting says: 萬 and 億 for the
    // languages of Taiwan, thousands and millions for the others.
    const bigNumbers =
      settings.bigNumbers !== "auto"
        ? settings.bigNumbers
        : formatLocale() === "zh-TW"
          ? "eastern"
          : "western";
    return presenter(entry.ledger, { ...settings, bigNumbers });
  }

  /** How far the panel is scrolled down, in pixels. */
  scrollPosition(): number {
    return this.#container?.scrollTop ?? 0;
  }

  /** Scrolls the panel, such as back to where a step of the history was left. */
  scrollTo(top: number): void {
    if (this.#container) this.#container.scrollTop = top;
  }

  /**
   * The ledgers to choose from, and the choosing. A hidden one is left out, except while it is
   * shown, as when it was opened from its file.
   */
  protected ledgerChoice(): LedgerChoice {
    const hidden = new Set(this.host.settings().hiddenLedgers);
    return {
      options: [...this.host.store.roots.values()]
        .filter(({ root }) => !hidden.has(root) || root === this.#root)
        .map(ledgerOption),
      choose: (root) => {
        this.#open(root);
        if (root !== "") this.ledgerChosen(root);
        this.refresh();
        this.onStateChange();
      },
    };
  }
}

/** Why there is no ledger to show, in words. */
export function problemText(problem: StoreProblem | undefined): string {
  switch (problem?.kind) {
    case "loading":
      return t("store.loading");
    case "failed":
      return t("store.failed", { message: problem.message });
    case "none":
    case undefined:
      return t("store.none");
  }
}

/**
 * A ledger as an option of the choice: its root, with how many transactions it writes and how
 * many files it has as a note beside it; known from parsing, so a ledger not loaded has it too.
 */
export function ledgerOption(found: LedgerRoot): LedgerOption {
  const count = new Intl.NumberFormat(formatLocale());
  return {
    root: found.root,
    text: found.root,
    note: t("view.ledger.summary", {
      transactions: count.format(found.transactions),
      files: count.format(found.files.size),
    }),
  };
}

/** An option of the choice of ledger. */
export interface LedgerOption {
  readonly root: string;
  readonly text: string;
  readonly note: string;
}

/** A choice of ledger: its options, and choosing one. */
interface LedgerChoice {
  readonly options: readonly LedgerOption[];
  readonly choose: (root: string) => void;
}

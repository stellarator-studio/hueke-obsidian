// What the ledger page and what is drawn on it know of each other: what the page gives a tab or a
// dialog, and what it asks of them. The page knows its tabs and dialogs; they know only this.

import type { Diagnostic, Hueke } from "@hueke/hueke";
import type { Presenter } from "../../ledger/display";
import type { Condition, Filters } from "../../ledger/filters";
import type { Host, PageLink, PopupLink } from "../host";

/** What a tab gets from the page: the ledger, how to show amounts, and ways to move. */
export interface PageContext {
  readonly host: Host;
  readonly root: string;
  readonly ledger: Hueke;
  /** The ledger's diagnostics, as loaded. */
  readonly diagnostics: readonly Diagnostic[];
  readonly show: Presenter;
  /**
   * Moves to a place on the page, as a step of navigation; a tab alone that is shown stays. From
   * a dialog, the dialogs close first.
   */
  open(link: PageLink): void;
  /** Opens a dialog over the page, above any open one. */
  popup(link: PopupLink): void;
  /** Opens a file, such as a document; from a dialog, the dialogs close first. */
  openFile(path: string): void;
  /** Draws the tab again after its state changed. */
  redraw(): void;
  /** Saves the tab's state after it changed with nothing to draw. */
  save(): void;
  /** Changes the tab's state as one step of navigation, which going back undoes. */
  navigate(change: () => void): void;
  /** In a dialog, closes it; nothing on the page itself. */
  close(): void;
}

/** What a dialog draws: its title, and its body, drawn again when it redraws. */
export interface PopupContent {
  title(): string;
  /** Draws more of the title after `title()`, such as what the dialog is about; nothing without. */
  heading?(context: PageContext, el: HTMLElement): void;
  /** Draws its buttons, beside what closes the dialog; nothing without. */
  tools?(context: PageContext, el: HTMLElement): void;
  render(context: PageContext, el: HTMLElement): void;
}

/**
 * The pinned header's parts: a title, empty unless the tab gives one, such as the month; a slot
 * each side of it; a row below for more; and the conditions set, as removable chips, on the
 * first row, left of the ledger. Parts left empty are not drawn.
 */
export interface HeaderSlots {
  readonly left: HTMLElement;
  readonly title: HTMLElement;
  readonly right: HTMLElement;
  readonly below: HTMLElement;
  readonly filters: HTMLElement;
}

/**
 * The query conditions of a tab, kept with its state: those it offers, in the order the panel
 * and the chips show them, and the filters set.
 */
export interface TabConditions {
  readonly offered: readonly Condition[];
  get(): Filters;
  set(filters: Filters): void;
}

/** The order of a timeline's dates: newest first, or oldest first. */
export type Order = "desc" | "asc";

/** A tab's order of dates, kept with its state, which the view's sort button switches. */
export interface TabOrder {
  get(): Order;
  set(order: Order): void;
}

/**
 * A tab keeps its own state, saved with the page. `S` is plain data that can be written as JSON;
 * `parse` reads it back from saved data, anything missing or unknown taking its default.
 */
export interface PageTab<S> {
  parse(state: unknown): S;
  save(): S;
  restore(state: S): void;
  /** Fills the pinned header: a title, such as a breadcrumb, buttons beside it, more below. */
  header?(context: PageContext, slots: HeaderSlots): void;
  /**
   * The tab's query conditions; a tab without them has no filter button. A getter gives undefined
   * while what the tab shows has none, such as the overview beside the custom reports.
   */
  readonly conditions?: TabConditions | undefined;
  /** Clears the conditions of a view not shown, which `conditions` does not give. */
  clearConditions?(): void;
  /**
   * What a new transaction starts from on this tab, such as the day or the account it shows;
   * nothing without.
   */
  newTransaction?(): { readonly day?: string; readonly account?: string };
  /**
   * On a tab of accounts, what a new account starts from, such as the account it shows.
   */
  newAccount?(): { readonly parent?: string };
  /**
   * The order of the tab's dates; a tab without one has no sort button. A getter gives undefined
   * while the tab shows nothing with dates, such as the account tab's top.
   */
  readonly order?: TabOrder | undefined;
  render(context: PageContext, el: HTMLElement): void;
}

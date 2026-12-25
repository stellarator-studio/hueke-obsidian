// What the views need from the platform they run on: the ledgers, the settings, and ways to open
// things the views do not draw themselves, such as a ledger file at a line or another view.

import type { Amount } from "@hueke/hueke";
import { NO_FILTERS, type Filters } from "../ledger/filters";
import type { LinkedSubject } from "../ledger/linked";
import type { Place } from "../ledger/place";
import type { LedgerSettings } from "./settings";
import type { LedgerStore } from "../ledger/store";
import type { FileEdit } from "../ledger/write";

/** The tabs of the ledger page. */
export type PageTabName =
  "calendar" | "reconcile" | "flow" | "planning" | "account" | "query" | "diagnostics";

/**
 * A place on the ledger page: a tab, with what it shows. Views link to the page with it, and the
 * page moves within itself with it.
 */
export type PageLink =
  /** A tab as it was left. */
  | { readonly tab: PageTabName }
  /** The overview on the custom reports, as they were left. */
  | { readonly tab: "flow"; readonly view: "reports" }
  /** The reconcile tab on the obligations, with their conditions as they were left. */
  | { readonly tab: "reconcile"; readonly view: "obligations" }
  /**
   * The account tab on one account, with these conditions; with `focus`, scrolled to that record
   * on its timeline.
   */
  | {
      readonly tab: "account";
      readonly account: string;
      readonly filters: Filters;
      readonly focus?: TimelineFocus;
    }
  /**
   * The reconcile tab on one account, "" for the list of them all; on one with a billing cycle,
   * on one statement: a period label or `n<number>`.
   */
  | {
      readonly tab: "reconcile";
      readonly account: string;
      readonly statement?: string;
      /** The date as of which, a local date; today without it. */
      readonly at?: string;
    }
  /**
   * The reconcile tab on all the Balance assertions of an account as of `at`, a local date, or
   * today, scrolled to `balance`, by its place in the ledger's Balances.
   */
  | {
      readonly tab: "reconcile";
      readonly view: "balances";
      readonly account: string;
      readonly balance: number;
      readonly at?: string;
    }
  /** The planning tab on one schedule or installment plan, by its anchor, with its periods. */
  | { readonly tab: "planning"; readonly rule: string }
  /** The query tab with these conditions. */
  | { readonly tab: "query"; readonly filters: Filters }
  /** The calendar on one day, a local date, in its month. */
  | { readonly tab: "calendar"; readonly day: string };

/**
 * A record on the account tab's timeline to scroll to: a Balance assertion, by its place in the
 * ledger's Balances, or a posting, by its ID.
 */
export type TimelineFocus = { readonly balance: number } | { readonly posting: string };

/**
 * What a dialog over the ledger page shows: one transaction, one Balance assertion with no
 * transaction, by its place in the ledger's Balances, the records linked to a subject, the
 * ledger's settings, one commodity, one account, one metadata key, or a form that writes a record
 * or a declaration.
 */
export type PopupLink =
  | { readonly kind: "transaction"; readonly id: string }
  | { readonly kind: "balance"; readonly index: number }
  | { readonly kind: "linked"; readonly subject: LinkedSubject }
  | { readonly kind: "options" }
  | { readonly kind: "commodity"; readonly id: string }
  | { readonly kind: "account"; readonly id: string }
  | { readonly kind: "metadata"; readonly key: string }
  | { readonly kind: "form"; readonly seed: FormSeed }
  | { readonly kind: "balanceForm"; readonly seed: BalanceSeed }
  | { readonly kind: "accountForm"; readonly seed: AccountSeed }
  | { readonly kind: "declareForm"; readonly seed: DeclareSeed }
  | { readonly kind: "ruleForm"; readonly seed: RuleSeed };

/** What the form of a schedule or an installment plan starts from: a new one, or one to change. */
export interface RuleSeed {
  readonly kind: "schedule" | "installment";
  readonly id?: string;
}

/**
 * What the transaction form starts from: a new transaction, on a day and with a first account
 * when given; a transaction to change, by ID; one to copy into a new one, by ID; or one to refund
 * with a new one, by ID. With `planned`, the day of a period of a schedule or an installment plan,
 * that period, of which the ledger has no transaction yet.
 */
export type FormSeed =
  | { readonly mode: "new"; readonly day?: string; readonly account?: string }
  | { readonly mode: "edit"; readonly id: string; readonly planned?: string }
  | { readonly mode: "copy"; readonly id: string }
  | { readonly mode: "refund"; readonly id: string };

/**
 * What the form of a commodity's, an entity's or a metadata key's declaration starts from: its ID,
 * or the key, when it is used.
 */
export interface DeclareSeed {
  readonly kind: "commodity" | "entity" | "metadata";
  readonly id?: string;
}

/**
 * What the form of a new account starts from: the account it goes under, when given, or its name:
 * as typed so far, such as where an account is chosen, or of one used without a declaration.
 */
export interface AccountSeed {
  readonly parent?: string;
  readonly name?: string;
  /** Runs with the account's name once it is written and the form closed. */
  readonly created?: (account: string) => void;
}

/** What the form of a Balance assertion starts from: the account, the day and the amount. */
export interface BalanceSeed {
  readonly account: string;
  readonly day: string;
  readonly amount: Amount;
  /**
   * To write off the rest of an obligation, the account: what is moved off it, in the ledger's
   * signs, to reach `amount`, zero.
   */
  readonly writeOff?: Amount;
}

/**
 * The account tab on one account, with the other conditions given; none without them. What the
 * account tab does not offer, such as a breakdown name, is dropped there.
 */
export function accountLink(account: string, filters: Filters = NO_FILTERS): PageLink {
  return { tab: "account", account, filters };
}

/**
 * The reconciliation of an account with a billing cycle on one statement, `statement` being a
 * period label or `n<number>`, as of `at`, a local date, or today. A statement Core lists only
 * once its period has started, so a period to come needs a date in it, such as its closing date.
 */
export function statementLink(account: string, statement: string, at?: string): PageLink {
  return { tab: "reconcile", account, statement, ...(at !== undefined && { at }) };
}

/** The reconciliation of an account, "" for the list of them all, as of `at`, or today. */
export function reconcileLink(account: string, at?: string): PageLink {
  return { tab: "reconcile", account, ...(at !== undefined && { at }) };
}

/**
 * All the Balance assertions of an account as of `at`, or today, scrolled to the one at the place
 * `balance` in the ledger's Balances.
 */
export function balanceRecordsLink(account: string, balance: number, at?: string): PageLink {
  return {
    tab: "reconcile",
    view: "balances",
    account,
    balance,
    ...(at !== undefined && { at }),
  };
}

/** The calendar on the day `day`, a local date, with its month shown. */
export function calendarLink(day: string): PageLink {
  return { tab: "calendar", day };
}

/**
 * The account tab on one account, with the other conditions given, scrolled to the Balance
 * assertion `balance`, by its place in the ledger's Balances.
 */
export function balanceLink(account: string, filters: Filters, balance: number): PageLink {
  return { tab: "account", account, filters, focus: { balance } };
}

/**
 * The account tab on one account, with the other conditions given, scrolled to the posting
 * `posting`, by its ID.
 */
export function postingLink(account: string, filters: Filters, posting: string): PageLink {
  return { tab: "account", account, filters, focus: { posting } };
}

/** The query tab on what names one entity. */
export function entityLink(entity: string): PageLink {
  return { tab: "query", filters: { ...NO_FILTERS, who: entity } };
}

/**
 * The query tab on what carries one tag, written in full, `<scope>:<anchor>`, with the other
 * conditions given; none without them.
 */
export function tagLink(tag: string, filters: Filters = NO_FILTERS): PageLink {
  return { tab: "query", filters: { ...filters, tag } };
}

/** The query tab with one commodity as its one condition. */
export function commodityLink(commodity: string): PageLink {
  return { tab: "query", filters: { ...NO_FILTERS, commodity } };
}

/** The query tab on the breakdown lines with one name. */
export function breakdownLink(name: string): PageLink {
  return { tab: "query", filters: { ...NO_FILTERS, breakdown: name } };
}

export interface Host {
  readonly store: LedgerStore;
  /** Whether it runs on a phone, whose header has room for few buttons. */
  readonly phone: boolean;
  /**
   * Whether a sidebar's view has its menu in a bar of the platform's, where the platform's own views
   * keep their buttons, as in Obsidian's mobile app.
   */
  readonly sidebarMenu: boolean;
  settings(): LedgerSettings;
  /** Saves a settings change; `reload` when it changes which ledgers there are or how they load. */
  update(change: Partial<LedgerSettings>, reload: boolean): Promise<void>;
  /** The ledger of the file the user is working on, if the platform knows one. */
  activeRoot(): string | undefined;
  /** The ledger the ledger page shows, if one is open. */
  pageRoot(): string | undefined;
  /** Shows a ledger file at a place. */
  reveal(place: Place): void;
  /** Whether there is a file at a path, such as a document a record names. */
  hasFile(path: string): boolean;
  /** Opens a file of any kind, in the platform's own way for it. */
  openFile(path: string): void;
  /** The paths of the files that are not ledger files, those changed last first. */
  documents(): readonly string[];
  /** Opens the ledger page of a ledger at a tab, as a step of its history. */
  openPage(root: string, link: PageLink): void;
  /**
   * Opens a dialog over the ledger page of a ledger, opening the page first when it does not show
   * that ledger; not a step of its history.
   */
  openPopup(root: string, link: PopupLink): void;
  /** Shows the catalog, such as in a sidebar or, on a phone, its drawer. */
  openCatalog(): void;
  /** Opens the platform's settings of Hueke. */
  openSettings(): void;
  /** Shows a menu of entries under an element, in the platform's own style. */
  showMenu(entries: readonly MenuEntry[], at: HTMLElement): void;
  /**
   * Shows a tooltip over an element, one line per entry, in the platform's own style, until the
   * pointer leaves it. Left out where the platform has none of its own.
   */
  showTooltip?(at: Element, lines: readonly string[]): void;
  /**
   * Shows a dialog over everything, the rest dimmed, such as a transaction's details. One opened
   * from another shows above it. It is not a step of navigation. Returns what closes it.
   */
  openDialog(dialog: Dialog): () => void;
  /**
   * Creates a file, with the folders it is in, and reloads the ledgers at once; "exists", and
   * nothing is written, when there is one at the path. Rejects on a name the platform refuses.
   */
  createFile(path: string, text: string): Promise<"created" | "exists">;
  /**
   * Applies Core's text patches to ledger files as one write, and reloads the ledgers at once:
   * none is applied when any file's text is no longer its `base`, the module's text they were made
   * from, and then "changed". Once applied, the platform says so with `done`, and offers to undo
   * the write: each file goes back to its text before, while it is still as written.
   */
  applyEdits(edits: readonly FileEdit[], done: string): Promise<"applied" | "changed">;
}

/** What a dialog shows: a title, and a body the views draw. */
export interface Dialog {
  readonly title: string;
  /**
   * Draws the body, given the element the platform made for it; the element of the title, which
   * holds `title` and where the views may add to it; and the one for buttons beside what closes
   * the dialog, where the platform has room for them there.
   */
  draw(el: HTMLElement, title: HTMLElement, tools?: HTMLElement): void;
  /** Called once it is closed, by the user or by the function `openDialog` returned. */
  onClose(): void;
}

/**
 * A part of the path before a view's title, such as the page whose tab the title names; one with
 * `onClick` is a link, with `title` as its tooltip.
 */
export interface TitlePart {
  readonly text: string;
  readonly title?: string;
  readonly onClick?: () => void;
  /** An icon before the text. */
  readonly icon?: string;
  /** The entries it opens as a menu under it, in place of `onClick`. */
  readonly menu?: () => readonly MenuItem[];
}

/** An entry of a menu. */
export interface MenuEntry {
  readonly title: string;
  /** Supplementary text after the title, drawn smaller and fainter, such as a ledger's size. */
  readonly note?: string;
  /** None where the titles say it all, such as days of the week. */
  readonly icon?: string;
  readonly checked: boolean;
  readonly onClick: () => void;
  /** `note` on the title's line, after it, rather than on a line of its own under it. */
  readonly inline?: boolean;
  /**
   * The group the entry is in, a name of the panel's own. Entries of a group follow each other;
   * a platform sets each group apart from the one before, such as with a separator.
   */
  readonly group?: string;
}

/** An entry of a view's own menu, such as the tabs of the ledger page, or a button beside it. */
export interface MenuItem extends MenuEntry {
  readonly icon: string;
  /**
   * For a button beside the panel's menu (`actions`): the entries it opens as a menu under it, in
   * place of `onClick`.
   */
  readonly menu?: () => readonly MenuItem[];
}

// The Hueke ledger page: one ledger in tabs, in the order the bookkeeping goes. The calendar, shown
// first: a month, what is due, and the chosen day. The reconciliation: the accounts left to
// check against their bank, one account's, and the obligations. The overview: charts, each
// account's changes by accounting time, cash flow by effective time, and custom reports. Then what
// looks things up: one account's postings, and with none, the balances of every account; the
// query, where accounts, entities, tags and breakdown names are conditions. The diagnostics are a
// tab too, opened from the settings menu. One transaction's details, and the records linked to one, open in
// dialogs over the page, which are not steps of navigation; one opened from another shows above it.
// The view's title names the tab, after the page, whose name opens a menu of the ledgers and the
// settings; the title opens the list of tabs, which the view's menu also has, with the catalog and
// what adds to the ledger; the tabs also link to each other. A pinned header has the conditions
// set, as chips, then what is the tab's own, such as the month or the account's breadcrumb. The
// tabs that have conditions set them in a panel at the top of that header, opened from the view's
// filter button. While no ledger is chosen, or when asked, the page lists the ledgers instead.

import type { Diagnostic, Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import { lastDayOf, monthOf } from "../../ledger/calendar";
import type { Presenter } from "../../ledger/display";
import { clear, createDiv, errorBox } from "../dom";
import type { Host, MenuItem, PageLink, PageTabName, PopupLink, TitlePart } from "../host";
import { ICON } from "../icon";
import { LedgerPanel } from "../panel";
import { recentWith, type LedgerSettings } from "../settings";
import type { LedgerEntry } from "../../ledger/store";
import { AccountInfo } from "./account/info";
import { AccountTab } from "./account/tab";
import { BalanceDetails } from "./balance";
import { CalendarTab } from "./calendar";
import { CommodityInfo } from "./commodity";
import { conditionChips, conditionPanel } from "./conditions";
import { DiagnosticsTab } from "./diagnostics";
import { MetadataInfo } from "./metadata-info";
import { LinkedRecords } from "./linked";
import { LedgerOptions } from "./options";
import {
  filtersFrom,
  isSet,
  NO_FILTERS,
  onlyConditions,
  type Condition,
  type Filters,
} from "../../ledger/filters";
import { savedCount, savedObject } from "../../ledger/saved";
import type { Steps } from "./steps";
import { OverviewTab } from "./overview";
import { PlanningTab } from "./planning";
import { QueryTab } from "./query/tab";
import { ReconcileTab } from "./reconcile/tab";
import { TransactionDetails } from "./transaction";
import { TransactionForm } from "./form";
import { RuleForm } from "./rule-form";
import { BalanceForm } from "./balance-form";
import { AccountForm } from "./account-form";
import { DeclareForm } from "./declare-form";
import { LedgerManager } from "./manage-ledgers";
import { openNewLedger } from "./new-ledger";

// The page was once called the dashboard; the type stays so saved layouts still open it.
export const LEDGER_VIEW = "hueke-dashboard";

type Tab = PageTabName;

/** How many ledgers the settings menu lists; managing them lists them all. */
const LEDGERS_LISTED = 3;

/** The tabs in the menu's order, a group's tabs together; the diagnostics are not in it. */
const TABS: readonly Tab[] = [
  "calendar",
  "reconcile",
  "flow",
  "planning",
  "account",
  "query",
  "diagnostics",
];
/** The icon of each tab, in the menus and on the command that opens it. */
export const ICONS: Readonly<Record<Tab, string>> = {
  calendar: "calendar-days",
  reconcile: "list-checks",
  flow: "layout-dashboard",
  planning: "trending-up",
  account: "wallet",
  query: "search",
  diagnostics: "alert-triangle",
};
/**
 * The group of each tab in the menu: the steps of the bookkeeping, and what looks things up. The
 * diagnostics are in neither: the settings menu, the status bar and a command open them.
 */
const GROUPS: Readonly<Record<Tab, "ledger" | "lookup" | undefined>> = {
  calendar: "ledger",
  reconcile: "ledger",
  flow: "ledger",
  planning: "ledger",
  account: "lookup",
  query: "lookup",
  diagnostics: undefined,
};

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

/** A dialog open over the page: what closes it, and what draws it again on a ledger. */
interface OpenDialog {
  readonly close: () => void;
  readonly redraw: (entry: LedgerEntry) => void;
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

/** An order of dates held on its own, starting at `initial`; `changed` runs after each change. */
export function orderCell(initial: Order, changed?: () => void): TabOrder {
  let order = initial;
  return {
    get: () => order,
    set: (value) => {
      order = value;
      changed?.();
    },
  };
}

/** An order read back from saved state; anything else is the default. */
export function orderFrom(value: unknown, fallback: Order): Order {
  return value === "asc" || value === "desc" ? value : fallback;
}

/** What a tab with a timeline saves of it: its conditions, order of dates, and days drawn. */
export interface TimelineSaved {
  readonly filters: Filters;
  readonly order: Order;
  /** Days of the timeline drawn, kept so a redraw or a step back shows as much again. */
  readonly shown: number;
}

/**
 * The conditions, the order of dates and the days drawn of a tab's timeline. Setting other
 * conditions or another order starts the timeline again from its first step.
 */
export class TimelineState {
  #filters: Filters = NO_FILTERS;
  readonly #defaultOrder: Order;
  #shown = 0;

  readonly conditions: TabConditions;
  readonly order: TabOrder;

  constructor(offered: readonly Condition[], defaultOrder: Order = "desc") {
    this.#defaultOrder = defaultOrder;
    this.conditions = {
      offered,
      get: () => this.#filters,
      set: (filters) => {
        this.#filters = filters;
        this.#shown = 0;
      },
    };
    this.order = orderCell(defaultOrder, () => {
      this.#shown = 0;
    });
  }

  get filters(): Filters {
    return this.#filters;
  }

  /** The days to draw, and keeping how many are drawn, for `lazyDays`. */
  get lazy(): Steps {
    return {
      shown: this.#shown,
      onShown: (count) => {
        this.#shown = count;
      },
    };
  }

  /** Starts the timeline again from its first step, such as for another account. */
  restart(): void {
    this.#shown = 0;
  }

  /** Reads the saved fields back from a tab's saved state; the conditions offered only. */
  parse(s: Readonly<Record<string, unknown>>): TimelineSaved {
    return {
      filters: onlyConditions(filtersFrom(s.filters), this.conditions.offered),
      order: orderFrom(s.order, this.#defaultOrder),
      shown: savedCount(s, "shown"),
    };
  }

  save(): TimelineSaved {
    return { filters: this.#filters, order: this.order.get(), shown: this.#shown };
  }

  restore(state: TimelineSaved): void {
    this.#filters = state.filters;
    this.order.set(state.order);
    this.#shown = state.shown;
  }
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

export class LedgerPage extends LedgerPanel {
  readonly type = LEDGER_VIEW;
  override readonly navigable = true;
  readonly icon = ICON;
  #tab: Tab = "calendar";
  /** Whether the panel of conditions is open; it closes when what is shown has others. */
  #filtering = false;
  /** The dialogs open over the page, the newest last. */
  readonly #dialogs: OpenDialog[] = [];
  /** What managing the ledgers asks of the page; hiding the one shown leaves none chosen. */
  readonly #ledgerMoves = {
    shown: () => this.shownRoot(),
    choose: (root: string) => {
      this.chooseLedger(root);
    },
    hidden: (root: string) => {
      if (root === this.shownRoot()) this.chooseLedger("");
    },
  };
  /** Whether the ledgers are listed in place of the tab; they also are while none is chosen. */
  #managing = false;
  /** Whether the ledgers were listed when last drawn. */
  #listed = true;
  /** The list of the ledgers. */
  readonly #ledgers = new LedgerManager(this.host, this.#ledgerMoves);
  /** What to fill in or choose first while no ledger is chosen. */
  #start: HTMLElement | undefined;
  readonly #tabs: Readonly<Record<Tab, PageTab<unknown>>> = {
    calendar: new CalendarTab(),
    reconcile: new ReconcileTab(),
    flow: new OverviewTab(this.host),
    planning: new PlanningTab(),
    account: new AccountTab(),
    query: new QueryTab(),
    diagnostics: new DiagnosticsTab(),
  };

  /** A new page is on the ledger opened last, until its saved state or the user names another. */
  constructor(host: Host) {
    super(host, host.settings().lastLedger);
  }

  /**
   * Whether the page lists the ledgers: asked to, as none is chosen, or as the one chosen is not
   * there, such as after its file was deleted.
   */
  #listing(): boolean {
    if (this.#managing || !this.chosen) return true;
    const problem = this.host.store.problem?.kind;
    return this.shownRoot() === undefined && problem !== "loading" && problem !== "failed";
  }

  /** The title and the buttons follow when the ledger chosen is found, or is no longer there. */
  override refresh(): void {
    super.refresh();
    const listing = this.#listing();
    if (listing === this.#listed) return;
    this.#listed = listing;
    this.onStateChange();
  }

  /** The tab shown, or the list of the ledgers; the page comes before it, as a path. */
  title(): string {
    return this.#listing() ? t("manageLedgers.title") : t(`page.tab.${this.#tab}`);
  }

  /** The page, with Hueke's icon; it opens the settings menu. */
  override titlePath(): readonly TitlePart[] {
    return [
      {
        text: t("view.page"),
        icon: ICON,
        title: t("page.settings"),
        menu: () => this.settingsMenu(this.entry()),
      },
    ];
  }

  /** The tabs in two groups: the steps of the bookkeeping, then what looks things up. */
  override titleMenu(): readonly MenuItem[] {
    return TABS.flatMap((tab) => {
      const group = GROUPS[tab];
      return group === undefined ? [] : [this.#tabItem(tab, group)];
    });
  }

  /**
   * The tabs as the title lists them, then the catalog and what adds to the ledger. The ledgers,
   * the settings and the diagnostics are in the settings button's menu. On a phone, what adds to
   * the ledger is first, with hiding amounts, which has no button in the header there.
   */
  override menu(): readonly MenuItem[] {
    const { phone } = this.host;
    return [
      ...(phone ? [...this.#newItems("action"), this.#hideAmounts("action")] : []),
      ...this.titleMenu(),
      {
        title: t("page.catalog"),
        icon: "library",
        checked: false,
        onClick: () => {
          this.host.openCatalog();
        },
        group: "lookup",
      },
      ...(phone ? [] : this.#newItems("lookup")),
    ];
  }

  /**
   * What the menu adds to the ledger, on what the tab shows, such as the day or the account; their
   * click does nothing until the ledger is loaded.
   */
  #newItems(group: string): readonly MenuItem[] {
    return [
      {
        title: t("form.new"),
        icon: "plus",
        checked: false,
        onClick: () => {
          this.newTransaction();
        },
        group,
      },
      {
        title: t("accountForm.new"),
        icon: "folder-plus",
        checked: false,
        onClick: () => {
          this.newAccount();
        },
        group,
      },
    ];
  }

  /** Hiding amounts, checked while on. */
  #hideAmounts(group?: string): MenuItem {
    const { hideAmounts } = this.host.settings();
    return {
      title: t("page.hideAmounts"),
      icon: hideAmounts ? "eye-off" : "eye",
      checked: hideAmounts,
      onClick: () => {
        void this.host.update({ hideAmounts: !hideAmounts }, false);
      },
      ...(group !== undefined && { group }),
    };
  }

  #tabItem(tab: Tab, group: string): MenuItem {
    return {
      title: t(`page.tab.${tab}`),
      icon: ICONS[tab],
      checked: tab === this.#tab && !this.#listing(),
      onClick: () => {
        this.#open({ tab });
      },
      group,
    };
  }

  /**
   * The header's buttons, left to right: a new transaction, on the calendar alone, the other tabs
   * having it in the menu; hiding amounts, marked while on; and on a tab with conditions, the
   * filter button: it opens or closes the panel of conditions, and is marked while a condition is
   * set. A phone has the filter alone, the others being in the menu.
   */
  override actions(): readonly MenuItem[] {
    // The list of the ledgers has none of a tab's.
    if (this.#listing()) return [];
    const tab = this.#tabs[this.#tab];
    const { conditions } = tab;
    const { phone } = this.host;
    const actions: MenuItem[] = [
      // On the day chosen; its click does nothing until the ledger is loaded.
      ...(!phone && this.#tab === "calendar"
        ? [
            {
              title: t("form.new"),
              icon: "plus",
              checked: false,
              onClick: () => {
                this.newTransaction();
              },
            },
          ]
        : []),
      ...(phone ? [] : [this.#hideAmounts()]),
    ];
    if (!conditions) return actions;
    const filters = conditions.get();
    return [
      ...actions,
      {
        title: t("page.filter"),
        icon: "filter",
        checked: conditions.offered.some((c) => isSet(filters, c)),
        onClick: () => {
          this.#filtering = !this.#filtering;
          this.refresh();
          this.onStateChange();
        },
      },
    ];
  }

  /**
   * The settings menu, in four groups. The ledgers: those shown last to choose from, the one shown
   * checked, with its size under it; choosing another clears every tab's conditions and keeps the
   * tab shown; then creating one, and managing them all. How the page shows: the tab's order of
   * dates if it has one, decimals or fractions, hiding amounts, checked while on, and the
   * platform's settings for the rest. The ledger's own settings, once it is loaded: its time zone
   * and first day of the week, each opening the dialog of the settings its root file writes, and
   * that dialog. Last, the diagnostics, with how many there are, and reloading. Outside the
   * ledgers, a value is written on the entry's own line.
   */
  protected settingsMenu(entry: LedgerEntry | undefined): readonly MenuItem[] {
    const choice = this.ledgerChoice();
    const shown = entry?.root ?? this.shownRoot();
    const settings = this.host.settings();
    const item = (
      group: string,
      title: string,
      icon: string,
      onClick: () => void,
      more: { readonly note?: string; readonly checked?: boolean } = {},
    ): MenuItem => ({
      title,
      icon,
      checked: more.checked ?? false,
      onClick,
      group,
      ...(more.note !== undefined && { note: more.note, inline: group !== "ledgers" }),
    });

    // The one shown, then those shown last, then the others by path.
    const { recentLedgers } = settings;
    const rank = (root: string): number => {
      const at = recentLedgers.indexOf(root);
      return root === shown ? -1 : at === -1 ? recentLedgers.length : at;
    };
    const listed = [...choice.options]
      .sort((a, b) => rank(a.root) - rank(b.root))
      .slice(0, LEDGERS_LISTED);
    const ledgers: MenuItem[] = listed.map((o) => ({
      title: o.text,
      note: o.note,
      icon: ICON,
      checked: o.root === shown,
      onClick: () => {
        this.chooseLedger(o.root);
      },
      group: "ledgers",
    }));
    ledgers.push(
      item("ledgers", t("newLedger.title"), "book-plus", () => {
        openNewLedger(this.host, (path) => {
          this.chooseLedger(path);
        });
      }),
    );
    if (this.host.store.roots.size > 0) {
      const more = choice.options.length - listed.length;
      ledgers.push({
        ...item("ledgers", t("manageLedgers.title"), "settings-2", () => {
          if (this.#listing()) return;
          this.navigate(() => {
            this.#managing = true;
          });
        }),
        ...(more > 0 && { note: t("manageLedgers.more", { count: more }), inline: true }),
      });
    }
    // The diagnostics and reloading, last.
    const checks: MenuItem[] = [];
    if (entry) {
      const count = (severity: string): number =>
        entry.diagnostics.filter((d) => d.severity === severity).length;
      checks.push(
        item(
          "diagnostics",
          t("page.tab.diagnostics"),
          ICONS.diagnostics,
          () => {
            this.#open({ tab: "diagnostics" });
          },
          { note: t("menu.problems", { errors: count("error"), warnings: count("warning") }) },
        ),
      );
    }
    checks.push(
      item("diagnostics", t("command.reload"), "refresh-cw", () => {
        void this.host.store.reload(true);
      }),
    );

    const display: MenuItem[] = [];
    const { order } = this.#tabs[this.#tab];
    if (order) {
      const desc = order.get() === "desc";
      display.push(
        item(
          "display",
          t("menu.order"),
          desc ? "arrow-down-wide-narrow" : "arrow-up-narrow-wide",
          () => {
            order.set(desc ? "asc" : "desc");
            this.refresh();
            this.onStateChange();
          },
          { note: t(desc ? "order.newestFirst" : "order.oldestFirst") },
        ),
      );
    }
    display.push(
      // Decimals or fractions, both named, the one used as its example.
      item(
        "display",
        `${t("number.decimals")} / ${t("number.fractions")}`,
        "divide",
        () => {
          void this.host.update({ fractions: !settings.fractions }, false);
        },
        { note: settings.fractions ? "333 1/3" : "333.33" },
      ),
      item("display", t("page.settings.more"), "settings", () => {
        this.host.openSettings();
      }),
    );
    if (!entry) return [...ledgers, ...display, ...checks];

    const { timezone, weekStart } = entry.ledger.settings;
    const options = (): void => {
      this.#popup(entry, { kind: "options" });
    };
    return [
      ...ledgers,
      ...display,
      item("ledger", t("options.timezone"), "globe", options, { note: timezone }),
      item("ledger", t("options.weekStart"), "calendar", options, {
        note: t(`options.weekStart.${weekStart}`),
      }),
      item("ledger", t("page.settings.ledger"), "sliders-horizontal", options),
      ...checks,
    ];
  }

  protected override viewState(): Record<string, unknown> {
    const state: Record<string, unknown> = {
      tab: this.#tab,
      ...(this.#managing && { managing: true }),
    };
    for (const tab of TABS) state[tab] = this.#tabs[tab].save();
    return state;
  }

  /**
   * Takes a state: the tab shown, and each tab's own. What a tab's state leaves out stays as it
   * is, so a link that sets a query's conditions keeps its order of dates. Only a state that says
   * so lists the ledgers: every link leaves that list.
   */
  protected override applyState(state: Record<string, unknown>): void {
    state = movedState(state);
    this.#managing = state.managing === true;
    const { conditions } = this.#tabs[this.#tab];
    this.#tab = TABS.find((x) => x === state.tab) ?? this.#tab;
    for (const tab of TABS) {
      const own = state[tab];
      if (typeof own !== "object" || own === null) continue;
      const kept = this.#tabs[tab].save();
      this.#tabs[tab].restore(this.#tabs[tab].parse({ ...savedObject(kept), ...own }));
    }
    // Another tab, or another view of the tab.
    if (this.#tabs[this.#tab].conditions !== conditions) this.#filtering = false;
  }

  protected buildControls(): void {
    // The tabs are in the title's menu; the pinned header is drawn with the body.
  }

  /**
   * The dialogs follow the page's ledger, so with none they close. The settings button still
   * lists the ledgers, so another can be chosen while this one loads or after it failed. While
   * none is chosen, the ledgers to choose from are listed here, with the button that creates one.
   */
  protected override withoutLedger(el: HTMLElement): void {
    this.#closeDialogs();
    this.#start = undefined;
    const problem = this.host.store.problem?.kind;
    if (this.shownRoot() !== undefined || problem === "loading" || problem === "failed") return;
    this.#start = this.#ledgers.draw(el);
  }

  /** The list of the ledgers, when asked for; the dialogs over it stay on the ledger chosen. */
  protected override renderInstead(el: HTMLElement): boolean {
    const problem = this.host.store.problem?.kind;
    if (!this.#managing || problem === "loading" || problem === "failed") return false;
    const entry = this.entry();
    if (entry) for (const d of [...this.#dialogs]) d.redraw(entry);
    else this.#closeDialogs();
    this.#start = this.#ledgers.draw(el);
    return true;
  }

  /** Remembers the ledgers opened last: the menu lists them, and a new page opens on the last. */
  protected override ledgerChosen(root: string): void {
    const settings = this.host.settings();
    if (settings.lastLedger === root && settings.recentLedgers[0] === root) return;
    const recentLedgers = recentWith(settings, root);
    void this.host.update({ recentLedgers, lastLedger: root }, false);
  }

  /** Shows another ledger, or none; the tab stays, with every tab's conditions cleared. */
  chooseLedger(root: string): void {
    if (root !== this.shownRoot()) {
      for (const name of TABS) {
        const tab = this.#tabs[name];
        tab.conditions?.set(NO_FILTERS);
        tab.clearConditions?.();
      }
      this.#filtering = false;
    }
    this.#managing = false;
    this.ledgerChoice().choose(root);
  }

  protected render(entry: LedgerEntry, el: HTMLElement): void {
    const { ledger } = entry;
    this.#start = undefined;
    // The dialogs over the page follow it, such as when the ledger reloads.
    for (const d of [...this.#dialogs]) d.redraw(entry);
    const context = this.#context(entry, {
      open: (link) => {
        this.#open(link);
      },
      redraw: () => {
        this.refresh();
        this.onStateChange();
      },
      save: () => {
        this.onStateChange();
      },
      navigate: (change) => {
        // A step, such as to another account or mode, may offer other conditions.
        this.#filtering = false;
        this.navigate(change);
      },
      close: () => {},
    });
    const tab = this.#tabs[this.#tab];
    const { conditions } = tab;

    // The pinned header: the panel of conditions when open; the conditions set; then the tab's own
    // part. Empty parts go.
    const header = createDiv(el, { cls: "hueke-sticky" });
    if (conditions && this.#filtering)
      conditionPanel(header, {
        host: this.host,
        ledger,
        filters: conditions.get(),
        conditions: conditions.offered,
        weekStart: ledger.settings.weekStart,
        apply: (filters) => {
          conditions.set(filters);
          this.#filtering = false;
          context.redraw();
        },
        close: () => {
          this.#filtering = false;
          context.redraw();
        },
      });
    // The first row: the conditions set, as chips.
    const top = createDiv(header, { cls: "hueke-sticky-top" });
    const chips = createDiv(top, { cls: "hueke-chips hueke-filter-chips" });
    const bar = createDiv(header, { cls: "hueke-sticky-bar" });
    const below = createDiv(header, { cls: "hueke-sticky-below" });
    const slots: HeaderSlots = {
      left: createDiv(bar, { cls: "hueke-sticky-side" }),
      title: createDiv(bar, { cls: "hueke-sticky-title" }),
      right: createDiv(bar, { cls: "hueke-sticky-side" }),
      below,
      filters: chips,
    };
    tab.header?.(context, slots);
    if (conditions)
      conditionChips(slots.filters, ledger, conditions.get(), conditions.offered, (filters) => {
        conditions.set(filters);
        context.redraw();
      });
    if (!chips.hasChildNodes()) top.remove();
    if (below.childElementCount === 0) below.remove();
    if ([slots.left, slots.title, slots.right].every((x) => !x.hasChildNodes())) bar.remove();

    // A tab that cannot be drawn, such as on time text Core rejects, says why under its header,
    // so its conditions can still be changed or removed.
    try {
      tab.render(context, el);
    } catch (e) {
      errorBox(el, e);
    }
  }

  /**
   * What the page gives a tab or a dialog drawn on `entry`: the ledger, how amounts show, opening
   * a dialog above any open one, and the ways to move, which differ between the two.
   */
  #context(
    entry: LedgerEntry,
    moves: Pick<PageContext, "open" | "redraw" | "save" | "navigate" | "close">,
  ): PageContext {
    return {
      host: this.host,
      root: entry.root,
      ledger: entry.ledger,
      diagnostics: entry.diagnostics,
      show: this.presenter(entry),
      popup: (link) => {
        this.#popup(entry, link);
      },
      openFile: (path) => {
        this.#closeDialogs();
        this.host.openFile(path);
      },
      ...moves,
    };
  }

  /**
   * Opens a dialog over the page. Within it, a link to the page closes the dialogs and moves the
   * page; another dialog opens above it; redrawing draws its body again. It is drawn again with
   * the page, so it follows a reload of the ledger and the display settings; a dialog on another
   * ledger than the page's closes.
   */
  #popup(entry: LedgerEntry, link: PopupLink): void {
    const content = popupContent(link);
    let body: HTMLElement | undefined;
    let heading: HTMLElement | undefined;
    let tools: HTMLElement | undefined;
    let shown = entry;
    const context = (): PageContext =>
      this.#context(shown, {
        open: (to) => {
          this.#closeDialogs();
          this.#open(to);
        },
        redraw: draw,
        save: () => {},
        navigate: (change) => {
          change();
          draw();
        },
        close: () => {
          dialog.close();
        },
      });
    const draw = (): void => {
      if (!body) return;
      clear(body);
      if (heading) {
        heading.textContent = content.title();
        content.heading?.(context(), heading);
      }
      try {
        if (content.tools) {
          // Where the platform has no place for them, they come first in the dialog.
          const el = tools ?? createDiv(body, { cls: "hueke-dialog-tools" });
          clear(el);
          content.tools(context(), el);
        }
        content.render(context(), body);
      } catch (e) {
        errorBox(body, e);
      }
    };
    const dialog: OpenDialog = {
      close: this.host.openDialog({
        title: content.title(),
        draw: (el, title, buttons) => {
          body = el;
          heading = title;
          tools = buttons;
          draw();
        },
        onClose: () => {
          const at = this.#dialogs.indexOf(dialog);
          if (at !== -1) this.#dialogs.splice(at, 1);
        },
      }),
      redraw: (next) => {
        if (next.root !== shown.root) {
          dialog.close();
          return;
        }
        shown = next;
        draw();
      },
    };
    this.#dialogs.push(dialog);
  }

  /**
   * Opens a dialog over the page from outside it, such as from the catalog, on the ledger the page
   * shows; nothing while that ledger is not loaded.
   */
  popup(link: PopupLink): void {
    const entry = this.entry();
    if (entry) this.#popup(entry, link);
  }

  /**
   * Opens the form of a new transaction over the page, on what the tab shows, such as the day or
   * the account; nothing while the ledger is not loaded.
   */
  newTransaction(): void {
    const entry = this.entry();
    if (!entry) {
      this.#start?.focus();
      return;
    }
    const seed = this.#tabs[this.#tab].newTransaction?.() ?? {};
    this.#popup(entry, { kind: "form", seed: { mode: "new", ...seed } });
  }

  /** Opens the form of a new account, under the account the tab shows; nothing while not loaded. */
  newAccount(): void {
    const entry = this.entry();
    if (!entry) {
      this.#start?.focus();
      return;
    }
    this.#popup(entry, { kind: "accountForm", seed: this.#tabs[this.#tab].newAccount?.() ?? {} });
  }

  /** Closes every dialog over the page, the newest first. */
  #closeDialogs(): void {
    for (const d of [...this.#dialogs].reverse()) d.close();
    this.#dialogs.length = 0;
  }

  /** Closes the dialogs with the page. */
  override mount(container: HTMLElement, header?: HTMLElement): () => void {
    const off = super.mount(container, header);
    return () => {
      this.#closeDialogs();
      off();
    };
  }

  /** Moves to a place on the page, as a step of navigation. A tab alone that is shown stays. */
  #open(link: PageLink): void {
    const state = linkState(link);
    if (link.tab === this.#tab && Object.keys(state).length === 1 && !this.#managing) return;
    this.navigate(() => {
      this.applyState(state);
    });
  }
}

/**
 * A state saved before tabs moved, as they are now: the balances of every account are at the
 * account tab's top, the custom reports a view of the overview, an account's reconciliation a tab
 * of its own, and the obligations a view of that tab, whose date they follow.
 */
function movedState(state: Record<string, unknown>): Record<string, unknown> {
  if (state.tab === "balances") return { ...state, tab: "account", account: { account: "" } };
  if (state.tab === "reports")
    return {
      ...state,
      tab: "flow",
      flow: { ...savedObject(state.flow), view: "reports", reports: savedObject(state.reports) },
    };
  if (state.tab === "obligations") {
    const { filters } = savedObject(state.obligations);
    const { at } = savedObject(filters);
    return {
      ...state,
      tab: "reconcile",
      reconcile: {
        ...savedObject(state.reconcile),
        account: "",
        view: "obligations",
        obligations: { filters },
        // A month or a year was as of its last day.
        at: typeof at === "string" ? (lastDayOf(at.trim()) ?? "") : "",
      },
    };
  }
  const account = savedObject(state.account);
  if (state.tab === "account" && account.mode === "reconcile") {
    const { filters, ...old } = savedObject(account.reconcile);
    const { at } = savedObject(filters);
    return {
      ...state,
      tab: "reconcile",
      reconcile: {
        ...old,
        ...(typeof account.account === "string" && { account: account.account }),
        ...(typeof at === "string" && { at }),
      },
    };
  }
  return state;
}

/**
 * The page's state for a link, as `applyState` reads it: the tab, and what the link sets. An
 * account, or a query with conditions, starts its timeline again; a day of the calendar shows its
 * month.
 */
function linkState(link: PageLink): Record<string, unknown> {
  const state: Record<string, unknown> = { tab: link.tab };
  // An account is reconciled as of the link's date or today; a statement, on the one named.
  if (link.tab === "reconcile" && "account" in link)
    state.reconcile = {
      view: "accounts",
      account: link.account,
      at: link.at ?? "",
      ...(link.statement !== undefined && {
        statement: link.statement,
        statementOf: link.account,
      }),
    };
  else if (link.tab === "account" && "account" in link)
    state.account = {
      account: link.account,
      filters: link.filters,
      shown: 0,
      focus: link.focus ?? null,
    };
  else if (link.tab === "reconcile" && "view" in link)
    state.reconcile = { view: link.view, account: "" };
  else if ("rule" in link) state.planning = { rule: link.rule };
  else if ("view" in link) state.flow = { view: link.view };
  // A new query opens on its summary, with its donuts' own side.
  else if ("filters" in link)
    state.query = { filters: link.filters, shown: 0, side: "", view: "summary" };
  else if ("day" in link) state.calendar = { month: monthOf(link.day), day: link.day };
  return state;
}

/** What a dialog shows, made anew for each one opened. */
function popupContent(link: PopupLink): PopupContent {
  switch (link.kind) {
    case "transaction":
      return new TransactionDetails(link.id);
    case "balance":
      return new BalanceDetails(link.index);
    case "linked":
      return new LinkedRecords(link.subject);
    case "commodity":
      return new CommodityInfo(link.id);
    case "account":
      return new AccountInfo(link.id);
    case "metadata":
      return new MetadataInfo(link.key);
    case "form":
      return new TransactionForm(link.seed);
    case "balanceForm":
      return new BalanceForm(link.seed);
    case "accountForm":
      return new AccountForm(link.seed);
    case "declareForm":
      return new DeclareForm(link.seed);
    case "ruleForm":
      return new RuleForm(link.seed);
    case "options":
      return new LedgerOptions();
  }
}

/**
 * The state that opens a ledger's page, at a link or as it was left, for the platform to give the
 * page. Without a root, an open page keeps the ledger chosen in it, and a new one is on the ledger
 * opened last.
 */
export function pageState(root: string | undefined, link?: PageLink): Record<string, unknown> {
  return {
    // A page that lists the ledgers goes on to the place.
    managing: false,
    // Opened now, not as saved: also over the state of the page it is merged into.
    ...(root !== undefined && { ledger: root, ledgerVersion: null }),
    ...(link && linkState(link)),
  };
}

/** The ledger a page opens on from its saved state: the one chosen in it, else the last opened. */
export function savedLedger(state: unknown, settings: LedgerSettings): string {
  const { ledger, ledgerVersion } = savedObject(state);
  const chosen = typeof ledgerVersion === "number" && ledgerVersion > 0;
  return chosen && typeof ledger === "string" && ledger !== "" ? ledger : settings.lastLedger;
}

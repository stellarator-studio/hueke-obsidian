// The account tab: one account, chosen on its breadcrumb in the pinned header, which moves up and
// down the tree. The account is the tab's subject, kept with its state, not a condition; the
// conditions narrow its postings. The tab switches between the account's postings and its
// reconciliation.
//
// The postings mode shows its change by day, as a calendar heatmap, then its postings on a
// timeline with a running balance and its Balance assertions. With no account, at the top of the
// breadcrumb, it shows every account's balance, as a tree.

import { t } from "../../../i18n";
import type { Condition } from "../../../ledger/filters";
import { obligationOf } from "../../../ledger/navigation";
import { savedObject, savedText } from "../../../ledger/saved";
import { createDiv } from "../../dom";
import { iconButton, tabStrip } from "../controls";
import type { AccountMode, TimelineFocus } from "../../host";
import {
  TimelineState,
  type HeaderSlots,
  type PageContext,
  type PageTab,
  type TabConditions,
  type TabOrder,
  type TimelineSaved,
} from "../page";
import { accountBalancesTree } from "./balances";
import { AccountBreadcrumb } from "./breadcrumb";
import { accountPostings } from "./postings";
import { Reconciliation, type ReconcileState } from "./reconcile";

const CONDITIONS: readonly Condition[] = [
  "commodity",
  "time",
  "axis",
  "who",
  "tag",
  "all",
  "names",
];
const MODES: readonly AccountMode[] = ["postings", "reconcile"];

/** With the postings mode's conditions, its order of dates (newest first) and days drawn. */
interface AccountState extends TimelineSaved {
  /** The account shown; "" for none yet. */
  readonly account: string;
  readonly mode: AccountMode;
  /** The commodity of the heatmap, chosen on its tabs; "" for the default. */
  readonly commodity: string;
  readonly reconcile: ReconcileState;
  /**
   * The record to scroll to, a Balance assertion or a posting, as a link gives it; kept until the
   * view tried to scroll to it once, so the step of navigation carries it.
   */
  readonly focus: TimelineFocus | null;
}

export class AccountTab implements PageTab<AccountState> {
  #account = "";
  /** The postings mode's conditions, order and days drawn. */
  readonly #timeline = new TimelineState(CONDITIONS);
  #mode: AccountMode = "postings";
  #commodity = "";
  /** The record to scroll to, until the view tried once. */
  #focus: TimelineFocus | undefined;
  readonly #reconcile = new Reconciliation();
  /** The breadcrumb, with the lists it opens; not saved. */
  readonly #crumbs = new AccountBreadcrumb();
  /** The folds of the balances' tree, with no account; not saved. */
  readonly #toggled = new Set<string>();

  /** The reconcile mode has its own condition, the date as of which; the other conditions wait. */
  get conditions(): TabConditions {
    return this.#reconciling() ? this.#reconcile.conditions : this.#timeline.conditions;
  }

  /** No order at the top, where the balances' tree has no dates. */
  get order(): TabOrder | undefined {
    if (this.#reconciling()) return this.#reconcile.order;
    return this.#account === "" ? undefined : this.#timeline.order;
  }

  #reconciling(): boolean {
    return this.#mode === "reconcile";
  }

  /** A new transaction starts with a posting on the account shown, if one is. */
  newTransaction(): { readonly account?: string } {
    return this.#account === "" ? {} : { account: this.#account };
  }

  /** A new account goes under the account shown. */
  newAccount(): { readonly parent?: string } {
    return this.#account === "" ? {} : { parent: this.#account };
  }

  parse(state: unknown): AccountState {
    const s = savedObject(state);
    return {
      ...this.#timeline.parse(s),
      account: savedText(s, "account", ""),
      mode: MODES.find((m) => m === s.mode) ?? "postings",
      commodity: savedText(s, "commodity", ""),
      reconcile: this.#reconcile.parse(s.reconcile),
      focus: focusFrom(s.focus),
    };
  }

  save(): AccountState {
    return {
      ...this.#timeline.save(),
      account: this.#account,
      mode: this.#mode,
      commodity: this.#commodity,
      reconcile: this.#reconcile.save(),
      // Always saved: a state without one, such as a link's, scrolls nowhere.
      focus: this.#focus ?? null,
    };
  }

  restore(state: AccountState): void {
    this.#account = state.account;
    this.#timeline.restore(state);
    this.#mode = state.mode;
    this.#commodity = state.commodity;
    this.#reconcile.restore(state.reconcile);
    this.#focus = state.focus ?? undefined;
    this.#crumbs.reset();
  }

  /**
   * The breadcrumb as the pinned title; under it the switch between postings and
   * reconciliation, with the reconciliation's commodities beside it.
   */
  header(c: PageContext, slots: HeaderSlots): void {
    this.#crumbs.draw(c, slots.title, this.#account, (to) => {
      this.#choose(c, to);
    });
    // One row under the breadcrumb, so a phone keeps room for the content: the switch, then the
    // reconciliation's commodities.
    const row = createDiv(slots.below, { cls: "hueke-mode-bar" });
    this.#modeSwitch(c, row);
    if (this.#reconciling()) this.#reconcile.header(c, row, this.#account);
    // The account's settings, at the row's end; not for the top level, for one obligation, whose
    // own name is never shown, or for a parent that is only above other accounts, which Core does
    // not list.
    const account = this.#account;
    if (
      obligationOf(c.ledger, account) === undefined &&
      c.ledger.accounts.some((a) => a.id === account)
    )
      iconButton(
        row,
        "settings",
        t("accountInfo.open"),
        () => {
          c.popup({ kind: "account", id: account });
        },
        "hueke-mode-bar-end",
      );
  }

  /** Moves to another account, "" for none, keeping the conditions; a step back undoes. */
  #choose(c: PageContext, account: string): void {
    c.navigate(() => {
      this.#account = account;
      this.#timeline.restart();
    });
  }

  /** The postings and the reconciliation, as tabs; switching is a step back undoes. */
  #modeSwitch(c: PageContext, el: HTMLElement): void {
    tabStrip(
      el,
      MODES.map((m) => [m, t(`account.mode.${m}`)] as const),
      this.#mode,
      (value) => {
        c.navigate(() => {
          this.#mode = MODES.find((m) => m === value) ?? "postings";
        });
      },
    );
  }

  render(c: PageContext, el: HTMLElement): void {
    const account = this.#account;
    if (this.#reconciling()) {
      this.#reconcile.render(c, el, account);
      return;
    }
    if (account === "") {
      accountBalancesTree(c, el, {
        filters: this.#timeline.filters,
        toggled: this.#toggled,
        choose: (to) => {
          this.#choose(c, to);
        },
      });
      return;
    }
    accountPostings(c, el, {
      account,
      ...(this.#focus !== undefined && {
        focus: this.#focus,
        onFocused: () => {
          this.#focus = undefined;
        },
      }),
      filters: this.#timeline.filters,
      order: this.#timeline.order.get(),
      lazy: this.#timeline.lazy,
      commodity: this.#commodity,
      setCommodity: (commodity) => {
        this.#commodity = commodity;
      },
    });
  }
}

/** The record to scroll to, read back from saved state; anything else is none. */
function focusFrom(state: unknown): TimelineFocus | null {
  if (state === undefined || state === null) return null;
  const s = savedObject(state);
  if (typeof s.balance === "number" && Number.isInteger(s.balance)) return { balance: s.balance };
  if (typeof s.posting === "string" && s.posting !== "") return { posting: s.posting };
  return null;
}

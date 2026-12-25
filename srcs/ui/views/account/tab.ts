// The account tab: one account, chosen on its breadcrumb in the pinned header, which moves up and
// down the tree. The account is the tab's subject, kept with its state, not a condition; the
// conditions narrow its postings. It shows its change by day, as a calendar heatmap, then its
// postings on a timeline with a running balance and its Balance assertions; a button opens its
// reconciliation, a tab of its own. With no account, at the top of the breadcrumb, it shows every
// account's balance, as a tree.

import { t } from "../../../i18n";
import type { Condition } from "../../../ledger/filters";
import { obligationOf } from "../../../ledger/navigation";
import { isReconciled } from "../../../ledger/reconciliation";
import { savedObject, savedText } from "../../../ledger/saved";
import { button, iconButton } from "../controls";
import { reconcileLink, type TimelineFocus } from "../../host";
import type { HeaderSlots, PageContext, PageTab, TabConditions, TabOrder } from "../context";
import { TimelineState, type TimelineSaved } from "../timeline-state";
import { accountBalancesTree } from "./balances";
import { AccountBreadcrumb } from "./breadcrumb";
import { accountPostings } from "./postings";

const CONDITIONS: readonly Condition[] = [
  "commodity",
  "time",
  "axis",
  "who",
  "tag",
  "all",
  "names",
];

/** With the timeline's conditions, its order of dates (newest first) and days drawn. */
interface AccountState extends TimelineSaved {
  /** The account shown; "" for none yet. */
  readonly account: string;
  /** The commodity of the heatmap, chosen on its tabs; "" for the default. */
  readonly commodity: string;
  /**
   * The record to scroll to, a Balance assertion or a posting, as a link gives it; kept until the
   * view tried to scroll to it once, so the step of navigation carries it.
   */
  readonly focus: TimelineFocus | null;
}

export class AccountTab implements PageTab<AccountState> {
  #account = "";
  /** The timeline's conditions, order and days drawn. */
  readonly #timeline = new TimelineState(CONDITIONS);
  #commodity = "";
  /** The record to scroll to, until the view tried once. */
  #focus: TimelineFocus | undefined;
  /** The breadcrumb, with the lists it opens; not saved. */
  readonly #crumbs = new AccountBreadcrumb();
  /** The folds of the balances' tree, with no account; not saved. */
  readonly #toggled = new Set<string>();

  get conditions(): TabConditions {
    return this.#timeline.conditions;
  }

  /** No order at the top, where the balances' tree has no dates. */
  get order(): TabOrder | undefined {
    return this.#account === "" ? undefined : this.#timeline.order;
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
      commodity: savedText(s, "commodity", ""),
      focus: focusFrom(s.focus),
    };
  }

  save(): AccountState {
    return {
      ...this.#timeline.save(),
      account: this.#account,
      commodity: this.#commodity,
      // Always saved: a state without one, such as a link's, scrolls nowhere.
      focus: this.#focus ?? null,
    };
  }

  restore(state: AccountState): void {
    this.#account = state.account;
    this.#timeline.restore(state);
    this.#commodity = state.commodity;
    this.#focus = state.focus ?? undefined;
  }

  /**
   * The breadcrumb as the pinned title, with what opens the account's reconciliation and its
   * settings beside it.
   */
  header(c: PageContext, slots: HeaderSlots): void {
    this.#crumbs.draw(c, slots.title, this.#account, (to) => {
      this.#choose(c, to);
    });
    // Not for the top level, for one obligation, whose own name is never shown, or for a parent
    // that is only above other accounts, which Core does not list.
    const account = this.#account;
    if (
      obligationOf(c.ledger, account) !== undefined ||
      !c.ledger.accounts.some((a) => a.id === account)
    )
      return;
    if (isReconciled(c.ledger, account))
      button(slots.right, t("page.tab.reconcile"), () => {
        c.open(reconcileLink(account));
      });
    iconButton(slots.right, "settings", t("accountInfo.open"), () => {
      c.popup({ kind: "account", id: account });
    });
  }

  /** Moves to another account, "" for none, keeping the conditions; a step back undoes. */
  #choose(c: PageContext, account: string): void {
    c.navigate(() => {
      this.#account = account;
      this.#timeline.restart();
    });
  }

  render(c: PageContext, el: HTMLElement): void {
    const account = this.#account;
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
          // Saved, so the page opened again does not scroll to it once more.
          c.save();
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

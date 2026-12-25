// The reconcile tab: the books checked against the bank, and against who owes whom. At its top, two
// views as tabs: the accounts by what is left to do on each, under the breadcrumb, and the
// obligations by entity. On an account, its reconciliation. The view, the account and the date as
// of which, which they all share, are the tab's own, kept with its state.

import { t } from "../../../i18n";
import { NO_FILTERS } from "../../../ledger/filters";
import { isReconciled } from "../../../ledger/reconciliation";
import { savedObject, savedText } from "../../../ledger/saved";
import { accountIndex } from "../../../ledger/memo";
import { createDiv } from "../../dom";
import { accountLink } from "../../host";
import { AccountBreadcrumb } from "../account/breadcrumb";
import { button, iconButton, tabStrip } from "../controls";
import type { HeaderSlots, PageContext, PageTab, TabConditions, TabOrder } from "../context";
import { Reconciliation, type ReconciliationState } from "./account";
import type { AsOf } from "./fields";
import { ReconcileList } from "./list";
import { ObligationsList, type ObligationsState } from "./obligations";

/** The views at the top of the tab, with no account chosen. */
const VIEWS = ["accounts", "obligations"] as const;
type View = (typeof VIEWS)[number];

interface ReconcileState extends ReconciliationState {
  readonly view: View;
  /** The account reconciled; "" for the list of them all. */
  readonly account: string;
  /** The date as of which, a local date; "" for today. */
  readonly at: string;
  readonly obligations: ObligationsState;
}

export class ReconcileTab implements PageTab<ReconcileState> {
  /** The view with no account chosen; on an account, always the accounts. */
  #view: View = "accounts";
  #account = "";
  #at = "";
  readonly #list = new ReconcileList();
  readonly #one = new Reconciliation();
  readonly #obligations = new ObligationsList();
  /** The breadcrumb, with the lists it opens; not saved. */
  readonly #crumbs = new AccountBreadcrumb();

  /** The order of an account's postings; the list of accounts has none. */
  get order(): TabOrder | undefined {
    return this.#account === "" ? undefined : this.#one.order;
  }

  /** The obligations' own; the accounts have none. */
  get conditions(): TabConditions | undefined {
    return this.#view === "obligations" ? this.#obligations.conditions : undefined;
  }

  clearConditions(): void {
    this.#obligations.conditions.set(NO_FILTERS);
  }

  /** A new transaction starts with a posting on the account reconciled, on the date. */
  newTransaction(): { readonly account?: string; readonly day?: string } {
    return {
      ...(this.#account !== "" && { account: this.#account }),
      ...(this.#at !== "" && { day: this.#at }),
    };
  }

  parse(state: unknown): ReconcileState {
    const s = savedObject(state);
    const account = savedText(s, "account", "");
    return {
      ...this.#one.parse(s),
      view: account === "" && s.view === "obligations" ? "obligations" : "accounts",
      account,
      obligations: this.#obligations.parse(s.obligations),
      at: savedText(s, "at", "", /^\d{4}-\d{2}-\d{2}$/),
    };
  }

  save(): ReconcileState {
    return {
      ...this.#one.save(),
      view: this.#view,
      account: this.#account,
      at: this.#at,
      obligations: this.#obligations.save(),
    };
  }

  restore(state: ReconcileState): void {
    this.#view = state.view;
    this.#account = state.account;
    this.#at = state.at;
    this.#one.restore(state);
    this.#obligations.restore(state.obligations);
  }

  /**
   * The breadcrumb as the pinned title, with what opens the account's postings and its settings
   * beside it; under it, its commodities, when there are several. With no account, the views under
   * it, as tabs; the obligations have no breadcrumb.
   */
  header(c: PageContext, slots: HeaderSlots): void {
    if (this.#account === "")
      tabStrip(
        createDiv(slots.below, { cls: "hueke-mode-bar" }),
        VIEWS.map((v) => [v, t(`reconcile.view.${v}`)] as const),
        this.#view,
        (value) => {
          c.navigate(() => {
            this.#view = VIEWS.find((v) => v === value) ?? "accounts";
          });
        },
      );
    if (this.#view === "obligations") return;
    this.#crumbs.draw(c, slots.title, this.#account, (to) => {
      this.#choose(c, to);
    });
    const account = this.#account;
    if (account === "") return;
    const row = createDiv(slots.below, { cls: "hueke-mode-bar" });
    this.#one.header(c, row, account, this.#at);
    if (!row.hasChildNodes()) row.remove();
    button(slots.right, t("account.postings"), () => {
      c.open(accountLink(account));
    });
    if (isReconciled(c.ledger, account) && accountIndex(c.ledger).has(account))
      iconButton(slots.right, "settings", t("accountInfo.open"), () => {
        c.popup({ kind: "account", id: account });
      });
  }

  /** Moves to another account, "" for the list; a step back undoes. */
  #choose(c: PageContext, account: string): void {
    c.navigate(() => {
      this.#account = account;
    });
  }

  render(c: PageContext, el: HTMLElement): void {
    const asOf: AsOf = {
      at: this.#at,
      set: (at) => {
        this.#at = at;
        c.redraw();
      },
    };
    if (this.#view === "obligations") this.#obligations.render(c, el, asOf);
    else if (this.#account === "")
      this.#list.render(c, el, {
        ...asOf,
        choose: (account) => {
          this.#choose(c, account);
        },
      });
    else this.#one.render(c, el, this.#account, asOf);
  }
}

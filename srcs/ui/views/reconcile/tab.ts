// The reconcile tab: the books checked against the bank. At the top of its breadcrumb, the accounts
// by what is left to do on each; on an account, its reconciliation. The account and the date as of
// which are the tab's own, kept with its state.

import { t } from "../../../i18n";
import { isReconciled } from "../../../ledger/reconciliation";
import { savedObject, savedText } from "../../../ledger/saved";
import { accountIndex } from "../../../ledger/memo";
import { createDiv } from "../../dom";
import { accountLink } from "../../host";
import { AccountBreadcrumb } from "../account/breadcrumb";
import { button, iconButton } from "../controls";
import type { HeaderSlots, PageContext, PageTab, TabOrder } from "../page";
import { Reconciliation, type ReconciliationState } from "./account";
import type { AsOf } from "./fields";
import { ReconcileList } from "./list";

interface ReconcileState extends ReconciliationState {
  /** The account reconciled; "" for the list of them all. */
  readonly account: string;
  /** The date as of which, a local date; "" for today. */
  readonly at: string;
}

export class ReconcileTab implements PageTab<ReconcileState> {
  #account = "";
  #at = "";
  readonly #list = new ReconcileList();
  readonly #one = new Reconciliation();
  /** The breadcrumb, with the lists it opens; not saved. */
  readonly #crumbs = new AccountBreadcrumb();

  /** The order of an account's postings; the list of accounts has none. */
  get order(): TabOrder | undefined {
    return this.#account === "" ? undefined : this.#one.order;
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
    return {
      ...this.#one.parse(s),
      account: savedText(s, "account", ""),
      at: savedText(s, "at", "", /^\d{4}-\d{2}-\d{2}$/),
    };
  }

  save(): ReconcileState {
    return { ...this.#one.save(), account: this.#account, at: this.#at };
  }

  restore(state: ReconcileState): void {
    this.#account = state.account;
    this.#at = state.at;
    this.#one.restore(state);
    this.#crumbs.reset();
  }

  /**
   * The breadcrumb as the pinned title, with what opens the account's postings and its settings
   * beside it; under it, its commodities, when there are several.
   */
  header(c: PageContext, slots: HeaderSlots): void {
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
    if (this.#account === "")
      this.#list.render(c, el, {
        ...asOf,
        choose: (account) => {
          this.#choose(c, account);
        },
      });
    else this.#one.render(c, el, this.#account, asOf);
  }
}

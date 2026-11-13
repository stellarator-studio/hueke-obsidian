// The top of the account tab, with no account chosen: every account's balance under the tab's
// conditions, as a tree. With no time, the balances as of today; as of a date, as of it; both
// only of the assets, liabilities and equity. In a period, every account's change in it. An
// obligation account is one row, its obligations not listed. An account opens it on the tab.

import { t } from "../../../i18n";
import { today } from "../../../ledger/calendar";
import { accountBalances } from "../../../ledger/dashboard";
import { list, type Filters } from "../../../ledger/filters";
import { createDiv, errorBox } from "../../dom";
import type { PageContext } from "../page";
import { balanceTree, OPEN_DEPTH } from "../tree";

export interface BalancesOptions {
  readonly filters: Filters;
  /** The accounts whose fold differs from the default; kept by the tab, not a step back undoes. */
  readonly toggled: Set<string>;
  /** Goes down to an account on the breadcrumb. */
  readonly choose: (account: string) => void;
}

export function accountBalancesTree(c: PageContext, el: HTMLElement, o: BalancesOptions): void {
  const { ledger } = c;
  const { filters } = o;
  const period = filters.period.trim();
  const at = filters.at.trim() || today();
  createDiv(el, {
    cls: "hueke-section-desc",
    text:
      period !== ""
        ? t("account.balances.period", { period })
        : t("account.balances.at", { date: at }),
  });
  let rows;
  try {
    rows = accountBalances(ledger, filters, today());
  } catch (e) {
    errorBox(el, e);
    return;
  }
  balanceTree(el, rows, list(filters.commodity), {
    ledger,
    show: c.show,
    openDepth: OPEN_DEPTH,
    toggled: o.toggled,
    onOpen: o.choose,
  });
  createDiv(el, { cls: "hueke-note", text: t("overview.noConversion") });
}

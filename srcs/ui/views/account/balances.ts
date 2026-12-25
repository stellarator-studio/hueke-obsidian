// The top of the account tab, with no account chosen: every account's balance under the tab's
// conditions, as a tree: of the assets, liabilities and equity, as of the date set, the end of the
// period set, or today. How much each changed in a period is the overview's. An obligation account
// is one row, its obligations not listed. An account opens it on the tab.

import { t } from "../../../i18n";
import { todayIn } from "../../../ledger/calendar";
import { accountBalances } from "../../../ledger/dashboard";
import { list, type Filters } from "../../../ledger/filters";
import { createDiv, errorBox } from "../../dom";
import type { PageContext } from "../context";
import { balanceTree, OPEN_DEPTH } from "../tree";

interface BalancesOptions {
  readonly filters: Filters;
  /** The accounts whose fold differs from the default; kept by the tab, not a step back undoes. */
  readonly toggled: Set<string>;
  /** Goes down to an account on the breadcrumb. */
  readonly choose: (account: string) => void;
}

export function accountBalancesTree(c: PageContext, el: HTMLElement, o: BalancesOptions): void {
  const { ledger } = c;
  const { filters } = o;
  // Core reads a period as a date as of which by its end.
  const at = filters.at.trim() || filters.period.trim() || todayIn(ledger);
  createDiv(el, { cls: "hueke-section-desc", text: t("account.balances.at", { date: at }) });
  let rows;
  try {
    rows = accountBalances(ledger, { ...filters, period: "", at }, at);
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

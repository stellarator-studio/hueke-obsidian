// The account dialog: one account's settings as Core gives them (hueke docs/core/accounts.md),
// read only. Its pad account opens that account's tab; its primary commodity opens that
// commodity's dialog.

import type { AccountType } from "@hueke/hueke";
import { t, type MessageKey } from "../../../i18n";
import { accountDetails } from "../../../ledger/account";
import { diagnosticPlace, placeText } from "../../../ledger/place";
import { activatable, createDiv, createEl, createSpan } from "../../dom";
import { accountLink } from "../../host";
import { factList, linkTo } from "../controls";
import type { PageContext, PopupContent } from "../page";

const TYPES: Readonly<Record<AccountType, MessageKey>> = {
  asset: "accountInfo.type.asset",
  liability: "accountInfo.type.liability",
  equity: "accountInfo.type.equity",
  income: "accountInfo.type.income",
  expense: "accountInfo.type.expense",
};

export class AccountInfo implements PopupContent {
  constructor(readonly id: string) {}

  title(): string {
    return t("accountInfo.title");
  }

  heading(_c: PageContext, el: HTMLElement): void {
    el.textContent = "";
    createSpan(el, { cls: "hueke-dialog-context", text: `${this.title()} |` });
    createSpan(el, { cls: "hueke-dialog-subject", text: this.id });
  }

  render(c: PageContext, el: HTMLElement): void {
    const details = accountDetails(c.ledger, c.diagnostics, this.id);
    if (!details) {
      createDiv(el, { cls: "hueke-empty", text: t("accountInfo.gone") });
      return;
    }
    const { account } = details;
    if (account.displayName !== undefined)
      createDiv(el, { cls: "hueke-account-name", text: account.displayName });

    const fact = factList(createEl(el, "dl", { cls: "hueke-facts" }));
    if (details.place) {
      const place = details.place;
      fact(t("accountInfo.declared"), undefined, (dd) => {
        linkTo(createSpan(dd, { text: placeText(place) }), c.host, place);
      });
    } else fact(t("accountInfo.declared"), t("accountInfo.undeclared"));
    fact(
      t("accountInfo.type"),
      t(account.type === undefined ? "accountInfo.type.unknown" : TYPES[account.type]),
    );
    if (account.anchor !== undefined) fact(t("accountInfo.anchor"), `%${account.anchor}`);
    if (account.obligation !== undefined)
      fact(t("accountInfo.obligation"), t(`accountInfo.obligation.${account.obligation}`));
    const pad = account.padAccount;
    if (pad !== undefined)
      fact(t("accountInfo.padAccount"), undefined, (dd) => {
        activatable(createSpan(dd, { cls: "hueke-link", text: pad }), () => {
          c.open(accountLink(pad));
        });
      });
    const primary = account.primaryCommodity;
    if (primary !== undefined)
      fact(t("accountInfo.primary"), undefined, (dd) => {
        activatable(createSpan(dd, { cls: "hueke-link", text: primary }), () => {
          c.popup({ kind: "commodity", id: primary });
        });
      });
    if (details.viewMeta.length > 0) fact(t("accountInfo.viewMeta"), details.viewMeta.join(", "));
    const meta = Object.entries(account.meta);
    if (meta.length > 0)
      fact(t("accountInfo.metadata"), undefined, (dd) => {
        for (const [key, value] of meta) createDiv(dd, { text: `${key}: ${value}` });
      });

    for (const d of details.diagnostics) {
      const line = createDiv(el, { cls: `hueke-option-diagnostic hueke-${d.severity}` });
      line.textContent = `${d.code}: ${d.message}`;
      linkTo(line, c.host, diagnosticPlace(c.ledger, d));
    }
  }
}

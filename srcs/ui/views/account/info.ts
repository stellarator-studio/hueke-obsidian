// The account dialog: one account's settings as Core gives them (hueke docs/core/accounts.md),
// read only. Its pad account opens that account's tab; its primary commodity opens that
// commodity's dialog. An account with a billing cycle also shows the cycle as written, and its
// statements, each of which opens in the account tab's reconcile mode.

import type { AccountType, BillingCycle, Due } from "@hueke/hueke";
import { t, type MessageKey } from "../../../i18n";
import { accountDetails } from "../../../ledger/account";
import { today } from "../../../ledger/calendar";
import { placeOf, placeText } from "../../../ledger/place";
import { statementsOf, viewsAt } from "../../../ledger/statements";
import { activatable, createDiv, createEl, createSpan } from "../../dom";
import { accountLink, statementLink } from "../../host";
import { amountText, diagnosticLine, factList, linkTo, table } from "../controls";
import type { PageContext, PopupContent } from "../page";
import { statementName } from "../reconcile/account";

/** The name of each account type. */
export const TYPES: Readonly<Record<AccountType, MessageKey>> = {
  asset: "accountInfo.type.asset",
  liability: "accountInfo.type.liability",
  equity: "accountInfo.type.equity",
  income: "accountInfo.type.income",
  expense: "accountInfo.type.expense",
  shared: "accountInfo.type.shared",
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

    const billing = account.statement;
    if (billing)
      fact(t("accountInfo.statement"), undefined, (dd) => {
        cycleLines(c, dd, billing);
      });

    if (billing) statementTable(c, el, this.id);

    for (const d of details.diagnostics) diagnosticLine(el, c.host, c.ledger, d);
  }
}

/** A billing cycle's due rule as written: some days after closing, or a day of the next month. */
const dueText = (due: Due): string =>
  due.kind === "days"
    ? t("cycle.due.days", { days: String(due.days) })
    : t("cycle.due.nextMonth", { day: String(due.day) });

/**
 * A billing cycle, a line for each thing written: each segment's start and step, its number of
 * periods, its end, its due date, and each override, which leads to its line in the file.
 */
function cycleLines(c: PageContext, el: HTMLElement, billing: BillingCycle): void {
  const { cycle } = billing;
  for (const s of cycle.segments)
    createDiv(el, {
      text: t("cycle.from", {
        date: s.from,
        n: String(s.every.n),
        unit: t(`cycle.unit.${s.every.unit}`),
      }),
    });
  if (cycle.count !== undefined)
    createDiv(el, { text: t("cycle.count", { count: String(cycle.count) }) });
  if (cycle.until !== undefined) createDiv(el, { text: t("cycle.until", { date: cycle.until }) });
  if (billing.due) createDiv(el, { text: t("cycle.due", { due: dueText(billing.due) }) });
  for (const o of cycle.overrides) {
    const change =
      o.param === "close" && o.close !== undefined
        ? t("statement.closes", { date: o.close })
        : o.due
          ? t("statement.due", { date: dueText(o.due) })
          : "";
    const line = createDiv(el, {
      text: t("cycle.override", {
        periods: o.to === undefined ? o.from : `${o.from}..${o.to}`,
        change,
      }),
    });
    // The declaration that writes it takes effect only in the root module.
    linkTo(line, c.host, o.span && placeOf(c.ledger, c.ledger.root, o.span));
  }
}

/**
 * The account's statements as of today, newest first: each with its closing and due dates, what
 * is left on it in each commodity once it has closed, and whether it is settled or overdue. A row
 * opens the statement in the account tab's reconcile mode.
 */
function statementTable(c: PageContext, el: HTMLElement, account: string): void {
  const statements = statementsOf(viewsAt(c.ledger, `${account}\n${today()}`));
  if (statements.length === 0) return;
  createEl(el, "h5", { text: t("accountInfo.statements") });
  const body = table(
    el,
    [
      t("statement.col.period"),
      t("statement.col.closes"),
      t("statement.col.due"),
      t("obligation.remaining"),
      "",
    ],
    "hueke-statement-table",
    [3],
  );
  for (const s of [...statements].reverse()) {
    const row = createEl(body, "tr", { cls: "hueke-link" });
    activatable(row, () => {
      c.open(statementLink(account, s.period.label));
    });
    createEl(row, "td", { text: statementName(s.period.label) });
    createEl(row, "td", { text: s.period.date });
    const [first] = s.views;
    createEl(row, "td", { text: first?.due ?? "" });
    const left = createEl(row, "td", { cls: "hueke-amount" });
    for (const v of s.views)
      if (v.progress) amountText(left, c.show, v.progress.remaining, undefined, { tag: "div" });
    const state = createEl(row, "td");
    if (s.views.some((v) => v.overdue === true))
      createSpan(state, {
        cls: "hueke-chip hueke-statement-state is-overdue",
        text: t("statement.overdue"),
      });
    else if (s.views.length > 0 && s.views.every((v) => v.progress?.settled === true))
      createSpan(state, {
        cls: "hueke-chip hueke-statement-state is-settled",
        text: t("statement.settled"),
      });
  }
}

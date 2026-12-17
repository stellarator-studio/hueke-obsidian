// The form of a new account, in a dialog over the page, from the page's menu: its name, under the
// account shown, if any, its display name, primary commodity and whether it is a receivable or a
// payable; once asked for, an opening balance, written as a Balance padded from another account. Core
// writes the declaration to the root module, where declarations take effect, with the Balance
// after it in the same patch (hueke docs/core/ledger.md, "Writing records").

import {
  addRecords,
  serialize,
  type BalanceData,
  type DeclarationData,
  type ItemData,
} from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import { today } from "../../ledger/calendar";
import { halfWidth, turnedNumber } from "../../ledger/input";
import { shownAccount } from "../../ledger/navigation";
import { reportCommodity } from "../../ledger/valuation";
import { clear, createDiv, createEl } from "../dom";
import type { AccountSeed } from "../host";
import { padAccountChip } from "./balance-form";
import { addChip, addText, amountChip, menuChip, textChip, valueChip } from "./chips";
import {
  accountProblem,
  amountProblem,
  FormFoot,
  formField,
  formHeading,
  formRow,
  problemLine,
  recordProblem,
  type Field,
} from "./form-foot";
import { commodityItems } from "./form-items";
import type { PageContext, PopupContent } from "./page";
import { dateField } from "./pickers/date";

type Obligation = "" | "receivable" | "payable";
const OBLIGATIONS: readonly {
  readonly value: Obligation;
  readonly key: MessageKey;
  readonly icon: string;
}[] = [
  { value: "", key: "options.none", icon: "circle" },
  { value: "receivable", key: "accountInfo.obligation.receivable", icon: "arrow-down-left" },
  { value: "payable", key: "accountInfo.obligation.payable", icon: "arrow-up-right" },
];

/** The ID of the list of accounts the name suggests. */
const ACCOUNTS = "hueke-form-accounts";

export class AccountForm implements PopupContent {
  #ready = false;
  #name = "";
  #displayName = "";
  #primary = "";
  #obligation: Obligation = "";
  /** The opening balance, once asked for; written only with an amount. */
  #opening = false;
  #date = "";
  /** Its number as the page shows it: with its sign turned where amounts are shown so. */
  #number = "";
  #commodity = "";
  #padAccount = "";
  readonly #foot = new FormFoot();
  /** Says under the opening balance why it cannot be read, while it is there. */
  #tellOpening: Field["tell"] | undefined;

  constructor(readonly seed: AccountSeed) {}

  title(): string {
    return t("accountForm.new");
  }

  heading(_c: PageContext, el: HTMLElement): void {
    formHeading(el, t("accountInfo.title"), this.title());
  }

  render(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    const first = !this.#ready;
    if (first) {
      this.#name = this.seed.parent === undefined ? "" : `${this.seed.parent}:`;
      this.#date = today();
      this.#commodity = reportCommodity(ledger, "") ?? "";
      this.#ready = true;
    }
    const form = this.#foot.form(el);
    const accounts = createEl(form, "datalist", { attr: { id: ACCOUNTS } });
    for (const { id } of ledger.accounts)
      if (shownAccount(ledger, id) === id) createEl(accounts, "option", { value: id });
    const named = formField(form, t("accountForm.name"));
    const name = createEl(named.row, "input", {
      type: "text",
      cls: "hueke-form-name",
      value: this.#name,
      placeholder: "Assets:Bank:Savings",
      attr: { "aria-label": t("accountForm.name"), list: ACCOUNTS },
    });
    name.addEventListener("input", () => {
      this.#name = halfWidth(name.value);
      this.#foot.changed();
    });
    const fields = formRow(form);
    textChip(formField(fields, t("entity.displayName")).row, {
      value: this.#displayName,
      field: t("entity.displayName"),
      onChange: (v) => {
        this.#displayName = v;
        this.#foot.changed();
      },
    });
    const primaryField = formField(fields, t("accountInfo.primary"));
    textChip(primaryField.row, {
      value: this.#primary,
      field: t("accountInfo.primary"),
      items: () => commodityItems(c.ledger),
      onChange: (v) => {
        this.#primary = v;
        this.#foot.changed();
      },
    });
    menuChip(formField(fields, t("accountInfo.obligation")).row, c.host, {
      choices: OBLIGATIONS.map((x) => ({ value: x.value, title: t(x.key), icon: x.icon })),
      value: this.#obligation,
      field: t("accountInfo.obligation"),
      onChange: (v) => {
        this.#obligation = v;
        this.#foot.changed();
      },
    });
    this.#drawOpening(c, createDiv(form, { cls: "hueke-form-body" }), false);
    this.#foot.draw(c, form, {
      // Declarations take effect in the root alone.
      file: ledger.root,
      hint: () => {
        const name = this.#name.trim();
        return c.ledger.accounts.some((a) => a.id === name)
          ? t("accountForm.exists", { name })
          : "";
      },
      text: () =>
        this.#records(c)
          .map((r) => serialize(c.ledger, r))
          .join("\n"),
      read: () => {
        // Still to be ended, as after `Assets:`.
        const problem = this.#unnamed() ? undefined : accountProblem(c.ledger, this.#name);
        const primary = amountProblem(c.ledger, "1", this.#primary.trim() || "X");
        const opening = !this.#opening
          ? undefined
          : (recordProblem(c.ledger, `${this.#date} balance A:B 1 X`) ??
            amountProblem(c.ledger, this.#written(c), this.#commodity));
        named.tell(problem);
        primaryField.tell(primary);
        this.#tellOpening?.(opening);
        return [problem, primary, opening].some((x) => x !== undefined);
      },
      unfilled: () => this.#unnamed(),
      patch: () => addRecords(c.ledger, { source: c.ledger.root, records: this.#records(c) }),
    });
    // The name is what is typed first, after the account it goes under.
    if (first) {
      name.focus();
      name.setSelectionRange(name.value.length, name.value.length);
    }
  }

  #unnamed(): boolean {
    return /(^|:)$/.test(this.#name);
  }

  /** The opening balance, a chip until asked for: a Balance on a day, padded from an account. */
  #drawOpening(c: PageContext, body: HTMLElement, asked: boolean): void {
    clear(body);
    const row = createDiv(body, { cls: "hueke-form-row" });
    const set = (opening: boolean): void => {
      this.#opening = opening;
      this.#drawOpening(c, body, opening);
      this.#foot.changed();
    };
    this.#tellOpening = undefined;
    if (!this.#opening) {
      addChip(row, addText(t("accountForm.opening")), () => {
        set(true);
      });
      return;
    }
    valueChip(row, t("accountForm.opening"), {
      remove: () => {
        set(false);
      },
    });
    const date = dateField(createDiv(row, { cls: "hueke-form-date" }), {
      value: this.#date,
      placeholder: "2026-12-15",
      weekStart: c.ledger.settings.weekStart,
      label: t("transaction.effective"),
      onInput: (value) => {
        this.#date = halfWidth(value);
        this.#foot.changed();
      },
    });
    date.setAttribute("aria-label", t("transaction.effective"));
    const amount = amountChip(row, {
      number: this.#number,
      commodity: this.#commodity,
      commodities: () => commodityItems(c.ledger),
      onChange: (number, commodity) => {
        this.#number = number;
        this.#commodity = commodity;
        this.#foot.changed();
      },
    });
    padAccountChip(row, c.ledger, this.#padAccount, (account) => {
      this.#padAccount = account;
      this.#foot.changed();
    });
    this.#tellOpening = problemLine(body, row);
    createDiv(body, { cls: "hueke-form-kept", text: t("accountForm.opening.desc") });
    if (asked) amount.open();
  }

  /** The opening balance's number as the ledger writes it. */
  #written(c: PageContext): string {
    const number = this.#number.trim();
    return c.show.flips(this.#name.trim()) ? turnedNumber(number) : number;
  }

  /** The account as the form holds it, then its opening Balance when an amount is given. */
  #records(c: PageContext): ItemData[] {
    const name = this.#name.trim();
    const property = (key: string, value: string) => ({ kind: "property", key, value }) as const;
    const displayName = this.#displayName.trim();
    const primary = this.#primary.trim();
    const account: DeclarationData = {
      kind: "account",
      args: [name],
      lines: [
        ...(displayName === "" ? [] : [property("display-name", displayName)]),
        ...(this.#obligation === "" ? [] : [property("obligation", this.#obligation)]),
        ...(primary === "" ? [] : [property("primary", primary)]),
      ],
      postings: [],
    };
    const number = this.#written(c);
    if (!this.#opening || number === "") return [account];
    const commodity = this.#commodity.trim();
    const padAccount = this.#padAccount.trim();
    const balance: BalanceData = {
      kind: "balance",
      time: this.#date,
      account: name,
      amount: commodity === "" ? number : `${number} ${commodity}`,
      pad: padAccount === "" ? {} : { account: padAccount },
      lines: [],
    };
    return [account, balance];
  }
}

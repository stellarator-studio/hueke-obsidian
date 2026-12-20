// The form of a Balance assertion, in a dialog over the page, such as from an account's
// reconciliation: the day, the account, the amount, and whether a pad makes the account reach it.
// It gives Core the Balance as written and writes the patch Core makes (hueke
// docs/core/balance.md, "Writing a Balance"), with a preview of the text.

import { addBalance, serialize, type BalanceData, type Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import { halfWidth, turnedNumber } from "../../ledger/input";
import { accountMarker } from "../../ledger/tree";
import { targetFile } from "../../ledger/write";
import { clear, createDiv } from "../dom";
import type { BalanceSeed } from "../host";
import { addChip, addText, amountChip, chipField, valueChip } from "./chips";
import { accountItems } from "./conditions";
import {
  accountProblem,
  amountProblem,
  FormFoot,
  formField,
  formHeading,
  formRow,
  recordProblem,
} from "./form-foot";
import { commodityItems } from "./form-items";
import type { PageContext, PopupContent } from "./page";
import { dateField } from "./pickers/date";

export class BalanceForm implements PopupContent {
  #ready = false;
  #time = "";
  #account = "";
  /** The number as the page shows it: with its sign turned where amounts are shown so. */
  #number = "";
  #commodity = "";
  #pad = false;
  #padAccount = "";
  #file = "";
  readonly #foot = new FormFoot();

  constructor(readonly seed: BalanceSeed) {}

  title(): string {
    return t("form.balance");
  }

  heading(_c: PageContext, el: HTMLElement): void {
    formHeading(el, t("popup.transaction"), this.title());
  }

  render(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    if (!this.#ready) {
      this.#time = this.seed.day;
      this.#account = this.seed.account;
      this.#number = numberText(c.show.shown(this.seed.amount, this.seed.account).value, ledger);
      this.#commodity = this.seed.amount.commodity;
      this.#file = targetFile(ledger, c.host.settings().transactionFile);
      this.#ready = true;
    }
    const form = this.#foot.form(el);
    const fields = formRow(form);
    const time = formField(fields, t("filter.time"));
    const account = formField(fields, t("page.tab.account"));
    const amount = formField(fields, t("col.amount"));
    const date = dateField(createDiv(time.row, { cls: "hueke-form-date" }), {
      value: this.#time,
      placeholder: "2026-10-31",
      weekStart: ledger.settings.weekStart,
      label: t("transaction.effective"),
      onInput: (value) => {
        this.#time = halfWidth(value);
        this.#foot.changed();
      },
    });
    date.setAttribute("aria-label", t("transaction.effective"));
    chipField(account.row, {
      marker: (id) => accountMarker(c.ledger, id),
      read: halfWidth,
      problem: (name) => accountProblem(c.ledger, name),
      items: accountItems(ledger),
      selected: this.#account === "" ? [] : [this.#account],
      add: addText(t("page.tab.account")),
      single: true,
      fixed: true,
      sheet: t("page.tab.account"),
      onChange: (selected) => {
        this.#account = selected[0] ?? "";
        this.#foot.changed();
      },
    });
    amountChip(amount.row, {
      number: this.#number,
      commodity: this.#commodity,
      commodities: () => commodityItems(c.ledger),
      onChange: (number, commodity) => {
        this.#number = number;
        this.#commodity = commodity;
        this.#foot.changed();
      },
    });
    this.#drawPad(c, createDiv(form, { cls: "hueke-form-body" }));
    this.#foot.draw(c, form, {
      file: this.#file,
      onFile: (file) => {
        this.#file = file;
      },
      read: () => {
        const found = [
          [time, recordProblem(c.ledger, `${this.#time} balance A:B 1 X`)],
          [account, accountProblem(c.ledger, this.#account)],
          [amount, amountProblem(c.ledger, this.#written(c), this.#commodity)],
        ] as const;
        for (const [field, problem] of found) field.tell(problem);
        return found.some(([, problem]) => problem !== undefined);
      },
      text: () => serialize(c.ledger, this.#draft(c)),
      patch: () => addBalance(c.ledger, { source: this.#file, balance: this.#draft(c) }),
    });
  }

  /** The pad, a chip until asked for: then the account it pads from, and what it does. */
  #drawPad(c: PageContext, body: HTMLElement): void {
    clear(body);
    const row = createDiv(body, { cls: "hueke-form-row" });
    const set = (pad: boolean): void => {
      this.#pad = pad;
      this.#drawPad(c, body);
      this.#foot.changed();
    };
    if (!this.#pad) {
      addChip(row, addText(t("form.pad")), () => {
        set(true);
      });
      return;
    }
    valueChip(row, t("form.pad"), {
      remove: () => {
        set(false);
      },
    });
    padAccountChip(row, c.ledger, this.#padAccount, (account) => {
      this.#padAccount = account;
      this.#foot.changed();
    });
    createDiv(body, { cls: "hueke-form-kept", text: t("form.pad.desc") });
  }

  /** The number as the ledger writes it. */
  #written(c: PageContext): string {
    const number = this.#number.trim();
    return c.show.flips(this.#account.trim()) ? turnedNumber(number) : number;
  }

  /** The Balance as the form holds it, as written. */
  #draft(c: PageContext): BalanceData {
    const number = this.#written(c);
    const commodity = this.#commodity.trim();
    const padAccount = this.#padAccount.trim();
    return {
      kind: "balance",
      time: this.#time,
      account: this.#account.trim(),
      amount: commodity === "" ? number : `${number} ${commodity}`,
      ...(this.#pad && { pad: padAccount === "" ? {} : { account: padAccount } }),
      lines: [],
    };
  }
}

/** The account a Balance pads from; left out, the ledger's own, which the dashed chip then names. */
export function padAccountChip(
  parent: HTMLElement,
  ledger: Hueke,
  value: string,
  onChange: (account: string) => void,
): void {
  const add = addText(t("options.padAccount"));
  const { padAccount } = ledger.settings;
  chipField(parent, {
    items: accountItems(ledger),
    selected: value === "" ? [] : [value],
    marker: (id) => accountMarker(ledger, id),
    read: halfWidth,
    problem: (name) => accountProblem(ledger, name),
    add: padAccount === undefined ? add : `${add} (${padAccount})`,
    single: true,
    sheet: t("options.padAccount"),
    onChange: (selected) => {
      onChange(selected[0] ?? "");
    },
  });
}

/** A value as a number is written in the ledger: its decimal mark, a fraction as an expression. */
export function numberText(value: string, ledger: Hueke): string {
  if (value.includes("/")) return `(${value})`;
  return value.replace(".", ledger.settings.decimalMark);
}

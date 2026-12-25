// The form of a Balance assertion, in a dialog over the page, such as from an account's
// reconciliation: the day, the account, the amount, and whether a pad makes the account reach it.
// To write off the rest of an obligation, only the day and the account it moves to are asked: the
// Balance is zero, and its pad writes the amount, as Core asks of an obligation's.
// It gives Core the Balance as written and writes the patch Core makes (hueke
// docs/core/balance.md, "Writing a Balance"), with a preview of the text.

import { addBalance, serialize, type BalanceData, type Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import { commodityItems } from "../items";
import { todayIn } from "../../ledger/calendar";
import { halfWidth, turnedNumber } from "../../ledger/input";
import { targetFile } from "../../ledger/write";
import { negate } from "../../ledger/display";
import { shownAccount } from "../../ledger/navigation";
import { clear, createDiv, createSpan } from "../dom";
import type { BalanceSeed } from "../host";
import { addChip, addText, amountChip, chipField, valueChip } from "./chips";
import { amountText } from "./controls";
import {
  accountProblem,
  amountProblem,
  FormFoot,
  formField,
  formHeading,
  formRow,
  recordProblem,
} from "./form-foot";
import { accountChoice } from "./form-fields";
import type { PageContext, PopupContent } from "./context";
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
    return t(this.seed.writeOff ? "obligation.writeOff" : "form.balance");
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
      today: () => todayIn(ledger),
      label: t("transaction.effective"),
      onInput: (value) => {
        this.#time = halfWidth(value);
        this.#foot.changed();
      },
    });
    date.setAttribute("aria-label", t("transaction.effective"));
    const { writeOff } = this.seed;
    if (writeOff) {
      // Not to change; and an obligation's own name is never shown.
      createSpan(account.row, { text: shownAccount(ledger, this.seed.account) });
      amountText(amount.row, c.show, negate(writeOff), this.seed.account, { cls: "hueke-amount" });
    } else this.#drawBalanced(c, account.row, amount.row);
    if (writeOff) this.#drawTarget(c, form);
    else this.#drawPad(c, createDiv(form, { cls: "hueke-form-body" }));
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

  /** The account and the amount asserted, to choose and to type. */
  #drawBalanced(c: PageContext, account: HTMLElement, amount: HTMLElement): void {
    chipField(account, {
      ...accountChoice(c, t("page.tab.account")),
      selected: this.#account === "" ? [] : [this.#account],
      fixed: true,
      onChange: (selected) => {
        this.#account = selected[0] ?? "";
        this.#foot.changed();
      },
    });
    amountChip(amount, {
      number: this.#number,
      commodity: this.#commodity,
      commodities: () => commodityItems(c.ledger),
      onChange: (number, commodity) => {
        this.#number = number;
        this.#commodity = commodity;
        this.#foot.changed();
      },
    });
  }

  /** For a write-off: the account what is left moves to, and what that does. */
  #drawTarget(c: PageContext, form: HTMLElement): void {
    const target = formField(formRow(form), t("obligation.writeOff.to"));
    padAccountChip(target.row, c, this.#padAccount, (account) => {
      this.#padAccount = account;
      this.#foot.changed();
    });
    createDiv(form, { cls: "hueke-form-kept", text: t("obligation.writeOff.desc") });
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
    padAccountChip(row, c, this.#padAccount, (account) => {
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
    const { writeOff } = this.seed;
    const pad = {
      ...(writeOff && {
        amount: `${numberText(writeOff.value, c.ledger)} ${writeOff.commodity}`,
      }),
      ...(padAccount !== "" && { account: padAccount }),
    };
    return {
      kind: "balance",
      time: this.#time,
      account: this.#account.trim(),
      amount: commodity === "" ? number : `${number} ${commodity}`,
      ...((this.#pad || writeOff) && { pad }),
      lines: [],
    };
  }
}

/** The account a Balance pads from; left out, the ledger's own, which the dashed chip then names. */
export function padAccountChip(
  parent: HTMLElement,
  c: PageContext,
  value: string,
  onChange: (account: string) => void,
): void {
  const choice = accountChoice(c, t("options.padAccount"));
  const { padAccount } = c.ledger.settings;
  chipField(parent, {
    ...choice,
    selected: value === "" ? [] : [value],
    add: padAccount === undefined ? choice.add : `${choice.add} (${padAccount})`,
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

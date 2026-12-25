// The form of a new account, in a dialog over the page, from the page's menu: the account it goes
// under, the account shown by default, chosen first, and its name there; its display name, primary
// commodity, declared too when the ledger has none of it, and whether it is a receivable or a
// payable; once asked for, an opening balance, written as a Balance padded from another account.
// Core writes the declarations to the root module, where declarations take effect, with the
// Balance after them in the same patch (hueke docs/core/ledger.md, "Writing records").

import {
  addRecords,
  serialize,
  type BalanceData,
  type DeclarationData,
  type ItemData,
} from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import { accountDetails } from "../../ledger/account";
import { todayIn } from "../../ledger/calendar";
import { halfWidth, turnedNumber } from "../../ledger/input";
import { property } from "../../ledger/lines";
import { isBelow, shownAccount } from "../../ledger/navigation";
import { accountMarker } from "../../ledger/tree";
import { reportCommodity } from "../../ledger/valuation";
import { clear, createDiv } from "../dom";
import type { AccountSeed } from "../host";
import { padAccountChip } from "./balance-form";
import { addChip, addText, amountChip, chipField, menuChip, textChip, valueChip } from "./chips";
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
import { commodityItems, parentItems } from "./form-items";
import type { PickerItem } from "./pickers/items";
import type { PageContext, PopupContent } from "./page";
import { dateField } from "./pickers/date";
import { suggestInput } from "./pickers/suggest";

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

export class AccountForm implements PopupContent {
  #ready = false;
  /** The account it goes under; with none, the name is the whole of it. */
  #parent = "";
  /** Its name under the parent, which may go on with `:`. */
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
    const parents = parentItems(ledger);
    if (first) {
      const { name, parent } = this.seed;
      // A name given goes under the deepest account the ledger has above it.
      this.#parent = parent ?? (name === undefined ? "" : deepest(parents, name));
      this.#name =
        name === undefined || this.#parent === ""
          ? (name ?? "")
          : name.slice(this.#parent.length + 1);
      this.#date = todayIn(ledger);
      this.#commodity = reportCommodity(ledger, "") ?? "";
      this.#ready = true;
    }
    const form = this.#foot.form(el);
    const where = formRow(form);
    const parentField = formField(where, t("accountForm.parent"));
    const parent = chipField(parentField.row, {
      items: parents,
      levels: t("account.all"),
      selected: this.#parent === "" ? [] : [this.#parent],
      marker: (id) => accountMarker(ledger, id),
      add: addText(t("accountForm.parent")),
      single: true,
      create: false,
      sheet: t("accountForm.parent"),
      onChange: ([account]) => {
        this.#parent = account ?? "";
        this.#foot.changed();
      },
      onChosen: () => {
        name.focus();
      },
    });
    const named = formField(where, t("accountForm.name"));
    const name = suggestInput(named.row, {
      value: this.#name,
      label: t("accountForm.name"),
      placeholder: "Savings",
      cls: "hueke-form-name",
      quiet: true,
      // Those there are under the parent, to go on from.
      items: () => {
        const above = this.#parent;
        return ledger.accounts
          .filter(({ id }) => shownAccount(ledger, id) === id)
          .filter(({ id }) => above === "" || isBelow(id, above))
          .map(({ id }) => ({
            id: above === "" ? id : id.slice(above.length + 1),
            label: above === "" ? id : id.slice(above.length + 1),
            marker: accountMarker(ledger, id),
          }));
      },
      onInput: (text) => {
        this.#name = halfWidth(text);
        this.#foot.changed();
      },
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
    chipField(primaryField.row, {
      items: commodityItems(ledger),
      selected: this.#primary === "" ? [] : [this.#primary],
      add: addText(t("accountInfo.primary")),
      single: true,
      sheet: t("accountInfo.primary"),
      read: (text) => halfWidth(text).trim(),
      problem: (code) => amountProblem(ledger, "1", code),
      onChange: ([code]) => {
        this.#primary = code ?? "";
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
        const name = this.#account();
        // One used without a declaration can still be declared.
        return accountDetails(c.ledger, c.diagnostics, name)?.place
          ? t("accountForm.exists", { name })
          : "";
      },
      text: () =>
        this.#records(c)
          .map((r) => serialize(c.ledger, r))
          .join("\n"),
      read: () => {
        // Still to be ended, as after `Assets:`.
        const problem = this.#unnamed() ? undefined : accountProblem(c.ledger, this.#account());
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
      written: () => this.seed.created?.(this.#account()),
    });
    // The account it goes under is chosen first, then its name typed.
    if (!first) return;
    if (this.#parent === "") parent.open();
    else {
      name.focus();
      name.setSelectionRange(name.value.length, name.value.length);
    }
  }

  /** The whole name of the account: its name under the parent. */
  #account(): string {
    const name = this.#name.trim();
    return this.#parent === "" ? name : `${this.#parent}:${name}`;
  }

  #unnamed(): boolean {
    return /(^|:)$/.test(this.#account());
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
      today: () => todayIn(c.ledger),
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
    padAccountChip(row, c, this.#padAccount, (account) => {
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
    return c.show.flips(this.#account()) ? turnedNumber(number) : number;
  }

  /**
   * The account as the form holds it, after its primary commodity's declaration where the ledger
   * has no such commodity, then its opening Balance when an amount is given.
   */
  #records(c: PageContext): ItemData[] {
    const name = this.#account();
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
    // Declared, not only used: a commodity used without a declaration has no place in the text.
    const known = c.ledger.commodities.some(
      (x) =>
        x.span !== undefined && (x.id === primary || x.aliases.some((a) => a.text === primary)),
    );
    const declared: ItemData[] =
      primary === "" || known
        ? [account]
        : [{ kind: "commodity", args: [primary], lines: [], postings: [] }, account];
    const number = this.#written(c);
    if (!this.#opening || number === "") return declared;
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
    return [...declared, balance];
  }
}

/** The deepest of the items, a tree, that an account is under: `Assets` for `Assets:Card`. */
function deepest(items: readonly PickerItem[], account: string): string {
  const under = items.find((i) => isBelow(account, i.id));
  return under ? deepest(under.children ?? [], account) || under.id : "";
}

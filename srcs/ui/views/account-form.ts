// The form of a new account, in a dialog over the page, from the page's menu: the account it goes
// under, the account shown by default, chosen first, and its name there; its display name, primary
// commodity, declared too when the ledger has none of it, and whether it is a receivable or a
// payable; once asked for, its billing cycle, with the ID its periods are named by, and an opening
// balance, written as a Balance padded from another account.
// Core writes the declarations to the root module, where declarations take effect, with the
// Balance after them in the same patch (hueke docs/core/ledger.md, "Writing records").

import {
  addRecords,
  serialize,
  type AnchorRef,
  type BalanceData,
  type DeclarationData,
  type ItemData,
  type PropertyLine,
} from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import { accountDetails } from "../../ledger/account";
import { todayIn } from "../../ledger/calendar";
import { halfWidth, turnedNumber } from "../../ledger/input";
import { property } from "../../ledger/lines";
import { isBelow, shownAccount } from "../../ledger/navigation";
import { accountMarker } from "../../ledger/tree";
import { reportCommodity } from "../../ledger/valuation";
import { clear, createDiv, createEl } from "../dom";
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
import { commodityItems, parentItems, unitChip, type CycleUnit } from "./form-items";
import type { PickerItem } from "./pickers/items";
import type { PageContext, PopupContent } from "./context";
import { dateField } from "./pickers/date";
import { suggestInput } from "./pickers/suggest";

/** When a statement is due: never, some days after it closes, or on a day of the month after. */
const DUES = ["none", "days", "month"] as const;

/** A billing cycle as the form holds it, each value as typed. */
interface CycleText {
  anchor: string;
  from: string;
  n: string;
  unit: CycleUnit;
  due: (typeof DUES)[number];
  /** The days after closing, or the day of the month. */
  dueNumber: string;
}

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
  /** The billing cycle, once asked for. */
  #cycle: CycleText | undefined;
  /** Says under the billing cycle why it cannot be read, while it is there. */
  #tellCycle: Field["tell"] | undefined;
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
    this.#drawCycle(c, createDiv(form, { cls: "hueke-form-body" }));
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
        const cycle = this.#cycleProblem(c);
        named.tell(problem);
        primaryField.tell(primary);
        this.#tellCycle?.(cycle);
        this.#tellOpening?.(opening);
        return [problem, primary, cycle, opening].some((x) => x !== undefined);
      },
      unfilled: () => this.#unnamed() || this.#cycleUnfilled(),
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

  /** The billing cycle, a chip until asked for: its ID, first closing, step and due date. */
  #drawCycle(c: PageContext, body: HTMLElement): void {
    clear(body);
    this.#tellCycle = undefined;
    const row = createDiv(body, { cls: "hueke-form-row" });
    const set = (cycle: CycleText | undefined): void => {
      this.#cycle = cycle;
      this.#drawCycle(c, body);
      this.#foot.changed();
    };
    const d = this.#cycle;
    if (!d) {
      addChip(row, addText(t("accountInfo.statement")), () => {
        set({
          anchor: this.#ownAnchor(c),
          from: todayIn(c.ledger),
          n: "1",
          unit: "month",
          due: "none",
          dueNumber: "",
        });
      });
      return;
    }
    valueChip(row, t("accountInfo.statement"), {
      remove: () => {
        set(undefined);
      },
    });
    const text = (
      parent: HTMLElement,
      label: string,
      value: string,
      onInput: (value: string) => void,
    ): void => {
      const input = createEl(parent, "input", {
        type: "text",
        value,
        cls: "hueke-form-count",
        attr: { "aria-label": label },
      });
      input.addEventListener("input", () => {
        onInput(halfWidth(input.value));
        this.#foot.changed();
      });
    };
    const fields = formRow(body);
    textChip(formField(fields, t("transaction.id")).row, {
      value: d.anchor,
      field: t("transaction.id"),
      label: (id) => `%${id}`,
      read: (id) => halfWidth(id).replace(/^%/, ""),
      onChange: (id) => {
        d.anchor = id;
        this.#foot.changed();
      },
    });
    const first = t("accountForm.cycle.first");
    const from = createDiv(formField(fields, first).row, { cls: "hueke-form-date" });
    dateField(from, {
      value: d.from,
      placeholder: "2026-12-25",
      weekStart: c.ledger.settings.weekStart,
      today: () => todayIn(c.ledger),
      label: first,
      onInput: (value) => {
        d.from = halfWidth(value);
        this.#foot.changed();
      },
    }).setAttribute("aria-label", first);
    const every = formField(fields, t("ruleForm.every"));
    text(every.row, t("ruleForm.every"), d.n, (n) => {
      d.n = n;
    });
    unitChip(every.row, c.host, d.unit, (unit) => {
      d.unit = unit;
      this.#foot.changed();
    });
    const due = formField(fields, t("statement.col.due"));
    menuChip(due.row, c.host, {
      choices: DUES.map((x) => ({ value: x, title: t(`accountForm.due.${x}`) })),
      value: d.due,
      field: t("statement.col.due"),
      always: true,
      onChange: (x) => {
        d.due = x;
        set(d);
      },
    });
    if (d.due !== "none")
      text(due.row, t(`accountForm.due.${d.due}`), d.dueNumber, (n) => {
        d.dueNumber = n;
      });
    this.#tellCycle = problemLine(body, fields);
    createDiv(body, { cls: "hueke-form-kept", text: t("accountForm.cycle.desc") });
  }

  /** An ID from the account's own name, where Core reads it as one. */
  #ownAnchor(c: PageContext): string {
    const own = (this.#account().split(":").pop() ?? "").trim();
    return own !== "" && recordProblem(c.ledger, `2000-01-01 %${own}`) === undefined ? own : "";
  }

  /** The billing cycle's lines, as under `statement`. */
  #cycleLines(d: CycleText): PropertyLine[] {
    const number = d.dueNumber.trim();
    return [
      property("from", d.from),
      property("every", `${d.n} ${d.unit}`),
      ...(d.due === "none"
        ? []
        : [property("due", d.due === "days" ? `+${number} days` : `next-month ${number}`)]),
    ];
  }

  /** Why the billing cycle cannot be read; what is still empty is only waited for. */
  #cycleProblem(c: PageContext): string | undefined {
    const d = this.#cycle;
    if (!d || this.#cycleUnfilled()) return undefined;
    const lines = this.#cycleLines(d).map((l) => `        ${l.key} ${l.value}`);
    return recordProblem(
      c.ledger,
      [`account A:B %${d.anchor}`, "    statement", ...lines].join("\n"),
    );
  }

  #cycleUnfilled(): boolean {
    const d = this.#cycle;
    if (!d) return false;
    return (
      [d.anchor, d.from, d.n].some((x) => x === "") || (d.due !== "none" && d.dueNumber === "")
    );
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
    const cycle = this.#cycle;
    const anchor: AnchorRef | undefined = cycle && { name: cycle.anchor };
    const account: DeclarationData = {
      kind: "account",
      args: [name],
      ...(anchor && { anchor }),
      lines: [
        ...(displayName === "" ? [] : [property("display-name", displayName)]),
        ...(this.#obligation === "" ? [] : [property("obligation", this.#obligation)]),
        ...(primary === "" ? [] : [property("primary", primary)]),
        ...(cycle ? [{ ...property("statement", ""), children: this.#cycleLines(cycle) }] : []),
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

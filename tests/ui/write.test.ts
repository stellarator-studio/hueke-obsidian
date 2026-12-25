import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addTransaction,
  check,
  type Hueke,
  parse,
  removeTransaction,
  type TextPatch,
} from "@hueke/hueke";
import { t } from "../../srcs/i18n";
import { today } from "../../srcs/ledger/calendar";
import { NO_FILTERS } from "../../srcs/ledger/filters";
import { timeParts } from "../../srcs/ledger/input";
import { entityLink, postingLink, tagLink, type PopupLink } from "../../srcs/ui/host";
import type { LedgerSettings } from "../../srcs/ui/settings";
import { AccountForm } from "../../srcs/ui/views/forms/account";
import { BalanceForm } from "../../srcs/ui/views/forms/balance";
import { addText } from "../../srcs/ui/views/chips";
import { DeclareForm } from "../../srcs/ui/views/forms/declare";
import { Reconciliation } from "../../srcs/ui/views/reconcile/account";
import { TransactionForm } from "../../srcs/ui/views/forms/transaction";
import { TransactionDetails } from "../../srcs/ui/views/transaction";
import type { PageContext } from "../../srcs/ui/views/context";
import { WriteFlow } from "../../srcs/ui/views/write";
import {
  after,
  chipsOf,
  contextOf,
  DECLARATIONS,
  FakeElement,
  focused,
  ledger,
  ledgerOf,
  listed,
  surface,
} from "../helpers";

// The tests move the clock on instead of waiting; it also goes on by itself, for a write awaited.
// `left` and `settle` below take the place of those in the helpers, which wait in real time.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = async (ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
};

/** Longer than typing pauses before the fields are read. */
const paused = (): Promise<void> => wait(430);

/** Longer than a form's field waits, once left, before its chip comes back. */
const left = (): Promise<void> => wait(70);

/** Lets a write under way finish: the check waits for one turn of timers first. */
const settle = (): Promise<void> => wait(10);

const MAIN = `${DECLARATIONS}
2026-10-11 * %t_taxi "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash          -300 NTD

2026-10-12 * "Taxi refund" #refund:t_taxi
    Assets:Cash           100 NTD
    Expenses:Transport   -100 NTD
`;

const LUNCH = (() => {
  const item = parse(
    "new.hueke",
    '2026-10-20 * "Lunch"\n    Expenses:Food  120 NTD\n    Assets:Cash\n',
  ).items[0];
  if (item?.kind !== "transaction") throw new Error("not a transaction");
  return item;
})();

describe("WriteFlow", () => {
  it("says why Core refused the record, and writes nothing", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    const onWritten = vi.fn();
    await flow.run(c, () => removeTransaction(c.ledger, { id: "no_such" }), {
      check: true,
      onWritten,
    });
    expect(flow.message).toMatch(/no_such/);
    expect(flow.problems).toBeUndefined();
    expect(flow.busy).toBe(false);
    expect(written).toEqual([]);
    expect(onWritten).not.toHaveBeenCalled();
  });

  it("writes at once what brings no new problem, grouped by file", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    const onWritten = vi.fn();
    await flow.run(
      c,
      () => addTransaction(c.ledger, { source: "main.hueke", transaction: LUNCH }),
      { check: true, onWritten },
    );
    expect(written).toHaveLength(1);
    expect(written[0]?.edits.map((e) => e.path)).toEqual(["main.hueke"]);
    expect(written[0]?.done).toBe(t("write.done", { file: "main.hueke" }));
    expect(after(written[0]?.edits ?? [], "main.hueke")).toMatch(/"Lunch"\n {4}Expenses:Food/);
    expect(onWritten).toHaveBeenCalledOnce();
    expect(flow.busy).toBe(false);
    expect(flow.message).toBeUndefined();
  });

  it("stops at new problems, then writes all the same when run again", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    const onWritten = vi.fn();
    const remove = (): TextPatch => removeTransaction(c.ledger, { id: "t_taxi" });
    await flow.run(c, remove, { check: true, onWritten });
    expect(flow.problems?.map((d) => d.code)).toEqual(["tag.wrong-target"]);
    expect(flow.busy).toBe(false);
    expect(written).toEqual([]);
    expect(onWritten).not.toHaveBeenCalled();

    const { el, html } = surface();
    flow.draw(html);
    expect(el.textContent).toContain(t("write.problems"));
    expect(el.textContent).toContain("tag.wrong-target: ");

    await flow.run(c, remove, { check: true, onWritten });
    expect(written).toHaveLength(1);
    expect(flow.problems).toBeUndefined();
    expect(onWritten).toHaveBeenCalledOnce();
  });

  it("checks again after a reset", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    const remove = (): TextPatch => removeTransaction(c.ledger, { id: "t_taxi" });
    await flow.run(c, remove, { check: true });
    flow.reset();
    expect(flow.problems).toBeUndefined();
    await flow.run(c, remove, { check: true });
    expect(flow.problems).toHaveLength(1);
    expect(written).toEqual([]);
  });

  it("writes without checking when asked not to check", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    await flow.run(c, () => removeTransaction(c.ledger, { id: "t_taxi" }), { check: false });
    expect(written).toHaveLength(1);
    expect(flow.problems).toBeUndefined();
  });

  it("says the file changed when the platform finds it changed, and stays open", async () => {
    const { c } = contextOf(ledger(MAIN), { applyEdits: () => Promise.resolve("changed") });
    const flow = new WriteFlow();
    const onWritten = vi.fn();
    await flow.run(
      c,
      () => addTransaction(c.ledger, { source: "main.hueke", transaction: LUNCH }),
      { check: true, onWritten },
    );
    expect(flow.message).toBe(t("options.changed"));
    expect(onWritten).not.toHaveBeenCalled();
  });

  it("writes nothing for no patches, and is done", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    const onWritten = vi.fn();
    await flow.run(c, () => [], { check: true, onWritten });
    expect(written).toEqual([]);
    expect(onWritten).toHaveBeenCalledOnce();
  });
});

describe("WriteFlow guards and checks", () => {
  const add = (c: PageContext) => (): TextPatch =>
    addTransaction(c.ledger, { source: "main.hueke", transaction: LUNCH });

  it("does nothing while a check or write is under way", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    const first = flow.run(c, add(c), { check: true });
    expect(flow.busy).toBe(true);
    const make = vi.fn(add(c));
    await flow.run(c, make, { check: true });
    await flow.check(c, make);
    await first;
    expect(make).not.toHaveBeenCalled();
    expect(written).toHaveLength(1);
    expect(flow.busy).toBe(false);
  });

  it("leaves out patches that put back the text they replace", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    const same: TextPatch = {
      source: "main.hueke",
      start: 0,
      end: 6,
      text: "option",
      expect: "option",
    };
    const onWritten = vi.fn();
    await flow.run(c, () => same, { check: true, onWritten });
    expect(written).toEqual([]);
    expect(onWritten).toHaveBeenCalledOnce();
    await flow.run(c, () => [same, add(c)()], { check: true });
    expect(written[0]?.edits.flatMap((e) => e.patches)).toHaveLength(1);
  });

  it("checks without writing, then writes without checking again", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const settings = vi.spyOn(c.host, "settings");
    const flow = new WriteFlow();
    const remove = (): TextPatch => removeTransaction(c.ledger, { id: "t_taxi" });
    await flow.check(c, remove);
    expect(flow.problems?.map((d) => d.code)).toEqual(["tag.wrong-target"]);
    expect(flow.found).toBe(true);
    expect(written).toEqual([]);
    const checks = settings.mock.calls.length;
    await flow.run(c, remove, { check: true });
    expect(settings.mock.calls.length).toBe(checks);
    expect(written).toHaveLength(1);
    expect(flow.found).toBe(false);
  });

  it("finds nothing for a harmless change, which is still checked", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const flow = new WriteFlow();
    await flow.check(c, add(c));
    expect(flow.problems).toEqual([]);
    expect(flow.found).toBe(false);
    const { el, html } = surface();
    flow.draw(html);
    expect(el.textContent).toBe("");
    await flow.run(c, add(c), { check: true });
    expect(written).toHaveLength(1);
  });

  it("says the check failed, and then writes without it", async () => {
    const { c, written } = contextOf(ledger(MAIN));
    const settings = vi.spyOn(c.host, "settings").mockImplementation(() => {
      throw new Error("boom");
    });
    const flow = new WriteFlow();
    const onWritten = vi.fn();
    await flow.run(c, add(c), { check: true, onWritten });
    expect(flow.message).toBe(t("write.checkFailed", { message: "boom" }));
    expect(flow.found).toBe(true);
    expect(flow.problems).toEqual([]);
    expect(flow.busy).toBe(false);
    expect(written).toEqual([]);
    const { el, html } = surface();
    flow.draw(html);
    expect(el.textContent).toBe(t("write.checkFailed", { message: "boom" }));
    await flow.run(c, add(c), { check: true, onWritten });
    expect(settings).toHaveBeenCalledOnce();
    expect(written).toHaveLength(1);
    expect(onWritten).toHaveBeenCalledOnce();
  });

  it("takes a failing write for a changed file", async () => {
    const { c, written } = contextOf(ledger(MAIN), {
      applyEdits: () => Promise.reject(new Error("disk full")),
    });
    const flow = new WriteFlow();
    const onWritten = vi.fn();
    await flow.run(c, add(c), { check: true, onWritten });
    expect(written).toHaveLength(1);
    expect(flow.message).toBe(t("options.changed"));
    expect(flow.busy).toBe(false);
    expect(onWritten).not.toHaveBeenCalled();
  });
});

/** The text field of a date, in the box it is drawn in. */
const dateIn = (box: FakeElement): FakeElement[] =>
  box.all("hueke-date").flatMap((d) => d.tags("input"));

/**
 * A form drawn on a ledger, drawn again whenever it asks to be; amounts of income and expense with
 * the sign they are written with, unless the settings say otherwise.
 */
function drawn(
  form: TransactionForm | BalanceForm | AccountForm | DeclareForm,
  hueke: Hueke,
  settings: Partial<LedgerSettings> = {},
  touch = false,
) {
  const ctx = contextOf(hueke, { settings: { flipIncomeExpense: false, ...settings } });
  let { el, html } = surface({ touch });
  const draw = (): void => {
    ({ el, html } = surface({ touch }));
    form.render(ctx.c, html);
  };
  ctx.redrawWith(draw);
  draw();
  /** The chip that reads so, without its ×, in the whole form or a part of it. */
  const chip = (text: string, within = el): FakeElement => {
    const found = within
      .all("hueke-chip")
      .find((x) => x.textContent === text || x.textContent === `${text}×`);
    if (!found) throw new Error(`no chip ${text} among ${chipsOf(within).join(", ")}`);
    return found;
  };
  /** Presses a chip, and gives the box its field then shows in, if it shows one in the form. */
  const edit = (text: string, within = el): FakeElement => {
    const found = chip(text, within);
    const before = new Set(el.all("is-editing"));
    (found.classList.contains("hueke-chip-edit") ? found : found.one("hueke-chip-edit")).fire(
      "click",
    );
    return el.all("is-editing").find((x) => !before.has(x)) ?? el;
  };
  /**
   * Types texts in an open list, each followed by Enter. The form of a new account, which one the
   * ledger does not have opens, is taken as written at once.
   */
  const search = (box: FakeElement, ...values: string[]): void => {
    const input = box.one("hueke-picker-input");
    for (const v of values) {
      const before = ctx.popups.length;
      input.value = v;
      input.fire("keydown", { key: "Enter" });
      const asked = ctx.popups[before];
      if (asked?.kind === "accountForm") asked.seed.created?.(asked.seed.name ?? "");
    }
  };
  const nth = (selector: string, i: number): FakeElement => {
    const found = el.querySelectorAll(selector)[i];
    if (!found) throw new Error(`no ${selector} ${String(i)}`);
    return found;
  };
  const posting = (i: number): FakeElement => nth(".hueke-form-posting", i);
  /** Opens the amount in a box, if it is not, types it, and leaves it with Enter. */
  const amount = (box: FakeElement, number: string, commodity?: string): void => {
    if (box.all("hueke-form-number").length === 0) box.one("hueke-chip-edit").fire("click");
    const field = box.one("hueke-form-number");
    field.type(number);
    if (commodity !== undefined) box.one("hueke-form-commodity").type(commodity);
    field.fire("keydown", { key: "Enter" });
  };
  /** The field of a name. */
  const named = (name: string): FakeElement => {
    const found = el
      .all("hueke-form-field")
      .find((f) => f.one("hueke-form-label").textContent === name);
    if (!found) throw new Error(`no field ${name}`);
    return found;
  };
  /** The row after the named fields or the postings, which adds to them. */
  const last = (): FakeElement => {
    const row = el
      .one("hueke-form-body")
      .children.find((x) => x instanceof FakeElement && x.classList.contains("hueke-form-row"));
    if (!(row instanceof FakeElement)) throw new Error("no row that adds");
    return row;
  };
  return {
    ...ctx,
    get el(): FakeElement {
      return el;
    },
    preview: (): string => el.one("hueke-form-preview").textContent,
    hint: (): string => el.one("hueke-form-hint").textContent,
    /** Whether the postings balance, as said beside their heading. */
    balance: (): string => el.one("hueke-form-balance").textContent,
    /** What asking to write came to, above the buttons. */
    flow: (): string => el.one("hueke-form-flow").textContent,
    /** Why it cannot be written as it is, above the buttons, before it is asked for. */
    refused: (): string => el.one("hueke-write-note").textContent,
    /** What is said in red under the field of a name; the field is marked with it. */
    problem: (name: string): string => {
      const found = named(name);
      const text = found.one("hueke-form-problem").textContent;
      expect(found.classList.contains("has-problem")).toBe(text !== "");
      return text;
    },
    /** What is said in red under each posting. */
    problems: (): string[] =>
      el.all("hueke-form-told").map((told) => {
        const text = told.one("hueke-form-problem").textContent;
        expect(told.classList.contains("has-problem")).toBe(text !== "");
        return text;
      }),
    /** Everything said in red, anywhere in the form. */
    red: (): string[] =>
      el
        .all("hueke-form-problem")
        .map((x) => x.textContent)
        .filter((x) => x !== ""),
    /** The write button. */
    button(): FakeElement {
      const [button] = el.one("hueke-form-buttons").tags("button");
      if (!button) throw new Error("no write button");
      return button;
    },
    /** Presses the write button, without waiting. */
    press(): void {
      this.button().fire("click");
    },
    /** The text field of the description, and that of the header's comments. */
    title(): FakeElement {
      const [input] = el.one("hueke-form-title").tags("input");
      if (!input) throw new Error("no description");
      return input;
    },
    comments: (): FakeElement => el.one("hueke-form-head").one("hueke-form-note-text"),
    /** Types the description, and leaves it. */
    describe(text: string): void {
      this.title().type(text);
      this.title().fire("change");
    },
    /** Types the header's comments, a line each, and leaves them. */
    comment(text: string): void {
      this.comments().type(text);
      this.comments().fire("change");
    },
    dates: (): FakeElement[] => dateIn(el),
    chip,
    edit,
    /** Types a text in the first field of a chip, then Enter. */
    fill(chipText: string, value: string, within = el): void {
      const [input] = edit(chipText, within).tags("input");
      input?.type(value);
      input?.fire("keydown", { key: "Enter" });
    },
    /** What the list of a chip offers: each one's name, note and count. */
    offers(chipText: string): string[] {
      const rows = edit(chipText).all("hueke-picker-row");
      return rows.map((row) =>
        ["hueke-picker-label", "hueke-picker-note", "hueke-picker-count"]
          .flatMap((cls) => row.all(cls))
          .map((x) => x.textContent)
          .join(" "),
      );
    },
    /** Opens metadata, by its chip or the one that adds some; gives its key and its value. */
    meta(chipText: string, within = el): { key: FakeElement; value: FakeElement } {
      const box = edit(chipText, within);
      return { key: box.one("hueke-form-meta-key"), value: box.one("hueke-form-meta-value") };
    },
    /** Takes a field away with the × at its end, which is for all of it. */
    without(name: string): void {
      named(name).tags("button").at(-1)?.fire("click");
    },
    /** Presses a chip's ×; one drawn as on a card has it beside it. */
    remove(chipText: string, within = el): void {
      const found = chip(chipText, within);
      const mark = (found.closest(".hueke-chip-card") ?? found).one("hueke-chip-remove");
      mark.fire("click");
    },
    search,
    /** Chooses values in the list of a chip, each found or new, then leaves the list. */
    async choose(chipText: string, ...values: string[]): Promise<void> {
      let box = edit(chipText);
      for (const v of values) {
        // One that closed with the value before is asked for again.
        if (box.all("hueke-picker-input").length === 0) box = edit(chipText);
        search(box, v);
      }
      const [input] = box.all("hueke-picker-input");
      if (!input) return;
      input.fire("keydown", { key: "Escape" });
      await left();
    },
    /** Picks an entry of the platform's menu a chip opens. */
    menu(chipText: string, title: string): void {
      edit(chipText);
      const entry = ctx.menus.at(-1)?.find((m) => m.title === title);
      if (!entry) throw new Error(`no entry ${title}`);
      entry.onClick();
    },
    /** The title of its dialog: what it is about, then what it does. */
    heading(): string[] {
      const title = surface();
      form.heading(ctx.c, title.html);
      return ["hueke-dialog-context", "hueke-dialog-subject"].map(
        (cls) => title.el.one(cls).textContent,
      );
    },
    /** The names of the fields shown, in order: the styles hide an optional one with nothing in it. */
    names: (): string[] =>
      el
        .all("hueke-form-field")
        .filter(
          (f) =>
            !f.classList.contains("is-optional") ||
            ["hueke-chip-value", "hueke-chip-card", "is-editing"].some((x) => f.all(x).length > 0),
        )
        .map((f) => f.one("hueke-form-label").textContent),
    /** The chips of the fields of these names. */
    field: (...names: string[]): string[] => names.flatMap((name) => chipsOf(named(name))),
    /** The row of dashed chips of the header's fields without a value. */
    adds: (): FakeElement => nth(".hueke-form-adds", 0),
    last,
    /** The chips after the named fields: those that add a posting, a pad or an opening balance. */
    more: (): string[] => chipsOf(last()),
    /** The chips of the postings: each one's account and amount. */
    postings: (): string[][] => el.all("hueke-form-posting").map(chipsOf),
    posting,
    /** The buttons of a posting, at the end of its first row: more fields, and taking it away. */
    tools: (i: number): FakeElement => nth(".hueke-form-posting-head", i).one("hueke-form-tools"),
    /** What a posting has besides its account and amount, under its line. */
    parts: (i: number): FakeElement => nth(".hueke-form-more:not(.hueke-form-adds)", i),
    /**
     * The chips of what a posting has besides its account and amount: its entities and ID in its
     * first row, the others under its line, then its breakdown lines.
     */
    partChips: (i: number): string[] =>
      [".hueke-form-posting-words", ".hueke-form-more:not(.hueke-form-adds)", ".hueke-form-lines"]
        .map((selector) => nth(selector, i))
        .flatMap(chipsOf),
    /** The field of a posting's comments, always there under its line. */
    note: (i: number): FakeElement =>
      nth(".hueke-form-posting-note", i).one("hueke-form-note-text"),
    /** The row of dashed chips of a posting's fields without a value. */
    partAdds: (i: number): FakeElement => nth(".hueke-form-more", 2 * i + 1),
    /** Sets the amount of a posting. */
    amount(i: number, number: string, commodity?: string): void {
      amount(posting(i).one("hueke-form-amount"), number, commodity);
    },
    /** Sets the amount of a form that has one. */
    onlyAmount(number: string, commodity?: string): void {
      amount(el.one("hueke-form-amount"), number, commodity);
    },
    /** Gives the first posting without an account this one, or adds one; its amount when given. */
    add(account: string, number = ""): void {
      const rows = el.all("hueke-form-posting");
      const at = rows.findIndex((x) => chipsOf(x)[0] === ADD_ACCOUNT);
      search(edit(ADD_ACCOUNT, rows[at] ?? last()), account);
      const row = el.all("hueke-form-posting").at(at);
      if (row) amount(row.one("hueke-form-amount"), number);
    },
    /** Presses the write button and waits for the write to finish. */
    async write(): Promise<void> {
      this.press();
      await vi.waitFor(() => {
        expect(ctx.written.length + ctx.counts.closed).toBeGreaterThan(0);
      });
    },
  };
}

type Form = ReturnType<typeof drawn>;

const ADD_ACCOUNT = addText(t("page.tab.account"));
const ADD_AMOUNT = addText(t("col.amount"));

/** A posting still to be filled in. */
const BLANK = [ADD_ACCOUNT, ADD_AMOUNT];

/** The ledgers here are in Taipei, which the chip says though it is not written. */
const ADD_CLOCK = `${addText(t("form.clock"))}Taipei`;
const ADD_ACCOUNTING = addText(t("transaction.accounting"));
const ADD_ID = addText(t("transaction.id"));
const ADD_META = addText(t("form.meta"));
const ADD_ENTITY = t("form.addEntity");
const ADD_PRIMARY = t("form.addPrimary");
const ADD_TAG = t("form.addTag");
const NOT_CLEARED = t("status.pending");

/** The names of the transaction form's fields. */
const TIME = t("filter.time");

/** A transaction's time, named apart from a Balance's. */
const TX_TIME = t("transaction.time");
const STATUS = t("transaction.status");
const ID = t("transaction.id");
const ENTITIES = t("transaction.entities");
const TAGS = t("transaction.tags");
const META = t("form.meta");
const ACCOUNTING = t("transaction.accounting");

/** The form of a new transaction on a day, on the account given or none, without a time of day. */
function onDay(hueke: Hueke, account?: string, settings?: Partial<LedgerSettings>) {
  const form = drawn(
    new TransactionForm({
      mode: "new",
      day: "2026-10-20",
      ...(account !== undefined && { account }),
    }),
    hueke,
    settings,
  );
  form.el.one("hueke-form-clock").one("hueke-chip-remove").fire("click");
  return form;
}

/** The form changing the first transaction of a ledger, which has no anchor. */
const editing = (records: string, settings?: Partial<LedgerSettings>) =>
  drawn(
    new TransactionForm({ mode: "edit", id: "~1" }),
    ledger(`${DECLARATIONS}\n${records}`),
    settings,
  );

/** A root that includes `part.hueke`, which has `part`. */
function withPart(root: string, part = ""): Hueke {
  return ledgerOf({ "main.hueke": `${root}\ninclude "part.hueke"\n`, "part.hueke": part });
}

describe("TransactionForm", () => {
  it("starts a new transaction on the day and account it is given", () => {
    const form = drawn(
      new TransactionForm({ mode: "new", day: "2026-10-20", account: "Assets:Cash" }),
      ledger(MAIN),
    );
    expect(form.dates().map((x) => x.value)).toEqual(["2026-10-20"]);
    expect(form.postings()).toEqual([["Assets:Cash", ADD_AMOUNT], BLANK]);
    // The other posting is still to come, so there is nothing to say about the empty amount.
    expect(form.balance()).toBe("");
  });

  it("starts with two postings to fill in, which are not written as they are", () => {
    const form = onDay(ledger(MAIN));
    expect(form.postings()).toEqual([BLANK, BLANK]);
    expect(form.field(STATUS, ENTITIES)).toEqual([NOT_CLEARED, ADD_ENTITY]);
    expect(chipsOf(form.adds())).toEqual([ADD_ID, ADD_PRIMARY, ADD_TAG, ADD_META]);
    expect(form.more()).toEqual([ADD_ACCOUNT]);
    expect(form.balance()).toBe("");
    expect(form.preview()).toBe("2026-10-20");
  });

  it("writes only the postings filled in, and leaves the others out of the balance", async () => {
    const form = onDay(ledger(MAIN));
    form.add("Expenses:Food", "120");
    form.add("Assets:Cash");
    // One more asked for, and emptied again.
    form.add("Assets:Bank");
    form.tools(2).tags("button").at(-1)?.fire("click");
    form.edit(ADD_ACCOUNT, form.last());
    await left();
    expect(form.balance()).toBe(t("form.balanced"));
    await form.write();
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toContain(
      "\n2026-10-20\n    Expenses:Food  120 NTD\n    Assets:Cash\n",
    );
    // One of the two alone: the other is not an empty amount to be filled in.
    const one = onDay(ledger(MAIN), "Assets:Cash");
    one.amount(0, "-120");
    expect(one.preview()).toBe("2026-10-20\n    Assets:Cash  -120 NTD");
    expect(one.balance()).toBe(t("form.unbalanced", { amounts: "120 NTD" }));
  });

  it("says that a posting with something in it needs an account, and writes nothing", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.amount(0, "-120");
    form.amount(1, "120");
    await paused();
    expect(form.problems()).toEqual(["", t("form.noAccount")]);
    expect(form.posting(1).classList.contains("has-problem")).toBe(true);
    form.press();
    await settle();
    expect(form.written).toEqual([]);
    expect(form.flow()).toBe(t("form.noAccount"));
    form.add("Expenses:Food", "120");
    await paused();
    expect(form.red()).toEqual([]);
    await form.write();
    expect(form.written).toHaveLength(1);
  });

  it("needs an account for a posting with another field alone", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.edit(addText(t("status.cleared")), form.partAdds(1));
    await paused();
    expect(form.problems()).toEqual(["", t("form.noAccount")]);
    form.remove(t("status.cleared"), form.parts(1));
    await paused();
    expect(form.problems()).toEqual(["", ""]);
  });

  it("previews the text Core will write, and says what is left to balance", () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.amount(0, "-120");
    form.add("Expenses:Food");
    expect(form.balance()).toBe(t("form.balanced"));
    expect(form.preview()).toBe("2026-10-20\n    Assets:Cash  -120 NTD\n    Expenses:Food");
    form.amount(1, "100");
    expect(form.balance()).toBe(t("form.unbalanced", { amounts: "20 NTD" }));
    form.amount(1, "120");
    expect(form.balance()).toBe(t("form.balanced"));
    form.remove("-120 NTD");
    form.remove("120 NTD");
    expect(form.balance()).toBe(t("form.oneEmpty"));
  });

  it("shows the amount Core fills in on the posting without one, as not typed", () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.amount(0, "-120");
    // A posting not begun is none to fill in.
    expect(form.postings()[1]).toEqual(BLANK);
    form.add("Expenses:Food");
    expect(form.postings()).toEqual([
      ["Assets:Cash", "-120 NTD×"],
      ["Expenses:Food", "120 NTD×"],
    ]);
    expect(form.posting(1).all("hueke-form-filled")).toHaveLength(1);
    form.amount(0, "-150");
    expect(form.postings()[1]).toEqual(["Expenses:Food", "150 NTD×"]);
    expect(form.preview()).toMatch(/\n {4}Expenses:Food$/);
    // With two to fill in, neither can be.
    form.add("Expenses:Misc");
    expect(form.postings().slice(1)).toEqual([
      ["Expenses:Food", ADD_AMOUNT],
      ["Expenses:Misc", ADD_AMOUNT],
    ]);
  });

  it("reads amounts in the ledger's decimal and group marks for the balance", () => {
    const form = onDay(ledger(`option decimal-mark ,\n${MAIN}`));
    form.add("Assets:Cash", "1.234,5");
    form.add("Expenses:Food", "-1.234,5");
    expect(form.balance()).toBe(t("form.balanced"));
    // What is left is written with the ledger's decimal mark, as amounts are typed.
    form.amount(0, "100");
    form.amount(1, "-120,5");
    expect(form.balance()).toBe(t("form.unbalanced", { amounts: "20,5 NTD" }));
  });

  it("writes a new transaction to the file the setting names", async () => {
    const form = drawn(
      new TransactionForm({ mode: "new", day: "2026-10-20", account: "Assets:Cash" }),
      withPart(MAIN),
      { transactionFile: "part.hueke" },
    );
    form.el.one("hueke-form-clock").one("hueke-chip-remove").fire("click");
    form.fill(ADD_CLOCK, "09:30");
    form.amount(0, "-120");
    form.add("Expenses:Food");
    await form.write();
    expect(form.written[0]?.edits.map((e) => e.path)).toEqual(["part.hueke"]);
    expect(after(form.written[0]?.edits ?? [], "part.hueke")).toBe(
      "2026-10-20T09:30\n    Assets:Cash  -120 NTD\n    Expenses:Food\n",
    );
    expect(form.counts.closed).toBe(1);
  });

  it("clears no posting of a transaction set to planned", () => {
    const form = editing(`2026-10-11 "Taxi"
    * Expenses:Transport    300 NTD
    Assets:Cash          -300 NTD
`);
    expect(form.preview()).toContain("* Expenses:Transport");
    form.menu(NOT_CLEARED, t("status.planned"));
    expect(form.preview()).toContain('2026-10-11 ! "Taxi"');
    expect(form.preview()).not.toContain("* Expenses:Transport");
  });

  it("copies what a transaction says, not what makes it that one", () => {
    const text = `${DECLARATIONS}
2026-10-11 * %t_taxi "Taxi" @NAT ^trip #travel #refund:t_old
    ; the ride home
    ;; plate: ABC
    * Assets:Stock    10 USD {30 NTD} @ 31 NTD [2026-10-12] %p1 @AMY #food ; by card
        ;; receipt: 12
        - Fare  = 10 USD
    Assets:Cash          -300 NTD

2026-10-01 * %t_old "Old"
    Expenses:Transport    50 NTD
    Assets:Cash
`;
    const form = drawn(new TransactionForm({ mode: "copy", id: "t_taxi" }), ledger(text));
    const { clock } = timeParts(form.preview().split(" ")[0] ?? "");
    expect(clock).toMatch(/^\d{2}:\d{2}$/);
    expect(form.preview()).toBe(`${today()}T${clock} "Taxi" @NAT ^trip #travel
    Assets:Stock   10 USD {30 NTD} @ 31 NTD
    Assets:Cash  -300 NTD`);
    expect(form.field(ID, META)).toEqual([]);
    expect(form.comments().value).toBe("");
  });

  it("says so when the transaction is no longer in the ledger", () => {
    const form = drawn(new TransactionForm({ mode: "edit", id: "gone" }), ledger(MAIN));
    expect(form.el.textContent).toBe(t("transaction.none"));
  });
});

describe("Form titles and field names", () => {
  const TRANSACTION = `${t("popup.transaction")} |`;
  const balance = { account: "Assets:Cash", day: "2026-10-31" };

  it("titles each form with what it is about, then what it does", () => {
    const hueke = ledger(MAIN);
    expect(drawn(new TransactionForm({ mode: "new" }), hueke).heading()).toEqual([
      TRANSACTION,
      `(${t("form.new")})`,
    ]);
    expect(drawn(new TransactionForm({ mode: "edit", id: "t_taxi" }), hueke).heading()).toEqual([
      TRANSACTION,
      `(${t("form.edit")})`,
    ]);
    // A copy is a new transaction.
    expect(drawn(new TransactionForm({ mode: "copy", id: "t_taxi" }), hueke).heading()).toEqual([
      TRANSACTION,
      `(${t("form.new")})`,
    ]);
    const amount = { value: "1", commodity: "NTD" };
    expect(drawn(new BalanceForm({ ...balance, amount }), hueke).heading()).toEqual([
      TRANSACTION,
      `(${t("form.balance")})`,
    ]);
    expect(drawn(new AccountForm({}), hueke).heading()).toEqual([
      `${t("accountInfo.title")} |`,
      `(${t("accountForm.new")})`,
    ]);
  });

  it("names the fields of a transaction, each row in order, and heads its postings", () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    expect(
      form.el
        .all("hueke-form-fields")
        .map((row) => row.all("hueke-form-label").map((x) => x.textContent)),
    ).toEqual([["Transaction time"], ["Status", "ID"], ["Entities"], ["Tags"], ["Metadata"]]);
    // Its name is also that of the group of its chips, for a screen reader.
    for (const field of form.el.all("hueke-form-field")) {
      expect(field.getAttribute("role")).toBe("group");
      expect(field.getAttribute("aria-label")).toBe(field.one("hueke-form-label").textContent);
    }
    const [heading, ...others] = form.el.tags("h4");
    expect(heading?.textContent).toBe("Postings");
    expect(others).toEqual([]);
    // The description first; the dashed chips after every field, then the postings.
    const parts = form.el
      .one("hueke-form")
      .children.flatMap((x) => (x instanceof FakeElement ? [x.className] : []));
    expect(parts.slice(0, 9)).toEqual([
      "hueke-form-head",
      ...Array.from({ length: 5 }, () => "hueke-form-fields"),
      "hueke-form-row hueke-form-adds",
      "hueke-form-section",
      "hueke-form-body",
    ]);
  });

  it("has no name over the description and the comments, which say it while empty", () => {
    const form = onDay(ledger(MAIN));
    for (const [input, name] of [
      [form.title(), t("form.description")],
      [form.comments(), t("form.comment")],
    ] as const) {
      expect(input.placeholder).toBe(name);
      expect(input.getAttribute("aria-label")).toBe(name);
    }
  });

  it("has the fields seldom needed only with something in them, or while filled in", async () => {
    const form = onDay(ledger(MAIN));
    expect(form.names()).toEqual([TX_TIME, STATUS, ENTITIES]);
    const id = form.edit(ADD_ID).tags("input")[0];
    expect(form.names()).toEqual([TX_TIME, STATUS, ID, ENTITIES]);
    id?.fire("keydown", { key: "Escape" });
    expect(form.names()).toEqual([TX_TIME, STATUS, ENTITIES]);
    form.fill(ADD_ID, "t_lunch");
    await form.choose(ADD_TAG, "food");
    expect(form.names()).toEqual([TX_TIME, STATUS, ID, ENTITIES, TAGS]);
    form.remove("%t_lunch");
    form.remove("#food");
    expect(form.names()).toEqual([TX_TIME, STATUS, ENTITIES]);
  });

  it("names the fields of a Balance, but not its pad, which a chip starts", () => {
    const amount = { value: "1", commodity: "NTD" };
    const form = drawn(new BalanceForm({ ...balance, amount }), ledger(MAIN));
    expect(form.names()).toEqual(["Time", "Account", "Amount"]);
    form.edit(addText(t("form.pad")));
    expect(form.names()).toEqual(["Time", "Account", "Amount"]);
    expect(form.el.tags("h4")).toEqual([]);
  });

  it("names the fields of an account, but not its opening balance, which a chip starts", () => {
    const form = drawn(new AccountForm({}), ledger(MAIN));
    const names = [
      "Parent account",
      "Name",
      "Display name",
      "Primary commodity",
      "Receivable / payable",
    ];
    expect(form.names()).toEqual(names);
    form.edit(addText(t("accountForm.opening")));
    expect(form.names()).toEqual(names);
    expect(form.el.tags("h4")).toEqual([]);
  });
});

describe("TransactionForm dashed chips", () => {
  /** The button that shows a row of them, and whether it and the row say so. */
  const shown = (
    button: FakeElement | undefined,
    adds: FakeElement,
  ): (string | boolean | null)[] => [
    button?.getAttribute("aria-label") ?? null,
    button?.getAttribute("aria-expanded") ?? null,
    button?.classList.contains("is-active") ?? null,
    adds.classList.contains("is-open"),
  ];
  const OFF = [t("form.details"), "false", false, false];
  const ON = [t("form.details"), "true", true, true];

  it("shows those of the header with the button beside the description", () => {
    const form = onDay(ledger(MAIN));
    const button = (): FakeElement | undefined => form.el.one("hueke-form-title").tags("button")[0];
    expect(shown(button(), form.adds())).toEqual(OFF);
    button()?.fire("click");
    expect(shown(button(), form.adds())).toEqual(ON);
    // Those of the postings have buttons of their own.
    expect(form.partAdds(0).classList.contains("is-open")).toBe(false);
    // Kept as the form is drawn again.
    form.c.redraw();
    expect(shown(button(), form.adds())).toEqual(ON);
    button()?.fire("click");
    expect(shown(button(), form.adds())).toEqual(OFF);
  });

  it("does not light the button for what has a value already", () => {
    const form = drawn(new TransactionForm({ mode: "edit", id: "t_taxi" }), ledger(MAIN));
    expect(form.names()).toContain(ID);
    expect(shown(form.el.one("hueke-form-title").tags("button")[0], form.adds())).toEqual(OFF);
  });

  it("shows those of one posting with the button in its first row", () => {
    const form = onDay(ledger(MAIN));
    const button = (i: number): FakeElement | undefined => form.tools(i).tags("button")[0];
    button(1)?.fire("click");
    expect(shown(button(0), form.partAdds(0))).toEqual(OFF);
    expect(shown(button(1), form.partAdds(1))).toEqual(ON);
    // Kept as one is added, which draws them all again.
    form.search(form.edit(ADD_ACCOUNT, form.last()), "Assets:Bank");
    expect(shown(button(0), form.partAdds(0))).toEqual(OFF);
    expect(shown(button(1), form.partAdds(1))).toEqual(ON);
    expect(shown(button(2), form.partAdds(2))).toEqual(OFF);
  });

  it("has a field of one value there only while it has none, the others always", async () => {
    const form = onDay(ledger(MAIN));
    form.fill(ADD_ID, "t_lunch");
    expect(chipsOf(form.adds())).toEqual([ADD_PRIMARY, ADD_TAG, ADD_META]);
    await form.choose(ADD_PRIMARY, "trip");
    await form.choose(ADD_TAG, "food");
    expect(chipsOf(form.adds())).toEqual([ADD_TAG, ADD_META]);
    const { key, value } = form.meta(ADD_META);
    key.type("plate");
    value.type("ABC");
    value.fire("keydown", { key: "Enter" });
    expect(chipsOf(form.adds())).toEqual([ADD_TAG, ADD_META]);
    expect(form.field(ID, TAGS, META)).toEqual(["%t_lunch×", "^trip×", "#food×", "plate: ABC×"]);
    // Each back in its order.
    form.remove("^trip");
    form.remove("%t_lunch");
    expect(chipsOf(form.adds())).toEqual([ADD_ID, ADD_PRIMARY, ADD_TAG, ADD_META]);
  });
});

describe("TransactionForm postings", () => {
  const OPENED = `${MAIN}
account Assets:Dollars
    primary USD
`;

  it("adds a posting by choosing its account, and then asks for its amount", () => {
    const form = onDay(ledger(OPENED));
    const box = form.edit(ADD_ACCOUNT, form.last());
    form.search(box, "Assets:Dollars");
    const number = form.posting(2).one("hueke-form-number");
    expect(focused(form.el)).toBe(number);
    // The account's primary commodity.
    expect(form.posting(2).one("hueke-form-commodity").value).toBe("USD");
    number.type("-5");
    number.fire("keydown", { key: "Enter" });
    expect(form.postings()).toEqual([BLANK, BLANK, ["Assets:Dollars", "-5 USD×"]]);
    // The chip that adds the next one is there again.
    expect(form.more()).toEqual([ADD_ACCOUNT]);
  });

  it("starts a posting with the commodity above when its account has no primary one", () => {
    const form = onDay(ledger(OPENED));
    // With no posting above, the ledger's report commodity.
    form.add("Expenses:Food", "100");
    expect(form.postings()[0]?.[1]).toBe("100 NTD×");
    form.add("Assets:Dollars", "-5");
    form.add("Expenses:Misc", "5");
    expect(form.postings()).toEqual([
      ["Expenses:Food", "100 NTD×"],
      ["Assets:Dollars", "-5 USD×"],
      ["Expenses:Misc", "5 USD×"],
    ]);
  });

  it("chooses another account, and asks for the amount only while there is none", () => {
    const form = onDay(ledger(OPENED), "Assets:Cash");
    form.search(form.edit("Assets:Cash"), "Assets:Dollars");
    const amount = form.posting(0).one("hueke-form-amount");
    expect(amount.classList.contains("is-editing")).toBe(true);
    expect(amount.one("hueke-form-commodity").value).toBe("USD");
    form.amount(0, "-5");
    form.search(form.edit("Assets:Dollars"), "Assets:Cash");
    // The amount written stays, in its commodity.
    expect(form.postings()).toEqual([["Assets:Cash", "-5 USD×"], BLANK]);
    expect(form.preview()).toBe("2026-10-20\n    Assets:Cash  -5 USD");
  });

  it("leaves the account as it was when the list closes without a choice", async () => {
    const form = onDay(ledger(OPENED), "Assets:Cash");
    for (const within of [form.posting(0), form.last()]) {
      const [chip = ""] = chipsOf(within);
      form.edit(chip, within).one("hueke-picker-input").fire("keydown", { key: "Escape" });
      await left();
    }
    expect(form.postings()).toEqual([["Assets:Cash", ADD_AMOUNT], BLANK]);
    expect(form.more()).toEqual([ADD_ACCOUNT]);
  });

  it("takes an amount away with its ×, and leaves it empty for Core to fill in", () => {
    const form = onDay(ledger(OPENED), "Assets:Cash");
    form.amount(0, "-5", "USD");
    form.add("Expenses:Food", "7");
    form.remove("7 USD");
    expect(form.postings()).toEqual([
      ["Assets:Cash", "-5 USD×"],
      ["Expenses:Food", "5.00 USD×"],
    ]);
    expect(form.balance()).toBe(t("form.balanced"));
    // Asked for again, it is in the commodity it was.
    form.edit("5.00 USD");
    expect(form.posting(1).one("hueke-form-commodity").value).toBe("USD");
  });

  describe("on an account the ledger does not have", () => {
    /** A form whose last row asks for an account, and the form of the new one it opens. */
    function asking(typed: string) {
      const form = onDay(ledger(MAIN), "Assets:Cash");
      form.amount(0, "-120");
      const input = form.edit(ADD_ACCOUNT, form.posting(1)).one("hueke-picker-input");
      input.value = typed;
      input.fire("keydown", { key: "Enter" });
      const link = form.popups[0];
      return { form, ...(link?.kind === "accountForm" && { seed: link.seed }) };
    }

    it("opens the form of a new account, and takes the account once it is written", async () => {
      const { form, seed } = asking("Expenses:Books");
      if (!seed) throw new Error("no form of a new account");
      expect(form.popups).toHaveLength(1);
      expect(seed.name).toBe("Expenses:Books");
      await left();
      // Nothing is taken before: the new account's form can still be cancelled.
      expect(form.postings()[1]).toEqual(BLANK);
      const account = drawn(new AccountForm(seed), ledger(MAIN));
      expect(account.preview()).toBe("account Expenses:Books");
      await account.write();
      await settle();
      const written = after(account.written[0]?.edits ?? [], "main.hueke") ?? "";
      expect(written).toContain("account Expenses:Books\n");
      expect(form.postings()).toEqual([
        ["Assets:Cash", "-120 NTD×"],
        ["Expenses:Books", "120 NTD×"],
      ]);
      // The ledger loaded again, which has it now, leaves what is filled in.
      form.reload(ledger(written));
      expect(form.postings()[1]).toEqual(["Expenses:Books", "120 NTD×"]);
    });

    it("takes the name the account was written with, when it was changed in its form", async () => {
      const { form, seed } = asking("Expenses:Bokks");
      const account = drawn(new AccountForm(seed ?? {}), ledger(MAIN));
      // Under the parent it was typed under: the name alone is typed again.
      account.el.one("hueke-form-name").type("Books");
      await account.write();
      await settle();
      expect(form.postings()[1]?.[0]).toBe("Expenses:Books");
    });

    it("takes one under an obligation's account as typed, without declaring it", () => {
      const { form, seed } = asking("Assets:Receivable:lunch-1020");
      expect(seed).toBeUndefined();
      expect(form.popups).toEqual([]);
      expect(form.preview()).toContain("\n    Assets:Receivable:lunch-1020");
    });
  });

  it.each(["edit", "copy"] as const)(
    "starts an amount left empty with a commodity, in the form of mode %s",
    (mode) => {
      /** The form with a number alone typed in the empty amount of the last posting. */
      const filled = (account: string) => {
        const form = drawn(
          new TransactionForm({ mode, id: "t_trip" }),
          ledger(`${OPENED}
2026-10-13 %t_trip "Trip"
    Expenses:Transport    10 USD
    ${account}
`),
        );
        expect(form.balance()).toBe(t("form.balanced"));
        expect(form.postings()).toEqual([
          ["Expenses:Transport", "10 USD×"],
          [account, "-10.00 USD×"],
        ]);
        form.amount(1, "-10");
        return form;
      };
      // The account's primary commodity, though the posting above is in another.
      const cash = filled("Assets:Cash");
      expect(cash.postings()[1]).toEqual(["Assets:Cash", "-10 NTD×"]);
      // In two commodities, Core's own words say that they do not balance.
      expect(cash.balance()).toContain("USD");
      expect(cash.el.one("hueke-form-balance").classList.contains("is-off")).toBe(true);
      expect(cash.preview()).toMatch(/\n {4}Assets:Cash +-10 NTD$/);
      // Without one, the commodity of the posting above.
      const misc = filled("Expenses:Misc");
      expect(misc.postings()[1]).toEqual(["Expenses:Misc", "-10 USD×"]);
      expect(misc.balance()).toBe(t("form.balanced"));
      expect(misc.preview()).toMatch(/\n {4}Expenses:Misc +-10 USD$/);
      expect(misc.flow()).toBe("");
    },
  );

  it("leaves an amount left empty as written while nothing is typed in it", () => {
    const form = editing(`2026-10-11 "Taxi"
    Expenses:Transport  300 NTD
    Assets:Cash
`);
    expect(form.postings()[1]).toEqual(["Assets:Cash", "-300 NTD×"]);
    expect(form.preview()).toBe(
      '2026-10-11 "Taxi"\n    Expenses:Transport  300 NTD\n    Assets:Cash',
    );
  });

  it("removes a posting, with all it has", () => {
    const form = editing(`2026-10-11 "Taxi"
    Expenses:Transport    300 NTD
        ;; note: night fare
    Assets:Cash
`);
    expect(form.partChips(0)).toEqual(["note: night fare×"]);
    form.tools(0).tags("button").at(-1)?.fire("click");
    expect(form.postings()).toEqual([["Assets:Cash", ADD_AMOUNT]]);
    expect(form.partChips(0)).toEqual([]);
    expect(form.preview()).toBe('2026-10-11 "Taxi"\n    Assets:Cash');
    form.tools(0).tags("button").at(-1)?.fire("click");
    expect(form.postings()).toEqual([]);
    expect(form.balance()).toBe("");
  });
});

/** Types metadata in the field of a chip, then Enter. */
function setMeta(form: Form, chip: string, key: string, value: string, within?: FakeElement): void {
  const field = form.meta(chip, within);
  field.key.type(key);
  field.value.type(value);
  field.value.fire("keydown", { key: "Enter" });
}

describe("TransactionForm other fields of a posting", () => {
  const ADD_CLEARED = addText(t("status.cleared"));
  const ADD_COST = addText(t("transaction.cost"));
  const ADD_PRICE = addText(t("transaction.price"));
  const ADD_TIME = addText(t("transaction.effective"));
  const ADD_LINE = addText(t("transaction.breakdown"));
  // Its comments are a field always there, not one of these.
  const ALL = [
    ADD_CLEARED,
    ADD_COST,
    ADD_PRICE,
    ADD_TIME,
    ADD_ENTITY,
    ADD_ID,
    ADD_TAG,
    ADD_META,
    ADD_LINE,
  ];

  /** A new transaction of 10 USD to stock from cash. */
  function stock(): Form {
    const form = onDay(ledger(MAIN), "Assets:Stock");
    form.amount(0, "10", "USD");
    form.add("Assets:Cash");
    return form;
  }
  /** The first posting as written, with the lines under it. */
  const first = (form: Form): string => form.preview().split("\n").slice(1, -1).join("\n");
  const LINE = "    Assets:Stock  10 USD";
  /** Types the parts of a breakdown line in its open field, each ended with Enter. */
  const line = (box: FakeElement, ...parts: readonly string[]): void => {
    box.tags("input").forEach((input, i) => {
      input.type(parts[i] ?? "");
      input.fire("keydown", { key: "Enter" });
    });
  };
  const choose = (form: Form, chip: string, ...values: string[]): void => {
    form.search(form.edit(chip, form.partAdds(0)), ...values);
  };

  it("offers each with a dashed chip, the time not for income and expense", () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    expect(chipsOf(form.partAdds(0))).toEqual(ALL);
    expect(form.partChips(0)).toEqual([]);
    expect(chipsOf(form.partAdds(1))).toEqual(ALL);
    const timeless = ALL.filter((x) => x !== ADD_TIME);
    form.add("Expenses:Food");
    expect(chipsOf(form.partAdds(1))).toEqual(timeless);
    form.search(form.edit("Assets:Cash"), "Income:Salary");
    expect(chipsOf(form.partAdds(0))).toEqual(timeless);
    form.search(form.edit("Income:Salary"), "Assets:Bank");
    expect(chipsOf(form.partAdds(0))).toEqual(ALL);
  });

  // A breakdown line with a total is two chips: its name, then its total.
  it.each<readonly [string, (form: Form) => void, string, string | readonly string[]]>([
    [
      "cleared by itself",
      (form) => form.edit(ADD_CLEARED),
      `    * ${LINE.trim()}`,
      `${t("status.cleared")}×`,
    ],
    [
      "a cost for each unit",
      (form) => {
        form.fill(ADD_COST, "30 NTD", form.partAdds(0));
      },
      `${LINE} {30 NTD}`,
      "{30 NTD}×",
    ],
    [
      "a price in total",
      (form) => {
        const box = form.edit(ADD_PRICE, form.partAdds(0));
        box
          .tags("button")
          .find((x) => x.textContent === t("form.rate.total"))
          ?.fire("click");
        const number = box.one("hueke-form-number");
        number.type("310");
        number.fire("keydown", { key: "Enter" });
      },
      `${LINE} @@ 310 NTD`,
      "@@ 310 NTD×",
    ],
    [
      "a time of its own",
      (form) => {
        const box = form.edit(ADD_TIME, form.partAdds(0));
        dateIn(box)[0]?.type("2026-10-21");
        box.one("hueke-form-zone").type("Tokyo");
        box.one("hueke-form-clock-text").type("930");
        box.one("hueke-form-clock-text").fire("keydown", { key: "Enter" });
      },
      `${LINE} [2026-10-21T09:30[Asia/Tokyo]]`,
      "2026-10-21 09:30 Tokyo×",
    ],
    [
      "a date of its own, without a time of day",
      (form) => {
        const [date] = dateIn(form.edit(ADD_TIME, form.partAdds(0)));
        date?.type("2026-10-21");
        date?.fire("keydown", { key: "Enter" });
      },
      `${LINE} [2026-10-21]`,
      "2026-10-21×",
    ],
    [
      "an ID",
      (form) => {
        form.fill(ADD_ID, "%p1", form.partAdds(0));
      },
      `${LINE} %p1`,
      "%p1×",
    ],
    [
      "an entity",
      (form) => {
        choose(form, ADD_ENTITY, "AMY");
      },
      `${LINE} @AMY`,
      "@AMY",
    ],
    [
      "metadata",
      (form) => {
        setMeta(form, ADD_META, "receipt", "12", form.partAdds(0));
      },
      `${LINE}\n        ;; receipt: 12`,
      "receipt: 12×",
    ],
    [
      "a breakdown line",
      (form) => {
        line(form.edit(ADD_LINE, form.partAdds(0)), "Fare", "3 km", "3 USD", "9 USD");
      },
      `${LINE}\n        - Fare  3 km * 3 USD = 9 USD`,
      ["Fare3 km × 3 USD×", "9 USD×"],
    ],
    [
      "a breakdown line of an item alone",
      (form) => {
        line(form.edit(ADD_LINE, form.partAdds(0)), "Fare");
      },
      `${LINE}\n        - Fare`,
      "Fare×",
    ],
  ])("writes %s", async (_what, set, written, chip) => {
    const form = stock();
    set(form);
    await paused();
    expect(form.red()).toEqual([]);
    expect(first(form)).toBe(written);
    expect(form.partChips(0)).toEqual([chip].flat());
    expect(form.partChips(1)).toEqual([]);
  });

  it("writes several tags, and comments over several lines", async () => {
    const form = stock();
    const tags = form.edit(ADD_TAG, form.partAdds(0));
    form.search(tags, "food", "#ride");
    tags.one("hueke-picker-input").fire("keydown", { key: "Escape" });
    await left();
    const text = form.note(0);
    text.type("by card");
    expect(first(form)).toBe(`${LINE} #food #ride  ; by card`);
    text.type("by card\nand coins");
    text.fire("keydown", { key: "Escape" });
    expect(first(form)).toBe(`${LINE} #food #ride\n        ; by card\n        ; and coins`);
    expect(text.value).toBe("by card\nand coins");
  });

  it("has a field of one value among the dashed chips only while it has none", () => {
    const form = stock();
    form.edit(ADD_CLEARED);
    form.fill(ADD_COST, "30 NTD", form.partAdds(0));
    form.fill(ADD_ID, "p1", form.partAdds(0));
    choose(form, ADD_ENTITY, "AMY");
    setMeta(form, ADD_META, "receipt", "12", form.partAdds(0));
    line(form.edit(ADD_LINE, form.partAdds(0)), "Fare");
    expect(chipsOf(form.partAdds(0))).toEqual([
      ADD_PRICE,
      ADD_TIME,
      ADD_ENTITY,
      ADD_TAG,
      ADD_META,
      ADD_LINE,
    ]);
    form.remove("{30 NTD}");
    expect(chipsOf(form.partAdds(0)).slice(0, 2)).toEqual([ADD_COST, ADD_PRICE]);
    // The other posting's are its own.
    expect(chipsOf(form.partAdds(1))).toEqual(ALL);
  });

  it("swaps the amount with a price in total, its sign kept, and back", async () => {
    const form = onDay(ledger(MAIN), "Assets:Stock");
    form.amount(0, "(-10)", "USD");
    form.add("Assets:Cash");
    form.fill(ADD_PRICE, "31.5", form.partAdds(0));
    const swap = (): void => {
      form.el.all("hueke-rate-swap")[0]?.fire("click");
    };
    swap();
    await paused();
    expect(form.postings()[0]).toEqual(["Assets:Stock", "-315 NTD×"]);
    expect(form.partChips(0)).toEqual(["@@ 10 USD×"]);
    swap();
    expect(form.postings()[0]).toEqual(["Assets:Stock", "-10 USD×"]);
    expect(form.partChips(0)).toEqual(["@@ 315 NTD×"]);
    // With a cost too, the other would no longer fit: nothing is swapped.
    form.fill(ADD_COST, "30 NTD", form.partAdds(0));
    swap();
    expect(form.postings()[0]).toEqual(["Assets:Stock", "-10 USD×"]);
  });

  it("counts a price in the balance", () => {
    const form = stock();
    form.fill(ADD_PRICE, "30", form.partAdds(0));
    expect(form.balance()).toBe(t("form.balanced"));
    expect(form.postings()[1]).toEqual(["Assets:Cash", "-300 NTD×"]);
  });

  it("says under the posting what Core cannot read in one, or what it needs", async () => {
    const form = stock();
    const told = async (): Promise<string | undefined> => {
      await paused();
      const [problem, other] = form.problems();
      expect(other).toBe("");
      return problem;
    };
    form.fill(ADD_PRICE, "abc", form.partAdds(0));
    expect(await told()).toContain("abc");
    form.remove("@ abc NTD");
    expect(await told()).toBe("");
    form.fill(ADD_COST, "30 NTD", form.partAdds(0));
    form.remove("10 USD");
    expect(await told()).toBe(t("form.rate.alone"));
    form.remove("{30 NTD}");
    form.amount(0, "10", "USD");
    line(form.edit(ADD_LINE, form.partAdds(0)), "", "3");
    expect(await told()).toBe(t("form.line.noName"));
    form.remove("3");
    expect(await told()).toBe("");
    const [date] = dateIn(form.edit(ADD_TIME, form.partAdds(0)));
    date?.type("2026-13-40");
    date?.fire("keydown", { key: "Enter" });
    expect(await told()).toContain("2026-13-40");
  });
});

describe("TransactionForm changing one field of a transaction that has all", () => {
  const HEADER = `2026-10-11T09:00[Asia/Tokyo]=2026-11 %t_taxi "Taxi" @NAT ^trip #food  ; night
    ; the ride home
    ;; plate: ABC`;
  const RICH = `${HEADER}
    * Assets:Stock  10 USD {30 NTD} @ 31 NTD [2026-10-12T09:30[Asia/Tokyo]] %p1 @AMY #ride  ; by card
        ; and coins
        ;; receipt: 12
        - Fare  3 km * 3 USD = 9 USD  ; base
        - Tip  = 1 USD
    Assets:Cash  -300 NTD`;
  const TEXT = `${MAIN.replaceAll("t_taxi", "t_other")}\n${RICH}\n\n2026-10-30 "After"\n    Assets:Cash  0 NTD\n`;
  const opened = (): Form =>
    drawn(new TransactionForm({ mode: "edit", id: "t_taxi" }), ledger(TEXT));
  /** The text with one part of the transaction written otherwise; its amounts are lined up again. */
  const spaces = (text: string): string => text.replace(/(\S) {2,}(-?\d)/g, "$1 $2");

  it("shows all of it, and would write it as it is", () => {
    const form = opened();
    expect(form.title().value).toBe("Taxi");
    expect(form.comments().value).toBe("night\nthe ride home");
    expect(form.field(TX_TIME, ACCOUNTING, ID, ENTITIES, TAGS, META)).toEqual([
      "09:00 Tokyo×",
      ADD_CLOCK,
      "%t_taxi×",
      "@NAT",
      ADD_ENTITY,
      "^trip×",
      "#food×",
      "plate: ABC×",
    ]);
    expect(form.postings()).toEqual([
      ["Assets:Stock", "10 USD×"],
      ["Assets:Cash", "-300 NTD×"],
    ]);
    expect(form.partChips(0)).toEqual([
      "@AMY",
      "%p1×",
      `${t("status.cleared")}×`,
      "{30 NTD}×",
      "@ 31 NTD×",
      "2026-10-12 09:30 Tokyo×",
      "#ride×",
      "receipt: 12×",
      "Fare3 km × 3 USD×",
      "9 USD×",
      "Tip×",
      "1 USD×",
    ]);
    expect(form.note(0).value).toBe("by card\nand coins");
    expect(spaces(form.preview())).toBe(spaces(RICH));
  });

  it.each<readonly [string, (form: Form) => void, string, string]>([
    [
      "the description",
      (form) => {
        form.describe("Cab");
      },
      '"Taxi"',
      '"Cab"',
    ],
    [
      "a comment",
      (form) => {
        form.comment("night\nthe way home");
      },
      "; the ride home",
      "; the way home",
    ],
    [
      "the date",
      (form) => form.dates()[0]?.type("2026-10-10"),
      "2026-10-11T09:00",
      "2026-10-10T09:00",
    ],
    [
      "the ID",
      (form) => {
        form.fill("%t_taxi", "t_cab");
      },
      "%t_taxi",
      "%t_cab",
    ],
    [
      "the entity, for another",
      (form) => {
        form.search(form.edit("@NAT"), "EVE");
      },
      "@NAT",
      "@EVE",
    ],
    [
      "the primary tag",
      (form) => {
        form.search(form.edit("^trip"), "work");
      },
      "^trip",
      "^work",
    ],
    [
      "metadata",
      (form) => {
        setMeta(form, "plate: ABC", "plate", "DEF");
      },
      "plate: ABC",
      "plate: DEF",
    ],
    [
      "a posting's amount",
      (form) => {
        form.amount(0, "11");
      },
      "10 USD {",
      "11 USD {",
    ],
    [
      "a posting's account",
      (form) => {
        form.search(form.edit("Assets:Cash"), "Assets:Bank");
      },
      "Assets:Cash",
      "Assets:Bank",
    ],
    [
      "a posting's mark",
      (form) => {
        form.remove(t("status.cleared"), form.parts(0));
      },
      "* Assets:Stock",
      "Assets:Stock",
    ],
    [
      "its cost, taken away",
      (form) => {
        form.remove("{30 NTD}");
      },
      " {30 NTD}",
      "",
    ],
    [
      "its price",
      (form) => {
        form.edit("@ 31 NTD").one("hueke-form-number").type("32");
      },
      "@ 31 NTD",
      "@ 32 NTD",
    ],
    [
      "its time, whose zone stays",
      (form) => {
        form.edit("2026-10-12 09:30 Tokyo").one("hueke-form-clock-text").type("10:15");
      },
      "T09:30[",
      "T10:15[",
    ],
    [
      "its ID",
      (form) => {
        form.fill("%p1", "p2");
      },
      "%p1",
      "%p2",
    ],
    [
      "its tag, for another",
      (form) => {
        form.search(form.edit("#ride"), "walk");
      },
      "#ride",
      "#walk",
    ],
    [
      "its comments",
      (form) => {
        form.note(0).type("by card\nand notes");
      },
      "; and coins",
      "; and notes",
    ],
    [
      "its metadata",
      (form) => {
        setMeta(form, "receipt: 12", "receipt", "13");
      },
      "receipt: 12",
      "receipt: 13",
    ],
    [
      "a breakdown line, whose comment stays",
      (form) => {
        form.edit("Fare3 km × 3 USD").tags("input")[1]?.type("4 km");
      },
      "3 km",
      "4 km",
    ],
    [
      "a breakdown line, taken away",
      (form) => {
        form.remove("Tip");
      },
      "\n        - Tip  = 1 USD",
      "",
    ],
  ])(
    "writes %s alone, and leaves the rest of the file as written",
    async (_w, change, from, to) => {
      const form = opened();
      change(form);
      expect(RICH).toContain(from);
      const changed = RICH.replace(from, to);
      expect(spaces(form.preview())).toBe(spaces(changed));
      form.press();
      await settle();
      // The amounts no longer add up where one changed: written all the same once asked again.
      if (form.written.length === 0) form.press();
      await settle();
      const text = after(form.written[0]?.edits ?? [], "main.hueke") ?? "";
      expect(spaces(text)).toBe(spaces(TEXT.replace(RICH, changed)));
    },
  );

  it("writes a posting taken away without any of it, and the other as it was", () => {
    const form = opened();
    form.tools(0).tags("button").at(-1)?.fire("click");
    expect(form.preview()).toBe(`${HEADER}\n    Assets:Cash  -300 NTD`);
  });
});

describe("TransactionForm with the signs of income and expense turned", () => {
  const TURNED = { flipIncomeExpense: true };

  it("takes amounts as the page shows them, and writes them as the ledger has them", () => {
    const form = onDay(ledger(MAIN), "Assets:Cash", TURNED);
    form.add("Expenses:Food", "-120");
    expect(form.postings()).toEqual([
      ["Assets:Cash", "-120 NTD×"],
      ["Expenses:Food", "-120 NTD×"],
    ]);
    expect(form.balance()).toBe(t("form.balanced"));
    expect(form.preview()).toMatch(/\n {4}Expenses:Food +120 NTD$/);
    // What Core fills in is shown so too.
    form.remove("-120 NTD", form.posting(1));
    form.amount(0, "-150");
    expect(form.postings()[1]).toEqual(["Expenses:Food", "-150 NTD×"]);
    expect(form.preview()).toBe("2026-10-20\n    Assets:Cash  -150 NTD\n    Expenses:Food");
  });

  it("writes the same amounts once the account changes to one shown with the other sign", () => {
    const form = editing(
      `2026-10-11 "Books"
    Expenses:Books  10 USD
        - Novel  2 * 4 USD = 8 USD
    Assets:Cash

account Assets:Dollars
`,
      TURNED,
    );
    const written = form.preview();
    form.search(form.edit("Expenses:Books"), "Assets:Dollars");
    expect(form.postings()[0]).toEqual(["Assets:Dollars", "10 USD×"]);
    expect(form.partChips(0)).toEqual(["Novel2 × 4 USD×", "8 USD×"]);
    expect(form.preview()).toBe(written.replace("Expenses:Books", "Assets:Dollars"));
    form.search(form.edit("Assets:Dollars"), "Expenses:Food");
    expect(form.postings()[0]).toEqual(["Expenses:Food", "-10 USD×"]);
  });

  it("turns a breakdown's money with its posting's, and leaves its price alone", () => {
    const written = `2026-10-11 "Books"
    Expenses:Books  10 USD @ 30 NTD
        - Novel  2 * 4 USD = 8 USD
        - Bag  = 2 USD
    Assets:Cash`;
    const form = editing(`${written}\n`, TURNED);
    expect(form.postings()[0]).toEqual(["Expenses:Books", "-10 USD×"]);
    expect(form.partChips(0)).toEqual([
      "@ 30 NTD×",
      "Novel2 × -4 USD×",
      "-8 USD×",
      "Bag×",
      "-2 USD×",
    ]);
    expect(form.preview()).toBe(written);
    const box = form.edit("Bag");
    box.tags("input")[3]?.type("-3 USD");
    expect(form.preview()).toBe(written.replace("= 2 USD", "= 3 USD"));
  });

  it("turns a Balance's amount, and one Core computes", () => {
    const form = drawn(
      new BalanceForm({
        account: "Expenses:Food",
        day: "2026-10-31",
        amount: { value: "120", commodity: "NTD" },
      }),
      ledger(MAIN),
      TURNED,
    );
    expect(form.field(t("col.amount"))).toEqual(["-120 NTD×"]);
    expect(form.preview()).toBe("2026-10-31 balance Expenses:Food 120 NTD");
    form.onlyAmount("-150");
    expect(form.preview()).toBe("2026-10-31 balance Expenses:Food 150 NTD");
  });
});

describe("TransactionForm amounts and refusals", () => {
  const amounts = (form: Form): (string | undefined)[] => form.postings().map((p) => p[1]);

  it("splits an amount written with a prefix alias into the number and the commodity", () => {
    const text = `option timezone Asia/Taipei

commodity NTD
    precision 0
    alias NT$ prefix

2026-10-11 * "Lunch"
    Expenses:Food   NT$180
    Assets:Cash    -NT$ 180
`;
    const form = drawn(new TransactionForm({ mode: "edit", id: "~1" }), ledger(text));
    expect(amounts(form)).toEqual(["180 NTD×", "-180 NTD×"]);
  });

  it("adds up a commodity however it is written", () => {
    const form = onDay(ledger(ALIASED), "Assets:Cash");
    form.amount(0, "-180 NTD");
    form.add("Expenses:Food", "180元");
    expect(amounts(form)).toEqual(["-180 NTD×", "180 元×"]);
    expect(form.balance()).toBe(t("form.balanced"));
    form.amount(1, "200 元");
    expect(form.balance()).toBe(t("form.unbalanced", { amounts: "20 NTD" }));
  });

  it("has the usual commodity again for a number alone after one with a prefix alias", () => {
    const form = onDay(ledger(ALIASED), "Assets:Cash");
    form.amount(0, "NT$180");
    form.amount(0, "200");
    expect(form.postings()[0]).toEqual(["Assets:Cash", "200 NTD×"]);
    // Also once the postings are drawn again, as when one is added, and the whole form.
    form.amount(0, "NT$180");
    form.add("Expenses:Food", "-NT$180");
    form.amount(0, "300");
    form.c.redraw();
    form.amount(1, "-300");
    expect(form.postings()).toEqual([
      ["Assets:Cash", "300 NTD×"],
      ["Expenses:Food", "-300 NTD×"],
    ]);
    expect(form.balance()).toBe(t("form.balanced"));
  });

  it("splits a code joined to the number, and an expression", () => {
    const form = editing(`2026-10-11 * "Shopping"
    Expenses:Food    180NTD
    Expenses:Misc    (1000/3) NTD
    Assets:Cash
`);
    // Fractions are set as on a card.
    expect(amounts(form).slice(0, 2)).toEqual(["180 NTD×", "(1000⁄3) NTD×"]);
    form.edit("(1000⁄3) NTD");
    const misc = form.posting(1);
    expect(misc.one("hueke-form-number").value).toBe("(1000/3)");
    expect(misc.one("hueke-form-commodity").value).toBe("NTD");
  });

  it("takes one primary tag only", async () => {
    const form = onDay(ledger(MAIN));
    await form.choose(ADD_PRIMARY, "trip");
    // A primary tag chosen, the form asks for no other.
    expect(form.field(TAGS)).toEqual(["^trip×"]);
    expect(chipsOf(form.adds())).toEqual([ADD_ID, ADD_TAG, ADD_META]);
    expect(form.preview()).toBe("2026-10-20 ^trip");
    // Pressed, the chip chooses another in its place.
    await form.choose("^trip", "food");
    expect(form.preview()).toBe("2026-10-20 ^food");
  });

  it("is inert while it checks and writes", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.amount(0, "-120");
    form.add("Expenses:Food");
    expect(form.el.one("hueke-form").getAttribute("inert")).toBeNull();
    form.press();
    expect(form.el.one("hueke-form").getAttribute("inert")).toBe("");
    expect(form.button().disabled).toBe(true);
    await settle();
    expect(form.written).toHaveLength(1);
  });

  /** A transaction written without an anchor, so `~1` names whichever comes first. */
  const TAXI = `2026-10-11 * "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash
`;
  const BOOK = `2026-10-05 * "Book"
    Expenses:Books    500 NTD
    Assets:Cash
`;

  it("refuses to write over a transaction its ID no longer names", async () => {
    const form = editing(TAXI);
    form.amount(0, "350");
    // Loaded again with a transaction before it: `~1` is now the book.
    form.reload(ledger(`${DECLARATIONS}\n${BOOK}\n${TAXI}`));
    expect(form.postings()[0]).toEqual(["Expenses:Transport", "350 NTD×"]);
    form.press();
    await settle();
    expect(form.written).toEqual([]);
    expect(form.flow()).toBe(t("form.stale"));
    expect(form.counts.closed).toBe(0);
  });

  it("writes after a reload that left the transaction as it was", async () => {
    const form = editing(TAXI);
    form.amount(0, "350");
    form.reload(ledger(`${DECLARATIONS}\n${TAXI}`));
    form.press();
    await settle();
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toContain(
      "Expenses:Transport  350 NTD",
    );
  });
});

describe("TransactionForm foot", () => {
  it("writes nothing while only the time is filled in, and says nothing about it", async () => {
    const form = onDay(ledger(MAIN));
    await paused();
    expect(form.button().disabled).toBe(true);
    expect(form.red()).toEqual([]);
    // A time Core cannot read is told under it, but not why there is nothing to write.
    form.dates()[0]?.type("someday");
    await paused();
    expect(form.problem(TX_TIME)).not.toBe("");
    expect(form.refused()).toBe("");
    expect(form.button().disabled).toBe(true);
    form.dates()[0]?.type("2026-10-20");
    // A transaction of a description alone can be written.
    form.describe("Note to self");
    expect(form.button().disabled).toBe(false);
    form.describe("");
    expect(form.button().disabled).toBe(true);
  });

  it("names the file it writes to, and changes it from a menu of the ledger's files", async () => {
    const form = drawn(
      new TransactionForm({ mode: "new", day: "2026-10-20", account: "Assets:Cash" }),
      withPart(MAIN),
    );
    const line = (): FakeElement => form.el.one("hueke-form-file");
    expect(line().textContent).toBe(t("form.writeTo", { file: "main.hueke" }));
    line().fire("click");
    expect(form.menus.at(-1)?.map((m) => [m.title, m.checked])).toEqual([
      ["main.hueke", true],
      ["part.hueke", false],
    ]);
    form.menus.at(-1)?.[1]?.onClick();
    expect(line().textContent).toBe(t("form.writeTo", { file: "part.hueke" }));
    // Kept as the form is drawn again.
    form.c.redraw();
    expect(line().textContent).toBe(t("form.writeTo", { file: "part.hueke" }));
    form.amount(0, "-120");
    form.add("Expenses:Food");
    await form.write();
    expect(form.written[0]?.edits.map((e) => e.path)).toEqual(["part.hueke"]);
  });

  it("only names the file of a ledger of one, and none for a change", () => {
    const one = onDay(ledger(MAIN));
    one.el.one("hueke-form-file").fire("click");
    expect(one.menus).toEqual([]);
    expect(one.el.one("hueke-form-file").getAttribute("role")).toBeNull();
    const edit = drawn(new TransactionForm({ mode: "edit", id: "t_taxi" }), withPart(MAIN));
    expect(edit.el.all("hueke-form-file")).toEqual([]);
  });

  it("writes and goes on with another, on the same day and paid from the same account", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.describe("Lunch");
    form.amount(0, "-120");
    form.add("Expenses:Food");
    const again = form.el
      .one("hueke-form-buttons")
      .tags("button")
      .find((b) => b.textContent === t("form.writeAgain"));
    again?.fire("click");
    await form.write();
    await settle();
    expect(form.written).toHaveLength(1);
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toContain('2026-10-20 "Lunch"');
    // Still open, emptied but for the day and the account paid from, ready for the description.
    expect(form.counts.closed).toBe(0);
    expect(form.dates()[0]?.value).toBe("2026-10-20");
    expect(form.title().value).toBe("");
    expect(form.postings()).toEqual([["Assets:Cash", ADD_AMOUNT], BLANK]);
    expect(focused(form.el)).toBe(form.title());
  });

  it("offers no other to write after a change", () => {
    const form = drawn(new TransactionForm({ mode: "edit", id: "t_taxi" }), ledger(MAIN));
    const buttons = form.el.one("hueke-form-buttons").tags("button");
    expect(buttons.map((b) => b.textContent)).not.toContain(t("form.writeAgain"));
  });

  it("folds the preview, which stays unfolded as the form is drawn again", () => {
    const form = onDay(ledger(MAIN));
    const fold = (): FakeElement => form.el.one("hueke-form-fold");
    expect(fold().open).toBe(false);
    expect(fold().one("hueke-form-preview").tagName).toBe("pre");
    fold().open = true;
    fold().fire("toggle");
    form.c.redraw();
    expect(fold().open).toBe(true);
  });
});

describe("TransactionForm time", () => {
  const first = (form: Form): string => form.preview().split("\n")[0] ?? "";
  /** The form changing a transaction at `time`. */
  const at = (time: string) =>
    editing(`${time} "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash
`);
  /** Types a zone in the field of a time of day's chip, then Enter. */
  const zone = (form: Form, chip: string, value: string): void => {
    const input = form.edit(chip).one("hueke-form-zone");
    input.type(value);
    input.fire("keydown", { key: "Enter" });
  };

  it("starts a new transaction at the time of day now", () => {
    const form = drawn(new TransactionForm({ mode: "new", day: "2026-10-20" }), ledger(MAIN));
    const [clock, ...others] = form.field(TX_TIME);
    expect(clock).toMatch(/^\d{2}:\d{2} Taipei×$/);
    expect(others).toEqual([ADD_ACCOUNTING]);
    expect(first(form)).toBe(`2026-10-20T${clock?.slice(0, 5) ?? ""}`);
  });

  it.each([
    ["930", "09:30"],
    ["9:30", "09:30"],
    ["1830", "18:30"],
    ["９：３０", "09:30"],
    ["9", "09:00"],
  ])("reads the time of day %s as %s", (typed, read) => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.fill(ADD_CLOCK, typed);
    expect(form.field(TX_TIME)[0]).toBe(`${read} Taipei×`);
    expect(first(form)).toBe(`2026-10-20T${read}`);
  });

  it.each(["2530", "9:75", "noon"])("leaves %s as typed, and says why under it", async (typed) => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.fill(ADD_CLOCK, typed);
    expect(form.field(TX_TIME)[0]).toBe(`${typed} Taipei×`);
    await paused();
    expect(form.problem(TX_TIME)).toContain(typed);
    expect(form.red()).toHaveLength(1);
  });

  it("writes the date alone without a time of day, which can be added back", () => {
    const form = onDay(ledger(MAIN));
    expect(form.field(TX_TIME)[0]).toBe(ADD_CLOCK);
    expect(first(form)).toBe("2026-10-20");
    form.fill(ADD_CLOCK, "18:30");
    expect(first(form)).toBe("2026-10-20T18:30");
    // Emptied, it is a dashed chip again.
    form.fill("18:30 Taipei", "");
    expect(form.field(TX_TIME)[0]).toBe(ADD_CLOCK);
    expect(first(form)).toBe("2026-10-20");
  });

  it("writes a zone typed, with a time of day or a date alone, but not the ledger's", () => {
    const form = onDay(ledger(MAIN));
    form.fill(ADD_CLOCK, "930");
    expect(first(form)).toBe("2026-10-20T09:30");
    zone(form, "09:30 Taipei", "Tokyo");
    expect(form.field(TX_TIME)[0]).toBe("09:30 Tokyo×");
    expect(first(form)).toBe("2026-10-20T09:30[Asia/Tokyo]");
    form.fill("09:30 Tokyo", "");
    expect(form.field(TX_TIME)[0]).toBe("Tokyo×");
    expect(first(form)).toBe("2026-10-20[Asia/Tokyo]");
    form.fill("Tokyo", "10");
    zone(form, "10:00 Tokyo", "Taipei");
    expect(first(form)).toBe("2026-10-20T10:00");
    // The × takes both away.
    zone(form, "10:00 Taipei", "Asia/Tokyo");
    form.remove("10:00 Tokyo");
    expect(first(form)).toBe("2026-10-20");
  });

  it("lists the zones the ledger writes before the others", () => {
    const form = at("2026-10-12T09:00[Asia/Tokyo]");
    const input = form.edit("09:00 Tokyo").one("hueke-form-zone");
    input.focus();
    expect(listed(input).slice(0, 2)).toEqual(["Asia/Taipei", "Asia/Tokyo"]);
  });

  it("says in red that a zone is none", async () => {
    const form = onDay(ledger(MAIN));
    form.fill(ADD_CLOCK, "930");
    zone(form, "09:30 Taipei", "Mars/Olympus");
    await paused();
    expect(form.problem(TX_TIME)).toContain("Mars/Olympus");
  });

  it("takes a time typed whole in the date as it is", () => {
    const form = onDay(ledger(MAIN));
    form.fill(ADD_CLOCK, "930");
    form.dates()[0]?.type("2026-10-21T08:00[Asia/Tokyo]");
    expect(first(form)).toBe("2026-10-21T08:00[Asia/Tokyo]");
  });

  it.each([
    ["2026-10-12T09:00[Asia/Tokyo]", "2026-10-12", "09:00 Tokyo×"],
    ["2026-10-12", "2026-10-12", ADD_CLOCK],
    ["2026-10-12[Asia/Tokyo]", "2026-10-12", "Tokyo×"],
    // One it cannot split is whole in the date.
    ["2026-10-12T09:00+08:00", "2026-10-12T09:00+08:00", ADD_CLOCK],
  ])("splits the time %s of a transaction changed, and keeps it as written", (time, date, chip) => {
    const form = at(time);
    expect(form.dates()[0]?.value).toBe(date);
    expect(form.field(TX_TIME)[0]).toBe(chip);
    expect(first(form)).toBe(`${time} "Taxi"`);
  });

  it("adds an accounting time as a field of its own, and takes it away with its ×", async () => {
    const form = onDay(ledger(MAIN));
    form.edit(ADD_ACCOUNTING);
    expect(form.names()).toEqual([TX_TIME, ACCOUNTING, STATUS, ENTITIES]);
    expect(form.field(TX_TIME)).toEqual([ADD_CLOCK]);
    const input = form.dates()[1];
    // Asked for, it opens its picker too.
    expect(focused(form.el)).toBe(input);
    expect(input?.getAttribute("aria-expanded")).toBe("true");
    // Left without a date, nothing is written and nothing is said.
    input?.blur();
    await paused();
    expect(form.red()).toEqual([]);
    expect(first(form)).toBe("2026-10-20");
    input?.type("2026-11");
    expect(first(form)).toBe("2026-10-20=2026-11");
    form.without(ACCOUNTING);
    expect(first(form)).toBe("2026-10-20");
    expect(form.names()).toEqual([TX_TIME, STATUS, ENTITIES]);
    expect(form.field(TX_TIME)).toEqual([ADD_CLOCK, ADD_ACCOUNTING]);
  });

  it("writes an accounting time with a time of day and a zone, apart from the effective one", async () => {
    const form = at("2026-10-12T09:00=2026-10-13T08:00[Asia/Tokyo]");
    expect(form.dates().map((x) => x.value)).toEqual(["2026-10-12", "2026-10-13"]);
    expect(form.field(TX_TIME)).toEqual(["09:00 Taipei×"]);
    expect(form.field(ACCOUNTING)).toEqual(["08:00 Tokyo×"]);
    expect(first(form)).toBe('2026-10-12T09:00=2026-10-13T08:00[Asia/Tokyo] "Taxi"');
    form.fill("08:00 Tokyo", "1830");
    zone(form, "18:30 Tokyo", "Taipei");
    expect(first(form)).toBe('2026-10-12T09:00=2026-10-13T18:30 "Taxi"');
    form.fill("09:00 Taipei", "10");
    expect(first(form)).toBe('2026-10-12T10:00=2026-10-13T18:30 "Taxi"');
    expect(form.red()).toEqual([]);
    // What cannot be read is said under the one it is in.
    form.dates()[1]?.type("2026-13");
    await paused();
    expect(form.problem(ACCOUNTING)).not.toBe("");
    expect(form.problem(TX_TIME)).toBe("");
  });

  it("keeps the status and the effective time as the accounting time comes and goes", () => {
    const form = onDay(ledger(MAIN));
    form.fill(ADD_CLOCK, "930");
    form.menu(NOT_CLEARED, t("status.cleared"));
    form.edit(ADD_ACCOUNTING);
    expect(form.dates()[0]?.value).toBe("2026-10-20");
    expect(form.field(TX_TIME)[0]).toBe("09:30 Taipei×");
    expect(form.field(STATUS)).toEqual([t("status.cleared")]);
    form.without(ACCOUNTING);
    expect(first(form)).toBe("2026-10-20T09:30 *");
  });

  it("shows the accounting time of a transaction changed, its picker shut", () => {
    const form = at("2026-10-12=2026-11");
    const [, accounting] = form.dates();
    expect(accounting?.value).toBe("2026-11");
    expect(accounting?.getAttribute("aria-expanded")).toBe("false");
    expect(first(form)).toBe('2026-10-12=2026-11 "Taxi"');
  });
});

describe("TransactionForm status and texts", () => {
  it("sets the status from the platform's menu, which is also the way back", () => {
    const form = onDay(ledger(MAIN));
    // Not cleared is a status too; there is always one, with nothing to take away.
    expect(form.field(STATUS)).toEqual([NOT_CLEARED]);
    form.edit(NOT_CLEARED);
    expect(form.menus.at(-1)?.map((m) => [m.title, m.checked])).toEqual([
      [t("status.pending"), true],
      [t("status.cleared"), false],
      [t("status.planned"), false],
      [t("status.cancelled"), false],
    ]);
    form.menus.at(-1)?.[1]?.onClick();
    expect(form.field(STATUS)).toEqual([t("status.cleared")]);
    expect(form.preview()).toBe("2026-10-20 *");
    form.menu(t("status.cleared"), t("status.cancelled"));
    expect(form.field(STATUS)).toEqual([t("status.cancelled")]);
    expect(form.preview()).toBe("2026-10-20 #");
    form.menu(t("status.cancelled"), t("status.pending"));
    expect(form.field(STATUS)).toEqual([NOT_CLEARED]);
    expect(form.preview()).toBe("2026-10-20");
  });

  it("marks itself while the transaction has a status, under which no posting has its own", () => {
    const form = onDay(ledger(MAIN));
    const marked = (): boolean => form.el.one("hueke-form").classList.contains("is-marked");
    expect(marked()).toBe(false);
    form.menu(NOT_CLEARED, t("status.cleared"));
    expect(marked()).toBe(true);
    form.c.redraw();
    expect(marked()).toBe(true);
    form.menu(t("status.cleared"), t("status.pending"));
    expect(marked()).toBe(false);
  });

  it("writes the description, and comments at the end of the header or under it", () => {
    const form = onDay(ledger(MAIN));
    form.describe("Lunch");
    form.comment("with Amy");
    expect(form.preview()).toBe('2026-10-20 "Lunch"  ; with Amy');
    form.comment("with Amy\nin town");
    expect(form.preview()).toBe('2026-10-20 "Lunch"\n    ; with Amy\n    ; in town');
    form.comment("");
    expect(form.preview()).toBe('2026-10-20 "Lunch"');
    form.describe("");
    expect(form.preview()).toBe("2026-10-20");
  });

  const BODY = "    Expenses:Transport  300 NTD\n    Assets:Cash";

  it("has every comment of the header, and changes each where it is written", () => {
    const form = editing(`2026-10-11 "Taxi" ; night
    ; the ride home
${BODY}
`);
    expect(form.comments().value).toBe("night\nthe ride home");
    form.comment("early morning\nthe ride home");
    expect(form.preview()).toBe(`2026-10-11 "Taxi"  ; early morning\n    ; the ride home\n${BODY}`);
    form.comment("early morning");
    expect(form.preview()).toBe(`2026-10-11 "Taxi"  ; early morning\n${BODY}`);
  });

  it("writes the comment under a header that ends with metadata, before its other lines", () => {
    const form = editing(`2026-10-11 "Taxi" ;; plate: ABC
    ;; km: 12
${BODY}
`);
    expect(form.comments().value).toBe("");
    form.comment("night");
    expect(form.preview()).toBe(
      `2026-10-11 "Taxi"  ;; plate: ABC\n    ; night\n    ;; km: 12\n${BODY}`,
    );
    form.comment("");
    expect(form.preview()).toBe(`2026-10-11 "Taxi"  ;; plate: ABC\n    ;; km: 12\n${BODY}`);
  });

  it("keeps unchanged comments where they are written", () => {
    for (const header of [
      '2026-10-11 "Taxi"\n    ; night',
      '2026-10-11 "Taxi"  ;; plate: ABC\n    ; night\n    ; the ride home',
    ]) {
      const form = editing(`${header}\n${BODY}\n`);
      form.describe("Cab");
      form.comments().fire("change");
      expect(form.preview()).toBe(`${header.replace("Taxi", "Cab")}\n${BODY}`);
    }
  });

  it("writes the entities and tags chosen, found or new", async () => {
    const form = onDay(
      ledger(`${DECLARATIONS}
entity NAT

2026-10-11 * "Lunch" @NAT #food
    Expenses:Food    120 NTD
    Assets:Cash
`),
    );
    await form.choose(ADD_ENTITY, "NA", "AMY");
    await form.choose(ADD_PRIMARY, "trip");
    await form.choose(ADD_TAG, "foo", "travel");
    expect(form.field(ENTITIES, TAGS)).toEqual([
      "@NAT",
      "@AMY",
      ADD_ENTITY,
      "^trip×",
      "#food×",
      "#travel×",
    ]);
    expect(form.preview()).toBe("2026-10-20 @NAT @AMY ^trip #food #travel");
    form.remove("@NAT");
    form.remove("#food");
    expect(form.preview()).toBe("2026-10-20 @AMY ^trip #travel");
  });

  it("puts another entity or tag in the place of the one pressed", async () => {
    const form = onDay(ledger(MAIN));
    await form.choose(ADD_ENTITY, "NAT", "EVE");
    await form.choose(ADD_TAG, "food", "travel");
    form.search(form.edit("@NAT"), "AMY");
    form.search(form.edit("#food"), "home");
    expect(form.el.all("hueke-picker")).toEqual([]);
    expect(form.preview()).toBe("2026-10-20 @AMY @EVE #home #travel");
  });

  it("offers the same tags for both, with how often each is used, primary ones first", () => {
    const form = onDay(
      ledger(`${DECLARATIONS}
2026-10-11 "Lunch" #food #home
    Expenses:Food    120 NTD
    Assets:Cash

2026-10-12 "Dinner" ^trip #food
    Expenses:Food    300 NTD
    Assets:Cash
`),
    );
    const primary = t("tag.primary");
    // By name alone: the field gives the sign.
    expect(form.offers(ADD_PRIMARY)).toEqual([`trip ${primary} (1)`, "food (2)", "home (1)"]);
    expect(form.offers(ADD_TAG)).toEqual(["food (2)", "home (1)", `trip ${primary} (1)`]);
  });

  it("takes a tag typed with either sign in either field", async () => {
    const form = onDay(
      ledger(`${DECLARATIONS}
2026-10-11 "Lunch" ^trip #food
    Expenses:Food    120 NTD
    Assets:Cash
`),
    );
    await form.choose(ADD_PRIMARY, "#food");
    await form.choose(ADD_TAG, "^trip", "^new");
    expect(form.field(TAGS)).toEqual(["^food×", "#trip×", "#new×"]);
    expect(form.preview()).toBe("2026-10-20 ^food #trip #new");
  });

  it("writes once a tag typed again", async () => {
    const form = drawn(
      new TransactionForm({ mode: "edit", id: "t_taxi" }),
      ledger(`${DECLARATIONS}
2026-10-11 %t_taxi "Taxi" #travel #refund:t_old
    Expenses:Transport  300 NTD
    Assets:Cash

2026-10-01 %t_old "Old"
    Expenses:Transport  50 NTD
    Assets:Cash
`),
    );
    expect(form.field(TAGS)).toEqual(["#travel×", "#refund:t_old×"]);
    await form.choose(ADD_TAG, "refund:t_old");
    expect(form.preview().split("\n")[0]).toBe('2026-10-11 %t_taxi "Taxi" #travel #refund:t_old');
  });

  it.each(["t_lunch", "%t_lunch", "％ｔ_lunch"])("takes the ID %s", (typed) => {
    const form = onDay(ledger(MAIN));
    form.fill(ADD_ID, typed);
    expect(form.field(ID)).toEqual(["%t_lunch×"]);
    expect(form.preview()).toBe("2026-10-20 %t_lunch");
  });

  it("says under the ID why it cannot be one", async () => {
    const form = onDay(ledger(MAIN));
    form.fill(ADD_ID, "t!x");
    await paused();
    expect(form.problem(ID)).toContain("t!x");
  });
});

describe("TransactionForm metadata", () => {
  const BODY = "    Expenses:Transport  300 NTD\n    Assets:Cash";
  /** The form changing a transaction with this header. */
  const at = (header: string) => editing(`${header}\n${BODY}\n`);
  /** The header as it would be written, with the lines under it. */
  const head = (form: Form): string => form.preview().replace(`\n${BODY}`, "");

  it("adds metadata under the header, its key typed first, then its value", () => {
    const form = onDay(ledger(MAIN));
    expect(form.field(META)).toEqual([]);
    const { key, value } = form.meta(ADD_META);
    expect(focused(form.el)).toBe(key);
    key.type("ｐｌａｔｅ");
    key.fire("keydown", { key: "Enter" });
    // Enter goes on to the value, with the field still open.
    expect(focused(form.el)).toBe(value);
    value.type("ABC 123 ");
    value.fire("keydown", { key: "Enter" });
    expect(form.field(META)).toEqual(["plate: ABC 123×"]);
    setMeta(form, ADD_META, "km", "12");
    expect(form.field(META)).toEqual(["plate: ABC 123×", "km: 12×"]);
    expect(form.preview()).toBe("2026-10-20\n    ;; plate: ABC 123\n    ;; km: 12");
    expect(form.red()).toEqual([]);
  });

  it("lists the keys the ledger uses, then the values it gives the one chosen", () => {
    const form = onDay(
      ledger(`${DECLARATIONS}
2026-10-10 "Taxi" ;; plate: ABC
${BODY}

2026-10-11 "Taxi" ;; plate: DEF
    ;; km: 12
${BODY}

2026-10-12 "Taxi" ;; plate: DEF
${BODY}
`),
    );
    const { key, value } = form.meta(ADD_META);
    expect(listed(key)).toEqual(["plate(3)", "km(1)", "document"]);
    key.parent?.all("hueke-picker-row")[0]?.fire("click");
    expect(key.value).toBe("plate");
    expect(focused(form.el)).toBe(value);
    expect(listed(value)).toEqual(["DEF(2)", "ABC(1)"]);
    value.parent?.all("hueke-picker-row")[1]?.fire("click");
    expect(form.field(META)).toEqual(["plate: ABC×"]);
  });

  it("leaves nothing of one left without a key and a value", async () => {
    const form = onDay(ledger(MAIN));
    const { key } = form.meta(ADD_META);
    key.blur();
    await left();
    expect(form.field(META)).toEqual([]);
    expect(form.preview()).toBe("2026-10-20");
    setMeta(form, ADD_META, "plate", "ABC");
    setMeta(form, "plate: ABC", "", "");
    expect(form.field(META)).toEqual([]);
    expect(form.preview()).toBe("2026-10-20");
  });

  const WRITTEN = `2026-10-11 "Taxi"  ;; plate: ABC
    ; the ride home
    ;; km: 12
    ; by night`;

  it("shows the metadata written, apart from the comments", () => {
    const form = at(WRITTEN);
    expect(form.field(META)).toEqual(["plate: ABC×", "km: 12×"]);
    expect(form.comments().value).toBe("the ride home\nby night");
    expect(form.meta("km: 12").value.value).toBe("12");
    expect(head(form)).toBe(WRITTEN);
  });

  it.each<readonly [string, (form: Form) => void, string]>([
    [
      "changed at the header's end",
      (form) => {
        setMeta(form, "plate: ABC", "plate", "DEF");
      },
      WRITTEN.replace("ABC", "DEF"),
    ],
    [
      "changed under the header, its key too",
      (form) => {
        setMeta(form, "km: 12", "miles", "7");
      },
      WRITTEN.replace("km: 12", "miles: 7"),
    ],
    [
      "taken away at the header's end",
      (form) => {
        form.remove("plate: ABC");
      },
      WRITTEN.replace("  ;; plate: ABC", ""),
    ],
    [
      "taken away under the header",
      (form) => {
        form.remove("km: 12");
      },
      WRITTEN.replace("    ;; km: 12\n", ""),
    ],
    [
      "added under what is written there",
      (form) => {
        setMeta(form, ADD_META, "note", "late");
      },
      `${WRITTEN}\n    ;; note: late`,
    ],
  ])("keeps the rest in its place with metadata %s", (_what, change, written) => {
    const form = at(WRITTEN);
    change(form);
    expect(head(form)).toBe(written);
  });

  it("is written with a comment that comes, changes or goes", () => {
    const added = at('2026-10-11 "Taxi"  ;; plate: ABC\n    ;; km: 12');
    added.comment("night");
    setMeta(added, "plate: ABC", "plate", "DEF");
    expect(head(added)).toBe('2026-10-11 "Taxi"  ;; plate: DEF\n    ; night\n    ;; km: 12');
    // With no metadata at the header's end, the comment is there.
    added.remove("plate: DEF");
    expect(head(added)).toBe('2026-10-11 "Taxi"  ; night\n    ;; km: 12');

    const changed = at('2026-10-11 "Taxi"  ; night\n    ;; km: 12');
    changed.comment("morning");
    setMeta(changed, ADD_META, "plate", "ABC");
    expect(head(changed)).toBe('2026-10-11 "Taxi"  ; morning\n    ;; km: 12\n    ;; plate: ABC');
    changed.comment("");
    expect(head(changed)).toBe('2026-10-11 "Taxi"\n    ;; km: 12\n    ;; plate: ABC');

    const fresh = onDay(ledger(MAIN));
    setMeta(fresh, ADD_META, "plate", "ABC");
    fresh.comment("night");
    expect(fresh.preview()).toBe("2026-10-20  ; night\n    ;; plate: ABC");
  });

  it("says in red that a key cannot be written, until it can", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    setMeta(form, ADD_META, "two words", "x");
    await paused();
    expect(form.problem(META)).toBe(t("form.meta.badKey"));
    setMeta(form, "two words: x", "", "x");
    await paused();
    expect(form.problem(META)).toBe(t("form.meta.badKey"));
    setMeta(form, ": x", "words", "x");
    await paused();
    expect(form.problem(META)).toBe("");
  });

  it("counts as something to write by itself", async () => {
    const form = onDay(ledger(MAIN));
    expect(form.button().disabled).toBe(true);
    setMeta(form, ADD_META, "plate", "ABC");
    expect(form.button().disabled).toBe(false);
    await form.write();
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toContain(
      "\n2026-10-20\n    ;; plate: ABC\n",
    );
  });

  const LINES = `2026-10-11 "Taxi"
    ;; BankText: TAXI 01
    ;;    ABC 123
    ;;    TAIPEI`;

  it("keeps the lines of a value written over several", () => {
    const form = at(LINES);
    const chip = "BankText: TAXI 01\nABC 123\nTAIPEI";
    expect(form.field(META)).toEqual([`${chip}×`]);
    const opened = form.meta(chip);
    expect(opened.value.tagName).toBe("textarea");
    expect(opened.value.value).toBe("TAXI 01\nABC 123\nTAIPEI");
    // Enter starts another line, so only Escape ends it.
    opened.value.fire("keydown", { key: "Enter" });
    expect(form.el.one("hueke-form-meta-value")).toBe(opened.value);
    opened.value.fire("keydown", { key: "Escape" });
    expect(head(form)).toBe(LINES);
    const again = form.meta(chip);
    again.value.type("TAXI 01\nDEF 456\nTAIPEI");
    again.value.fire("keydown", { key: "Escape" });
    expect(head(form)).toBe(LINES.replace("ABC 123", "DEF 456"));
  });
});

/** A ledger whose commodity is also written `NT$180` and `180元`, with a root of its own. */
const ALIASED = `option timezone Asia/Taipei

account-root Bank asset

commodity NTD
    precision 0
    alias NT$ prefix
    alias 元 suffix

account Assets:Cash
    primary NTD
`;

describe("Forms in the ledger's notation", () => {
  it("colours the preview as the editor does, and the values as cards have them", () => {
    const form = editing(`2026-10-12T09:00[Asia/Tokyo]=2026-11 * "Taxi" @NAT ^trip #food ; night
    Expenses:Transport    300 NTD
    Assets:Cash          -300 NTD
`);
    const coloured = (el: FakeElement): string[] =>
      ["mark", "string", "entity", "tag", "comment", "number", "time"].filter(
        (kind) => el.all(`hueke-tok-${kind}`).length > 0,
      );
    const preview = form.el.one("hueke-form-preview");
    expect(coloured(preview)).toEqual(expect.arrayContaining(["mark", "string", "entity", "tag"]));
    for (const part of form.el.one("hueke-form").children)
      if (part instanceof FakeElement && !part.contains(preview))
        expect(coloured(part)).toEqual([]);
    // As on a card: an entity's chip, the primary tag's, red below zero, the commodity small.
    expect(form.chip("@NAT").classList.contains("hueke-entity")).toBe(true);
    expect(form.chip("^trip").classList.contains("hueke-primary-tag")).toBe(true);
    expect(form.chip("-300 NTD").all("hueke-negative")).toHaveLength(1);
    expect(form.chip("300 NTD").all("hueke-negative")).toEqual([]);
    expect(form.chip("300 NTD").one("hueke-unit").textContent).toBe("NTD");
  });

  it("has before each account the dot of its type, as accounts have anywhere", () => {
    const dots = (el: FakeElement): string[] =>
      el
        .all("hueke-chip")
        .flatMap((x) =>
          x.all("hueke-tree-marker").map((dot) => `${dot.className} ${x.textContent}`),
        );
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.add("Expenses:Transport", "300");
    // One the ledger does not have yet is of the type of its root.
    form.add("Bank:Savings", "5");
    expect(dots(form.el.one("hueke-form-body"))).toEqual([
      "hueke-tree-marker hueke-type-asset Assets:Cash",
      "hueke-tree-marker hueke-type-expense Expenses:Transport",
      "hueke-tree-marker hueke-type-asset Bank:Savings",
    ]);
    const balance = drawn(
      new BalanceForm({
        account: "Assets:Cash",
        day: "2026-10-31",
        amount: { value: "1", commodity: "NTD" },
      }),
      ledger(MAIN),
    );
    expect(dots(balance.el)).toEqual(["hueke-tree-marker hueke-type-asset Assets:Cash"]);
  });

  it.each([
    // With the ledger's quotes or without; in quotes, with the escapes the ledger has there.
    ["Lunch", "Lunch", '"Lunch"'],
    ['"Lunch"', "Lunch", '"Lunch"'],
    ['say "hi"', 'say "hi"', '"say \\"hi\\""'],
    ['"C:\\\\new \\"x\\""', 'C:\\new "x"', '"C:\\\\new \\"x\\""'],
    // Taken off only where they are one pair.
    ['"Hi" and "bye"', '"Hi" and "bye"', '"\\"Hi\\" and \\"bye\\""'],
  ])("takes the description %s", (typed, shown, written) => {
    const form = onDay(ledger(MAIN));
    form.describe(typed);
    expect(form.title().value).toBe(shown);
    expect(form.preview()).toBe(`2026-10-20 ${written}`);
    // Drawn again and left as it is, it stays.
    form.c.redraw();
    expect(form.title().value).toBe(shown);
    form.title().fire("change");
    expect(form.preview()).toBe(`2026-10-20 ${written}`);
  });

  it.each(["night", "; night", ";night", "；night"])("takes the comment %s", (typed) => {
    const form = onDay(ledger(MAIN));
    form.comment(typed);
    expect(form.comments().value).toBe("night");
    expect(form.preview()).toBe("2026-10-20  ; night");
  });

  it("takes entities and tags with their signs or without, full-width too", async () => {
    const form = onDay(
      ledger(`${DECLARATIONS}
2026-10-11 * "Lunch" @NAT #food
    Expenses:Food    120 NTD
    Assets:Cash
`),
    );
    // Those of the ledger are found by what they are written as, the rest are new.
    await form.choose(ADD_ENTITY, "@NAT", "＠ＡＭＹ");
    await form.choose(ADD_PRIMARY, "^trip");
    await form.choose(ADD_TAG, "#food", "＃２０２６", "travel");
    expect(form.preview()).toBe("2026-10-20 @NAT @AMY ^trip #food #2026 #travel");
  });

  it("splits an amount typed with its commodity, and takes full-width digits", () => {
    const form = onDay(ledger(ALIASED), "Assets:Cash");
    const now = (): string | undefined => form.postings()[0]?.[1];
    form.edit(ADD_AMOUNT);
    const number = form.posting(0).one("hueke-form-number");
    number.type("180 USD");
    expect(form.posting(0).one("hueke-form-commodity").value).toBe("USD");
    number.fire("keydown", { key: "Enter" });
    expect(now()).toBe("180 USD×");
    form.amount(0, "-１８０", "ＮＴＤ");
    expect(now()).toBe("-180 NTD×");
    form.amount(0, "(1000/3) NTD");
    expect(now()).toBe("(1000⁄3) NTD×");
    // A slip corrected leaves nothing in the commodity.
    form.edit("(1000⁄3) NTD");
    for (const text of ["18o", "18", "180"]) form.posting(0).one("hueke-form-number").type(text);
    form.amount(0, "180");
    expect(now()).toBe("180 NTD×");
    form.dates()[0]?.type("２０２６-１０-２１");
    expect(form.preview()).toBe("2026-10-21\n    Assets:Cash  180 NTD");
  });

  describe("changing a transaction", () => {
    const HEAD = `2026-10-11 * %t_taxi "say \\"hi\\" at C:\\\\new" @NAT @AMY ^trip #refund:t_old #food  ; "the" #ride; home`;
    const text = `${DECLARATIONS}
${HEAD}
    Expenses:Transport  300 NTD
    Assets:Cash

2026-10-01 * %t_old "Old"
    Expenses:Transport    50 NTD
    Assets:Cash
`;
    const edit = () => drawn(new TransactionForm({ mode: "edit", id: "t_taxi" }), ledger(text));
    const head = (form: Form): string => form.preview().split("\n")[0] ?? "";

    it("writes its header exactly as it was while another part changes", async () => {
      expect(check(ledger(text)).filter((d) => d.severity === "error")).toEqual([]);
      const form = edit();
      expect(form.red()).toEqual([]);
      form.amount(0, "350");
      await form.write();
      expect(after(form.written[0]?.edits ?? [], "main.hueke")).toBe(
        text.replace("300 NTD", "350 NTD"),
      );
    });

    it("writes its header as it was once fields were opened and left as they are", async () => {
      const form = edit();
      for (const chip of ["Expenses:Transport", "^trip", "@NAT", "#food", ADD_ENTITY, ADD_TAG])
        await form.choose(chip);
      form.edit("%t_taxi").tags("input")[0]?.fire("keydown", { key: "Enter" });
      for (const field of [form.title(), form.comments()]) {
        field.focus();
        field.fire("change");
        field.blur();
      }
      expect(head(form)).toBe(HEAD);
    });

    it.each(['"Lunch "', '" Lunch"', '""'])(
      "keeps the description %s as written, in a change and in a copy",
      (description) => {
        const hueke = ledger(`${DECLARATIONS}
2026-10-11 %t_lunch ${description} @NAT
    Expenses:Food    120 NTD
    Assets:Cash
`);
        const change = drawn(new TransactionForm({ mode: "edit", id: "t_lunch" }), hueke);
        change.amount(0, "130");
        expect(head(change)).toBe(`2026-10-11 %t_lunch ${description} @NAT`);
        const copy = drawn(new TransactionForm({ mode: "copy", id: "t_lunch" }), hueke);
        expect(head(copy).endsWith(` ${description} @NAT`)).toBe(true);
      },
    );

    it("changes the description or the comment alone", () => {
      const form = edit();
      expect(form.title().value).toBe('say "hi" at C:\\new');
      form.describe("Cab");
      expect(head(form)).toBe(HEAD.replace(/"say.*new"/, '"Cab"'));
      expect(form.comments().value).toBe('"the" #ride; home');
      form.comment("night");
      expect(head(form)).toBe(
        '2026-10-11 * %t_taxi "Cab" @NAT @AMY ^trip #refund:t_old #food  ; night',
      );
    });
  });
});

describe("Forms saying what cannot be read", () => {
  it("says it under the posting once typing pauses, and marks it", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.add("Expenses:Food", "120");
    form.amount(0, "abc");
    // Half-typed is no mistake yet.
    expect(form.problems()).toEqual(["", ""]);
    await paused();
    const [why] = form.problems();
    expect(why).toContain("abc");
    expect(form.problems()).toEqual([why, ""]);
    expect(form.posting(0).classList.contains("has-problem")).toBe(true);
    expect(form.posting(1).classList.contains("has-problem")).toBe(false);
    // Said once: not above the buttons too.
    expect(form.refused()).toBe("");
    form.amount(0, "-120");
    await paused();
    expect(form.red()).toEqual([]);
  });

  it("says it as the form is drawn again, without a pause", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.amount(0, "abc");
    await paused();
    form.c.redraw();
    expect(form.problems()[0]).toContain("abc");
  });

  it("says nothing of an amount left empty, or an account still to come", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.add("Expenses:Food");
    await paused();
    expect(form.red()).toEqual([]);
  });

  it("says above the buttons what no field says, and takes it back once it can be read", async () => {
    const form = onDay(ledger(MAIN));
    form.describe("Lunch");
    // Without a date, there is nothing in the field to read.
    form.dates()[0]?.type("");
    expect(form.refused()).toBe("");
    await paused();
    expect(form.refused()).not.toBe("");
    expect(form.red()).toEqual([form.refused()]);
    form.dates()[0]?.type("2026-10-20");
    // At once: it is not said longer than it is so.
    expect(form.refused()).toBe("");
  });

  it("says why above the buttons when asked to write, and writes nothing", async () => {
    const form = onDay(ledger(MAIN), "Assets:Cash");
    form.amount(0, "abc");
    expect(form.button().disabled).toBe(false);
    form.press();
    await settle();
    expect(form.written).toEqual([]);
    expect(form.flow()).toContain("abc");
    // Asked for, the answer is there though the posting says it too.
    expect(form.problems()[0]).toContain("abc");
    expect(form.refused()).toBe("");
    form.amount(0, "-120");
    expect(form.flow()).toBe("");
  });

  it("offers no new entity, tag or account that cannot be written so", () => {
    const problem = (chip: string, typed: string): string => {
      const form = onDay(ledger(MAIN));
      const box = form.edit(chip);
      form.search(box, typed);
      expect(box.all("hueke-picker-new")).toEqual([]);
      expect(form.preview()).toBe("2026-10-20");
      return box.one("hueke-picker-problem").textContent;
    };
    expect(problem(ADD_PRIMARY, "trip food")).toBe(t("form.noSpaces"));
    expect(problem(ADD_TAG, "#tr!p")).toContain("tr!p");
    expect(problem(ADD_ENTITY, "N,AT")).toContain("N,AT");
    // Core would take the end of it for a comment.
    expect(problem(ADD_ENTITY, "N;AT")).toBe(t("form.unreadable"));
    expect(problem(ADD_TAG, "tr;ip")).toBe(t("form.unreadable"));
    expect(problem(ADD_ACCOUNT, "Assets::X")).toContain("Assets::X");
  });

  it("adds a tag that names a record, and checks that it does before writing", async () => {
    const form = onDay(ledger(MAIN));
    await form.choose(ADD_TAG, "#refund:t_taxi", "shared:trip");
    await paused();
    expect(form.field(TAGS)).toEqual(["#refund:t_taxi×", "#shared:trip×"]);
    expect(form.red()).toEqual([]);
    expect(form.preview()).toBe("2026-10-20 #refund:t_taxi #shared:trip");
    // The ledger has the taxi, and no group ledger named trip.
    form.press();
    await settle();
    expect(form.written).toEqual([]);
    expect(form.flow()).toContain("#shared:trip");
    expect(form.flow()).not.toContain("#refund:t_taxi");
    form.remove("#shared:trip");
    await form.write();
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toContain(
      "\n2026-10-20 #refund:t_taxi\n",
    );
  });

  it("reads an amount typed with a prefix alias, and refuses a sum without parentheses", async () => {
    const form = onDay(ledger(ALIASED), "Assets:Cash");
    form.amount(0, "NT$180");
    await paused();
    expect(form.postings()[0]).toEqual(["Assets:Cash", "NT$180×"]);
    expect(form.red()).toEqual([]);
    expect(form.preview()).toBe("2026-10-20\n    Assets:Cash  180 NTD");
    form.amount(0, "1000/3", "NTD");
    await paused();
    expect(form.postings()[0]).toEqual(["Assets:Cash", "1000⁄3 NTD×"]);
    expect(form.problems()[0]).not.toBe("");
  });

  it("knows the aliases and roots the ledger's root declares", async () => {
    const hueke = ledger(`${ALIASED}
2026-10-11 "Taxi"
    Expenses:Transport    NT$300
    Expenses:Food    180元
    Bank:Savings
`);
    const form = drawn(new TransactionForm({ mode: "edit", id: "~1" }), hueke);
    expect(form.postings().map((p) => p[1])).toEqual(["300 NTD×", "180 元×", "-480 NTD×"]);
    expect(form.red()).toEqual([]);
    form.amount(0, "350元");
    form.amount(2, "-530", "元");
    await paused();
    expect(form.red()).toEqual([]);
    expect(form.preview()).toContain("Bank:Savings");
  });

  it("reads amounts in the ledger's decimal mark", async () => {
    const form = onDay(ledger(`option decimal-mark ,\n${MAIN}`), "Assets:Cash");
    form.amount(0, "1.234,5", "USD");
    await paused();
    expect(form.red()).toEqual([]);
  });

  it("says it under the account's name, once it has ended", async () => {
    const form = drawn(new AccountForm({ parent: "Assets" }), ledger(MAIN));
    const name = t("accountForm.name");
    const input = form.el.one("hueke-form-name");
    await paused();
    expect(form.red()).toEqual([]);
    input.type("Assets:My Bank");
    await paused();
    expect(form.problem(name)).toBe(t("form.noSpaces"));
    input.type("Assets::Bank");
    await paused();
    expect(form.problem(name)).toContain("Assets::Bank");
    input.type("Assets:Bank");
    await paused();
    expect(form.red()).toEqual([]);
  });

  it("says it in the list of an account's primary commodity, which takes none such", async () => {
    const form = drawn(new AccountForm({ parent: "Assets" }), ledger(MAIN));
    const field = t("accountInfo.primary");
    form.el.one("hueke-form-name").type("Savings");
    const box = form.edit(addText(field));
    form.search(box, "a b");
    expect(box.one("hueke-picker-problem").textContent).not.toBe("");
    form.search(box, "USD");
    await paused();
    expect(form.field(field)).toEqual(["USD×"]);
    expect(form.red()).toEqual([]);
  });

  it("lists the accounts there are once a new account's name is typed, not before", () => {
    const form = drawn(new AccountForm({ parent: "Assets" }), ledger(MAIN));
    const input = form.el.one("hueke-form-name");
    const drop = form.el.one("hueke-picker-drop");
    const rows = (): (string | undefined)[] =>
      form.el.all("hueke-picker-row").map((r) => r.dataset.id);
    expect(focused(form.el)).toBe(input);
    input.fire("click");
    expect(drop.hidden).toBe(true);
    input.type("cash");
    expect(drop.hidden).toBe(false);
    // Those under the parent, named from it.
    expect(rows()).toEqual(["Cash"]);
    // Escape closes the list, not the dialog, and what was typed stays.
    input.fire("keydown", { key: "Escape" });
    expect(drop.hidden).toBe(true);
    expect(input.value).toBe("cash");
    input.type("Cash");
    expect(drop.hidden).toBe(true);
    input.type("cash");
    form.el.one("hueke-picker-row").fire("click");
    expect(input.value).toBe("Cash");
  });

  it("says nothing of a Balance the rest of the ledger would break", async () => {
    const amount = { value: "1", commodity: "NTD" };
    const form = drawn(
      new BalanceForm({ account: "Assets:Cash", day: "2026-10-31", amount }),
      ledger(MAIN),
    );
    expect(form.red()).toEqual([]);
    // Its amount taken away, only the whole cannot be written.
    form.remove("1 NTD");
    await paused();
    expect(form.refused()).not.toBe("");
    expect(form.red()).toEqual([form.refused()]);

    const account = drawn(new AccountForm({}), ledger(MAIN));
    account.el.one("hueke-form-name").type("Assets:Savings");
    account.edit(addText(t("accountForm.opening")));
    account.onlyAmount("5000");
    await paused();
    expect(account.red()).toEqual([]);
    account.dates()[0]?.type("2026-13-31");
    await paused();
    expect(account.red()).toHaveLength(1);
    expect(account.red()[0]).toContain("2026-13-31");
  });

  it("says it under the account and the amount of a Balance", async () => {
    const amount = { value: "1", commodity: "NTD" };
    const form = drawn(
      new BalanceForm({ account: "Assets:Cash", day: "2026-10-31", amount }),
      ledger(MAIN),
    );
    expect(form.problem(t("page.tab.account"))).toBe("");
    expect(form.problem(t("col.amount"))).toBe("");
    form.onlyAmount("abc");
    form.dates()[0]?.type("2026-13-31");
    await paused();
    expect(form.problem(t("col.amount"))).toContain("abc");
    expect(form.problem(TIME)).toContain("2026-13-31");
  });
});

describe("TransactionForm on a touch screen", () => {
  const onTouch = () =>
    drawn(new TransactionForm({ mode: "new", day: "2026-10-20" }), ledger(MAIN), {}, true);

  it("searches in a sheet, named after the field", () => {
    const form = onTouch();
    const { body } = form.el.ownerDocument;
    const sheets: string[] = [];
    for (const chip of [ADD_ENTITY, ADD_PRIMARY, ADD_TAG, ADD_ACCOUNT]) {
      form.edit(chip);
      const sheet = body.one("hueke-sheet-picker");
      sheets.push(sheet.one("hueke-sheet-title").textContent);
      expect(form.el.all("hueke-picker")).toEqual([]);
      sheet.one("hueke-sheet-head").tags("button")[0]?.fire("click");
      expect(body.all("hueke-sheet")).toEqual([]);
    }
    expect(sheets).toEqual([ENTITIES, t("transaction.primaryTag"), TAGS, t("page.tab.account")]);
  });

  it("asks for nothing more once an account is chosen, and for its amount when pressed", () => {
    const form = onTouch();
    const { body } = form.el.ownerDocument;
    form.edit(ADD_ACCOUNT);
    form.search(body.one("hueke-sheet"), "Expenses:Transport");
    // The keyboard goes with the sheet, and comes back when asked for.
    expect(body.all("hueke-sheet")).toEqual([]);
    expect(form.postings()[0]).toEqual(["Expenses:Transport", ADD_AMOUNT]);
    form.posting(0).one("hueke-form-amount").one("hueke-chip-edit").fire("click");
    // In a sheet named after the account, the chip still there behind it.
    expect(body.one("hueke-sheet-title").textContent).toBe("Expenses:Transport");
    expect(form.postings()[0]).toEqual(["Expenses:Transport", ADD_AMOUNT]);
    const number = body.one("hueke-form-number");
    expect(focused(form.el)).toBe(number);
    expect(body.one("hueke-form-commodity").value).toBe("NTD");
    number.type("300");
    number.fire("keydown", { key: "Enter" });
    expect(body.all("hueke-sheet")).toEqual([]);
    expect(form.postings()[0]).toEqual(["Expenses:Transport", "300 NTD×"]);
  });

  it("types the description where it is, and other texts in a sheet", () => {
    const form = onTouch();
    const { body } = form.el.ownerDocument;
    form.title().focus();
    form.describe("Taxi");
    form.comments().focus();
    form.comment("night");
    expect(body.all("hueke-sheet")).toEqual([]);
    expect(form.preview()).toContain('"Taxi"  ; night');
    // A posting's comments too, as the transaction's are.
    form.note(0).focus();
    form.note(0).type("by card");
    expect(body.all("hueke-sheet")).toEqual([]);
    for (const [chip, title] of [
      [ADD_ID, ID],
      [addText(t("transaction.cost")), t("transaction.cost")],
      [addText(t("transaction.effective")), t("transaction.effective")],
      [addText(t("transaction.breakdown")), t("transaction.breakdown")],
    ] as const) {
      form.edit(chip);
      expect(body.all("hueke-sheet")[0]?.one("hueke-sheet-title").textContent).toBe(title);
      while (body.all("hueke-sheet").length > 0)
        body.all("hueke-sheet-cover").at(-1)?.fire("click");
    }
  });

  it("takes the accounting time away again when its sheet is closed without one", async () => {
    const form = onTouch();
    const { body } = form.el.ownerDocument;
    const line = (): string => (form.preview().split("\n")[0] ?? "").replace(/T\d\d:\d\d/, "");
    const shut = (): void => {
      body.one("hueke-sheet-cover").fire("click");
    };
    for (let i = 0; i < 2; i++) {
      form.edit(ADD_ACCOUNTING);
      expect(body.one("hueke-sheet-title").textContent).toBe(ACCOUNTING);
      expect(form.names()).toContain(ACCOUNTING);
      await left();
      shut();
      expect(body.all("hueke-sheet")).toEqual([]);
      expect(form.names()).not.toContain(ACCOUNTING);
      expect(form.field(TX_TIME)).toContain(ADD_ACCOUNTING);
      expect(line()).toBe("2026-10-20");
    }
    form.edit(ADD_ACCOUNTING);
    body
      .one("hueke-sheet")
      .tags("button")
      .find((b) => b.dataset.value === today())
      ?.fire("click");
    expect(body.all("hueke-sheet")).toEqual([]);
    expect(form.dates().map((x) => x.value)).toEqual(["2026-10-20", today()]);
    expect(line()).toBe(`2026-10-20=${today()}`);
    // Opened again and left as it is, it stays; emptied, it goes.
    form.dates()[1]?.fire("click");
    shut();
    expect(line()).toBe(`2026-10-20=${today()}`);
    form.dates()[1]?.fire("click");
    body.one("hueke-sheet").tags("input")[0]?.type("");
    shut();
    expect(line()).toBe("2026-10-20");
    expect(form.names()).not.toContain(ACCOUNTING);
  });

  it("types metadata in a sheet", () => {
    const form = onTouch();
    const { body } = form.el.ownerDocument;
    form.edit(ADD_META);
    expect(body.one("hueke-sheet-title").textContent).toBe(META);
    const key = body.one("hueke-form-meta-key");
    expect(focused(form.el)).toBe(key);
    key.type("plate");
    key.fire("keydown", { key: "Enter" });
    expect(body.all("hueke-sheet")).toHaveLength(1);
    body.one("hueke-form-meta-value").type("ABC");
    body.one("hueke-sheet").tags("button").at(-1)?.fire("click");
    expect(body.all("hueke-sheet")).toEqual([]);
    expect(form.field(META)).toEqual(["plate: ABC×"]);
    // Closed with nothing in it, there is nothing.
    form.edit(ADD_META);
    body.one("hueke-sheet-cover").fire("click");
    expect(form.field(META)).toEqual(["plate: ABC×"]);
  });
});

describe("AccountForm", () => {
  const PLAIN = `${DECLARATIONS}
2026-10-11 * "Lunch"
    Expenses:Food    120 NTD
    Assets:Cash
`;
  const ADD_OPENING = addText(t("accountForm.opening"));
  const ADD_PAD_ACCOUNT = addText(t("options.padAccount"));

  it("starts under the account it is given, and previews the declaration", () => {
    const form = drawn(new AccountForm({ parent: "Assets" }), ledger(PLAIN));
    const name = form.el.one("hueke-form-name");
    expect(form.field(t("accountForm.parent"))).toEqual(["Assets×"]);
    expect(name.value).toBe("");
    expect(focused(form.el)).toBe(name);
    name.type("Savings");
    form.fill(addText(t("entity.displayName")), "Savings");
    form.fill(addText(t("accountInfo.primary")), "USD");
    form.menu(addText(t("accountInfo.obligation")), t("accountInfo.obligation.receivable"));
    expect(form.field(t("entity.displayName"))).toEqual(["Savings×"]);
    expect(form.field(t("accountInfo.primary"))).toEqual(["USD×"]);
    expect(form.field(t("accountInfo.obligation"))).toEqual([
      `${t("accountInfo.obligation.receivable")}×`,
    ]);
    expect(form.preview()).toBe(
      "account Assets:Savings\n    display-name Savings\n    obligation receivable\n    primary USD",
    );
    expect(form.hint()).toBe("");
  });

  it("starts with the name it is given, such as one typed where an account is chosen", () => {
    const form = drawn(new AccountForm({ name: "Assets:Savings" }), ledger(PLAIN));
    // Split at the deepest account the ledger has.
    expect(form.field(t("accountForm.parent"))).toEqual(["Assets×"]);
    expect(form.el.one("hueke-form-name").value).toBe("Savings");
    expect(form.preview()).toBe("account Assets:Savings");
    expect(form.button().disabled).toBe(false);
  });

  it("writes nothing until the account has a name", () => {
    const form = drawn(new AccountForm({ parent: "Assets" }), ledger(PLAIN));
    expect(form.button().disabled).toBe(true);
    expect(form.flow()).toBe("");
    form.el.one("hueke-form-name").type("Savings");
    expect(form.button().disabled).toBe(false);
    form.el.one("hueke-form-name").type("");
    expect(form.button().disabled).toBe(true);
    expect(form.flow()).toBe("");
  });

  it("adds an opening Balance once asked for, padded from the account chosen", () => {
    const form = drawn(new AccountForm({ parent: "Assets" }), ledger(PLAIN));
    form.el.one("hueke-form-name").type("Savings");
    expect(form.dates()).toEqual([]);
    form.edit(ADD_OPENING);
    expect(form.dates().map((x) => x.value)).toEqual([today()]);
    // The amount is what is typed next, in the report commodity.
    const number = form.el.one("hueke-form-number");
    expect(focused(form.el)).toBe(number);
    expect(form.el.one("hueke-form-commodity").value).toBe("NTD");
    // Without an amount there is no Balance yet.
    expect(form.preview()).toBe("account Assets:Savings");
    form.dates()[0]?.type("2026-10-01");
    form.onlyAmount("5000");
    expect(form.preview()).toBe(
      "account Assets:Savings\n\n2026-10-01 balance Assets:Savings 5,000 NTD pad",
    );
    form.search(form.edit(ADD_PAD_ACCOUNT), "Equity:Opening");
    expect(form.preview()).toBe(
      "account Assets:Savings\n\n2026-10-01 balance Assets:Savings 5,000 NTD pad -> Equity:Opening",
    );
    form.remove(t("accountForm.opening"));
    expect(form.dates()).toEqual([]);
    expect(form.preview()).toBe("account Assets:Savings");
    // Offered again, after the billing cycle.
    expect(chipsOf(form.el).slice(-2)).toEqual([addText(t("accountInfo.statement")), ADD_OPENING]);
  });

  it("writes the records to the root", async () => {
    const form = drawn(new AccountForm({}), withPart(PLAIN), { transactionFile: "part.hueke" });
    // The file is told, not asked: declarations take effect in the root alone.
    const file = form.el.one("hueke-form-file");
    expect(file.textContent).toBe(t("form.writeTo", { file: "main.hueke" }));
    file.fire("click");
    expect(form.menus).toEqual([]);
    expect(form.el.one("hueke-form-name").value).toBe("");
    form.el.one("hueke-form-name").type("Assets:Savings");
    form.edit(ADD_OPENING);
    form.dates()[0]?.type("2026-10-01");
    form.onlyAmount("5000");
    // Without a pad account, here or in the ledger, the check finds the pad has none.
    form.press();
    await settle();
    expect(form.written).toEqual([]);
    expect(form.flow()).toContain("balance.missing-pad-account");
    expect(form.button().textContent).toBe(t("write.anyway"));
    form.search(form.edit(ADD_PAD_ACCOUNT), "Equity:Opening");
    expect(form.button().textContent).toBe(t("form.write"));
    form.press();
    await settle();
    expect(form.written[0]?.edits.map((e) => e.path)).toEqual(["main.hueke"]);
    const written = after(form.written[0]?.edits ?? [], "main.hueke") ?? "";
    expect(written).toContain(
      "account Assets:Savings\n\n2026-10-01 balance Assets:Savings 5,000 NTD pad -> Equity:Opening\n",
    );
    expect(form.counts.closed).toBe(1);
  });

  it("says when the account is there already", () => {
    const form = drawn(new AccountForm({ parent: "Assets" }), ledger(PLAIN));
    form.el.one("hueke-form-name").type("Cash");
    expect(form.hint()).toBe(t("accountForm.exists", { name: "Assets:Cash" }));
  });

  it("declares an account the ledger only uses, under the one above it", () => {
    const deep = PLAIN.replace("Expenses:Food ", "Expenses:Food:Lunch ");
    for (const [text, parent, name] of [
      [PLAIN, "Expenses", "Food"],
      [deep, "Expenses:Food", "Lunch"],
    ] as const) {
      const form = drawn(new AccountForm({ name: `${parent}:${name}` }), ledger(text));
      expect(form.field(t("accountForm.parent"))).toEqual([`${parent}×`]);
      expect(form.el.one("hueke-form-name").value).toBe(name);
      expect(form.hint()).toBe("");
      expect(form.preview()).toBe(`account ${parent}:${name}`);
    }
  });
});

describe("AccountForm billing cycle", () => {
  const CYCLE = t("accountInfo.statement");
  const FIRST = t("accountForm.cycle.first");
  const EVERY = t("ruleForm.every");
  const DUE = t("statement.col.due");

  /** The form of a new card with its billing cycle asked for, closing on the 25th. */
  function card(name = "Card") {
    const form = drawn(new AccountForm({ parent: "Liabilities" }), ledger(DECLARATIONS));
    form.el.one("hueke-form-name").type(name);
    form.edit(addText(CYCLE));
    const count = (label: string): FakeElement => {
      const found = form.el
        .all("hueke-form-count")
        .find((x) => x.getAttribute("aria-label") === label);
      if (!found) throw new Error(`no field ${label}`);
      return found;
    };
    return { form, count };
  }

  const dated = (form: Form): void => {
    form.dates()[0]?.type("2026-10-25");
  };

  it("starts today, each month, named as the account, with nothing due", () => {
    const { form } = card();
    expect(form.dates().map((x) => x.value)).toEqual([today()]);
    expect(form.field(t("transaction.id"))).toEqual(["%Card×"]);
    dated(form);
    expect(form.preview()).toBe(
      [
        "account Liabilities:Card %Card",
        "    statement",
        "        from 2026-10-25",
        "        every 1 month",
      ].join("\n"),
    );
  });

  it("writes how it repeats, and when it is due", () => {
    const { form, count } = card();
    dated(form);
    count(EVERY).type("2");
    form.menu(t("cycle.unit.month"), t("cycle.unit.week"));
    form.menu(t("accountForm.due.none"), t("accountForm.due.days"));
    count(t("accountForm.due.days")).type("16");
    expect(form.preview()).toContain("        every 2 week\n        due +16 days");
    form.menu(t("accountForm.due.days"), t("accountForm.due.month"));
    count(t("accountForm.due.month")).type("10");
    expect(form.preview()).toContain("        due next-month 10");
    form.menu(t("accountForm.due.month"), t("accountForm.due.none"));
    expect(form.preview()).not.toContain("due");
  });

  it("waits for what is empty, and says what Core cannot read", async () => {
    const { form, count } = card();
    dated(form);
    form.menu(t("accountForm.due.none"), t("accountForm.due.month"));
    await paused();
    expect(form.button().disabled).toBe(true);
    expect(form.red()).toEqual([]);
    count(t("accountForm.due.month")).type("32");
    await paused();
    expect(form.red()).toHaveLength(1);
    count(t("accountForm.due.month")).type("31");
    await paused();
    expect(form.red()).toEqual([]);
    expect(form.button().disabled).toBe(false);
  });

  it("goes as a whole with its ×, the ID with it", () => {
    const { form } = card();
    form.remove(CYCLE);
    expect(form.dates()).toEqual([]);
    expect(form.preview()).toBe("account Liabilities:Card");
    expect(form.names()).not.toContain(FIRST);
    expect(form.names()).not.toContain(DUE);
  });

  it("writes an account that Core gives the cycle", async () => {
    const { form, count } = card();
    dated(form);
    form.menu(t("accountForm.due.none"), t("accountForm.due.days"));
    count(t("accountForm.due.days")).type("16");
    await form.write();
    const text = after(form.written[0]?.edits ?? [], "main.hueke") ?? "";
    const next = ledger(text);
    expect(check(next).filter((d) => d.severity === "error")).toEqual([]);
    const account = next.accounts.find((a) => a.id === "Liabilities:Card");
    expect(account?.anchor).toBe("Card");
    expect(account?.statement).toBeDefined();
  });
});

describe("DeclareForm", () => {
  const CODE = t("declare.code");
  const NAME = t("entity.displayName");
  const PRECISION = t("commodity.precision");
  const ALIAS = t("commodity.aliases");
  const USED = `${DECLARATIONS}
entity amy
    display-name Amy

2026-10-11 * "Lunch" @NAT
    Expenses:Food    1200 JPY
    Assets:Cash
`;
  const commodity = (id?: string): DeclareForm =>
    new DeclareForm({ kind: "commodity", ...(id !== undefined && { id }) });
  const entity = (id?: string): DeclareForm =>
    new DeclareForm({ kind: "entity", ...(id !== undefined && { id }) });

  it("waits for an ID, with the cursor in it", async () => {
    const form = drawn(commodity(), ledger(USED));
    expect(form.heading()[1]).toBe(`(${t("declare.commodity")})`);
    expect(focused(form.el)).toBe(form.el.one("hueke-form-name"));
    await paused();
    expect(form.button().disabled).toBe(true);
    form.el.one("hueke-form-name").type("EUR");
    await paused();
    expect(form.button().disabled).toBe(false);
    expect(form.preview()).toBe("commodity EUR");
  });

  it("writes what a commodity has, its alias before or after the number", () => {
    const form = drawn(commodity("JPY"), ledger(USED));
    form.fill(addText(NAME), "Yen");
    form.fill(addText(PRECISION), "０");
    form.fill(addText(ALIAS), "¥");
    expect(form.preview()).toBe(
      "commodity JPY\n    display-name Yen\n    precision 0\n    alias ¥ prefix",
    );
    form.menu(t("declare.prefix"), t("declare.suffix"));
    form.edit(addText(t("commodity.item.value")));
    expect(form.preview()).toBe(
      "commodity JPY\n    display-name Yen\n    item\n    precision 0\n    alias ¥ suffix",
    );
  });

  it("says under the field what Core cannot read", async () => {
    const form = drawn(commodity("JPY"), ledger(USED));
    form.fill(addText(PRECISION), "two");
    await paused();
    expect(form.problem(PRECISION)).not.toBe("");
    expect(form.problem(CODE)).toBe("");
    form.remove("two");
    form.el.one("hueke-form-name").type("1 2");
    await paused();
    expect(form.problem(CODE)).not.toBe("");
    expect(form.problem(PRECISION)).toBe("");
  });

  it("asks of an entity only its ID, typed with or without @, and its name", () => {
    const form = drawn(entity(), ledger(USED));
    form.el.one("hueke-form-name").type("@bob");
    form.fill(addText(NAME), "Bob");
    expect(form.preview()).toBe("entity bob\n    display-name Bob");
    expect(form.names()).not.toContain(PRECISION);
  });

  it("asks of a metadata key its type, and of a choice what it is among", async () => {
    const TYPE = t("metadataInfo.type");
    const CHOICES = t("metadataInfo.choices");
    const form = drawn(new DeclareForm({ kind: "metadata", id: "channel" }), ledger(USED));
    form.fill(addText(NAME), "Channel used");
    expect(form.preview()).toBe("metadata channel\n    display-name Channel used");
    form.menu(t("metadataInfo.type.text"), t("metadataInfo.type.choice"));
    await paused();
    // A choice among nothing cannot be written.
    expect(form.button().disabled).toBe(true);
    form.search(form.edit(addText(CHOICES)), "ATM", "Online; app");
    await paused();
    expect(form.button().disabled).toBe(false);
    expect(form.preview()).toBe(
      'metadata channel\n    display-name Channel used\n    type choice\n    choice ATM\n    choice "Online; app"',
    );
    // Of another type there is nothing to choose from.
    form.menu(t("metadataInfo.type.choice"), t("metadataInfo.type.date"));
    expect(form.preview()).toBe("metadata channel\n    display-name Channel used\n    type date");
    expect(form.names()).toContain(TYPE);
  });

  it("starts a built-in metadata key on the type it has", () => {
    const form = drawn(new DeclareForm({ kind: "metadata", id: "document" }), ledger(USED));
    expect(form.preview()).toBe("metadata document\n    type file");
  });

  it("says one is there only when it is declared, not when it is used", () => {
    const hint = (form: DeclareForm): string => drawn(form, ledger(USED)).hint();
    expect(hint(commodity("JPY"))).toBe("");
    expect(hint(commodity("NTD"))).toBe(t("accountForm.exists", { name: "NTD" }));
    expect(hint(entity("NAT"))).toBe("");
    expect(hint(entity("amy"))).toBe(t("accountForm.exists", { name: "amy" }));
  });

  it("writes to the root, whatever the file for new records", async () => {
    const form = drawn(entity("NAT"), withPart(USED), { transactionFile: "part.hueke" });
    form.fill(addText(NAME), "Nat");
    await form.write();
    expect(form.written[0]?.edits.map((e) => e.path)).toEqual(["main.hueke"]);
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toContain(
      "\nentity NAT\n    display-name Nat\n",
    );
  });
});

describe("TransactionForm refund", () => {
  const LUNCHES = `${MAIN}
2026-10-20 * "Lunch" @NAT #trip
    Expenses:Food    120 NTD ; noodles
    Assets:Cash     -120 NTD
`;
  /** The form that refunds a transaction, by its description, on a day written for it. */
  function refunding(description: string, settings: Partial<LedgerSettings> = {}) {
    const hueke = ledger(LUNCHES);
    const id = hueke.transactions.find((x) => x.description === description)?.id ?? "";
    const form = drawn(new TransactionForm({ mode: "refund", id }), hueke, settings);
    return form;
  }
  const NAMED = t("form.refund.names", { id: "t_20261020" });

  it("starts today as the original turned, with its entities and tags, and names it", () => {
    const form = refunding("Lunch");
    expect(form.heading()[1]).toBe(`(${t("form.refund")})`);
    expect(form.dates()[0]?.value).toBe(today());
    form.dates()[0]?.type("2026-10-25");
    expect(form.preview()).toMatch(/^2026-10-25\S* "Lunch" @NAT #trip #refund:t_20261020\n/);
    expect(form.preview()).toMatch(/Expenses:Food +-120 NTD\n +Assets:Cash +120 NTD$/);
    expect(form.hint()).toBe(NAMED);
  });

  it("gives the original its ID in the same write", async () => {
    const form = refunding("Lunch");
    await form.write();
    expect(form.written).toHaveLength(1);
    const text = after(form.written[0]?.edits ?? [], "main.hueke") ?? "";
    expect(text).toContain('2026-10-20 * %t_20261020 "Lunch" @NAT #trip\n');
    expect(text).toContain("#refund:t_20261020\n");
    expect(check(ledger(text)).filter((d) => d.severity === "error")).toEqual([]);
  });

  it("gives it none once the refund's tag is taken away", async () => {
    const form = refunding("Lunch");
    form.remove("#refund:t_20261020");
    expect(form.hint()).toBe("");
    await form.write();
    const text = after(form.written[0]?.edits ?? [], "main.hueke") ?? "";
    expect(text).not.toContain("t_20261020");
  });

  it.each([false, true])("fills in what is left of one refunded in part; flipped: %s", (flip) => {
    const form = refunding("Taxi", { flipIncomeExpense: flip });
    expect(form.hint()).toBe("");
    // The amounts are the ledger's in the text, however the page shows them.
    expect(form.preview()).toMatch(/Expenses:Transport +-200 NTD\n +Assets:Cash$/);
    expect(form.preview()).toContain("#refund:t_taxi");
  });

  it("refuses when the original has changed since", async () => {
    const form = refunding("Lunch");
    form.reload(ledger(LUNCHES.replace("120 NTD ; noodles", "120 NTD ; rice")));
    form.press();
    await settle();
    expect(form.written).toEqual([]);
    expect(form.flow()).toContain(t("form.stale"));
  });
});

describe("BalanceForm", () => {
  const seed = {
    account: "Assets:Cash",
    day: "2026-10-31",
    amount: { value: "-200.5", commodity: "NTD" },
  };
  const ADD_PAD = addText(t("form.pad"));

  it("previews the Balance it starts from", () => {
    const form = drawn(new BalanceForm(seed), ledger(MAIN));
    expect(form.dates().map((x) => x.value)).toEqual(["2026-10-31"]);
    expect(form.field(t("page.tab.account"))).toEqual(["Assets:Cash"]);
    expect(form.field(t("col.amount"))).toEqual(["-200.5 NTD×"]);
    expect(form.more()).toEqual([ADD_PAD]);
    expect(form.preview()).toBe("2026-10-31 balance Assets:Cash -200.5 NTD");
  });

  it("changes the day, the account and the amount", () => {
    const form = drawn(new BalanceForm(seed), ledger(MAIN));
    form.dates()[0]?.type("2026-11-30");
    form.search(form.edit("Assets:Cash"), "Assets:Bank");
    form.onlyAmount("12", "USD");
    expect(form.preview()).toBe("2026-11-30 balance Assets:Bank 12 USD");
  });

  it("writes the amount with the ledger's decimal mark, and a fraction as an expression", () => {
    const comma = drawn(new BalanceForm(seed), ledger(`option decimal-mark ,\n${MAIN}`));
    expect(comma.field(t("col.amount"))).toEqual(["-200,5 NTD×"]);
    const third = drawn(
      new BalanceForm({ ...seed, amount: { value: "1/3", commodity: "NTD" } }),
      ledger(MAIN),
    );
    expect(third.field(t("col.amount"))).toEqual(["(1⁄3) NTD×"]);
  });

  it("pads to the account chosen, or to the ledger's pad account", () => {
    const add = addText(t("options.padAccount"));
    const form = drawn(new BalanceForm(seed), ledger(MAIN));
    // What a pad does is told once it is asked for.
    expect(form.el.all("hueke-form-kept")).toEqual([]);
    form.edit(ADD_PAD);
    expect(form.more()).toEqual([`${t("form.pad")}×`, add]);
    expect(form.el.one("hueke-form-kept").textContent).toBe(t("form.pad.desc"));
    expect(form.preview()).toBe("2026-10-31 balance Assets:Cash -200.5 NTD pad");
    form.search(form.edit(add), "Expenses:Misc");
    expect(form.preview()).toBe("2026-10-31 balance Assets:Cash -200.5 NTD pad -> Expenses:Misc");
    form.remove("Expenses:Misc");
    expect(form.preview()).toBe("2026-10-31 balance Assets:Cash -200.5 NTD pad");
    form.remove(t("form.pad"));
    expect(form.more()).toEqual([ADD_PAD]);
    expect(form.preview()).toBe("2026-10-31 balance Assets:Cash -200.5 NTD");

    const own = drawn(
      new BalanceForm(seed),
      ledger(
        MAIN.replace(
          "option timezone Asia/Taipei\n",
          "option timezone Asia/Taipei\noption pad-account Equity:Adjust\n",
        ),
      ),
    );
    own.edit(ADD_PAD);
    expect(own.more()).toEqual([`${t("form.pad")}×`, `${add} (Equity:Adjust)`]);
  });

  it("writes the Balance to the file for new records, or the one chosen", async () => {
    const form = drawn(new BalanceForm(seed), ledger(MAIN));
    await form.write();
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toMatch(
      /\n\n2026-10-31 balance Assets:Cash -200\.5 NTD\n$/,
    );
    const other = drawn(new BalanceForm(seed), withPart(MAIN));
    other.el.one("hueke-form-file").fire("click");
    other.menus
      .at(-1)
      ?.find((m) => m.title === "part.hueke")
      ?.onClick();
    await other.write();
    expect(other.written[0]?.edits.map((e) => e.path)).toEqual(["part.hueke"]);
  });
});

/** The transaction popup on a ledger, drawn again whenever it asks to be. */
function popupOf(id: string, hueke: Hueke) {
  const details = new TransactionDetails(id);
  // As the platform does, a write reloads the ledger before it is done.
  const ctx = contextOf(hueke, {
    applyEdits: (edits) => {
      const text = after(edits, "main.hueke");
      if (text !== undefined) ctx.reload(ledger(text));
      return Promise.resolve("applied");
    },
  });
  let el = surface().el;
  let bar = surface().el;
  const draw = (): void => {
    const [next, tools] = [surface(), surface()];
    el = next.el;
    bar = tools.el;
    details.tools(ctx.c, tools.html);
    details.render(ctx.c, next.html);
  };
  ctx.redrawWith(draw);
  draw();
  /** The buttons beside the dialog's ×, by label. */
  const action = (label: string): FakeElement => {
    const b = bar.tags("button").find((x) => x.getAttribute("aria-label") === label);
    if (!b) throw new Error(`no action ${label}`);
    return b;
  };
  return {
    ...ctx,
    get el(): FakeElement {
      return el;
    },
    action,
    /** The labels of the buttons, in order, and whether any is disabled. */
    actions: (): (string | null)[] => bar.tags("button").map((b) => b.getAttribute("aria-label")),
    disabled: (): boolean[] => bar.tags("button").map((b) => b.disabled),
    /** Picks an entry of the "more" menu. */
    choose(title: string): void {
      action(t("transaction.more")).fire("click");
      const entry = ctx.menus.at(-1)?.find((m) => m.title === title);
      if (!entry) throw new Error(`no entry ${title}`);
      entry.onClick();
    },
    /** The box waiting at the top, if any. */
    box(): FakeElement | undefined {
      return el.all("hueke-detail-remove")[0];
    },
    /** The buttons of the box: text, and whether disabled. */
    boxButtons(): [string, boolean][] {
      const [box] = el.all("hueke-detail-remove");
      return (box?.one("hueke-form-buttons").tags("button") ?? []).map((b) => [
        b.textContent,
        b.disabled,
      ]);
    },
    press(text: string): void {
      const [box] = el.all("hueke-detail-remove");
      box
        ?.one("hueke-form-buttons")
        .tags("button")
        .find((b) => b.textContent === text)
        ?.fire("click");
    },
  };
}

// The taxi has a refund pointing to it; the lunch is under a Balance, so changing it breaks the
// Balance; the book comes after the Balance, so changing it breaks nothing.
const RECORDS = `${DECLARATIONS}
2026-10-11 * %t_taxi "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash          -300 NTD

2026-10-12 * "Taxi refund" #refund:t_taxi
    Assets:Cash           100 NTD
    Expenses:Transport   -100 NTD

2026-10-13 %t_lunch "Lunch"
    Expenses:Food    50 NTD
    Assets:Cash     -50 NTD

2026-10-31 balance Assets:Cash -250 NTD

2026-11-05 %t_book "Book"
    Expenses:Books    500 NTD
    Assets:Cash      -500 NTD
`;

describe("TransactionDetails actions", () => {
  it("has no buttons on a transaction Core generated, which cannot be changed", () => {
    const popup = popupOf(
      "~balance.1",
      ledger(`${DECLARATIONS}
2026-10-25 balance Assets:Cash 500 NTD pad -> Expenses:Misc
`),
    );
    expect(popup.actions()).toEqual([]);
  });

  it("offers to edit, and the cleared mark only on a transaction that occurred", () => {
    const popup = popupOf("t_taxi", ledger(RECORDS));
    const [edit, more] = [t("form.edit"), t("transaction.more")];
    expect(popup.actions()).toEqual([edit, t("transaction.unmark"), more]);
    expect(popup.action(t("transaction.unmark")).getAttribute("aria-pressed")).toBe("true");
    const open = popupOf("t_lunch", ledger(RECORDS));
    expect(open.actions()).toEqual([edit, t("transaction.mark"), more]);
    expect(open.action(t("transaction.mark")).getAttribute("aria-pressed")).toBe("false");
    for (const mark of ["!", "#"]) {
      const other = popupOf("t_lunch", ledger(RECORDS.replace("%t_lunch", `${mark} %t_lunch`)));
      expect(other.actions()).toEqual([edit, more]);
    }
    open.action(edit).fire("click");
    expect(open.popups).toEqual([{ kind: "form", seed: { mode: "edit", id: "t_lunch" } }]);
  });

  it("has in its menu a copy and a refund first, then its occurrence, then removing it", () => {
    const popup = popupOf("t_lunch", ledger(RECORDS));
    popup.action(t("transaction.more")).fire("click");
    expect(popup.menus.at(-1)?.map((m) => [m.title, m.checked])).toEqual([
      [t("form.copy"), false],
      [t("form.refund"), false],
      [t("transaction.occurrence.occurred"), true],
      [t("transaction.occurrence.planned"), false],
      [t("transaction.occurrence.cancelled"), false],
      [t("transaction.remove"), false],
    ]);
    popup.choose(t("form.copy"));
    popup.choose(t("form.refund"));
    expect(popup.popups).toEqual([
      { kind: "form", seed: { mode: "copy", id: "t_lunch" } },
      { kind: "form", seed: { mode: "refund", id: "t_lunch" } },
    ]);
    // The occurrence it has already changes nothing.
    popup.choose(t("transaction.occurrence.occurred"));
    expect(popup.written).toEqual([]);
    expect(popup.box()).toBeUndefined();
  });

  it("draws nothing once its transaction is gone", () => {
    const popup = popupOf("t_book", ledger(RECORDS));
    popup.reload(ledger(DECLARATIONS));
    expect(popup.actions()).toEqual([]);
    expect(popup.el.textContent).toBe(t("transaction.none"));
  });

  it("checks before asking to remove, and removes once asked", async () => {
    const popup = popupOf("t_book", ledger(RECORDS));
    popup.choose(t("transaction.remove"));
    // Checking: the question is there, without its button yet.
    expect(popup.box()?.textContent).toContain(t("transaction.remove.ask"));
    expect(popup.boxButtons()).toEqual([[t("form.cancel"), true]]);
    await settle();
    expect(popup.written).toEqual([]);
    expect(popup.boxButtons()).toEqual([
      [t("transaction.remove"), false],
      [t("form.cancel"), false],
    ]);
    popup.press(t("transaction.remove"));
    await settle();
    expect(popup.written).toHaveLength(1);
    expect(after(popup.written[0]?.edits ?? [], "main.hueke")).not.toContain("Book");
    expect(popup.counts.closed).toBe(1);
  });

  it("lists what removing would break, and removes all the same when asked", async () => {
    const popup = popupOf("t_taxi", ledger(RECORDS));
    popup.choose(t("transaction.remove"));
    await settle();
    expect(popup.box()?.textContent).toContain("tag.wrong-target");
    expect(popup.boxButtons()[0]).toEqual([t("write.anyway"), false]);
    popup.press(t("write.anyway"));
    await settle();
    expect(popup.written).toHaveLength(1);
    expect(popup.counts.closed).toBe(1);
  });

  it("changes the occurrence at once when that breaks nothing", async () => {
    const popup = popupOf("t_book", ledger(RECORDS));
    popup.choose(t("transaction.occurrence.planned"));
    await settle();
    expect(after(popup.written[0]?.edits ?? [], "main.hueke")).toContain(
      '2026-11-05 ! %t_book "Book"',
    );
    expect(popup.box()).toBeUndefined();
  });

  it("asks before a change of occurrence that breaks something, and can drop it", async () => {
    const popup = popupOf("t_lunch", ledger(RECORDS));
    popup.choose(t("transaction.occurrence.planned"));
    await settle();
    expect(popup.written).toEqual([]);
    expect(popup.box()?.textContent).toContain(t("transaction.occurrence.planned"));
    expect(popup.box()?.textContent).toContain("balance.mismatch");
    expect(popup.boxButtons()).toEqual([
      [t("write.anyway"), false],
      [t("form.cancel"), false],
    ]);
    popup.press(t("form.cancel"));
    expect(popup.box()).toBeUndefined();
    expect(popup.written).toEqual([]);
  });

  it("marks cleared with its own write, and a waiting change is checked again after", async () => {
    const popup = popupOf("t_lunch", ledger(RECORDS));
    popup.choose(t("transaction.occurrence.planned"));
    await settle();
    expect(popup.box()?.textContent).toContain("balance.mismatch");
    popup.action(t("transaction.mark")).fire("click");
    // Nothing can be asked for while it writes.
    expect(popup.disabled()).toEqual([true, true, true]);
    await settle();
    // The ledger reloaded while the write was under way: drawn again once it is done.
    expect(popup.action(t("transaction.unmark"))).toBeDefined();
    expect(popup.disabled()).toEqual([false, false, false]);
    // Only the mark is written, though the change of occurrence had been checked.
    expect(popup.written).toHaveLength(1);
    const marked = after(popup.written[0]?.edits ?? [], "main.hueke") ?? "";
    expect(marked).toContain('2026-10-13 * %t_lunch "Lunch"');
    // The reload changed the transaction: the change waiting for it is dropped.
    expect(popup.box()).toBeUndefined();
    popup.choose(t("transaction.occurrence.planned"));
    await settle();
    expect(popup.written).toHaveLength(1);
    expect(popup.box()?.textContent).toContain("balance.mismatch");
  });

  it("still checks a change of occurrence after a mark was written", async () => {
    const popup = popupOf("t_lunch", ledger(RECORDS));
    popup.action(t("transaction.mark")).fire("click");
    await settle();
    expect(popup.written).toHaveLength(1);
    popup.choose(t("transaction.occurrence.planned"));
    await settle();
    expect(popup.written).toHaveLength(1);
    expect(popup.box()?.textContent).toContain("balance.mismatch");
  });

  it("drops what waits once a reload makes the ID name another transaction", async () => {
    const taxi = `2026-10-11 * "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash
`;
    const text = `${DECLARATIONS}\n${taxi}`;
    const popup = popupOf("~1", ledger(text));
    popup.choose(t("transaction.remove"));
    await settle();
    expect(popup.box()).toBeDefined();
    // Loaded again as it was: the question stays.
    popup.reload(ledger(text));
    expect(popup.box()).toBeDefined();
    popup.reload(
      ledger(`${DECLARATIONS}
2026-10-05 * "Book"
    Expenses:Books    500 NTD
    Assets:Cash

${taxi}`),
    );
    expect(popup.box()).toBeUndefined();
  });
});

describe("TransactionDetails laid out as the form", () => {
  const TRIP = `${DECLARATIONS}
2026-10-12T09:00[Asia/Tokyo]=2026-11 * %t_taxi "Taxi \\"late\\"" @NAT ^trip #food #refund:t_old ; night
    ; the ride home
    ;; plate: ABC
    Expenses:Transport    10 USD @ 30 NTD ; by card
        ;; receipt: 12
        - Fare  = 8 USD
        - Tip  = 2 USD
    Assets:Cash          -300 NTD @AMY

2026-10-01 %t_old "Old"
    Expenses:Transport    50 NTD
    Assets:Cash

2026-10-25 balance Assets:Cash 500 NTD pad -> Expenses:Misc
`;

  /** The popup of one of the transactions above. */
  const laidOut = (id: string) => popupOf(id, ledger(TRIP));
  /** The fields above the postings, row by row: the name of each, then what it has. */
  const fields = (el: FakeElement): string[][] =>
    el.all("hueke-form-fields").map((row) =>
      row.all("hueke-form-field").map((f) =>
        f.children
          .map((x) => (x instanceof FakeElement ? x.textContent : ""))
          .filter((x) => x !== "")
          .join(" "),
      ),
    );
  /** Names with their values, one after the other, under a part of it. */
  const facts = (el: FakeElement): string[][] =>
    el
      .all("hueke-inline-fact")
      .map((x) => x.children.map((y) => (y instanceof FakeElement ? y.textContent : "")));
  /** What is under the heading of the rest of it. */
  const others = (el: FakeElement): string[][] =>
    el
      .one("hueke-form")
      .children.flatMap((x) =>
        x instanceof FakeElement && x.classList.contains("hueke-inline-facts") ? facts(x) : [],
      );

  it("has the fields of the form in its order, then the postings, then the rest of it", () => {
    const { el } = laidOut("t_taxi");
    expect(fields(el)).toEqual([
      [`${TX_TIME} 2026-10-12 09:00Tokyo`, `${ACCOUNTING} 2026-11`],
      [`${STATUS} Cleared`, `${ID} %t_taxi`],
      [`${ENTITIES} @NAT`],
      [`${TAGS} ^trip#food#refund:t_old`],
      [`${META} plateABC`],
    ]);
    // The description and the comments come first, where the form has them.
    const head = el.one("hueke-form").firstElementChild;
    expect(head?.className).toBe("hueke-form-head");
    expect(head?.one("hueke-read-title").textContent).toBe('Taxi "late"');
    expect(head?.one("hueke-read-comment").textContent).toBe("night\nthe ride home");
    expect(el.tags("h4").map((x) => x.textContent)).toEqual([
      t("transaction.postings"),
      t("transaction.other"),
    ]);
    expect(others(el)).toEqual([[t("transaction.source"), expect.stringContaining("main.hueke")]]);
  });

  it("leaves out the fields with nothing in them, and offers nothing to type", () => {
    for (const id of ["t_taxi", "t_old", "~balance.1"]) {
      const { el } = laidOut(id);
      for (const cls of ["hueke-chip-add", "hueke-chip-remove", "hueke-form-preview"])
        expect(el.all(cls)).toEqual([]);
      expect([...el.tags("input"), ...el.tags("textarea")]).toEqual([]);
      expect(el.all("hueke-form-buttons")).toEqual([]);
    }
    const { el } = laidOut("t_old");
    expect(fields(el)).toEqual([
      [`${TX_TIME} 2026-10-01`],
      [`${STATUS} ${NOT_CLEARED}`, `${ID} %t_old`],
    ]);
    expect(others(el).map(([name]) => name)).toEqual([t("transaction.source")]);
  });

  it("has an account and an amount alone where a posting has no more, and no numbered ID", () => {
    const popup = popupOf(
      "~1",
      ledger(`${DECLARATIONS}
2026-10-01 "Old"
    Expenses:Transport    50 NTD
    Assets:Cash
`),
    );
    const { el } = popup;
    expect(others(el).map(([name]) => name)).toEqual([t("transaction.source")]);
    const postings = el.all("hueke-posting");
    expect(postings).toHaveLength(2);
    for (const posting of postings)
      expect(posting.children.map((x) => (x instanceof FakeElement ? x.className : ""))).toEqual([
        "hueke-card-head",
      ]);
  });

  it("has the postings where the money came from first, each with the rest of it", () => {
    const { el } = laidOut("t_taxi");
    const [cash, taxi] = el.all("hueke-posting");
    expect(cash?.one("hueke-card-title").textContent).toBe("Assets:Cash");
    expect(cash?.one("hueke-tree-marker").className).toBe("hueke-tree-marker hueke-type-asset");
    expect(cash?.one("hueke-posting-line").textContent).toBe("@AMY");
    expect(taxi?.one("hueke-card-title").textContent).toBe("Expenses:Transport");
    expect(taxi?.one("hueke-tree-marker").className).toBe("hueke-tree-marker hueke-type-expense");
    expect(taxi?.one("hueke-note-block").textContent).toBe("by card");
    // A price is of the whole amount, as Core gives it.
    expect(taxi && facts(taxi)).toEqual([
      [t("transaction.price"), "300 NTD"],
      ["receipt", "12"],
    ]);
    // The number Hueke gives a posting is no ID of its own, though the transaction has one.
    expect(el.textContent).not.toMatch(/t_taxi\.\d/);
    // Its own entities and tags only, not those of the transaction again.
    expect(taxi?.all("hueke-posting-line")).toEqual([]);
  });

  it("has a time, a cost and an ID of a posting's own", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-12 %t_stock "Stock"
    Assets:Stock    10 USD {30 NTD} [2026-10-14T09:30[Asia/Tokyo]] %p1 #ride
    Assets:Cash   -300 NTD
`);
    const popup = popupOf("t_stock", hueke);
    const stock = popup.el
      .all("hueke-posting")
      .find((x) => x.one("hueke-card-title").textContent === "Assets:Stock");
    expect(stock?.one("hueke-posting-line").textContent).toBe(
      `#ride${t("transaction.effective")}2026-10-14 09:30Tokyo`,
    );
    const rest = stock?.one("hueke-inline-facts");
    expect(rest && facts(rest)).toEqual([
      [t("transaction.cost"), "300 NTD"],
      [ID, "%p1"],
    ]);
  });

  it("writes the amount Core fills in", () => {
    const { el } = laidOut("~balance.1");
    const postings = el.all("hueke-posting");
    expect(postings).toHaveLength(2);
    for (const posting of postings)
      expect(posting.one("hueke-amount").textContent).toContain("850 NTD");
  });

  it("says that an event has no postings, with how many records it has", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-10 %trip "Trip"

2026-10-12 %t_taxi "Taxi" ^trip
    Expenses:Transport    50 NTD
    Assets:Cash
`);
    const popup = popupOf("trip", hueke);
    const form = popup.el.one("hueke-form");
    expect(form.all("hueke-posting")).toEqual([]);
    expect(form.one("hueke-empty").textContent).toBe(t("event.noPostings"));
    expect(form.one("hueke-event-members").textContent).toBe(t("event.members", { count: 1 }));
  });

  it("opens its accounts, entities and tags", () => {
    const popup = laidOut("t_taxi");
    for (const account of popup.el.all("hueke-card-title")) account.fire("click");
    for (const chip of popup.el.all("hueke-link"))
      if (["@NAT", "^trip", "#food"].includes(chip.textContent)) chip.fire("click");
    expect(popup.opened).toEqual([
      postingLink("Assets:Cash", NO_FILTERS, "t_taxi.2"),
      postingLink("Expenses:Transport", NO_FILTERS, "t_taxi.1"),
      entityLink("NAT"),
      tagLink("tag:trip"),
      tagLink("tag:food"),
    ]);
  });

  it("keeps the actions of the transaction, which go on as before", async () => {
    const popup = laidOut("t_old");
    popup.action(t("transaction.mark")).fire("click");
    await settle();
    expect(popup.written).toHaveLength(1);
    expect(fields(popup.el)[1]).toContain(`${STATUS} ${t("status.cleared")}`);
    popup.choose(t("transaction.remove"));
    await settle();
    expect(popup.box()?.textContent).toContain(t("transaction.remove.ask"));
    expect(popup.el.all("hueke-form")).toHaveLength(1);
  });
});

describe("Reconciliation", () => {
  /** Draws the cash account's reconciliation as of the end of October, and presses its Balance. */
  const asserted = (records: string): PopupLink[] => {
    const ctx = contextOf(ledger(`${DECLARATIONS}${records}`));
    const { el, html } = surface();
    new Reconciliation().render(ctx.c, html, "Assets:Cash", {
      at: "2026-10-31",
      set: () => undefined,
    });
    el.tags("button")
      .find((b) => b.textContent === t("reconcile.writeBalance"))
      ?.fire("click");
    return ctx.popups;
  };
  const seeded = (value: string): PopupLink => ({
    kind: "balanceForm",
    seed: { account: "Assets:Cash", day: "2026-10-31", amount: { value, commodity: "NTD" } },
  });
  const TAXI = `
2026-10-11 * "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash          -300 NTD
`;

  it("offers to write the closing balance as a Balance", () => {
    expect(asserted(TAXI)).toEqual([seeded("-300")]);
  });

  it("offers what the bank says, filled in from the Balance written on that date", () => {
    const records = `${TAXI}\n2026-10-31 balance Assets:Cash -200 NTD\n`;
    expect(asserted(records)).toEqual([seeded("-200")]);
  });

  /** The cash account's reconciliation as of a date, with the dates it moves to. */
  const monthly = (records: string, at: string) => {
    const ctx = contextOf(ledger(`${DECLARATIONS}${records}`));
    const { el, html } = surface();
    const moved: string[] = [];
    new Reconciliation().render(ctx.c, html, "Assets:Cash", { at, set: (to) => moved.push(to) });
    return { ...ctx, el, moved };
  };
  const spent = (date: string, name: string): string => `
${date} "${name}"
    Expenses:Food    10 NTD
    Assets:Cash     -10 NTD
`;

  it("shows one month, and moves the date to the end of another, or to today", () => {
    const now = today();
    const records = [
      spent("2020-08-03", "August"),
      spent("2020-10-05", "October"),
      spent("2020-11-06", "November"),
      spent(now, "Now"),
    ].join("");
    const { el, menus, moved } = monthly(records, "2020-10-31");
    const [month] = el.all("hueke-reconcile-table");
    expect(month?.textContent).toContain("October");
    expect(month?.textContent).not.toContain("August");
    expect(el.one("hueke-statement-days").textContent).toBe("2020-10-01 – 2020-10-31");
    const [previous, pick, next] = el.one("hueke-statement-steps").tags("button");
    previous?.fire("click");
    next?.fire("click");
    pick?.fire("click");
    const entries = menus[0] ?? [];
    expect(entries.map((m) => m.checked)).toEqual([false, false, true, false]);
    expect(entries[1]?.note).toBe(t("reconcile.uncleared", { count: 1 }));
    entries[0]?.onClick();
    expect(moved).toEqual(["2020-08-31", "2020-11-30", ""]);
  });

  it("draws the earlier postings not cleared a few at a time", () => {
    const many = Array.from({ length: 60 }, (_, i) => spent("2020-08-03", `Old ${String(i)}`));
    const { el } = monthly([...many, spent("2020-10-05", "October")].join(""), "2020-10-31");
    const rows = (): number => (el.all("hueke-reconcile-table")[1]?.tags("tr").length ?? 0) - 1;
    expect(rows()).toBe(50);
    el.one("hueke-step-more").fire("click");
    expect(rows()).toBe(60);
    expect(el.all("hueke-step-more")).toEqual([]);
  });
});

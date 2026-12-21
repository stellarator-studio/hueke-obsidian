import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { accountItems } from "../../srcs/ui/views/conditions";
import { choicePicker, type ChoiceOptions } from "../../srcs/ui/views/pickers/choice";
import { countedItems, type PickerItem } from "../../srcs/ui/views/pickers/items";
import { DECLARATIONS, focused, ledger, surface, typed, type FakeElement } from "../helpers";

describe("countedItems", () => {
  const entries = [
    { id: "a", all: 5, passed: 1 },
    { id: "b", all: 2, passed: 2 },
    { id: "c", all: 3, passed: 1 },
  ];
  const item = (e: (typeof entries)[number]): { id: string; label: string } => ({
    id: e.id,
    label: e.id,
  });

  it("keeps the entries' order with only how often each is used", () => {
    expect(countedItems(entries, item, (e) => e.all).map((i) => [i.id, i.count])).toEqual([
      ["a", 5],
      ["b", 2],
      ["c", 3],
    ]);
  });

  it("with conditions, ranks by how many pass, then how many in all", () => {
    expect(
      countedItems(
        entries,
        item,
        (e) => e.all,
        (e) => e.passed,
      ).map((i) => [i.id, i.count]),
    ).toEqual([
      ["b", [2, 2]],
      ["a", [1, 5]],
      ["c", [1, 3]],
    ]);
  });
});

describe("choicePicker", () => {
  const items = [
    { id: "NAT", label: "NAT" },
    { id: "AMY", label: "AMY" },
  ];
  /** A picker, open at once, that takes new values. */
  function picker(
    o: {
      readonly selected?: readonly string[];
      readonly create?: boolean;
      readonly read?: (text: string) => string;
      readonly problem?: (value: string) => string | undefined;
    } = {},
  ) {
    const { el, html } = surface();
    const chosen: (readonly string[])[] = [];
    let closed = 0;
    choicePicker(html, {
      items,
      selected: o.selected ?? [],
      placeholder: "Search",
      ...(o.create !== false && { create: true }),
      ...(o.read && { read: o.read }),
      ...(o.problem && { problem: o.problem }),
      onChange: (selected) => chosen.push(selected),
      onClose: () => {
        closed++;
      },
    });
    const input = el.one("hueke-picker-input");
    return {
      el,
      input,
      chosen,
      closed: () => closed,
      rows: (): string[] =>
        el
          .one("hueke-picker-list")
          .all("hueke-picker-row")
          .map((r) => r.textContent),
      async type(text: string): Promise<void> {
        input.type(text);
        await typed();
      },
      enter(): void {
        input.fire("keydown", { key: "Enter" });
      },
    };
  }

  it("opens at once, with the focus in its search", () => {
    const p = picker();
    expect(p.el.one("hueke-picker-drop").hidden).toBe(false);
    expect(p.input.ownerDocument.activeElement).toBe(p.input);
    expect(p.rows()).toEqual(["NAT", "AMY"]);
  });

  it("offers what is typed first as a new value, and Enter takes it when nothing matches", async () => {
    const p = picker();
    await p.type("BOB");
    expect(p.el.one("hueke-picker-new").textContent).toBe(t("picker.new", { value: "BOB" }));
    expect(p.rows()).toEqual([t("picker.new", { value: "BOB" })]);
    p.enter();
    expect(p.chosen).toEqual([["BOB"]]);
  });

  it("takes the item found before a new value on Enter", async () => {
    const p = picker();
    await p.type("NA");
    expect(p.rows()).toEqual([t("picker.new", { value: "NA" }), "NAT"]);
    p.enter();
    expect(p.chosen).toEqual([["NAT"]]);
  });

  it("offers no new value for an item's own ID, or without being asked", async () => {
    const p = picker();
    await p.type("AMY");
    expect(p.el.all("hueke-picker-new")).toEqual([]);
    const q = picker({ create: false });
    await q.type("BOB");
    expect(q.el.all("hueke-picker-new")).toEqual([]);
    q.enter();
    expect(q.chosen).toEqual([]);
  });

  it("finds and offers the value a text stands for", async () => {
    const p = picker({ read: (text) => text.replace(/^@/, "") });
    await p.type("@AM");
    expect(p.rows()).toEqual([t("picker.new", { value: "AM" }), "AMY"]);
    p.enter();
    await p.type("@AMY");
    expect(p.el.all("hueke-picker-new")).toEqual([]);
    await p.type("@BOB");
    p.enter();
    expect(p.chosen).toEqual([["AMY"], ["AMY", "BOB"]]);
    // The sign alone stands for nothing yet.
    await p.type("@");
    expect(p.el.all("hueke-picker-new")).toEqual([]);
  });

  it("says why a text cannot be a new value in place of offering it", async () => {
    const p = picker({ problem: (value) => (value.includes("!") ? `no ${value}` : undefined) });
    await p.type("B!B");
    expect(p.el.one("hueke-picker-problem").textContent).toBe("no B!B");
    expect(p.el.all("hueke-picker-new")).toEqual([]);
    p.enter();
    expect(p.chosen).toEqual([]);
    expect(p.input.value).toBe("B!B");
    await p.type("BOB");
    expect(p.el.all("hueke-picker-problem")).toEqual([]);
    p.enter();
    expect(p.chosen).toEqual([["BOB"]]);
  });

  it("says when it closes", () => {
    const p = picker();
    p.input.fire("keydown", { key: "Escape" });
    expect(p.el.one("hueke-picker-drop").hidden).toBe(true);
    expect(p.closed()).toBe(1);
  });
});

describe("choicePicker one level at a time", () => {
  const item = (id: string, children: readonly PickerItem[] = []): PickerItem => ({
    id,
    label: id.split(":").at(-1) ?? id,
    ...(children.length > 0 && { children }),
  });
  const items = [
    item("Assets", [
      item("Assets:Bank", [item("Assets:Bank:Joint"), item("Assets:Bank:Savings")]),
      item("Assets:Cash"),
    ]),
    item("Expenses", [item("Expenses:Bank"), item("Expenses:Food")]),
  ];
  /** A picker of one account, open at once, with a row that adds one unless told otherwise. */
  function picker(o: Partial<ChoiceOptions> = {}) {
    const { el, html } = surface();
    const chosen: (readonly string[])[] = [];
    const added: string[] = [];
    choicePicker(html, {
      items,
      selected: [],
      placeholder: "Search",
      single: true,
      levels: "All",
      newItem: { text: "New account", run: (name) => added.push(name) },
      problem: (name) => (name.includes("!") ? `no ${name}` : undefined),
      onChange: (selected) => chosen.push(selected),
      ...o,
    });
    const input = el.one("hueke-picker-input");
    const list = (): FakeElement => el.one("hueke-picker-list");
    const row = (id: string): FakeElement => {
      const found = list()
        .all("hueke-picker-row")
        .find((r) => r.dataset.id === id);
      if (!found) throw new Error(`no row ${id}`);
      return found;
    };
    return {
      el,
      input,
      chosen,
      added,
      row,
      rows: (): string[] =>
        list()
          .all("hueke-picker-row")
          .map((r) => r.textContent),
      /** The way to the level open, as written over the list; none at the top. */
      path: (): string => {
        const path = el.one("hueke-picker-path");
        return path.hidden ? "" : path.textContent;
      },
      /** The row under the list, while there is one. */
      foot: (): string => {
        const foot = el.one("hueke-picker-foot");
        return foot.hidden ? "" : foot.textContent;
      },
      isOpen: (): boolean => !el.one("hueke-picker-drop").hidden,
      press: (...ids: string[]): void => {
        for (const id of ids) row(id).fire("click");
      },
      async type(text: string): Promise<void> {
        input.type(text);
        await typed();
      },
      key: (key: string): void => {
        input.fire("keydown", { key });
      },
    };
  }

  it("opens the level of an item with others under it, where it comes first to be chosen", () => {
    const p = picker();
    expect(p.rows()).toEqual(["Assets", "Expenses"]);
    expect(p.path()).toBe("");
    p.press("Assets");
    expect(p.rows()).toEqual(["Assets", "Bank", "Cash"]);
    expect(p.path()).toBe("All:Assets");
    p.press("Assets:Bank");
    expect(p.rows()).toEqual(["Bank", "Joint", "Savings"]);
    expect(p.path()).toBe("All:Assets:Bank");
    expect(p.chosen).toEqual([]);
    p.press("Assets:Bank");
    expect(p.chosen).toEqual([["Assets:Bank"]]);
    expect(p.isOpen()).toBe(false);
  });

  it("shows accounts by their display names, their written names beside, and finds both", async () => {
    const named = ledger(`${DECLARATIONS}
account Assets:Bank
    display-name Cathay

account Assets:Bank:Savings
    display-name Rainy days

account Assets:Purse
    display-name Purse
`);
    const p = picker({ items: accountItems(named) });
    /** Each row's label and, where it has one, the note beside it. */
    const shown = (): string[][] =>
      p.el
        .one("hueke-picker-list")
        .all("hueke-picker-row")
        .map((r) =>
          [...r.all("hueke-picker-label"), ...r.all("hueke-picker-note")].map((x) => x.textContent),
        );
    p.press("Assets");
    // The same name is not written twice.
    expect(shown()).toEqual([["Assets"], ["Cathay", "Bank"], ["Cash"], ["Purse"], ["Receivable"]]);
    p.press("Assets:Bank");
    expect(p.path()).toBe("All:Assets:Cathay");
    p.el.all("hueke-crumb-parent")[0]?.fire("click");
    const savings = ["Assets:Cathay:Rainy days", "Savings"];
    for (const text of ["rainy", "savings", "Bank:Sav", "Cathay:Rai"]) {
      await p.type(text);
      expect(shown()).toEqual([savings]);
    }
    p.key("Enter");
    expect(p.chosen).toEqual([["Assets:Bank:Savings"]]);
  });

  it("goes back by the path, or by Backspace while nothing is typed", async () => {
    const p = picker();
    p.press("Assets", "Assets:Bank");
    p.el.all("hueke-crumb-parent").at(-1)?.fire("click");
    expect(p.path()).toBe("All:Assets");
    p.press("Assets:Bank");
    p.el.all("hueke-crumb-parent")[0]?.fire("click");
    expect(p.rows()).toEqual(["Assets", "Expenses"]);
    p.press("Assets", "Assets:Bank");
    // With a text, it is the text's.
    await p.type("J");
    p.key("Backspace");
    expect(p.path()).toBe("All:Assets:Bank");
    await p.type("");
    p.key("Backspace");
    expect(p.path()).toBe("All:Assets");
    p.key("Backspace");
    expect(p.path()).toBe("");
    p.key("Backspace");
    expect(p.rows()).toEqual(["Assets", "Expenses"]);
  });

  it("goes in and out with the right and left keys, the focus kept among the rows", () => {
    const p = picker();
    const key = (id: string, name: string): void => {
      p.row(id).focus();
      p.row(id).fire("keydown", { key: name });
    };
    key("Assets", "ArrowRight");
    expect(p.path()).toBe("All:Assets");
    key("Assets:Bank", "ArrowRight");
    expect(p.path()).toBe("All:Assets:Bank");
    // Nothing is under it to go into.
    key("Assets:Bank:Joint", "ArrowRight");
    expect(p.path()).toBe("All:Assets:Bank");
    key("Assets:Bank:Joint", "ArrowLeft");
    expect(p.path()).toBe("All:Assets");
    // On the one come from.
    expect(focused(p.el)).toBe(p.row("Assets:Bank"));
    expect(p.isOpen()).toBe(true);
  });

  it("searches only under the level open, each found with the way to it", async () => {
    const p = picker();
    await p.type("bank");
    // At the top that is all, a match with those under it.
    expect(p.rows()).toEqual([
      "Assets:Bank",
      "Assets:Bank:Joint",
      "Assets:Bank:Savings",
      "Expenses:Bank",
    ]);
    await p.type("");
    p.press("Assets");
    await p.type("bank");
    expect(p.rows()).toEqual(["Bank", "Bank:Joint", "Bank:Savings"]);
    // The level's own name is in none of them, and what is elsewhere is not found.
    await p.type("assets");
    expect(p.rows()).toEqual([]);
    await p.type("food");
    expect(p.rows()).toEqual([]);
    await p.type("bank:s");
    p.key("Enter");
    expect(p.chosen).toEqual([["Assets:Bank:Savings"]]);
  });

  it("chooses an item a search finds at once, though it has others under it", async () => {
    const p = picker();
    await p.type("assets:bank");
    p.press("Assets:Bank");
    expect(p.chosen).toEqual([["Assets:Bank"]]);
  });

  it("marks what is chosen, and what leads to it", () => {
    const p = picker({ now: "Assets:Bank:Joint" });
    const marks = (id: string): boolean[] =>
      ["is-selected", "is-leading"].map((x) => p.row(id).classList.contains(x));
    expect(marks("Assets")).toEqual([false, true]);
    expect(marks("Expenses")).toEqual([false, false]);
    p.press("Assets");
    // Itself it is not chosen.
    expect(marks("Assets")).toEqual([false, false]);
    expect(marks("Assets:Bank")).toEqual([false, true]);
    p.press("Assets:Bank");
    expect(marks("Assets:Bank:Joint")).toEqual([true, false]);
  });

  it("adds an item from the row under the list, named as typed under the level open", async () => {
    const p = picker();
    expect(p.foot()).toBe("New account");
    p.press("Assets");
    await p.type("Card");
    expect(p.rows()).toEqual([]);
    expect(p.foot()).toBe(t("picker.new", { value: "Assets:Card" }));
    p.el.one("hueke-picker-new").fire("click");
    expect(p.added).toEqual(["Assets:Card"]);
    expect(p.chosen).toEqual([]);
    expect(p.isOpen()).toBe(false);
    // With nothing typed, the name starts with the level.
    const q = picker();
    q.press("Assets");
    q.el.one("hueke-picker-new").fire("click");
    expect(q.added).toEqual(["Assets:"]);
  });

  it("adds one on Enter only when the search finds none", async () => {
    const p = picker();
    p.press("Assets");
    await p.type("Ca");
    expect(p.foot()).toBe(t("picker.new", { value: "Assets:Ca" }));
    p.key("Enter");
    expect(p.added).toEqual([]);
    expect(p.chosen).toEqual([["Assets:Cash"]]);
    const q = picker();
    q.press("Assets");
    await q.type("Card");
    q.key("Enter");
    expect(q.added).toEqual(["Assets:Card"]);
    expect(q.chosen).toEqual([]);
  });

  it("offers none for a name there is, and says why one cannot be", async () => {
    const p = picker();
    p.press("Assets");
    await p.type("Cash");
    expect(p.foot()).toBe("");
    await p.type("C!");
    expect(p.foot()).toBe("no Assets:C!");
    expect(p.el.all("hueke-picker-new")).toEqual([]);
    p.key("Enter");
    expect(p.added).toEqual([]);
    expect(p.isOpen()).toBe(true);
  });

  it("reaches the row under the list with the arrow keys", () => {
    const p = picker();
    const add = p.el.one("hueke-picker-new");
    p.row("Expenses").focus();
    p.row("Expenses").fire("keydown", { key: "ArrowDown" });
    expect(focused(p.el)).toBe(add);
    add.fire("keydown", { key: "ArrowUp" });
    expect(focused(p.el)).toBe(p.row("Expenses"));
  });
});

import { describe, expect, it, vi } from "vitest";
import { t } from "../../srcs/i18n";
import type { MenuEntry } from "../../srcs/ui/host";
import {
  addText,
  amountChip,
  chipField,
  flagChip,
  lineChip,
  menuChip,
  noteField,
  rateChip,
  textChip,
  type ChipFieldOptions,
  type Rate,
} from "../../srcs/ui/views/chips";
import { NO_LINE, type LineParts } from "../../srcs/ledger/breakdown-lines";
import { chipsOf, focused, hostOf, left, listed, surface, type FakeElement } from "../helpers";

/** A value to list, by its name alone. */
const named = (id: string) => ({ id, label: id });

/** A chip field of entities, and what it was told. */
function field(o: Partial<ChipFieldOptions> = {}, touch = false) {
  const { el, html } = surface({ touch });
  const chosen: (readonly string[])[] = [];
  chipField(html, {
    items: [named("NAT"), named("AMY")],
    selected: [],
    add: "+ Entity",
    sheet: "Entity",
    label: (id) => `@${id}`,
    onChange: (selected) => chosen.push(selected),
    ...o,
  });
  return {
    el,
    chosen,
    chips: (): string[] => chipsOf(el),
    /**
     * Presses the chip that reads so, or the last, which is the dashed one while there is one;
     * gives the search of the list it opens.
     */
    open(text?: string): FakeElement {
      const chips = el.all("hueke-chip-edit");
      const chip = text === undefined ? chips.at(-1) : chips.find((x) => x.textContent === text);
      if (!chip) throw new Error(`no chip ${text ?? ""}`);
      chip.fire("click");
      return el.one("hueke-picker-input");
    },
  };
}

/** Types a text in a list's search, then Enter. */
function enter(input: FakeElement, value: string): void {
  input.value = value;
  input.fire("keydown", { key: "Enter" });
}

describe("chipField", () => {
  it("shows each value as a chip with ×, then a dashed chip asking for more", () => {
    const f = field({ selected: ["NAT", "BOB"] });
    expect(f.chips()).toEqual(["@NAT×", "@BOB×", "+ Entity"]);
    // Each can be pressed: a value for another in its place, the dashed chip for one more.
    expect(f.el.all("hueke-chip-edit").map((x) => x.textContent)).toEqual([
      "@NAT",
      "@BOB",
      "+ Entity",
    ]);
    expect(f.el.all("hueke-chip-remove").map((x) => x.getAttribute("role"))).toEqual([
      "button",
      "button",
    ]);
    f.el.all("hueke-chip-remove")[0]?.fire("click");
    expect(f.chosen).toEqual([["BOB"]]);
    expect(f.chips()).toEqual(["@BOB×", "+ Entity"]);
  });

  it("opens a search list in place of the chips, which come back once it closes", async () => {
    const f = field({ selected: ["NAT"] });
    const input = f.open();
    expect(f.el.all("hueke-chip-add")).toEqual([]);
    expect(f.el.one("hueke-chip-field").classList.contains("is-editing")).toBe(true);
    expect(focused(f.el)).toBe(input);
    // What is typed and found by no item is taken as a new value.
    enter(input, "BOB");
    expect(f.chosen).toEqual([["NAT", "BOB"]]);
    input.fire("keydown", { key: "Escape" });
    await left();
    expect(f.el.all("hueke-picker")).toEqual([]);
    expect(f.el.one("hueke-chip-field").classList.contains("is-editing")).toBe(false);
    expect(f.chips()).toEqual(["@NAT×", "@BOB×", "+ Entity"]);
    // The keyboard goes on from the field's chips.
    expect(f.el.all("hueke-chip-edit")).toContain(focused(f.el));
  });

  it("closes once the focus is elsewhere, and takes the focus from nothing else", async () => {
    const f = field();
    f.open();
    const other = f.el.ownerDocument.createElement("input");
    f.el.appendChild(other);
    other.focus();
    await left();
    expect(f.chips()).toEqual(["+ Entity"]);
    expect(focused(f.el)).toBe(other);
  });

  it("stays open when the focus comes back before its chip does", async () => {
    const f = field();
    const input = f.open();
    input.blur();
    input.focus();
    await left();
    expect(f.el.all("hueke-picker")).toHaveLength(1);
  });

  it("holds still while a press outside lasts, so what is pressed does not move", async () => {
    const f = field();
    f.open();
    const doc = f.el.ownerDocument;
    doc.fire("pointerdown");
    focused(f.el)?.blur();
    await left();
    expect(f.el.all("hueke-picker")).toHaveLength(1);
    doc.fire("pointerup");
    await left();
    expect(f.chips()).toEqual(["+ Entity"]);
  });

  it("puts another value in the place of the one pressed, and closes", async () => {
    const f = field({ selected: ["NAT", "BOB", "EVE"] });
    const input = f.open("@BOB");
    // The others stay around the list, only to be seen; those chosen are not offered again.
    expect(f.chips().filter((x) => x === "@NAT" || x === "@EVE")).toEqual(["@NAT", "@EVE"]);
    expect(f.el.all("hueke-picker-row").map((x) => x.dataset.id)).toEqual(["AMY"]);
    enter(input, "AMY");
    expect(f.chosen).toEqual([["NAT", "AMY", "EVE"]]);
    expect(f.chips()).toEqual(["@NAT×", "@AMY×", "@EVE×", "+ Entity"]);
    // Closed without a choice, it is as it was; asked for one more, that goes last.
    f.open("@AMY").fire("keydown", { key: "Escape" });
    await left();
    expect(f.chosen).toHaveLength(1);
    const more = f.open("+ Entity");
    enter(more, "ZOE");
    more.fire("keydown", { key: "Escape" });
    await left();
    expect(f.chips()).toEqual(["@NAT×", "@AMY×", "@EVE×", "@ZOE×", "+ Entity"]);
  });

  it("chooses one at a time where asked to, each after those there", () => {
    const f = field({ oneByOne: true, selected: ["BOB"] });
    enter(f.open("+ Entity"), "NAT");
    expect(f.el.all("hueke-picker")).toEqual([]);
    expect(f.chips()).toEqual(["@BOB×", "@NAT×", "+ Entity"]);
    f.open("+ Entity");
    expect(f.el.all("hueke-picker-row").map((x) => x.dataset.id)).toEqual(["AMY"]);
    // The others are there meanwhile, as chips only to be seen.
    expect(f.chips()).toEqual(["@BOB", "@NAT"]);
    enter(f.el.one("hueke-picker-input"), "AMY");
    expect(f.chosen).toEqual([
      ["BOB", "NAT"],
      ["BOB", "NAT", "AMY"],
    ]);
  });

  it("has its dashed chip in the place it is given, and nothing else there", async () => {
    const { el, html } = surface();
    const adds = el.ownerDocument.createElement("div");
    el.appendChild(adds);
    const chosen: (readonly string[])[] = [];
    chipField(html, {
      items: [named("trip")],
      selected: [],
      add: "+ Primary tag",
      sheet: "Primary tag",
      single: true,
      adds: adds as unknown as HTMLElement,
      onChange: (v) => chosen.push(v),
    });
    const box = el.one("hueke-chip-field");
    expect(chipsOf(box)).toEqual([]);
    expect(chipsOf(adds)).toEqual(["+ Primary tag"]);
    adds.one("hueke-chip-add").fire("click");
    // Typed in the field's own place, the dashed chip away meanwhile.
    expect(chipsOf(adds)).toEqual([]);
    box.one("hueke-picker-input").fire("keydown", { key: "Escape" });
    await left();
    expect(chipsOf(adds)).toEqual(["+ Primary tag"]);
    // The keyboard is back on it, in the other place.
    expect(focused(el)).toBe(adds.one("hueke-chip-add"));
    adds.one("hueke-chip-add").fire("click");
    enter(box.one("hueke-picker-input"), "trip");
    expect(chipsOf(box)).toEqual(["trip×"]);
    expect(chipsOf(adds)).toEqual([]);
    box.one("hueke-chip-remove").fire("click");
    expect(chipsOf(adds)).toEqual(["+ Primary tag"]);
    expect(chosen).toEqual([["trip"], []]);
  });

  it("shows a value as a card does where asked to, pressed and taken away as any", () => {
    const f = field({
      selected: ["NAT"],
      oneByOne: true,
      card: (parent, id) => {
        const chip = parent.ownerDocument.createElement("span");
        chip.className = "hueke-chip hueke-entity";
        chip.textContent = `@ ${id}`;
        parent.appendChild(chip);
      },
    });
    expect(f.chips()).toEqual(["@ NAT", "+ Entity"]);
    enter(f.open("@ NAT"), "AMY");
    expect(f.chips()).toEqual(["@ AMY", "+ Entity"]);
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.chosen).toEqual([["AMY"], []]);
  });

  it("asks for no more once its one value is chosen, and chooses again on its chip", () => {
    let next = 0;
    const f = field({ single: true, onChosen: () => next++ });
    enter(f.open(), "AMY");
    // Choosing the one value closes the list at once.
    expect(f.chips()).toEqual(["@AMY×"]);
    expect(next).toBe(1);
    enter(f.open(), "NAT");
    expect(f.chips()).toEqual(["@NAT×"]);
    expect(f.chosen).toEqual([["AMY"], ["NAT"]]);
    expect(next).toBe(2);
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.chips()).toEqual(["+ Entity"]);
    expect(f.chosen.at(-1)).toEqual([]);
    expect(next).toBe(2);
  });

  it("keeps its one value when the list closes without a choice", async () => {
    let next = 0;
    const f = field({ single: true, selected: ["NAT"], onChosen: () => next++ });
    f.open().fire("keydown", { key: "Escape" });
    await left();
    expect(f.chips()).toEqual(["@NAT×"]);
    expect(f.chosen).toEqual([]);
    expect(next).toBe(0);
  });

  it("only replaces a fixed value, which has no ×", async () => {
    const f = field({ single: true, fixed: true, selected: ["NAT"] });
    expect(f.chips()).toEqual(["@NAT"]);
    const input = f.open();
    // Nor does a key in the list take it away.
    input.fire("keydown", { key: "Backspace" });
    input.fire("keydown", { key: "Escape" });
    await left();
    expect(f.chosen).toEqual([]);
    expect(f.chips()).toEqual(["@NAT"]);
    enter(f.open(), "AMY");
    expect(f.chips()).toEqual(["@AMY"]);
  });

  it.each([false, true])(
    "has a new value added elsewhere, and takes it once it is there; on touch: %s",
    async (touch) => {
      const asked: { name: string; take: (id: string) => void }[] = [];
      let chosen = 0;
      const f = field(
        {
          selected: ["NAT"],
          single: true,
          levels: "All",
          newItem: { text: "New entity", run: (name, take) => asked.push({ name, take }) },
          onChosen: () => {
            chosen++;
          },
        },
        touch,
      );
      f.el.one("hueke-chip-edit").fire("click");
      const { body } = f.el.ownerDocument;
      enter((touch ? body : f.el).one("hueke-picker-input"), "BOB");
      await left();
      // The list is closed, and the value there was stays until the new one is.
      expect([...f.el.all("hueke-picker"), ...body.all("hueke-sheet")]).toEqual([]);
      expect(asked.map((x) => x.name)).toEqual(["BOB"]);
      expect(f.chosen).toEqual([]);
      expect(f.chips()).toEqual(["@NAT×"]);
      asked[0]?.take("BOB");
      expect(f.chosen).toEqual([["BOB"]]);
      expect(f.chips()).toEqual(["@BOB×"]);
      expect(chosen).toBe(1);
    },
  );

  it("takes no new value when asked not to", async () => {
    const f = field({ single: true, create: false });
    const input = f.open();
    enter(input, "BOB");
    expect(f.el.all("hueke-picker-new")).toEqual([]);
    expect(f.chosen).toEqual([]);
    input.fire("keydown", { key: "Escape" });
    await left();
    expect(f.chips()).toEqual(["+ Entity"]);
  });
});

describe("chipField in a sheet", () => {
  /** A field on a touch screen, whose list opens in a sheet. */
  const onTouch = (o: Partial<ChipFieldOptions> = {}) => {
    const f = field({ sheet: "Entities", ...o }, true);
    const doc = f.el.ownerDocument;
    return {
      ...f,
      doc,
      sheets: (): FakeElement[] => doc.body.all("hueke-sheet"),
      /** Opens the sheet by the last chip, the dashed one while there is one; gives its search. */
      ask(): FakeElement {
        f.el.all("hueke-chip-edit").at(-1)?.fire("click");
        return doc.body.one("hueke-sheet-picker").one("hueke-picker-input");
      },
    };
  };

  it("has the focus in its search, and leaves the chips where they are", () => {
    const f = onTouch({ selected: ["NAT"] });
    const input = f.ask();
    expect(focused(f.el)).toBe(input);
    expect(f.doc.body.one("hueke-sheet-title").textContent).toBe("Entities");
    expect(f.sheets()[0]?.getAttribute("role")).toBe("dialog");
    expect(f.chips()).toEqual(["@NAT×", "+ Entity"]);
    expect(f.el.one("hueke-chip-field").classList.contains("is-editing")).toBe(false);
  });

  it("stays for several values, until its ×, a press on the rest or Escape", async () => {
    const f = onTouch();
    const ways: (() => void)[] = [
      () => f.doc.body.one("hueke-sheet-head").tags("button")[0]?.fire("click"),
      () => {
        f.doc.body.one("hueke-sheet-cover").fire("click");
      },
      () => focused(f.el)?.fire("keydown", { key: "Escape" }),
      // Wherever the focus is.
      () => {
        f.doc.fire("keydown", { key: "Escape" });
      },
    ];
    for (const [i, close] of ways.entries()) {
      const input = f.ask();
      enter(input, `A${String(i)}`);
      enter(input, `B${String(i)}`);
      // Leaving the text, as when the keyboard goes down, does not close it.
      input.blur();
      f.doc.fire("pointerdown");
      f.doc.fire("pointerup");
      await left();
      expect(f.sheets()).toHaveLength(1);
      input.focus();
      close();
      expect(f.sheets()).toEqual([]);
      expect(f.doc.body.all("hueke-sheet-cover")).toEqual([]);
      // Each chosen is a chip once it is closed.
      expect(f.chips().slice(-3)).toEqual([`@A${String(i)}×`, `@B${String(i)}×`, "+ Entity"]);
    }
    expect(f.chosen.at(-1)).toHaveLength(8);
  });

  it("closes once its one value is chosen, and goes on", () => {
    let next = 0;
    const f = onTouch({ single: true, onChosen: () => next++ });
    enter(f.ask(), "AMY");
    expect(f.sheets()).toEqual([]);
    expect(f.chips()).toEqual(["@AMY×"]);
    expect(next).toBe(1);
    // Closed without a choice, the value stays and nothing follows.
    f.ask();
    f.doc.body.one("hueke-sheet-cover").fire("click");
    expect(f.chips()).toEqual(["@AMY×"]);
    expect(f.chosen).toEqual([["AMY"]]);
    expect(next).toBe(1);
  });

  it("goes away with its field, choosing nothing", async () => {
    let next = 0;
    const f = onTouch({ single: true, onChosen: () => next++ });
    f.ask();
    f.el.replaceChildren();
    await vi.waitFor(() => {
      expect(f.sheets()).toEqual([]);
    });
    expect(f.doc.body.all("hueke-sheet-cover")).toEqual([]);
    expect(f.chosen).toEqual([]);
    expect(next).toBe(0);
  });

  it("is for touch only", () => {
    const mouse = field({ sheet: "Entities" });
    mouse.open();
    expect(mouse.el.all("hueke-picker")).toHaveLength(1);
    expect(mouse.el.ownerDocument.body.all("hueke-sheet")).toEqual([]);
  });
});

describe("textChip", () => {
  function text(o: Partial<Parameters<typeof textChip>[1]> = {}) {
    const { el, html } = surface();
    const typed: string[] = [];
    textChip(html, { value: "", field: "Comment", onChange: (v) => typed.push(v), ...o });
    return {
      el,
      typed,
      open(): FakeElement {
        el.one("hueke-chip-edit").fire("click");
        const [input] = el.tags("input");
        if (!input) throw new Error("no field");
        return input;
      },
    };
  }

  it("is a dashed chip until it has a text, then a chip that edits it", () => {
    const f = text({ label: (v) => `; ${v}` });
    expect(chipsOf(f.el)).toEqual([addText("Comment")]);
    const input = f.open();
    expect(focused(f.el)).toBe(input);
    expect(input.getAttribute("aria-label")).toBe("Comment");
    input.type(" night ");
    expect(f.typed).toEqual(["night"]);
    input.fire("keydown", { key: "Enter" });
    expect(chipsOf(f.el)).toEqual(["; night×"]);
    expect(f.open().value).toBe("night");
  });

  it("shows the text alone, what it is in its tooltip, and takes it away with its ×", () => {
    const f = text({ value: "night" });
    expect(chipsOf(f.el)).toEqual(["night×"]);
    expect(f.el.one("hueke-chip").getAttribute("title")).toBe("Comment: night");
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.typed).toEqual([""]);
    expect(chipsOf(f.el)).toEqual([addText("Comment")]);
  });

  it("shows on its chip the value the text stands for", () => {
    const f = text({ read: (v) => v.toUpperCase() });
    const input = f.open();
    input.type("night");
    // The field is left as typed meanwhile.
    expect(input.value).toBe("night");
    input.fire("keydown", { key: "Escape" });
    expect(chipsOf(f.el)).toEqual(["NIGHT×"]);
  });

  it("leaves Enter to an input method composing text", () => {
    const f = text();
    const input = f.open();
    input.fire("keydown", { key: "Enter", isComposing: true });
    expect(f.el.tags("input")).toEqual([input]);
  });

  it("brings its chip back a moment after the focus left", async () => {
    const f = text();
    f.open().type("night");
    focused(f.el)?.blur();
    expect(f.el.tags("input")).toHaveLength(1);
    await left();
    expect(chipsOf(f.el)).toEqual(["night×"]);
    expect(focused(f.el)).toBeNull();
  });
});

describe("amountChip", () => {
  function amount(
    number: string,
    commodity: string,
    o: { readonly usual?: string; readonly sheet?: string } = {},
    touch = false,
  ) {
    const { el, html } = surface({ touch });
    const typed: (readonly [string, string])[] = [];
    amountChip(html, {
      number,
      commodity,
      commodities: () => [named("NTD"), named("USD")],
      ...o,
      onChange: (n, c) => typed.push([n, c]),
    });
    return { el, typed };
  }

  it("is one chip, and two fields side by side while typed", async () => {
    const f = amount("5", "NTD");
    expect(chipsOf(f.el)).toEqual(["5 NTD×"]);
    f.el.one("hueke-chip-edit").fire("click");
    const number = f.el.one("hueke-form-number");
    const commodity = f.el.one("hueke-form-commodity");
    expect(focused(f.el)).toBe(number);
    expect(listed(commodity)).toEqual([]);
    number.type("12");
    // Going from one field to the other does not leave the amount.
    commodity.focus();
    expect(listed(commodity)).toEqual(["NTD", "USD"]);
    await left();
    expect(f.el.one("hueke-form-commodity")).toBe(commodity);
    commodity.type("USD");
    commodity.fire("keydown", { key: "Enter" });
    expect(f.typed).toEqual([
      ["12", "NTD"],
      ["12", "USD"],
    ]);
    expect(chipsOf(f.el)).toEqual(["12 USD×"]);
  });

  it("stays and closes as at first, however often it was opened", async () => {
    const f = amount("5", "NTD");
    for (const number of ["6", "7", "8"]) {
      const chip = f.el.one("hueke-chip-edit");
      chip.focus();
      chip.fire("click");
      f.el.one("hueke-form-number").type(number);
      f.el.one("hueke-form-commodity").focus();
      await left();
      expect(f.el.all("hueke-form-commodity")).toHaveLength(1);
      focused(f.el)?.blur();
      await left();
      expect(chipsOf(f.el)).toEqual([`${number} NTD×`]);
    }
    expect(f.typed).toEqual([
      ["6", "NTD"],
      ["7", "NTD"],
      ["8", "NTD"],
    ]);
  });

  it("splits what is typed as the ledger writes it into the number and the commodity", () => {
    const f = amount("5", "NTD");
    f.el.one("hueke-chip-edit").fire("click");
    const number = f.el.one("hueke-form-number");
    number.type("１８０ USD");
    expect(f.typed).toEqual([["180", "USD"]]);
    expect(f.el.one("hueke-form-commodity").value).toBe("USD");
    // The field is left as typed meanwhile.
    expect(number.value).toBe("１８０ USD");
    number.type("(1000/3) USD");
    number.fire("keydown", { key: "Enter" });
    // Set as a fraction, as on a card.
    expect(chipsOf(f.el)).toEqual(["(1000⁄3) USD×"]);
    expect(f.typed.at(-1)).toEqual(["(1000/3)", "USD"]);
  });

  it("has the commodity typed with the number only while it is there", () => {
    const f = amount("", "NTD");
    f.el.one("hueke-chip-edit").fire("click");
    const number = f.el.one("hueke-form-number");
    const commodity = f.el.one("hueke-form-commodity");
    // A slip of a letter, corrected, and a commodity taken back a letter at a time.
    for (const text of ["18o", "18", "180", "180 USD", "180 US", "180 U", "180 ", "180"])
      number.type(text);
    expect(f.typed.map(([, unit]) => unit)).toEqual([
      "o",
      "NTD",
      "NTD",
      "USD",
      "US",
      "U",
      "NTD",
      "NTD",
    ]);
    expect(commodity.value).toBe("NTD");
    // Typed in its own field, it is that from then on.
    commodity.type("JPY");
    number.type("200 USD");
    number.type("200");
    expect(f.typed.at(-1)).toEqual(["200", "JPY"]);
  });

  it("is a dashed chip without a number, its commodity kept for the next", () => {
    const f = amount("5", "NTD");
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.typed).toEqual([["", "NTD"]]);
    expect(chipsOf(f.el)).toEqual([addText(t("col.amount"))]);
    f.el.one("hueke-chip-edit").fire("click");
    expect(f.el.one("hueke-form-commodity").value).toBe("NTD");
  });

  it("has the usual commodity for a number alone, where the one before had its own", () => {
    const f = amount("NT$180", "", { usual: "NTD" });
    expect(chipsOf(f.el)).toEqual(["NT$180×"]);
    f.el.one("hueke-chip-edit").fire("click");
    expect(f.el.one("hueke-form-commodity").value).toBe("");
    const number = f.el.one("hueke-form-number");
    for (const text of ["NT$18", "180", "NT$180", "200"]) number.type(text);
    expect(f.typed).toEqual([
      ["NT$18", ""],
      ["180", "NTD"],
      ["NT$180", ""],
      ["200", "NTD"],
    ]);
  });

  it("is typed in a sheet on a touch screen, where it is asked to be", () => {
    const f = amount("5", "NTD", { sheet: "Assets:Cash" }, true);
    const { body } = f.el.ownerDocument;
    const ways: (() => void)[] = [
      () => body.one("hueke-sheet").tags("button").at(-1)?.fire("click"),
      () => body.one("hueke-sheet-head").tags("button")[0]?.fire("click"),
      () => {
        body.one("hueke-sheet-cover").fire("click");
      },
      () => focused(f.el)?.fire("keydown", { key: "Enter" }),
      () => focused(f.el)?.fire("keydown", { key: "Escape" }),
    ];
    for (const [i, close] of ways.entries()) {
      f.el.one("hueke-chip-edit").fire("click");
      expect(body.one("hueke-sheet-title").textContent).toBe("Assets:Cash");
      expect(f.el.all("hueke-form-number")).toEqual([]);
      const number = body.one("hueke-form-number");
      expect(focused(f.el)).toBe(number);
      number.type(String(10 + i));
      close();
      expect(body.all("hueke-sheet")).toEqual([]);
      expect(body.all("hueke-sheet-cover")).toEqual([]);
      expect(chipsOf(f.el)).toEqual([`${String(10 + i)} NTD×`]);
    }
    // Another's field, as of a Balance, stays where its chip is.
    const plain = amount("5", "NTD", {}, true);
    plain.el.one("hueke-chip-edit").fire("click");
    expect(plain.el.all("hueke-form-number")).toHaveLength(1);
    expect(plain.el.ownerDocument.body.all("hueke-sheet")).toEqual([]);
  });
});

describe("amountChip with what Core fills in", () => {
  const FILLED = { value: "-120", commodity: "NTD", negative: true };
  function amount(number = "") {
    const { el, html } = surface();
    const typed: (readonly [string, string])[] = [];
    const place = amountChip(html, {
      number,
      commodity: "NTD",
      commodities: () => [],
      onChange: (n, c) => typed.push([n, c]),
    });
    return { el, typed, place };
  }

  it("shows it in the dashed chip, set off from one typed, and takes it back", () => {
    const { el, typed, place } = amount();
    place.fill(FILLED);
    const chip = el.one("hueke-chip-add");
    expect(chip.textContent).toBe("-120 NTD");
    expect(chip.one("hueke-form-filled").classList.contains("hueke-negative")).toBe(true);
    expect(chip.getAttribute("title")).toBe(t("form.filledIn"));
    expect(el.all("hueke-chip-remove")).toEqual([]);
    place.fill(undefined);
    expect(chipsOf(el)).toEqual([addText(t("col.amount"))]);
    // Only shown: nothing was typed.
    expect(typed).toEqual([]);
  });

  it("suggests it in the empty field, and waits for the chip while one is typed", () => {
    const { el, place } = amount();
    place.fill(FILLED);
    el.one("hueke-chip-edit").fire("click");
    const number = el.one("hueke-form-number");
    expect(number.value).toBe("");
    expect(number.placeholder).toBe("-120");
    place.fill({ value: "5", commodity: "USD", negative: false });
    expect(el.one("hueke-form-number")).toBe(number);
    number.fire("keydown", { key: "Enter" });
    expect(chipsOf(el)).toEqual(["5 USD"]);
  });

  it("leaves an amount typed as it is", () => {
    const { el, place } = amount("7");
    place.fill(FILLED);
    expect(chipsOf(el)).toEqual(["7 NTD×"]);
  });
});

describe("noteField", () => {
  function note(value = "", touch = false) {
    const { el, html } = surface({ touch });
    const typed: string[] = [];
    noteField(html, { value, field: "Comment", onChange: (v) => typed.push(v) });
    return {
      el,
      typed,
      open(): FakeElement {
        el.one("hueke-chip-edit").fire("click");
        return (touch ? el.ownerDocument.body : el).one("hueke-form-note-text");
      },
    };
  }

  it("takes comments over several lines, where Enter starts another", () => {
    const f = note();
    expect(chipsOf(f.el)).toEqual([addText("Comment")]);
    const text = f.open();
    expect(text.tagName).toBe("textarea");
    expect(focused(f.el)).toBe(text);
    text.type("by night\nin the rain");
    text.fire("keydown", { key: "Enter" });
    expect(f.el.one("hueke-form-note-text")).toBe(text);
    text.fire("keydown", { key: "Enter", ctrlKey: true });
    expect(f.typed).toEqual(["by night\nin the rain"]);
    expect(f.el.one("hueke-note-block").textContent).toBe("by night\nin the rain");
    expect(chipsOf(f.el)).toEqual([]);
  });

  it.each([
    ["Escape", { key: "Escape" }],
    ["⌘ and Enter", { key: "Enter", metaKey: true }],
  ])("ends with %s, and not while an input method composes", (_name, key) => {
    const f = note("night");
    const text = f.open();
    expect(text.value).toBe("night");
    text.fire("keydown", { ...key, isComposing: true });
    expect(f.el.all("hueke-form-note-text")).toEqual([text]);
    text.fire("keydown", key);
    expect(f.el.all("hueke-form-note-text")).toEqual([]);
  });

  it("takes each line with the ledger's sign or without", () => {
    const f = note();
    const text = f.open();
    text.type("; night\n；rain\n;wind; and more");
    expect(f.typed).toEqual(["night\nrain\nwind; and more"]);
    // Left as typed meanwhile, then as it was read.
    expect(text.value).toBe("; night\n；rain\n;wind; and more");
    text.fire("change");
    expect(text.value).toBe("night\nrain\nwind; and more");
  });

  it("grows with its lines, up to ten", () => {
    const f = note();
    const text = f.open();
    expect(text.rows).toBe(2);
    text.type("1\n2\n3\n4");
    expect(text.rows).toBe(4);
    text.type(Array.from({ length: 30 }, (_, i) => `line ${String(i)}`).join("\n"));
    expect(text.rows).toBe(10);
  });

  it("is taken away with its ×", () => {
    const f = note("night\nrain");
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.typed).toEqual([""]);
    expect(chipsOf(f.el)).toEqual([addText("Comment")]);
  });

  it("is typed in a sheet on a touch screen", () => {
    const f = note("", true);
    const { body } = f.el.ownerDocument;
    f.open().type("night");
    expect(body.one("hueke-sheet-title").textContent).toBe("Comment");
    body.one("hueke-sheet").tags("button").at(-1)?.fire("click");
    expect(body.all("hueke-sheet")).toEqual([]);
    expect(f.el.one("hueke-note-block").textContent).toBe("night");
  });
});

describe("rateChip", () => {
  function rate(what: "price" | "cost", value: Partial<Rate> = {}) {
    const { el, html } = surface();
    const got: Rate[] = [];
    rateChip(html, {
      what,
      value: { kind: "unit", number: "", commodity: "", ...value },
      usual: "NTD",
      commodities: () => [named("NTD")],
      onChange: (v) => got.push(v),
    });
    return { el, got };
  }

  it.each([
    ["price", "unit", "@ 32.1 NTD×"],
    ["price", "total", "@@ 32.1 NTD×"],
    ["cost", "unit", "{32.1 NTD}×"],
    ["cost", "total", "{{32.1 NTD}}×"],
  ] as const)("shows a %s for the %s as the ledger writes it", (what, kind, chip) => {
    expect(chipsOf(rate(what, { kind, number: "32.1", commodity: "NTD" }).el)).toEqual([chip]);
  });

  it("is typed as an amount, and what it is for chosen beside it", () => {
    const { el, got } = rate("price");
    expect(chipsOf(el)).toEqual([addText(t("transaction.price"))]);
    el.one("hueke-chip-edit").fire("click");
    const number = el.one("hueke-form-number");
    expect(focused(el)).toBe(number);
    // The usual commodity is there before a number is.
    expect(el.one("hueke-form-commodity").value).toBe("NTD");
    number.type("30");
    const kinds = el.one("hueke-form-rate");
    const chosen = (): string | undefined => kinds.one("is-active").textContent;
    expect(kinds.tags("button").map((x) => x.textContent)).toEqual([
      t("form.rate.unit"),
      t("form.rate.total"),
    ]);
    expect(chosen()).toBe(t("form.rate.unit"));
    kinds.tags("button")[1]?.fire("click");
    expect(chosen()).toBe(t("form.rate.total"));
    // The focus stays with the amount, which keeps the keyboard.
    expect(focused(el)).toBe(number);
    number.fire("keydown", { key: "Enter" });
    expect(got.at(-1)).toEqual({ kind: "total", number: "30", commodity: "NTD" });
    expect(chipsOf(el)).toEqual(["@@ 30 NTD×"]);
    el.one("hueke-chip-remove").fire("click");
    expect(got.at(-1)?.number).toBe("");
    expect(chipsOf(el)).toEqual([addText(t("transaction.price"))]);
  });
});

describe("lineChip", () => {
  function line(value: Partial<LineParts> = {}) {
    const { el, html } = surface();
    const got: LineParts[] = [];
    const place = lineChip(html, {
      value: { ...NO_LINE, ...value },
      names: () => [named("Tea"), named("Cake")],
      onChange: (v) => got.push(v),
    });
    return { el, got, place };
  }

  it.each<readonly [string, Partial<LineParts>]>([
    ["Tea3 cups × 40 NTD = 120 NTD×", { quantity: "3 cups", price: "40 NTD", total: "120 NTD" }],
    ["Tea = 120 NTD×", { total: "120 NTD" }],
    ["Tea3 cups×", { quantity: "3 cups" }],
    ["Tea×", {}],
  ])("shows a line as %s", (chip, parts) => {
    expect(chipsOf(line({ name: "Tea", ...parts }).el)).toEqual([chip]);
  });

  it("is typed part by part, Enter going to the next and ending after the last", () => {
    const f = line();
    expect(chipsOf(f.el)).toEqual([]);
    f.place.open();
    const texts = f.el.tags("input");
    expect(texts.map((x) => x.placeholder)).toEqual(["Item", "Quantity", "Unit price", "Total"]);
    const values = ["Tea ", "３ cups", "40 NTD", "120 NTD"];
    texts.forEach((text, i) => {
      expect(focused(f.el)).toBe(text);
      text.type(values[i] ?? "");
      text.fire("keydown", { key: "Enter" });
    });
    expect(f.got.at(-1)).toEqual({
      name: "Tea",
      quantity: "3 cups",
      price: "40 NTD",
      total: "120 NTD",
    });
    expect(chipsOf(f.el)).toEqual(["Tea3 cups × 40 NTD = 120 NTD×"]);
  });

  it("takes a name of the ledger's from its list, and goes on to the quantity", () => {
    const f = line();
    f.place.open();
    const [name, quantity] = f.el.tags("input");
    if (!name) throw new Error("no name");
    expect(listed(name)).toEqual(["Tea", "Cake"]);
    name.parent?.all("hueke-picker-row")[1]?.fire("click");
    expect(name.value).toBe("Cake");
    expect(focused(f.el)).toBe(quantity);
  });

  it("is gone with its ×", () => {
    const f = line({ name: "Tea", total: "120 NTD" });
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.got).toEqual([NO_LINE]);
    expect(chipsOf(f.el)).toEqual([]);
  });
});

describe("flagChip", () => {
  it("is so with a press on its dashed chip, and no longer with its ×", () => {
    const { el, html } = surface();
    const got: boolean[] = [];
    flagChip(html, {
      value: false,
      text: "Cleared",
      lead: () => undefined,
      onChange: (v) => got.push(v),
    });
    expect(chipsOf(el)).toEqual([addText("Cleared")]);
    el.one("hueke-chip-add").fire("click");
    expect(chipsOf(el)).toEqual(["Cleared×"]);
    el.one("hueke-chip-remove").fire("click");
    expect(chipsOf(el)).toEqual([addText("Cleared")]);
    expect(got).toEqual([true, false]);
  });
});

describe("a sheet opened from a dialog", () => {
  it("is in the dialog, which keeps the focus to itself, beside what it has", () => {
    const { el } = surface({ touch: true });
    const { ownerDocument: doc } = el;
    const dialog = doc.createElement("div");
    dialog.className = "modal-container";
    const modal = doc.createElement("div");
    el.appendChild(dialog).appendChild(modal);
    const view = modal as unknown as HTMLElement;
    chipField(view, {
      items: [],
      selected: [],
      add: "+ Entity",
      sheet: "Entities",
      onChange: () => undefined,
    });
    amountChip(view, {
      number: "",
      commodity: "NTD",
      commodities: () => [],
      sheet: "Amount",
      onChange: () => undefined,
    });
    for (const chip of modal.all("hueke-chip-edit")) {
      chip.fire("click");
      expect(dialog.one("hueke-sheet").parent).toBe(dialog);
      expect(dialog.one("hueke-sheet-cover").parent).toBe(dialog);
      expect(doc.body.all("hueke-sheet")).toEqual([]);
      expect(dialog.contains(focused(el))).toBe(true);
      dialog.one("hueke-sheet-cover").fire("click");
      expect(dialog.all("hueke-sheet")).toEqual([]);
    }
  });
});

describe("menuChip", () => {
  function menu(o: { readonly always?: boolean } = {}) {
    const { el, html } = surface();
    const menus: (readonly MenuEntry[])[] = [];
    const chosen: string[] = [];
    const host = hostOf({
      showMenu: (entries) => {
        menus.push(entries);
      },
    });
    menuChip(html, host, {
      choices: [
        { value: "", title: "None", icon: "circle" },
        { value: "in", title: "Receivable", icon: "arrow-down-left" },
      ],
      value: "",
      field: "Obligation",
      ...o,
      onChange: (v) => chosen.push(v),
    });
    const open = (): readonly MenuEntry[] => {
      el.one("hueke-chip-edit").fire("click");
      return menus.at(-1) ?? [];
    };
    return { el, chosen, open };
  }

  it("chooses from the platform's menu, its first choice being none", () => {
    const { el, chosen, open } = menu();
    expect(chipsOf(el)).toEqual([addText("Obligation")]);
    expect(open().map((m) => [m.title, m.checked])).toEqual([
      ["None", true],
      ["Receivable", false],
    ]);
    open()[1]?.onClick();
    expect(chipsOf(el)).toEqual(["Receivable×"]);
    expect(el.all("hueke-menu-chevron")).toEqual([]);
    expect(open().map((m) => m.checked)).toEqual([false, true]);
    el.one("hueke-chip-remove").fire("click");
    expect(chosen).toEqual(["in", ""]);
    expect(chipsOf(el)).toEqual([addText("Obligation")]);
  });

  it("always has a value where asked to, the first by default, and no ×", () => {
    const { el, chosen, open } = menu({ always: true });
    expect(chipsOf(el)).toEqual(["None"]);
    expect(el.all("hueke-chip-add")).toEqual([]);
    open()[1]?.onClick();
    expect(chipsOf(el)).toEqual(["Receivable"]);
    expect(el.all("hueke-chip-remove")).toEqual([]);
    expect(el.all("hueke-menu-chevron")).toHaveLength(1);
    // Choosing what is chosen changes nothing.
    open()[1]?.onClick();
    expect(chosen).toEqual(["in"]);
    // The menu is the way back.
    open()[0]?.onClick();
    expect(chipsOf(el)).toEqual(["None"]);
    expect(chosen).toEqual(["in", ""]);
  });
});

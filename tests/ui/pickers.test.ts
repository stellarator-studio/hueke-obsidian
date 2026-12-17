import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { choicePicker } from "../../srcs/ui/views/pickers/choice";
import { countedItems } from "../../srcs/ui/views/pickers/items";
import { surface, typed } from "../helpers";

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
  /** An inline picker, open at once, that takes new values. */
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
      inline: true,
      open: true,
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

import { describe, expect, it } from "vitest";
import { finder } from "../../srcs/ui/views/pickers/finder";
import { focused, surface, type FakeElement } from "../helpers";

const TREE = [
  {
    id: "Assets:Bank",
    label: "Bank",
    title: "Assets:Bank",
    children: [
      { id: "Assets:Bank:Joint", label: "Ours", note: "Joint", title: "Assets:Bank:Joint · Ours" },
      { id: "Assets:Bank:Mine", label: "Mine", title: "Assets:Bank:Mine" },
    ],
  },
  { id: "Assets:Cash", label: "Cash", title: "Assets:Cash" },
];

/** A button with its list, on a tree within an account. */
function menu(o: Partial<ReturnType<Parameters<typeof finder>[3]>> = {}, touch = false) {
  const { el, html } = surface({ touch });
  const button = el.ownerDocument.createElement("button");
  el.appendChild(button);
  const chosen: string[] = [];
  const opened = new Set<string>();
  const toggle = finder(button as unknown as HTMLElement, html, "Assets", () => ({
    items: TREE,
    opened,
    within: true,
    onChoose: (id) => chosen.push(id),
    ...o,
  }));
  const { body } = el.ownerDocument;
  const rows = (): FakeElement[] => [el, body].flatMap((x) => x.all("hueke-picker-row"));
  return { el, body, button, chosen, toggle, rows, ids: () => rows().map((r) => r.dataset.id) };
}

describe("finder", () => {
  it("opens the list under the button with the focus in its search, and closes it again", () => {
    const m = menu();
    m.toggle();
    expect(m.button.getAttribute("aria-expanded")).toBe("true");
    expect(focused(m.el)).toBe(m.el.one("hueke-picker-input"));
    m.toggle();
    expect(m.el.all("hueke-finder")).toEqual([]);
    expect(m.button.getAttribute("aria-expanded")).toBe("false");
    expect(focused(m.el)).toBe(m.button);
    m.toggle();
    m.el.one("hueke-picker-input").fire("keydown", { key: "Escape" });
    expect(m.el.all("hueke-finder")).toEqual([]);
    expect(focused(m.el)).toBe(m.button);
  });

  it("chooses the item pressed, and closes", () => {
    const m = menu();
    m.toggle();
    m.rows()[1]?.fire("click");
    expect(m.chosen).toEqual(["Assets:Cash"]);
    expect(m.el.all("hueke-finder")).toEqual([]);
  });

  it("has a tree closed at first, and opens it again as it was left", () => {
    const m = menu();
    m.toggle();
    expect(m.ids()).toEqual(["Assets:Bank", "Assets:Cash"]);
    m.rows()[0]?.fire("keydown", { key: "ArrowRight" });
    const all = ["Assets:Bank", "Assets:Bank:Joint", "Assets:Bank:Mine", "Assets:Cash"];
    expect(m.ids()).toEqual(all);
    // The keyboard goes on from the same row.
    expect(focused(m.el)?.dataset.id).toBe("Assets:Bank");
    m.toggle();
    m.toggle();
    expect(m.ids()).toEqual(all);
    m.rows()[0]?.fire("keydown", { key: "ArrowLeft" });
    expect(m.ids()).toEqual(["Assets:Bank", "Assets:Cash"]);
  });

  it("searches the items' own names, not the name they are all under", () => {
    const m = menu();
    const find = (text: string): void => {
      m.toggle();
      const search = m.el.one("hueke-picker-input");
      search.value = text;
      search.fire("keydown", { key: "Enter" });
    };
    find("assets");
    expect(m.chosen).toEqual([]);
    m.toggle();
    find("ours");
    expect(m.chosen).toEqual(["Assets:Bank:Joint"]);
  });

  it("lists the suggested items until something is typed, the one there is now marked", () => {
    const items = ["TWD", "USD", "JPY"].map((id) => ({ id, label: id }));
    const m = menu({ items, suggested: items.slice(0, 2), now: "USD", within: false });
    m.toggle();
    expect(m.ids()).toEqual(["TWD", "USD"]);
    expect(m.el.all("is-selected").map((r) => r.dataset.id)).toEqual(["USD"]);
    const search = m.el.one("hueke-picker-input");
    search.value = "jpy";
    search.fire("keydown", { key: "Enter" });
    expect(m.chosen).toEqual(["JPY"]);
  });

  it("opens in a sheet on a touch screen", () => {
    const m = menu({}, true);
    m.toggle();
    expect(m.el.all("hueke-finder")).toEqual([]);
    expect(m.body.one("hueke-sheet-title").textContent).toBe("Assets");
    m.body.all("hueke-picker-row")[1]?.fire("click");
    expect(m.chosen).toEqual(["Assets:Cash"]);
    expect(m.body.all("hueke-sheet")).toEqual([]);
  });
});

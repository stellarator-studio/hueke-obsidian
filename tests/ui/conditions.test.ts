import { describe, expect, it } from "vitest";
import { AXES, NO_FILTERS, type Condition, type Filters } from "../../srcs/ledger/filters";
import { t } from "../../srcs/i18n";
import { conditionPanel } from "../../srcs/ui/views/conditions";
import {
  chipsOf,
  contextOf,
  DECLARATIONS,
  focused,
  ledger,
  surface,
  type FakeElement,
} from "../helpers";

const TEXT = `${DECLARATIONS}account Assets:Bank:Joint
    primary NTD
account Assets:Bank:Mine
    primary NTD
account Assets:Receivable
    obligation receivable

2026-10-01 * "Lunch" #trip
    Expenses:Food  120 NTD
    Assets:Cash
`;

/** The panel with the conditions that are chosen from lists, and what it applies. */
function panel(
  filters: Partial<Filters> = {},
  touch = false,
  conditions: readonly Condition[] = ["accounts", "who", "tag"],
) {
  const { el, html } = surface({ touch });
  const applied: Filters[] = [];
  const { c, menus } = contextOf(ledger(TEXT));
  conditionPanel(html, {
    host: c.host,
    ledger: c.ledger,
    filters: { ...NO_FILTERS, ...filters },
    conditions,
    weekStart: "monday",
    apply: (f) => applied.push(f),
    close: () => undefined,
  });
  const press = (text: string): void => {
    const chip = el.all("hueke-chip-edit").find((x) => x.textContent === text);
    if (!chip) throw new Error(`no chip ${text}`);
    chip.fire("click");
  };
  const choose = (from: FakeElement, id: string): void => {
    from
      .all("hueke-picker-row")
      .find((r) => r.dataset.id === id)
      ?.fire("click");
  };
  return {
    el,
    applied,
    menus,
    press,
    choose,
    apply: () => {
      el.one("mod-cta").fire("click");
    },
  };
}

describe("conditionPanel", () => {
  it("has each condition's values as chips, written as the ledger names them", () => {
    const p = panel({ accounts: "Assets:Bank,Assets:Cash", tag: "#trip" });
    expect(chipsOf(p.el)).toEqual([
      "Assets:Bank×",
      "Assets:Cash×",
      "Choose…",
      "Choose…",
      "#trip×",
      "Choose…",
    ]);
    // No list is open yet, and no keyboard comes up.
    expect(p.el.all("hueke-picker")).toEqual([]);
    expect(focused(p.el)?.textContent).toBe("Assets:Bank");
  });

  it("takes several values at once, an account with those under it", () => {
    const p = panel({ accounts: "Assets:Bank:Joint" });
    // A chip pressed opens the accounts from the top, where the others can be chosen too.
    p.press("Assets:Bank:Joint");
    // An account with others under it opens its level, where it comes first.
    p.choose(p.el, "Assets");
    p.choose(p.el, "Assets:Cash");
    p.choose(p.el, "Assets:Bank");
    p.choose(p.el, "Assets:Bank");
    p.apply();
    expect(p.applied[0]?.accounts).toBe("Assets:Cash,Assets:Bank");
  });

  it("only chooses from the accounts there are, and adds none", () => {
    const p = panel();
    p.press("Choose…");
    expect(p.el.all("hueke-picker-new")).toEqual([]);
    const input = p.el.one("hueke-picker-input");
    input.value = "Assets:Nowhere";
    input.fire("keydown", { key: "Enter" });
    expect(p.el.all("hueke-picker-new")).toEqual([]);
    p.apply();
    expect(p.applied[0]?.accounts).toBe("");
  });

  it("stays open while its rows are used from the keyboard, though each press draws them anew", () => {
    const p = panel();
    p.press("Choose…");
    const row = (id: string): FakeElement | undefined =>
      p.el.all("hueke-picker-row").find((r) => r.dataset.id === id);
    row("Assets")?.focus();
    row("Assets")?.fire("keydown", { key: "ArrowRight" });
    expect(focused(p.el)).toBe(row("Assets"));
    row("Assets:Cash")?.focus();
    row("Assets:Cash")?.fire("keydown", { key: "Enter" });
    expect(p.el.one("hueke-picker-drop").hidden).toBe(false);
    p.choose(p.el, "Assets:Bank");
    p.choose(p.el, "Assets:Bank");
    p.apply();
    expect(p.applied[0]?.accounts).toBe("Assets:Cash,Assets:Bank");
  });

  it("does not show an obligation's own name, in its chip or its tooltip", () => {
    const p = panel({ accounts: "Assets:Receivable:lunch-1011" });
    const chip = p.el.one("hueke-chip-value");
    expect(chip.textContent).not.toContain("lunch-1011");
    expect(chip.getAttribute("title")).not.toContain("lunch-1011");
  });

  it("opens the lists in a sheet on a touch screen, which stays for several", () => {
    const p = panel({}, true);
    const { body } = p.el.ownerDocument;
    p.press("Choose…");
    p.choose(body, "Assets");
    p.choose(body, "Assets:Cash");
    p.choose(body, "Assets:Bank");
    p.choose(body, "Assets:Bank");
    expect(body.all("hueke-sheet")).toHaveLength(1);
    body.one("hueke-sheet-cover").fire("click");
    expect(chipsOf(p.el).slice(0, 3)).toEqual(["Assets:Cash×", "Assets:Bank×", "Choose…"]);
    p.apply();
    expect(p.applied[0]?.accounts).toBe("Assets:Cash,Assets:Bank");
  });

  it("has the axis of time as one of a few, chosen from the platform's menu", () => {
    const p = panel({}, false, ["axis"]);
    expect(chipsOf(p.el)).toEqual([t("axis.default")]);
    p.press(t("axis.default"));
    p.menus.at(-1)?.[1]?.onClick();
    // The chip drawn anew has the focus, so the panel's keys still work.
    expect(focused(p.el)?.textContent).toBe(t(`axis.${AXES[0] ?? "effective"}`));
    p.apply();
    expect(p.applied[0]?.axis).toBe(AXES[0]);
  });
});

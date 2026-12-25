import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { LedgerOptions } from "../../srcs/ui/views/options";
import { after, chipsOf, contextOf, ledger, settle, surface } from "../helpers";

const TEXT = `option timezone Asia/Taipei
account Assets:Cash
    open: 2026-01-01
account Equity:Opening
    open: 2026-01-01
`;

/** The settings dialog on a ledger, and the root file's text after each change. */
function options(text: string, touch = false, result: "applied" | "changed" = "applied") {
  const { el, html } = surface({ touch });
  const hueke = ledger(text);
  const written: (string | undefined)[] = [];
  const context = contextOf(hueke, {
    applyEdits: (edits) => {
      written.push(after(edits, hueke.root));
      return Promise.resolve(result);
    },
  });
  const { c, menus } = context;
  const settings = new LedgerOptions();
  const draw = (): void => {
    html.textContent = "";
    settings.render(c, html);
  };
  context.redrawWith(draw);
  draw();
  return { el, written, menus, chips: (): string[] => chipsOf(el) };
}

describe("LedgerOptions", () => {
  it("has each setting always set as a chip with ▾ and no ×, and the pad account dashed", () => {
    const { el, chips } = options(TEXT);
    expect(chips()).toEqual(["Asia/Taipei", "+ Pad account", "Monday", ".", ","]);
    expect(el.all("hueke-menu-chevron")).toHaveLength(4);
    expect(options(`${TEXT}option pad-account Equity:Opening\n`).chips()[1]).toBe(
      "Equity:Opening×",
    );
  });

  it("writes one of a few values chosen from the platform's menu", async () => {
    const { el, written, menus } = options(TEXT);
    const chip = el.all("hueke-chip-edit").find((x) => x.textContent === "Monday");
    chip?.fire("click");
    const menu = menus.at(-1) ?? [];
    expect(menu).toHaveLength(7);
    expect(menu.filter((x) => x.checked).map((x) => x.title)).toEqual(["Monday"]);
    menu.find((x) => x.title === "Sunday")?.onClick();
    await settle();
    expect(written).toHaveLength(1);
    expect(written[0]).toContain("option week-start sunday");
  });

  it("writes the one chosen, and takes the pad account away with its ×", async () => {
    const zone = options(TEXT);
    zone.el.all("hueke-chip-edit")[0]?.fire("click");
    const search = zone.el.one("hueke-picker-input");
    search.value = "tokyo";
    search.fire("keydown", { key: "Enter" });
    await settle();
    expect(zone.written).toEqual([TEXT.replace("Asia/Taipei", "Asia/Tokyo")]);
    const pad = options(`${TEXT}option pad-account Equity:Opening\n`);
    pad.el.one("hueke-chip-remove").fire("click");
    await settle();
    expect(pad.written).toHaveLength(1);
    expect(pad.written[0]).not.toContain("pad-account");
  });

  it("says at the top that the file had changed, and takes the next change", async () => {
    const { el, written, menus } = options(TEXT, false, "changed");
    const sunday = async (): Promise<void> => {
      el.all("hueke-chip-edit")
        .find((x) => x.textContent === "Monday")
        ?.fire("click");
      menus
        .at(-1)
        ?.find((x) => x.title === "Sunday")
        ?.onClick();
      await settle();
    };
    await sunday();
    expect(el.textContent).toContain(t("options.changed"));
    await sunday();
    expect(written).toHaveLength(2);
  });

  it("chooses the pad account a level at a time", async () => {
    const { el, written } = options("option timezone Asia/Taipei\naccount Equity:Opening\n");
    el.all("hueke-chip-edit")[1]?.fire("click");
    for (const id of ["Equity", "Equity:Opening"])
      el.all("hueke-picker-row")
        .find((r) => r.dataset.id === id)
        ?.fire("click");
    await settle();
    expect(written).toHaveLength(1);
    expect(written[0]).toContain("option pad-account Equity:Opening\n");
  });

  it("offers only what there is: a name typed is no new account", () => {
    const { el, written } = options(TEXT);
    el.all("hueke-chip-edit")[1]?.fire("click");
    const search = el.one("hueke-picker-input");
    search.value = "Equity:Other";
    search.fire("keydown", { key: "Enter" });
    expect(el.all("hueke-picker-new")).toEqual([]);
    expect(written).toEqual([]);
  });

  it("opens both lists in a sheet on a touch screen", () => {
    const { el } = options(TEXT, true);
    const { body } = el.ownerDocument;
    for (const [i, title] of ["Time zone", "Pad account"].entries()) {
      el.all("hueke-chip-edit")[i]?.fire("click");
      expect(body.one("hueke-sheet-title").textContent).toBe(title);
      expect(el.all("hueke-picker")).toEqual([]);
      body.one("hueke-sheet-cover").fire("click");
    }
  });
});

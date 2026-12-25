import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { CommodityPrices } from "../../srcs/ui/views/prices";
import { after, contextOf, ledger, settle, surface } from "../helpers";

const TEXT = `option timezone Asia/Taipei
commodity NTD
commodity USD
2026-10-01 price USD 32 NTD
`;

/** The prices of USD, drawn again whenever they ask to be, and the file's text after each write. */
function prices(result: "applied" | "changed" = "applied") {
  const { el, html } = surface();
  const hueke = ledger(TEXT);
  const context = contextOf(hueke, { applyEdits: () => Promise.resolve(result) });
  const usd = new CommodityPrices("USD");
  const draw = (): void => {
    html.textContent = "";
    usd.render(context.c, html);
  };
  context.redrawWith(draw);
  draw();
  const typed = () => el.one("hueke-price-adjust").tags("input")[0];
  return {
    el,
    typed,
    texts: () => context.written.map((w) => after(w.edits, hueke.root)),
    write: async (price: string): Promise<void> => {
      const input = typed();
      if (!input) throw new Error("no field for the price");
      input.value = price;
      input.fire("input");
      el.one("hueke-price-adjust")
        .tags("button")
        .find((b) => b.textContent === t("commodity.adjust.write"))
        ?.fire("click");
      await settle();
    },
  };
}

describe("CommodityPrices", () => {
  it("writes the price typed as a price record, then empties the field", async () => {
    const { texts, typed, write } = prices();
    await write("33.5");
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toMatch(/price USD 33\.5 NTD\n$/);
    expect(typed()?.value).toBe("");
    expect(typed()?.disabled).toBe(false);
  });

  it("keeps what is typed, and says why, when the file had changed", async () => {
    const { el, typed, write } = prices("changed");
    await write("33.5");
    expect(el.textContent).toContain(t("options.changed"));
    expect(typed()?.value).toBe("33.5");
  });

  it("writes nothing for a price that is not one, until it is", async () => {
    const { el, texts, write } = prices();
    await write("abc");
    expect(texts()).toEqual([]);
    expect(el.textContent).toContain(t("commodity.adjust.invalid"));
    await write("33.5");
    expect(texts()).toHaveLength(1);
    expect(el.textContent).not.toContain(t("commodity.adjust.invalid"));
  });
});

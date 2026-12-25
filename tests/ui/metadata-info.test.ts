import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { MetadataInfo } from "../../srcs/ui/views/metadata-info";
import { contextOf, DECLARATIONS, ledger, surface } from "../helpers";

const TEXT = `${DECLARATIONS}
metadata channel
    display-name Channel used
    type choice
    choice ATM
    choice 1/2

2026-10-12 * "Lunch"
    ;; channel: atm
    ;; place:
    ;; document: a.pdf
    Expenses:Food  180 NTD
        ;; channel: ATM
    Assets:Cash
        ;; channel: ATM
`;

function dialog(key: string) {
  const { el, html } = surface();
  const context = contextOf(ledger(TEXT));
  new MetadataInfo(key).render(context.c, html);
  const names = el.tags("dt").map((x) => x.textContent);
  const facts = el.tags("dd").map((x) => x.textContent);
  return {
    ...context,
    el,
    fact: (name: string): string | undefined => facts[names.indexOf(name)],
    values: () => el.all("hueke-metadata-value").map((x) => x.textContent),
  };
}

describe("MetadataInfo", () => {
  it("says what is declared, and marks the values that do not fit", () => {
    const { el, fact, values } = dialog("channel");
    expect(el.textContent).toContain("Channel used");
    expect(fact(t("metadataInfo.type"))).toBe(t("metadataInfo.type.choice"));
    expect(fact(t("metadataInfo.choices"))).toBe("ATM, 1/2");
    expect(fact(t("metadataInfo.used"))).toBe("3");
    expect(values()).toEqual(["ATM(2)", `atm${t("metadataInfo.misfit")}(1)`]);
  });

  it("offers to declare a key without a declaration, and names an empty value", () => {
    const { el, fact, values, popups } = dialog("place");
    expect(fact(t("commodity.declared"))).toContain(t("commodity.undeclared"));
    expect(values()).toEqual([`${t("metadataInfo.empty")}(1)`]);
    el.one("hueke-link").click();
    expect(popups).toEqual([{ kind: "declareForm", seed: { kind: "metadata", id: "place" } }]);
  });

  it("knows the built-in key, and one the ledger does not have", () => {
    const { fact, values } = dialog("document");
    expect(fact(t("commodity.declared"))).toContain(t("metadataInfo.builtin"));
    expect(values()).toEqual(["a.pdf(1)"]);
    expect(dialog("gone").el.textContent).toBe(t("metadataInfo.gone"));
  });
});

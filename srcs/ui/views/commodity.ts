// The commodity dialog: one commodity's settings as Core gives them (hueke
// docs/core/commodities.md), read only, and how many transactions the query tab lists for it,
// which opens that query. Its parent and the commodities under it open their own dialogs. Its
// prices follow (`prices.ts`).

import { t } from "../../i18n";
import { commodityDetails, type CommodityDetails } from "../../ledger/commodity";
import { placeText } from "../../ledger/place";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { commodityLink } from "../host";
import { diagnosticLine, factList, linkTo } from "./controls";
import type { PageContext, PopupContent } from "./page";
import { CommodityPrices } from "./prices";

export class CommodityInfo implements PopupContent {
  readonly #prices: CommodityPrices;

  constructor(readonly id: string) {
    this.#prices = new CommodityPrices(id);
  }

  title(): string {
    return t("commodity.title");
  }

  heading(_c: PageContext, el: HTMLElement): void {
    el.textContent = "";
    createSpan(el, { cls: "hueke-dialog-context", text: `${this.title()} |` });
    createSpan(el, { cls: "hueke-dialog-subject", text: this.id });
  }

  render(c: PageContext, el: HTMLElement): void {
    const details = commodityDetails(c.ledger, c.diagnostics, this.id);
    if (!details) {
      createDiv(el, { cls: "hueke-empty", text: t("commodity.gone") });
      return;
    }
    const { commodity } = details;
    if (commodity.displayName !== undefined)
      createDiv(el, { cls: "hueke-commodity-name", text: commodity.displayName });

    const fact = factList(createEl(el, "dl", { cls: "hueke-facts" }));
    if (details.place) {
      const place = details.place;
      fact(t("commodity.declared"), undefined, (dd) => {
        linkTo(createSpan(dd, { text: placeText(place) }), c.host, place);
      });
    } else fact(t("commodity.declared"), t("commodity.undeclared"));
    const parent = commodity.parent;
    if (parent !== undefined)
      fact(t("commodity.parent"), undefined, (dd) => {
        this.#commodity(c, dd, parent, details.parentListed);
      });
    if (details.children.length > 0)
      fact(t("commodity.children"), undefined, (dd) => {
        details.children.forEach((child, i) => {
          if (i > 0) dd.append(", ");
          this.#commodity(c, dd, child, true);
        });
      });
    fact(t("commodity.precision"), undefined, (dd) => {
      dd.append(String(commodity.precision));
      if (!commodity.precisionWritten)
        createSpan(dd, { cls: "hueke-commodity-note", text: t("commodity.inferred") });
    });
    if (commodity.item) fact(t("commodity.item"), t("commodity.item.value"));
    this.#format(fact, details);
    if (commodity.aliases.length > 0)
      fact(
        t("commodity.aliases"),
        commodity.aliases
          .map((a) =>
            t(a.position === "prefix" ? "commodity.alias.prefix" : "commodity.alias.suffix", {
              alias: a.text,
            }),
          )
          .join(", "),
      );
    const meta = Object.entries(commodity.meta);
    if (meta.length > 0)
      fact(t("commodity.metadata"), undefined, (dd) => {
        for (const [key, value] of meta) createDiv(dd, { text: `${key}: ${value}` });
      });
    fact(t("commodity.transactions"), undefined, (dd) => {
      const text = t("transactions.count", { count: details.transactions });
      if (details.transactions === 0) {
        dd.textContent = text;
        return;
      }
      activatable(createSpan(dd, { cls: "hueke-link", text }), () => {
        c.open(commodityLink(this.id));
      });
    });

    for (const d of details.diagnostics) diagnosticLine(el, c.host, c.ledger, d);
    this.#prices.render(c, el);
  }

  /** The format as written, and below it an example amount written through it. */
  #format(fact: ReturnType<typeof factList>, details: CommodityDetails): void {
    const format = details.commodity.format;
    if (format === undefined) return;
    fact(t("commodity.format"), undefined, (dd) => {
      createDiv(dd, { cls: "hueke-commodity-format", text: format });
      if (details.example !== undefined)
        createDiv(dd, { cls: "hueke-commodity-note", text: details.example });
    });
  }

  /** A commodity's code, opening its own dialog above this one when the ledger has it. */
  #commodity(c: PageContext, parent: HTMLElement, id: string, listed: boolean): void {
    const code = createSpan(parent, { text: id });
    if (!listed) return;
    code.classList.add("hueke-link");
    activatable(code, () => {
      c.popup({ kind: "commodity", id });
    });
  }
}

// The commodity dialog: one commodity's settings as Core gives them (hueke
// docs/core/commodities.md), read only, and how many transactions the query tab lists for it,
// which opens that query. Its parent and the commodities under it open their own dialogs. Its
// holdings (`trades.ts`), its price now (`prices.ts`), and its trades and past prices as one list
// (`trades.ts`) follow, in the same commodity.

import { t } from "../../i18n";
import { commodityDetails, type CommodityDetails } from "../../ledger/commodity";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { commodityLink } from "../host";
import { declaredFact, diagnosticLine, dialogHeading, factList } from "./controls";
import { metadataFact } from "./metadata";
import type { PageContext, PopupContent } from "./context";
import { CommodityPrices } from "./prices";
import { CommodityTrades } from "./trades";

export class CommodityInfo implements PopupContent {
  readonly #prices: CommodityPrices;
  readonly #trades: CommodityTrades;

  constructor(readonly id: string) {
    this.#prices = new CommodityPrices(id);
    this.#trades = new CommodityTrades(id);
  }

  title(): string {
    return t("commodity.title");
  }

  heading(_c: PageContext, el: HTMLElement): void {
    dialogHeading(el, this.title(), this.id);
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
    const { place } = details;
    declaredFact(fact, c.host, t("commodity.declared"), place, t("commodity.undeclared"), () => {
      c.popup({ kind: "declareForm", seed: { kind: "commodity", id: this.id } });
    });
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
    metadataFact(c, fact, t("commodity.metadata"), commodity.meta);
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
    const quotes = {
      ...this.#prices.quotes(c),
      switchTo: (quote: string) => {
        this.#prices.switchTo(c, quote);
      },
    };
    this.#trades.holding(c, el, quotes);
    this.#prices.render(c, el);
    this.#trades.list(c, el, quotes.quote);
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

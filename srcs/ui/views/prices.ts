// The commodity dialog's prices (hueke docs/core/valuation.md): its value now in the report
// commodity, with where that comes from; a price to write to the ledger or to try out; the
// fallback prices kept in the settings; and its history of exchange in the ledger.

import {
  addPrice,
  type Amount,
  type PriceQuote,
  type PriceRow,
  type PriceStep,
} from "@hueke/hueke";
import { t } from "../../i18n";
import { today } from "../../ledger/calendar";
import { placeOf } from "../../ledger/place";
import { isReference, REFERENCE_DATE, referenceRows, withReference } from "../../ledger/rates";
import {
  fallbackRows,
  historyQuotes,
  priceHistory,
  reportCommodity,
  valueNow,
  withFallback,
} from "../../ledger/valuation";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { isPositive } from "../settings";
import { targetFile } from "../../ledger/write";
import { amountInto, amountText, button, commodityMenu, factList, linkTo, table } from "./controls";
import type { PageContext } from "./page";

/**
 * A unit price: as it is when written, such as a price record or one typed in; otherwise rounded
 * as every amount is, with its exact value on hover.
 */
function unitPrice(c: PageContext, parent: HTMLElement, a: Amount, written: boolean): void {
  if (written) amountInto(createSpan(parent, { cls: "hueke-amount" }), c.show.asWritten(a));
  else amountText(parent, c.show, a);
}

/** A unit price as typed: digits with `.` as the decimal mark; Core's values read it as written. */
const typedPrice = (text: string): string | undefined => {
  const v = text.trim();
  return /^\d+(\.\d+)?$/.test(v) && isPositive(v) ? v : undefined;
};

export class CommodityPrices {
  /** The commodity the value is shown in, when switched from the report commodity. */
  #quote: string | undefined;
  /** A price tried out, shown until cleared; never saved. */
  #trial: string | undefined;
  #typed = "";
  #message: string | undefined;
  #busy = false;

  constructor(readonly id: string) {}

  render(c: PageContext, el: HTMLElement): void {
    const settings = c.host.settings();
    const rows = priceHistory(c.ledger, this.id);
    const table = settings.fallbackPrices;
    const report = reportCommodity(c.ledger, settings.reportCommodity);
    // The commodities it can be shown in: the report commodity, then those its prices are in.
    const choices = [
      ...new Set([
        ...(report === undefined ? [] : [report]),
        ...historyQuotes(rows),
        ...fallbackRows(table, this.id).map((e) => e.quote),
      ]),
    ].filter((x) => x !== this.id);
    const quote =
      this.#quote !== undefined && choices.includes(this.#quote) ? this.#quote : choices[0];

    const fact = factList(createEl(el, "dl", { cls: "hueke-facts" }));
    if (quote !== undefined) {
      fact(t("commodity.value"), undefined, (dd) => {
        const q = valueNow(c.ledger, this.id, quote, withReference(table), this.#trial);
        this.#value(c, dd, quote, q);
        commodityMenu(c.host, c.ledger, dd, choices, quote, (x) => {
          this.#quote = x;
          this.#trial = undefined;
          c.redraw();
        });
      });
      fact(t("commodity.adjust"), undefined, (dd) => {
        this.#adjust(c, dd, quote);
      });
    }
    fact(t("commodity.fallback"), undefined, (dd) => {
      this.#fallback(c, dd);
    });
    this.#history(c, el, rows);
  }

  /** The value now, where it comes from, and each step of its path. */
  #value(c: PageContext, dd: HTMLElement, quote: string, q: PriceQuote | undefined): void {
    if (!q) {
      dd.append(t("commodity.value.none"));
      return;
    }
    // As written only when it is one price as written, not a product of several.
    const [only, ...more] = q.steps;
    unitPrice(
      c,
      dd,
      { value: q.unitPrice, commodity: quote },
      only !== undefined && more.length === 0 && only.written,
    );
    // From the fallback table: the fallback prices, or only the built-in reference rates.
    const table = c.host.settings().fallbackPrices;
    const reference =
      q.basis === "fallback" &&
      q.steps.filter((s) => s.basis === "fallback").every((s) => isReference(table, s));
    createSpan(dd, {
      cls: "hueke-commodity-note",
      text: t(reference ? "commodity.value.reference" : `commodity.value.${q.basis}`),
    });
    for (const s of q.steps) {
      const line = createDiv(dd, { cls: "hueke-commodity-note" });
      line.append(`1 ${s.commodity} = `);
      unitPrice(c, line, { value: s.unitPrice, commodity: s.quote }, s.written);
      line.append(" · ");
      this.#source(c, createSpan(line), s);
    }
  }

  /** Where a step's price comes from: a transaction or a price record opens it. */
  #source(c: PageContext, el: HTMLElement, s: PriceStep): void {
    const date = s.effective?.literal ?? "";
    switch (s.basis) {
      case "posting": {
        el.textContent = t("commodity.step.posting", { date });
        const id = s.transaction;
        if (id === undefined) return;
        el.classList.add("hueke-link");
        activatable(el, () => {
          c.popup({ kind: "transaction", id });
        });
        return;
      }
      case "price":
        el.textContent = t("commodity.step.price", { date });
        linkTo(el, c.host, placeOf(c.ledger, s.source, s.span));
        return;
      case "fallback":
        el.textContent = t(
          isReference(c.host.settings().fallbackPrices, s)
            ? "commodity.step.reference"
            : "commodity.step.fallback",
        );
        return;
      default:
        el.textContent = t(`commodity.step.${s.basis}`);
    }
  }

  /** A unit price typed in: written to the ledger as today's price record, or tried out. */
  #adjust(c: PageContext, dd: HTMLElement, quote: string): void {
    const row = createDiv(dd, { cls: "hueke-price-adjust" });
    const input = createEl(row, "input", {
      type: "text",
      value: this.#typed,
      placeholder: t("commodity.adjust.placeholder", { quote }),
      attr: { inputmode: "decimal" },
    });
    input.disabled = this.#busy;
    input.addEventListener("input", () => {
      this.#typed = input.value;
    });
    const read = (): string | undefined => {
      const value = typedPrice(input.value);
      if (value === undefined) {
        this.#message = t("commodity.adjust.invalid");
        c.redraw();
      }
      return value;
    };
    const write = button(row, t("commodity.adjust.write"), () => {
      const value = read();
      if (value !== undefined) void this.#write(c, quote, value);
    });
    const trial = button(row, t("commodity.adjust.try"), () => {
      const value = read();
      if (value === undefined) return;
      this.#trial = value;
      this.#message = undefined;
      c.redraw();
    });
    write.disabled = trial.disabled = this.#busy;
    if (this.#trial !== undefined)
      button(row, t("commodity.adjust.clear"), () => {
        this.#trial = undefined;
        c.redraw();
      });
    if (this.#message !== undefined)
      createDiv(dd, { cls: "hueke-commodity-note", text: this.#message });
  }

  /** Writes today's price record with Core's text patch, then the ledgers reload. */
  async #write(c: PageContext, quote: string, unitPrice: string): Promise<void> {
    if (this.#busy) return;
    const source = targetFile(c.ledger, c.host.settings().priceFile);
    let patch;
    try {
      patch = addPrice(c.ledger, { source, at: today(), commodity: this.id, quote, unitPrice });
    } catch (e) {
      this.#message = e instanceof Error ? e.message : String(e);
      c.redraw();
      return;
    }
    const base = c.ledger.data.get(source)?.text ?? "";
    this.#busy = true;
    c.redraw();
    try {
      const result = await c.host.applyPatches(source, base, [patch]);
      this.#message =
        result === "changed"
          ? t("options.changed")
          : t("commodity.adjust.written", { file: source });
      if (result === "applied") {
        this.#typed = "";
        this.#trial = undefined;
      }
    } catch (e) {
      this.#message = e instanceof Error ? e.message : String(e);
    } finally {
      this.#busy = false;
    }
    c.redraw();
  }

  /** The fallback prices of this commodity, each removable, and a row to add one. */
  #fallback(c: PageContext, dd: HTMLElement): void {
    const settings = c.host.settings();
    const save = (quote: string, unitPrice?: string): void => {
      const next = withFallback(settings.fallbackPrices, this.id, quote, unitPrice);
      void c.host.update({ fallbackPrices: next }, false).then(() => {
        c.redraw();
      });
    };
    createDiv(dd, { cls: "hueke-commodity-note", text: t("commodity.fallback.desc") });
    for (const e of fallbackRows(settings.fallbackPrices, this.id)) {
      const line = createDiv(dd, { cls: "hueke-price-fallback" });
      line.append(`1 ${this.id} = `);
      unitPrice(c, line, { value: e.unitPrice, commodity: e.quote }, true);
      button(line, t("commodity.fallback.remove"), () => {
        save(e.quote);
      });
    }
    // The built-in reference rates of this commodity, read only, under the fallback prices.
    const reference = referenceRows(this.id);
    if (reference.length > 0) {
      createDiv(dd, {
        cls: "hueke-commodity-note",
        text: t("commodity.reference", { date: REFERENCE_DATE }),
      });
      for (const e of reference) {
        const line = createDiv(dd, { cls: "hueke-price-fallback hueke-commodity-note" });
        line.append(`1 ${e.commodity} = `);
        unitPrice(c, line, { value: e.unitPrice, commodity: e.quote }, true);
      }
    }
    const add = createDiv(dd, { cls: "hueke-price-adjust" });
    const quote = createEl(add, "input", { type: "text", placeholder: t("commodity.title") });
    const price = createEl(add, "input", {
      type: "text",
      placeholder: t("commodity.history.price"),
      attr: { inputmode: "decimal" },
    });
    button(add, t("commodity.fallback.add"), () => {
      const other = quote.value.trim();
      const value = typedPrice(price.value);
      if (other === "" || other === this.id || value === undefined) {
        this.#message = t("commodity.adjust.invalid");
        c.redraw();
        return;
      }
      save(other, value);
    });
  }

  /** The ledger's prices of this commodity, oldest first; each opens its transaction or line. */
  #history(c: PageContext, el: HTMLElement, rows: readonly PriceRow[]): void {
    createEl(el, "h4", { text: t("commodity.history") });
    if (rows.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("commodity.history.none") });
      return;
    }
    const body = table(
      el,
      [t("col.date"), t("commodity.history.price"), t("commodity.history.source")],
      "hueke-price-history",
      [1],
    );
    for (const r of rows) {
      const tr = createEl(body, "tr");
      createEl(tr, "td", { text: r.effective.literal });
      unitPrice(
        c,
        createEl(tr, "td", { cls: "hueke-amount" }),
        { value: r.unitPrice, commodity: r.quote },
        r.written,
      );
      const source = createSpan(createEl(tr, "td"));
      if (r.basis === "posting") {
        source.textContent = t("commodity.history.posting");
        const id = r.transaction;
        if (id === undefined) continue;
        source.classList.add("hueke-link");
        activatable(source, () => {
          c.popup({ kind: "transaction", id });
        });
      } else {
        source.textContent = t("commodity.history.record");
        linkTo(source, c.host, placeOf(c.ledger, r.source, r.span));
      }
    }
  }
}

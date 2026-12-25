// The commodity dialog's holdings and trades. The holdings: how much is held, what it cost and
// what its sales gained; what it is worth now is an estimate, which the planning tab shows. None
// for a commodity never held in an asset account, nor for the report commodity, which the others
// are valued in. Then one list, the newest first, of its trades, each on two lines, and of the
// prices the ledger gives it otherwise, each on one.

import { compareValues, negateValue, type Amount, type PriceRow } from "@hueke/hueke";
import { t } from "../../i18n";
import { todayIn } from "../../ledger/calendar";
import { transactionIndex } from "../../ledger/memo";
import { placeOf } from "../../ledger/place";
import { dateOf } from "../../ledger/timeline";
import { tradeEntries, tradeHistory, type Trade, type TradeHistory } from "../../ledger/trades";
import { reportCommodity } from "../../ledger/valuation";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { amountText, commodityMenu, factList } from "./controls";
import { transactionTitle } from "./feed";
import { gainInto, unitPriceInto, valueInto } from "./figures";
import type { PageContext } from "./context";
import { unitPrice } from "./prices";
import { drawInSteps } from "./steps";

/** How many entries a step of the list draws. */
const STEP = 20;

/** The commodity the costs are in, and how to change it. */
interface Quotes {
  readonly choices: readonly string[];
  readonly quote: string | undefined;
  readonly switchTo: (quote: string) => void;
}

export class CommodityTrades {
  /** How many entries are drawn, kept so drawing again shows as many. */
  #shown = 0;

  constructor(readonly id: string) {}

  /** What has happened to it as of today; undefined where its holdings are not shown. */
  #history(c: PageContext, quote: string | undefined): TradeHistory | undefined {
    const report = reportCommodity(c.ledger, c.host.settings().reportCommodity);
    if (quote === undefined || this.id === report) return undefined;
    const history = tradeHistory(c.ledger, this.id, quote, todayIn(c.ledger));
    return history.trades.length === 0 ? undefined : history;
  }

  /** How much is held, what it cost and what its sales gained. */
  holding(c: PageContext, el: HTMLElement, { choices, quote, switchTo }: Quotes): void {
    const history = this.#history(c, quote);
    if (!history || quote === undefined) return;
    const head = createDiv(el, { cls: "hueke-holdings-head" });
    createEl(head, "h4", { text: t("holdings.title") });
    commodityMenu(c.host, c.ledger, head, choices, quote, switchTo);
    this.#holding(c, el, quote, history);
  }

  /** Its trades and the prices the ledger gives it, the newest first. */
  list(c: PageContext, el: HTMLElement, quote: string | undefined): void {
    createEl(el, "h4", { text: t("trades.title") });
    const entries = tradeEntries(c.ledger, this.id, this.#history(c, quote)?.trades ?? []);
    if (entries.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("commodity.history.none") });
      return;
    }
    const list = createDiv(el, { cls: "hueke-holdings" });
    drawInSteps(
      list,
      entries,
      (e) => {
        if (e.trade && quote !== undefined) this.#trade(c, list, quote, e.trade, e.price);
        else if (e.price) this.#price(c, list, e.price);
      },
      {
        step: STEP,
        shown: this.#shown,
        onShown: (count) => {
          this.#shown = count;
        },
        more: (count) => t("list.more", { count }),
      },
    );
  }

  /** A price alone, on one line: its day and where it is from, which it opens, and the price. */
  #price(c: PageContext, el: HTMLElement, p: PriceRow): void {
    const row = createDiv(el, { cls: "hueke-holding hueke-trade-price is-clickable" });
    const id = p.transaction;
    const title =
      id === undefined
        ? t("commodity.history.record")
        : titleOf(c, id) || t("commodity.history.posting");
    createDiv(row, { text: `${dateOf(p.effective.literal)} ${title}` });
    unitPrice(c, createDiv(row), { value: p.unitPrice, commodity: p.quote }, p.written);
    activatable(row, () => {
      if (id !== undefined) c.popup({ kind: "transaction", id });
      else {
        const place = placeOf(c.ledger, p.source, p.span);
        if (place) c.host.reveal(place);
      }
    });
  }

  #holding(c: PageContext, el: HTMLElement, quote: string, h: TradeHistory): void {
    const { show } = c;
    const inQuote = (value: string): Amount => ({ value, commodity: quote });
    const fact = factList(createEl(el, "dl", { cls: "hueke-facts hueke-holding-facts" }));
    fact(t("transaction.breakdown.quantity"), undefined, (dd) => {
      valueInto(c, dd, { value: h.quantity, commodity: this.id });
    });
    const { cost, averageCost, unknownSince, realized } = h;
    if (cost !== undefined)
      fact(t("transaction.cost"), undefined, (dd) => {
        amountText(dd, show, inQuote(cost));
      });
    else if (compareValues(h.quantity, "0") !== 0)
      fact(t("transaction.cost"), undefined, (dd) => {
        createSpan(dd, { cls: "hueke-holding-unknown", text: t("holdings.unknownCost") });
        if (unknownSince) this.#since(c, dd, unknownSince);
      });
    if (averageCost !== undefined)
      fact(t("holdings.averageCost"), undefined, (dd) => {
        unitPriceInto(c, dd, inQuote(averageCost));
      });
    if (realized !== undefined || h.unrealizable > 0)
      fact(t("holdings.realized"), undefined, (dd) => {
        if (realized === undefined) dd.append("–");
        else
          gainInto(c, dd, inQuote(realized), (span, a) => {
            valueInto(c, span, a);
          });
        if (h.unrealizable > 0)
          createSpan(dd, {
            cls: "hueke-commodity-note",
            text: t("holdings.realizedPartial", { count: h.unrealizable }),
          });
      });
  }

  /** The record from which on the cost is unknown, which opens it. */
  #since(c: PageContext, dd: HTMLElement, r: Trade): void {
    const record = [dateOf(r.effective.literal), titleOf(c, r.transaction)]
      .filter((x) => x !== "")
      .join(" ");
    const link = createSpan(dd, {
      cls: "hueke-commodity-note hueke-link",
      text: t("holdings.unknownSince", { record }),
    });
    activatable(link, () => {
      c.popup({ kind: "transaction", id: r.transaction });
    });
  }

  /**
   * A trade: its kind, quantity and unit price with what was bought cost or what was sold gained,
   * nothing for what moved out at its average cost; under them, its day and title with the average
   * cost after it. It opens its transaction.
   */
  #trade(c: PageContext, el: HTMLElement, quote: string, r: Trade, price?: PriceRow): void {
    const inQuote = (value: string): Amount => ({ value, commodity: quote });
    const row = createDiv(el, { cls: "hueke-holding is-clickable" });
    activatable(row, () => {
      c.popup({ kind: "transaction", id: r.transaction });
    });
    const less = compareValues(r.quantity, "0") < 0;
    const what = createDiv(row);
    createSpan(what, { cls: "hueke-trade-kind", text: t(`trades.${r.kind}`) });
    valueInto(c, what, {
      value: less ? negateValue(r.quantity) : r.quantity,
      commodity: this.id,
    });
    // Core's is of a price alone; one written as a cost is in the prices.
    const each = r.unitPrice ?? (price?.quote === quote ? price.unitPrice : undefined);
    if (each !== undefined) {
      const at = createSpan(what, { cls: "hueke-holding-sub", text: " × " });
      unitPriceInto(c, at, inQuote(each));
    }
    // As the ledger has it, when that is in another commodity.
    if (price && price.quote !== quote)
      unitPrice(
        c,
        createSpan(what, { cls: "hueke-commodity-note" }),
        { value: price.unitPrice, commodity: price.quote },
        price.written,
      );

    const figure = createDiv(row, { cls: "hueke-amount" });
    if (r.kind === "sell" && r.realized !== undefined)
      gainInto(c, figure, inQuote(r.realized), (span, a) => {
        valueInto(c, span, a);
      });
    else if (!less && r.cost !== undefined) valueInto(c, figure, inQuote(r.cost));
    // What moved out at its cost gains nothing, and Core's 0 would read as its amount.
    else if (r.kind !== "out" || r.cost === undefined) {
      figure.className = "hueke-holding-sub";
      // With the cost known, it is the price of the sale that cannot be converted.
      if (less && r.cost !== undefined) figure.textContent = t("commodity.value.none");
      else createSpan(figure, { cls: "hueke-holding-unknown", text: t("holdings.unknownCost") });
    }

    createDiv(row, {
      cls: "hueke-holding-sub",
      text: `${dateOf(r.effective.literal)} ${titleOf(c, r.transaction) || t("transaction.untitled")}`,
    });
    const average = createDiv(row, { cls: "hueke-holding-sub" });
    if (r.averageCost !== undefined) {
      average.append(`${t("trades.average")} `);
      unitPriceInto(c, average, inQuote(r.averageCost));
    }
  }
}

/** A transaction's title, "" without one. */
function titleOf(c: PageContext, id: string): string {
  const tx = transactionIndex(c.ledger).get(id);
  return tx ? transactionTitle(c.ledger, tx) : "";
}

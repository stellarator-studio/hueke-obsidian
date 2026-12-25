// The planning tab: what is estimated, not what has happened, in two views: the holdings, and the
// schedules and installment plans (rule.ts), one of which opens in their place. The holdings:
// every commodity held but the one they are valued in, with its value today and its unrealized gain,
// under the totals. A click on one opens a field to try out another unit price, which counts in
// its row and the totals until cleared, or until the ledger or the commodity they are valued in
// changes; it is never saved.

import type { Amount } from "@hueke/hueke";
import { t } from "../../i18n";
import { todayIn } from "../../ledger/calendar";
import { holdingQuotes, holdingTotals, positions, type Position } from "../../ledger/holdings";
import { commodityIndex } from "../../ledger/memo";
import { findRule } from "../../ledger/period-list";
import { isReference } from "../../ledger/rates";
import { savedObject, savedText } from "../../ledger/saved";
import { reportCommodity } from "../../ledger/valuation";
import { activatable, clear, createDiv, createEl, createSpan } from "../dom";
import { ratioText } from "./chart";
import { amountInto, button, commodityMenu, iconButton, tabStrip } from "./controls";
import { amountTone } from "./feed";
import { gainInto, unitPriceInto, valueInto } from "./figures";
import type { HeaderSlots, PageContext, PageTab } from "./context";
import { typedPrice } from "./prices";
import { ruleList, ruleName, RulePeriods } from "./rule";
import { toneClasses } from "./timeline";

interface PlanningState {
  /** The commodity the holdings are valued in, "" for the report commodity of the settings. */
  readonly quote: string;
  readonly view: PlanningView;
  /** The schedule or installment plan open, by its anchor; "" for the list of them. */
  readonly rule: string;
}

const VIEWS = ["holdings", "rules"] as const;
type PlanningView = (typeof VIEWS)[number];

export class PlanningTab implements PageTab<PlanningState> {
  #quote = "";
  #view: PlanningView = "holdings";
  #rule = "";
  readonly #periods = new RulePeriods();
  /** The unit prices tried out, by commodity. */
  readonly #trials = new Map<string, string>();
  /** The ledger and the commodity the trials are for. */
  #trialsFor = "";
  /** The commodity whose unit price can be tried out. */
  #chosen: string | undefined;
  #typed = "";
  /** Whether what was typed is not a unit price. */
  #invalid = false;

  parse(state: unknown): PlanningState {
    const saved = savedObject(state);
    const view = savedText(saved, "view", "");
    return {
      quote: savedText(saved, "quote", ""),
      // The schedules and the plans were a view each.
      view:
        view === "schedule" || view === "installment"
          ? "rules"
          : (VIEWS.find((v) => v === view) ?? "holdings"),
      rule: savedText(saved, "rule", ""),
    };
  }

  save(): PlanningState {
    return { quote: this.#quote, view: this.#view, rule: this.#rule };
  }

  restore(state: PlanningState): void {
    this.#quote = state.quote;
    this.#view = state.view;
    this.#rule = state.rule;
  }

  render(c: PageContext, el: HTMLElement): void {
    if (this.#rule !== "") this.#periods.render(c, el, this.#rule);
    else if (this.#view === "holdings") this.#drawHoldings(c, el);
    else {
      ruleList(c, el, "schedule");
      ruleList(c, el, "installment");
    }
  }

  /** The views; with a rule open, its name after the way back to the lists. */
  header(c: PageContext, slots: HeaderSlots): void {
    if (this.#rule === "") {
      tabStrip(
        createDiv(slots.below, { cls: "hueke-mode-bar" }),
        VIEWS.map((v) => [v, t(v === "holdings" ? "holdings.title" : "planning.rules")] as const),
        this.#view,
        (value) => {
          c.navigate(() => {
            this.#view = VIEWS.find((v) => v === value) ?? "holdings";
          });
        },
      );
      return;
    }
    const rule = findRule(c.ledger, this.#rule);
    const kind = rule?.kind ?? "schedule";
    iconButton(slots.left, "chevron-left", t("planning.rules"), () => {
      c.navigate(() => {
        this.#view = "rules";
        this.#rule = "";
      });
    });
    slots.title.append(rule ? ruleName(rule) : `%${this.#rule}`);
    if (rule)
      iconButton(slots.right, "pencil", t(`ruleForm.edit.${kind}`), () => {
        c.popup({ kind: "ruleForm", seed: { kind, id: rule.record.id } });
      });
  }

  #drawHoldings(c: PageContext, el: HTMLElement): void {
    const at = todayIn(c.ledger);
    const report = reportCommodity(c.ledger, c.host.settings().reportCommodity);
    const choices = report === undefined ? [] : holdingQuotes(c.ledger, report);
    const quote = choices.includes(this.#quote) ? this.#quote : report;
    if (quote === undefined) {
      createDiv(el, { cls: "hueke-empty", text: t("holdings.empty") });
      return;
    }
    const about = `${quote} ${c.root}`;
    if (this.#trialsFor !== about) {
      this.#trialsFor = about;
      this.#trials.clear();
      this.#choose(undefined);
    }
    const head = createDiv(el, { cls: "hueke-holdings-head" });
    createEl(head, "h4", { text: t("holdings.title") });
    commodityMenu(c.host, c.ledger, head, choices, quote, (x) => {
      this.#quote = x === report ? "" : x;
      c.redraw();
    });
    // Drawn again on its own, so the view stays put.
    const body = createDiv(el);
    const draw = (): void => {
      clear(body);
      this.#holdings(c, body, quote, at, draw);
    };
    draw();
  }

  #choose(commodity: string | undefined): void {
    this.#chosen = commodity;
    this.#typed = commodity === undefined ? "" : (this.#trials.get(commodity) ?? "");
    this.#invalid = false;
  }

  #holdings(c: PageContext, el: HTMLElement, quote: string, at: string, draw: () => void): void {
    const rows = positions(c.ledger, quote, at, c.host.settings().fallbackPrices, this.#trials);
    if (rows.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("holdings.empty") });
      return;
    }
    const day = createDiv(el, { cls: "hueke-holdings-note", text: t("holdings.at", { date: at }) });
    if (rows.some((r) => this.#trials.has(r.commodity)))
      createSpan(day, { cls: "hueke-holdings-trying", text: t("holdings.trying") });
    this.#totals(c, el, quote, rows);
    const list = createDiv(el, { cls: "hueke-holdings" });
    for (const r of rows) this.#row(c, list, quote, r, draw);
    const codes = (left: readonly Position[]): string => left.map((r) => r.commodity).join(", ");
    const noCost = rows.filter((r) => r.cost === undefined);
    const noValue = rows.filter((r) => r.value === undefined);
    if (noCost.length > 0)
      createDiv(el, {
        cls: "hueke-holdings-note",
        text: t("holdings.leftOut", { commodities: codes(noCost) }),
      });
    if (noValue.length > 0)
      createDiv(el, {
        cls: "hueke-holdings-note",
        text: t("overview.leftOut", { commodities: codes(noValue) }),
      });
  }

  /** The market value and the unrealized gain in all; a dash where nothing is known. */
  #totals(c: PageContext, el: HTMLElement, quote: string, rows: readonly Position[]): void {
    const { value, gain } = holdingTotals(rows);
    const cards = createDiv(el, { cls: "hueke-kpis" });
    const card = (title: string): HTMLElement => {
      const box = createDiv(cards, { cls: "hueke-kpi" });
      createDiv(box, { cls: "hueke-kpi-label", text: title });
      return box;
    };
    const worth = createDiv(card(t("holdings.value")), { cls: "hueke-kpi-value" });
    if (value === undefined) worth.textContent = "–";
    else leading(c, worth, { value, commodity: quote });

    const box = card(t("holdings.unrealized"));
    const main = createDiv(box, { cls: "hueke-kpi-value" });
    if (gain === undefined) {
      main.textContent = "–";
      return;
    }
    gainInto(c, main, { value: gain.unrealized, commodity: quote }, (span, a) => {
      leading(c, span, a);
    });
    const rate = createDiv(box, { cls: "hueke-kpi-versus" });
    rateInto(c, rate, { value: gain.unrealized, commodity: quote }, gain.cost);
    const parts = createDiv(box, { cls: "hueke-kpi-parts" });
    createSpan(parts, { cls: "hueke-kpi-name", text: t("transaction.cost") });
    const cost = createSpan(parts, { cls: "hueke-amount hueke-kpi-part" });
    valueInto(c, cost, { value: gain.cost, commodity: quote });
  }

  /**
   * A commodity: its code and name with its value; under them, its quantity and unit price with
   * its gain. Chosen, the field of a unit price to try out is under it.
   */
  #row(c: PageContext, el: HTMLElement, quote: string, r: Position, draw: () => void): void {
    const { ledger } = c;
    const chosen = this.#chosen === r.commodity;
    const row = createDiv(el, {
      cls: `hueke-holding is-clickable${chosen ? " is-chosen" : ""}`,
      attr: { "aria-expanded": String(chosen), "data-commodity": r.commodity },
    });
    activatable(
      row,
      () => {
        this.#choose(chosen ? undefined : r.commodity);
        // Read before drawing again, which takes this list out of the page.
        const at = el.parentElement;
        draw();
        rowOf(at, r.commodity)?.focus();
      },
      "button",
    );
    const name = createDiv(row, { cls: "hueke-holding-name", text: r.commodity });
    const displayName = commodityIndex(ledger).get(r.commodity)?.displayName;
    if (displayName !== undefined)
      createSpan(name, { cls: "hueke-commodity-note", text: displayName });

    const value = createDiv(row, { cls: "hueke-amount" });
    if (r.value !== undefined) valueInto(c, value, { value: r.value, commodity: quote });
    else {
      value.className = "hueke-holdings-note";
      value.textContent = t("commodity.value.none");
    }

    const quantity = createDiv(row, { cls: "hueke-holding-sub" });
    valueInto(c, quantity, { value: r.quantity, commodity: r.commodity });
    if (r.price) {
      quantity.append(" × ");
      unitPriceInto(c, quantity, { value: r.price.unitPrice, commodity: quote });
      const source = sourceOf(c, r);
      if (source !== undefined) createSpan(quantity, { cls: "hueke-commodity-note", text: source });
    }

    const gain = createDiv(row, { cls: "hueke-holding-sub hueke-holding-gain" });
    if (r.cost === undefined)
      createSpan(gain, { cls: "hueke-holding-unknown", text: t("holdings.unknownCost") });
    else if (r.unrealized !== undefined) {
      const a = { value: r.unrealized, commodity: quote };
      gainInto(c, gain, a, (span, x) => {
        valueInto(c, span, x);
      });
      rateInto(c, gain, a, r.cost);
    }
    if (chosen) this.#trial(c, el, quote, r.commodity, draw);
  }

  /** A unit price typed in to try out, or to go back from one. */
  #trial(
    c: PageContext,
    list: HTMLElement,
    quote: string,
    commodity: string,
    draw: () => void,
  ): void {
    const box = createDiv(list, { cls: "hueke-price-adjust hueke-holding-trial" });
    const label = t("commodity.adjust.placeholder", { quote });
    const input = createEl(box, "input", {
      type: "text",
      // A price tried out is hidden as the others are.
      value: c.show.hidden ? "" : this.#typed,
      placeholder: label,
      attr: { inputmode: "decimal", "aria-label": label },
    });
    input.addEventListener("input", () => {
      this.#typed = input.value;
    });
    /** Draws again, then puts the focus back on the row, which stays where it was in the list. */
    const again = (): void => {
      const at = list.parentElement;
      draw();
      rowOf(at, commodity)?.focus();
    };
    const attempt = (): void => {
      const price = typedPrice(input.value);
      this.#invalid = price === undefined;
      if (price !== undefined) this.#trials.set(commodity, price);
      const at = list.parentElement;
      again();
      if (price === undefined)
        at?.querySelector(".hueke-holding-trial")?.querySelector("input")?.focus();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      attempt();
    });
    button(box, t("commodity.adjust.try"), attempt);
    if (this.#trials.has(commodity))
      button(box, t("commodity.adjust.clear"), () => {
        this.#trials.delete(commodity);
        this.#choose(commodity);
        again();
      });
    if (this.#invalid)
      createDiv(box, { cls: "hueke-commodity-note", text: t("commodity.adjust.invalid") });
  }
}

/** The row of a commodity in the list drawn last. */
const rowOf = (el: HTMLElement | null, commodity: string): HTMLElement | undefined =>
  [...(el?.querySelectorAll<HTMLElement>(".hueke-holding") ?? [])].find(
    (x) => x.dataset.commodity === commodity,
  );

/** Where a unit price comes from when not from the ledger. */
function sourceOf(c: PageContext, r: Position): string | undefined {
  if (!r.price || r.price.basis === "ledger") return undefined;
  if (r.price.steps.some((s) => s.basis === "override")) return t("commodity.step.override");
  const table = c.host.settings().fallbackPrices;
  const reference = r.price.steps
    .filter((s) => s.basis === "fallback")
    .every((s) => isReference(table, s));
  return t(reference ? "commodity.step.reference" : "commodity.step.fallback");
}

/** A card's leading figure with its commodity, a large one in short, the whole of it on hover. */
function leading(c: PageContext, el: HTMLElement, a: Amount): void {
  const text = c.show.compact(a);
  amountInto(el, text);
  const whole = c.show.exact(a) ?? c.show.amount(a);
  if (whole !== text) el.title = whole;
}

/** A gain as a rate of its cost; nothing without a cost, or with amounts hidden. */
function rateInto(c: PageContext, el: HTMLElement, gain: Amount, cost: string): void {
  const ratio = ratioText(gain.value, cost);
  if (ratio === undefined || c.show.hidden) return;
  const tone = amountTone(c, gain, undefined, true);
  createSpan(el, {
    cls: `hueke-amount${tone === "neutral" ? "" : toneClasses(tone, c.host.settings().colorBlind)}`,
    text: `${tone === "positive" ? "+" : tone === "negative" ? "-" : ""}${ratio}`,
  });
}

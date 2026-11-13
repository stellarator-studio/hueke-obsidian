// The overview, in periods of a length chosen in the pinned header, in three views chosen as tabs
// under it, which share the chosen period. The chart, by accounting time: one chart of every
// period, its income and expense as bars and the net worth at its end, receivables and payables
// included, as a line on a scale of its own, with the current period at the right edge at first,
// where a click chooses a period; then the chosen period's change of the balance sheet beside its
// income and expense totals and the net worth at its end, and its income and expense by category
// as two donuts, one above the other, in the commodity switched to over the chart, else the one
// chosen, else the one seen most. The account changes, by accounting
// time: how much each account changed in the chosen period, as a tree. The cash flow, by
// effective time: each asset account's net change in the chosen period, as a tree. The account
// changes and the cash flow move between periods with ‹ ›. Its one condition is the commodity.

import {
  compareValues,
  sumValues,
  type AccountTreeRow,
  type Amount,
  type Hueke,
} from "@hueke/hueke";
import { t } from "../../i18n";
import { accountLink } from "../host";
import {
  accountChanges,
  accountingRange,
  cashFlow,
  categoryShares,
  flowRoots,
  incomeExpense,
  mainCommodity,
  periodDays,
  periodOf,
  periodsBetween,
  periodTime,
  PERIOD_LENGTHS,
  rootTotals,
  shiftDate,
  type Bucket,
  type Period,
  type PeriodTotals,
  type Share,
} from "../../ledger/dashboard";
import { negate } from "../../ledger/display";
import {
  filtersFrom,
  list,
  onlyConditions,
  type Condition,
  type Filters,
} from "../../ledger/filters";
import { chartCommodities, mostUsedCommodity, netWorth, sheetPostings } from "../../ledger/trend";
import { comboChart, donutChart, periodAxis, periodName, type Slice } from "./chart";
import { amountText, iconButton, tabStrip } from "./controls";
import { keptConditions } from "./conditions";
import type { HeaderSlots, PageContext, PageTab } from "./page";
import { balanceTree, OPEN_DEPTH } from "./tree";
import { createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { today } from "../../ledger/calendar";
import { savedObject, savedText } from "../../ledger/saved";

const VIEW_NAMES = {
  chart: "overview.view.chart",
  changes: "overview.view.changes",
  cashFlow: "overview.cashFlow",
} as const;
/** The most slices a donut has; smaller categories beyond them become one "other" slice. */
const SLICES = 7;
/** The donuts, from top to bottom. */
const SIDES = ["income", "expense"] as const;
type Side = (typeof SIDES)[number];

const OVERVIEW_CONDITIONS: readonly Condition[] = ["commodity"];

/** The views of the overview, as tabs under the period length. */
const VIEWS = ["chart", "changes", "cashFlow"] as const;
type View = (typeof VIEWS)[number];

interface OverviewState {
  readonly filters: Filters;
  readonly bucket: Bucket;
  readonly date: string; // a local date in the chosen period
  readonly view: View;
  /** The commodity switched to over the chart; left out until one is. */
  readonly commodity?: string;
}

export class OverviewTab implements PageTab<OverviewState> {
  #bucket: Bucket = "month";
  /** A local date in the chosen period. */
  #date = today();
  #view: View = "chart";
  /** The commodity switched to over the chart; ignored while it cannot be drawn. */
  #commodity: string | undefined;
  /** The accounts toggled in each tree, apart, so one tree's folds leave the other's. */
  readonly #toggled = { changes: new Set<string>(), cashFlow: new Set<string>() };

  readonly conditions = keptConditions(OVERVIEW_CONDITIONS);

  parse(state: unknown): OverviewState {
    const s = savedObject(state);
    return {
      filters: onlyConditions(filtersFrom(s.filters), OVERVIEW_CONDITIONS),
      bucket: PERIOD_LENGTHS.find((b) => b === s.bucket) ?? "month",
      date: savedText(s, "date", today(), /^\d{4}-\d{2}-\d{2}$/),
      view: VIEWS.find((v) => v === s.view) ?? "chart",
      ...(typeof s.commodity === "string" && s.commodity !== "" && { commodity: s.commodity }),
    };
  }

  save(): OverviewState {
    return {
      filters: this.conditions.get(),
      bucket: this.#bucket,
      date: this.#date,
      view: this.#view,
      ...(this.#commodity !== undefined && { commodity: this.#commodity }),
    };
  }

  restore(state: OverviewState): void {
    this.conditions.set(state.filters);
    this.#bucket = state.bucket;
    this.#date = state.date;
    this.#view = state.view;
    this.#commodity = state.commodity;
  }

  /**
   * The chosen period as the pinned title, ‹ › beside it, which every view follows; the title
   * opens a menu of the period lengths. Under it the views, as tabs.
   */
  header(c: PageContext, slots: HeaderSlots): void {
    this.#periodSteps(c, slots);
    const row = createDiv(slots.below, { cls: "hueke-mode-bar" });
    tabStrip(
      row,
      VIEWS.map((v) => [v, t(VIEW_NAMES[v])] as const),
      this.#view,
      (value) => {
        c.navigate(() => {
          this.#view = VIEWS.find((v) => v === value) ?? "chart";
        });
      },
    );
  }

  /**
   * The chosen period, between buttons to the one before and the one after, as the calendar has
   * its month. The period is a menu button: a week, a month, a quarter or a year. Under it, its
   * first and last days.
   */
  #periodSteps(c: PageContext, slots: HeaderSlots): void {
    const step = (el: HTMLElement, name: string, label: string, n: number): void => {
      iconButton(el, name, label, () => {
        this.#date = shiftDate(this.#date, this.#bucket, n);
        c.redraw();
      });
    };
    step(slots.left, "chevron-left", t("overview.previous"), -1);
    const title = createEl(slots.title, "button", {
      cls: "hueke-menu-button",
      text: periodName(this.#bucket, periodOf(c.ledger, this.#bucket, this.#date).label),
      attr: { "aria-label": t("overview.bucket"), "aria-haspopup": "menu" },
    });
    icon(createSpan(title, { cls: "hueke-menu-chevron" }), "chevron-down");
    title.addEventListener("click", () => {
      c.host.showMenu(
        PERIOD_LENGTHS.map((b) => ({
          title: t(`bucket.${b}`),
          icon: "calendar-range",
          checked: b === this.#bucket,
          onClick: () => {
            this.#bucket = b;
            c.redraw();
          },
        })),
        title,
      );
    });
    const days = periodDays(c.ledger, this.#bucket, this.#date);
    createDiv(slots.title, { cls: "hueke-period-days", text: `${days.first} – ${days.last}` });
    step(slots.right, "chevron-right", t("overview.next"), 1);
  }

  render(c: PageContext, el: HTMLElement): void {
    if (this.#view === "changes") this.#changes(c, el);
    else if (this.#view === "cashFlow") this.#cashFlow(c, el);
    else this.#charts(c, el);
  }

  /** The bars and lines of every period on one chart, then the chosen period's totals and donuts. */
  #charts(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    const chosen = periodOf(ledger, this.#bucket, this.#date);
    const chosenCommodities = list(this.conditions.get().commodity);

    // Every period of the ledger on the accounting axis, up to the current one at least.
    const range = accountingRange(ledger);
    const now = today();
    const first = [range?.first ?? now, this.#date].sort()[0] ?? now;
    const last = [range?.last ?? now, now, this.#date].sort().at(-1) ?? now;
    const periods = periodsBetween(ledger, this.#bucket, first, last);

    // Income and expense, and the assets, the liabilities and their net, in every period.
    const stats = section(el, t("overview.incomeExpense"), t("overview.incomeExpense.desc"));
    const totals = incomeExpense(ledger, this.#bucket, periods, chosenCommodities);
    // The chart shows one commodity: the one switched to, while it can be drawn; else the one
    // chosen; else for the bars the one seen most in income and expense, for the line the one
    // most of the asset and liability postings are in, among those chosen.
    const choices = chartCommodities(ledger, totals, chosenCommodities);
    const switched =
      this.#commodity !== undefined && choices.includes(this.#commodity)
        ? this.#commodity
        : undefined;
    const commodity =
      switched ?? (chosenCommodities.length === 1 ? chosenCommodities[0] : mainCommodity(totals));
    const sheetCommodity =
      switched ??
      (chosenCommodities.length === 1
        ? chosenCommodities[0]
        : sheetMost(ledger, chosenCommodities));
    this.#commodityMenu(c, stats, choices, commodity ?? sheetCommodity);
    // A commodity chosen or switched to that no income or expense is in, such as shares bought
    // with income in another commodity, has no bars: they would be empty.
    const flows = totals.some((p) =>
      [...p.income, ...p.expense].some((a) => a.commodity === commodity),
    );
    if ((switched !== undefined || chosenCommodities.length > 0) && !flows)
      createDiv(stats, {
        cls: "hueke-empty",
        text: t("overview.noFlow", { commodity: switched ?? chosenCommodities.join(", ") }),
      });
    this.#chart(
      c,
      stats,
      periods,
      totals,
      chosen.label,
      flows ? commodity : undefined,
      sheetCommodity,
    );

    // The chosen period: what changed on the balance sheet and in income and expense, then each
    // side by category.
    const period = periodTime(this.#bucket, chosen.label);
    const open = (account: string): void => {
      c.open(accountLink(account, { ...this.conditions.get(), axis: "accounting", period }));
    };
    const rows = accountChanges(ledger, this.#bucket, chosen.label);
    const at = periods.findIndex((p) => p.label === chosen.label);
    if (commodity !== undefined && flows)
      this.#donuts(
        c,
        createDiv(el, { cls: "hueke-section hueke-dashboard-section" }),
        totals[at],
        rows,
        chosen.label,
        commodity,
        netWorth(ledger, this.#bucket, periods, commodity, "accounting").net[at] ?? "0",
        open,
      );
    // Receivables and payables are counted here, so only the commodities need a word.
    createDiv(el, { cls: "hueke-note", text: t("overview.noConversion") });
  }

  /**
   * The commodity the chart is drawn in, as a menu button over it that switches to another one it
   * can be drawn in; none when there is only one.
   */
  #commodityMenu(
    c: PageContext,
    el: HTMLElement,
    choices: readonly string[],
    current: string | undefined,
  ): void {
    if (choices.length < 2 || current === undefined) return;
    const button = createEl(createDiv(el, { cls: "hueke-chart-commodity" }), "button", {
      cls: "hueke-menu-button",
      text: current,
      attr: { "aria-label": t("page.commodity"), "aria-haspopup": "menu" },
    });
    icon(createSpan(button, { cls: "hueke-menu-chevron" }), "chevron-down");
    button.addEventListener("click", () => {
      c.host.showMenu(
        choices.map((x) => ({
          title: x,
          icon: "coins",
          checked: x === current,
          onClick: () => {
            this.#commodity = x;
            c.redraw();
          },
        })),
        button,
      );
    });
  }

  /** How much each account changed in the chosen period, by accounting time, as a tree. */
  #changes(c: PageContext, el: HTMLElement): void {
    const chosen = periodOf(c.ledger, this.#bucket, this.#date);
    const period = periodTime(this.#bucket, chosen.label);
    const changes = section(
      el,
      t("overview.changes", { period: periodName(this.#bucket, chosen.label) }),
      t("overview.changes.desc"),
    );
    this.#tree(
      c,
      changes,
      this.#toggled.changes,
      accountChanges(c.ledger, this.#bucket, chosen.label),
      (account) => {
        c.open(accountLink(account, { ...this.conditions.get(), axis: "accounting", period }));
      },
    );
    // Receivables and payables are counted here, so only the commodities need a word.
    createDiv(el, { cls: "hueke-note", text: t("overview.noConversion") });
  }

  /** The asset accounts' net change in the chosen period, by effective time, as a tree. */
  #cashFlow(c: PageContext, el: HTMLElement): void {
    const chosen = periodOf(c.ledger, this.#bucket, this.#date);
    const period = periodTime(this.#bucket, chosen.label);
    const flow = section(
      el,
      t("overview.cashFlow"),
      t("overview.cashFlow.desc", { period: periodName(this.#bucket, chosen.label) }),
    );
    this.#tree(c, flow, this.#toggled.cashFlow, cashFlow(c.ledger, period), (account) => {
      c.open(accountLink(account, { ...this.conditions.get(), period }));
    });
    createDiv(el, { cls: "hueke-note", text: t("overview.note") });
  }

  /** Balance rows as a tree in the commodities chosen. */
  #tree(
    c: PageContext,
    el: HTMLElement,
    toggled: Set<string>,
    rows: readonly AccountTreeRow[],
    onOpen: (account: string) => void,
  ): void {
    balanceTree(el, rows, list(this.conditions.get().commodity), {
      ledger: c.ledger,
      show: c.show,
      openDepth: OPEN_DEPTH,
      toggled,
      onOpen,
    });
  }

  /**
   * One chart over every period: income and expense as bars in `commodity`, when it has any, and
   * the net worth at each period's end, receivables and payables included, as a line in
   * `sheetCommodity`, its lowest at the farthest expense bar's height and its highest at the
   * farthest income bar's. Income and expense are shown with the signs of an income or expense
   * account, so the display settings apply. A click on a period chooses it; on a desktop the
   * mouse over one shows its amounts in the platform's tooltip.
   */
  #chart(
    c: PageContext,
    el: HTMLElement,
    periods: readonly Period[],
    totals: readonly PeriodTotals[],
    chosenLabel: string,
    commodity: string | undefined,
    sheetCommodity: string | undefined,
  ): void {
    const { ledger, show } = c;
    if ((commodity === undefined && sheetCommodity === undefined) || periods.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
      return;
    }
    const roots = flowRoots(ledger);
    const flowOf = (amounts: readonly Amount[], account: string | undefined): Amount => {
      const c0 = commodity ?? "";
      const a = amounts.find((x) => x.commodity === c0) ?? { value: "0", commodity: c0 };
      return show.shown(a, account);
    };
    const worth =
      sheetCommodity === undefined
        ? undefined
        : netWorth(ledger, this.#bucket, periods, sheetCommodity, "accounting");
    const bars =
      commodity === undefined
        ? []
        : [
            { name: `${t("col.income")} (${commodity})`, cls: "hueke-bar-income" },
            { name: `${t("col.expense")} (${commodity})`, cls: "hueke-bar-expense" },
          ];
    const lines =
      sheetCommodity === undefined
        ? []
        : [{ name: `${t("overview.net")} (${sheetCommodity})`, cls: "hueke-line-net" }];
    const axis = periodAxis(
      this.#bucket,
      periods.map((p) => p.label),
    );
    const current = periodOf(ledger, this.#bucket, today()).label;
    const chosen = periods.findIndex((p) => p.label === chosenLabel);
    const end = periods.findIndex((p) => p.label === current);
    comboChart(
      el,
      bars,
      lines,
      periods.map((p, i) => {
        const values: string[] = [];
        const titles: string[] = [];
        if (commodity !== undefined) {
          const t0 = totals[i];
          const income = flowOf(t0?.income ?? [], roots.income);
          const expense = flowOf(t0?.expense ?? [], roots.expense);
          values.push(income.value, expense.value);
          titles.push(
            `${t("col.income")} ${show.amount(income)}`,
            `${t("col.expense")} ${show.amount(expense)}`,
          );
        }
        if (worth && sheetCommodity !== undefined) {
          const net = worth.net[i] ?? "0";
          values.push(net);
          titles.push(
            `${t("overview.net")} ${show.amount({ value: net, commodity: sheetCommodity })}`,
          );
        }
        const name = periodName(this.#bucket, p.label);
        return { ...(axis[i] ?? { label: p.label }), name, values, titles };
      }),
      {
        ...(chosen >= 0 && { chosen }),
        ...(end >= 0 && { end }),
        onChoose: (i) => {
          const p = periods[i];
          if (!p) return;
          this.#date = p.date;
          c.redraw();
        },
        ...(c.host.showTooltip && {
          tooltip: (at: Element, lines: readonly string[]) => c.host.showTooltip?.(at, lines),
        }),
      },
      { low: 1, high: 0 },
    );
  }

  /**
   * The chosen period in one commodity, as one table of two sides, row by row: the change of the
   * assets beside the income, of the liabilities beside the expense; under a rule, the net worth's
   * change beside the net, and the equity's under it. The changes include receivables and
   * payables, from the roots of the changes by account (`accountChanges`): with the ledger's
   * signs, the net worth's change and the equity's add up to what income and expense leave. The
   * income, expense and net are the period's totals. Over the table, on a line of its own, the
   * net worth at the period's end, `netWorth`, as the chart's line has it in the same commodity. Then by category, a donut for each side, one
   * above the other, with its total in the hole. A category opens its account in the period.
   */
  #donuts(
    c: PageContext,
    el: HTMLElement,
    totals: PeriodTotals | undefined,
    changes: readonly AccountTreeRow[],
    label: string,
    commodity: string,
    netWorthValue: string,
    open: (account: string) => void,
  ): void {
    const { ledger, show } = c;
    const roots = flowRoots(ledger);
    const box = createDiv(el, { cls: "hueke-share" });
    createDiv(box, { cls: "hueke-period-label", text: periodName(this.#bucket, label) });
    // The net worth at the period's end, on a line of its own over the table.
    const worth = createDiv(box, { cls: "hueke-share-worth" });
    createSpan(worth, { cls: "hueke-sub", text: t("overview.netWorthTotal") });
    amountText(worth, show, { value: netWorthValue, commodity }, undefined, {
      cls: "hueke-amount",
    });
    const summary = createDiv(box, { cls: "hueke-share-totals" });
    type Cell = readonly [
      name: string,
      amounts: readonly Amount[] | undefined,
      account?: string | undefined,
    ];
    // The second side's name is set apart from the first side's amount.
    const cell = (x: Cell | undefined, second: boolean): void => {
      if (!x) return;
      const [name, amounts, account] = x;
      const amount = amounts?.find((a) => a.commodity === commodity) ?? { value: "0", commodity };
      createSpan(summary, { cls: second ? "hueke-sub is-second" : "hueke-sub", text: name });
      amountText(summary, show, amount, account, { cls: "hueke-amount" });
    };
    const row = (left: Cell, right?: Cell): void => {
      cell(left, false);
      cell(right, true);
    };
    createDiv(summary, { cls: "hueke-share-totals-title", text: t("overview.change") });
    createDiv(summary, {
      cls: "hueke-share-totals-title is-second",
      text: t("overview.incomeExpense"),
    });
    // The balance sheet's change, with the ledger's signs: a liability that grows is negative.
    row(
      [t("overview.assets"), rootTotals(ledger, changes, ["asset"])],
      [t("col.income"), totals?.income, roots.income],
    );
    row(
      [t("overview.liabilities"), rootTotals(ledger, changes, ["liability"])],
      [t("col.expense"), totals?.expense, roots.expense],
    );
    createDiv(summary, { cls: "hueke-share-totals-rule" });
    row(
      [t("overview.net"), rootTotals(ledger, changes, ["asset", "liability"])],
      [t("col.net"), totals?.total, roots.income ?? roots.expense],
    );
    row([t("overview.equity"), rootTotals(ledger, changes, ["equity"])]);

    for (const side of SIDES) {
      const part = createDiv(box, { cls: "hueke-share-part" });
      this.#donut(c, part, side, roots[side], label, commodity, open);
    }
  }

  /** One side's donut. The total in the hole adds up the shares, so it matches the legend. */
  #donut(
    c: PageContext,
    el: HTMLElement,
    side: Side,
    root: string | undefined,
    label: string,
    commodity: string,
    open: (account: string) => void,
  ): void {
    const { show } = c;
    const name = `${t(`col.${side}`)} (${commodity})`;
    // Earned income is negative in the ledger; a share's size is what was earned or spent.
    const size = (a: Amount): string => (side === "income" ? negate(a).value : a.value);
    const all = categoryShares(c.ledger, this.#bucket, label, side, commodity);
    if (all.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: `${name}: ${t("empty.postings")}` });
      return;
    }
    const total: Amount = {
      value: sumValues(all.map((s) => s.amount.value)),
      commodity,
    };
    const slices: Slice[] = folded(all, size).map((s, i) => ({
      name: s.account === "" ? t("overview.other") : s.name,
      value: size(s.amount),
      text: show.amount(s.amount, root),
      negative: show.negative(s.amount, root),
      cls: s.account === "" ? "hueke-slice-other" : `hueke-slice-${String(i)}`,
      ...(s.account !== "" && {
        onOpen: () => {
          open(s.account);
        },
      }),
    }));
    donutChart(el, slices, { label: name, text: show.value(total, root) });
  }
}

/**
 * The shares from largest to smallest; beyond `SLICES`, the smallest become one share with an
 * empty account, "other".
 */
function folded(shares: readonly Share[], size: (a: Amount) => string): Share[] {
  const sorted = [...shares].sort((a, b) => compareValues(size(b.amount), size(a.amount)));
  if (sorted.length <= SLICES) return sorted;
  const kept = sorted.slice(0, SLICES - 1);
  const rest = sorted.slice(SLICES - 1);
  const first = rest[0];
  if (!first) return kept;
  const value = sumValues(rest.map((s) => s.amount.value));
  return [...kept, { account: "", name: "", amount: { value, commodity: first.amount.commodity } }];
}

/** A section with its title and a short line under it. */
export function section(el: HTMLElement, title: string, desc: string): HTMLElement {
  const s = createDiv(el, { cls: "hueke-section hueke-dashboard-section" });
  createEl(s, "h4", { text: title });
  createDiv(s, { cls: "hueke-section-desc", text: desc });
  return s;
}

/**
 * The commodity most of the asset and liability postings are in, among those chosen, for the
 * chart's line.
 */
function sheetMost(ledger: Hueke, chosen: readonly string[]): string | undefined {
  const { assets, liabilities } = sheetPostings(ledger);
  return mostUsedCommodity(
    [...assets, ...liabilities].filter(
      (p) => chosen.length === 0 || chosen.includes(p.amount.commodity),
    ),
  );
}

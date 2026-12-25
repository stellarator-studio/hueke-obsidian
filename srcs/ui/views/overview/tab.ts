// The overview, in periods of a length chosen in the pinned header, in views chosen as tabs
// under it; two of them share the chosen period, under a line that says when accounts are left
// to reconcile by its end, which leads to them. The chart, by accounting time: over it, the chosen
// period's net worth at its end with the change of the assets and liabilities, and its net
// income with the income and expense; then one chart of every period, its income and expense as
// bars and the net worth at its end, receivables and payables included, as a line on a scale of
// its own, with the current period at the right edge at first, where a click chooses a period;
// then the chosen period's income and expense by category as two donuts, one above the other, in
// the commodity of the menu; then the net worth by commodity; then the assets and liabilities as
// a treemap. The account changes, a tree either of how much every account changed in the chosen
// period, by accounting time, or of the cash flow, each asset account's net change in it, by
// effective time; they move between periods with ‹ ›.
// They have no conditions: a menu beside the views chooses every commodity converted to one, or one
// commodity alone. The last view is the custom reports, with their own conditions and no period.

import {
  compareValues,
  negateValue,
  sumValues,
  type AccountTreeRow,
  type Amount,
  type Hueke,
} from "@hueke/hueke";
import { t } from "../../../i18n";
import {
  periodDays,
  periodEnd,
  periodOf,
  periodsBetween,
  periodTime,
  PERIOD_LENGTHS,
  shiftDate,
  type Period,
  type PeriodLength,
  type PeriodTotals,
} from "../../../ledger/buckets";
import { accountLink, entityLink, reconcileLink, tagLink, type Host } from "../../host";
import { leftToReconcile } from "../../../ledger/reconciliation";
import {
  accountChanges,
  accountingRange,
  cashFlow,
  categoryShares,
  primaryShares,
  flowRoots,
  incomeExpense,
  mainCommodity,
  rootTotals,
  type Share,
} from "../../../ledger/dashboard";
import { sheetShares } from "../../../ledger/sheet";
import { filtersFrom, list, NO_FILTERS, type Filters } from "../../../ledger/filters";
import {
  chartCommodities,
  heldCommodities,
  mostUsedCommodity,
  netWorthIn,
  sheetCommodities,
  sheetPostings,
  worthByCommodity,
} from "../../../ledger/trend";
import { asList, asWritten, convertedTo, leftOut, type Measure } from "../../../ledger/convert";
import { reportCommodity } from "../../../ledger/valuation";
import { withReference } from "../../../ledger/rates";
import { comboChart, periodAxis } from "../charts/bars";
import { ratioText } from "../charts/numbers";
import { periodName } from "../names";
import { commodityWorth, sheetPartsTreemap, sheetTreemap } from "./shares";
import { shareDonut } from "../share-donut";
import { amountInto, amountText, iconButton, tabStrip, toggleField } from "../controls";
import { amountTone, tonedText, toneClasses } from "../figures";
import { keyOfPrimary, tagList } from "../../../ledger/tags";
import type { HeaderSlots, PageContext, PageTab, TabConditions } from "../context";
import { ReportsTab, type ReportsState } from "./reports";
import { balanceTree, OPEN_DEPTH } from "../tree";
import { activatable, createDiv, createEl, createSpan } from "../../dom";
import { finder } from "../pickers/finder";
import type { PickerItem } from "../../items";
import { commodityIndex } from "../../../ledger/memo";
import { accountName } from "../../../ledger/navigation";
import { icon } from "../../icons";
import { todayIn } from "../../../ledger/calendar";
import { savedObject, savedText } from "../../../ledger/saved";

const VIEW_NAMES = {
  chart: "overview.view.chart",
  changes: "overview.view.changes",
  reports: "overview.view.reports",
} as const;

/** The donuts, from top to bottom. */
const SIDES = ["income", "expense"] as const;
type Side = (typeof SIDES)[number];

/** The views of the overview, as tabs under the period length. */
const VIEWS = ["chart", "changes", "reports"] as const;
type View = (typeof VIEWS)[number];

interface OverviewState {
  readonly bucket: PeriodLength;
  readonly date: string; // a local date in the chosen period
  readonly view: View;
  /** Whether the account changes are the cash flow's. */
  readonly cash: boolean;
  /** The one commodity looked at alone, "" for every commodity. */
  readonly commodity: string;
  /** What every commodity is converted to, "" for the report commodity of the settings. */
  readonly convertTo: string;
  /** Whether the donuts group the transactions with a primary tag by it first. */
  readonly byPrimary: boolean;
  readonly reports: ReportsState;
}

/**
 * The commodity menu's choice of every commodity: in the trees, as they are; on the chart, with
 * the commodity converted to after it.
 */
const ALL = "*";
const ALL_IN = "*:";

/** How many commodities the list has before anything is typed; above it, it has a search box. */
const SUGGESTED = 8;

export class OverviewTab implements PageTab<OverviewState> {
  #bucket: PeriodLength = "month";
  /** A local date in the chosen period; "" until first drawn, for the ledger's today. */
  #date = "";
  #view: View = "chart";
  /** Whether the account changes are the cash flow's. */
  #cash = false;
  /** The one commodity looked at alone; ignored while the ledger has none of it. */
  #commodity: string | undefined;
  /** What every commodity is converted to, when not the report commodity. */
  #convertTo: string | undefined;
  /** Whether the donuts group the transactions with a primary tag by it first. */
  #byPrimary = true;
  /** Whether the note on what the chart counts is open. */
  #about = false;
  /** The chart's data last worked out, for the ledger and the key of what it depends on. */
  #kept: { readonly ledger: Hueke; readonly key: string; readonly data: ChartData } | undefined;
  /** The account the balance sheet's treemap is opened to, none at the top. */
  #drill: string | undefined;
  /** The accounts toggled in each tree, apart, so one tree's folds leave the other's. */
  readonly #toggled = { changes: new Set<string>(), cashFlow: new Set<string>() };
  readonly #reports: ReportsTab;

  constructor(host: Host) {
    this.#reports = new ReportsTab(host);
  }

  /** The custom reports' own; the other views have none. */
  get conditions(): TabConditions | undefined {
    return this.#view === "reports" ? this.#reports.conditions : undefined;
  }

  parse(state: unknown): OverviewState {
    const s = savedObject(state);
    // A state from when the commodity was a condition: one commodity chosen is looked at alone.
    const chosen = list(filtersFrom(s.filters).commodity);
    const commodity = savedText(s, "commodity", "");
    return {
      bucket: PERIOD_LENGTHS.find((b) => b === s.bucket) ?? "month",
      date: savedText(s, "date", "", /^\d{4}-\d{2}-\d{2}$/),
      // The cash flow was a view of its own.
      view: s.view === "cashFlow" ? "changes" : (VIEWS.find((v) => v === s.view) ?? "chart"),
      cash: s.view === "cashFlow" || s.cash === true,
      commodity: commodity === "" && chosen.length === 1 ? (chosen[0] ?? "") : commodity,
      convertTo: savedText(s, "convertTo", ""),
      byPrimary: typeof s.byPrimary === "boolean" ? s.byPrimary : true,
      reports: this.#reports.parse(s.reports),
    };
  }

  save(): OverviewState {
    return {
      bucket: this.#bucket,
      date: this.#date,
      view: this.#view,
      cash: this.#cash,
      commodity: this.#commodity ?? "",
      convertTo: this.#convertTo ?? "",
      byPrimary: this.#byPrimary,
      reports: this.#reports.save(),
    };
  }

  restore(state: OverviewState): void {
    this.#bucket = state.bucket;
    this.#date = state.date;
    this.#view = state.view;
    this.#cash = state.cash;
    this.#commodity = state.commodity === "" ? undefined : state.commodity;
    this.#convertTo = state.convertTo === "" ? undefined : state.convertTo;
    this.#byPrimary = state.byPrimary;
    this.#reports.restore(state.reports);
  }

  /** The conditions an account opened from here gets: the one commodity looked at alone. */
  #filters(c: PageContext): Filters {
    const { single } = this.#chartData(c);
    return single === undefined ? NO_FILTERS : { ...NO_FILTERS, commodity: single };
  }

  /**
   * The chosen period as the pinned title, ‹ › beside it, which the views follow; the title
   * opens a menu of the period lengths. Under it the views, as tabs. The custom reports have
   * their own time, so neither the period nor the commodity is there.
   */
  header(c: PageContext, slots: HeaderSlots): void {
    if (this.#date === "") this.#date = todayIn(c.ledger);
    const reports = this.#view === "reports";
    if (!reports) this.#periodSteps(c, slots);
    const row = createDiv(slots.below, { cls: "hueke-mode-bar" });
    // The commodity at the right of the tabs, pinned with them, as every view follows it.
    if (!reports) this.#commodityPicker(c, row);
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
   * The commodity every view follows, as a button that opens a list under it: every commodity,
   * converted to one on the chart, or one commodity alone. Before anything is typed the list has
   * every commodity converted to the report commodity and to the one converted to now, then the
   * commodities the chosen period has something in, the most used first; a search finds every
   * commodity used, to convert to or to look at alone. None while the ledger uses one commodity.
   */
  #commodityPicker(c: PageContext, row: HTMLElement): void {
    const { ledger } = c;
    const { used, listed, report, target, single } = this.#chartData(c);
    if (used.length < 2) return;
    const chart = this.#view === "chart";
    const names = commodityIndex(ledger);
    const allIn = (x: string): PickerItem => {
      const n = names.get(x)?.displayName;
      return {
        id: `${ALL_IN}${x}`,
        label: `${t("overview.all")} \u00b7 ${x}`,
        ...(n !== undefined && { title: n }),
      };
    };
    const one = (x: string): PickerItem => {
      const n = names.get(x)?.displayName;
      return { id: x, label: x, ...(n !== undefined && { note: n, title: n }) };
    };
    const every: PickerItem = { id: ALL, label: t("overview.all") };
    const top = listed.slice(0, SUGGESTED);
    if (single !== undefined && !top.includes(single)) top.push(single);
    const firsts = [report, target].filter(
      (x, i, a): x is string => x !== undefined && a.indexOf(x) === i,
    );
    const suggested = [...(chart ? firsts.map(allIn) : [every]), ...top.map(one)];
    const items = [...(chart ? used.map(allIn) : [every]), ...used.map(one)];
    const current = single ?? (chart ? `${ALL_IN}${target ?? ""}` : ALL);

    const wrap = createDiv(row, { cls: "hueke-chart-commodity" });
    const button = createEl(wrap, "button", {
      cls: "hueke-menu-button",
      attr: { "aria-label": t("page.commodity") },
    });
    icon(createSpan(button, { cls: "hueke-menu-icon" }), "coins");
    if (single !== undefined) createSpan(button, { text: single });
    else {
      createSpan(button, { text: t("overview.all") });
      if (chart && target !== undefined) createSpan(button, { cls: "hueke-unit", text: target });
    }
    icon(createSpan(button, { cls: "hueke-menu-chevron" }), "chevron-down");
    const toggle = finder(button, wrap, t("page.commodity"), () => ({
      items,
      suggested,
      now: current,
      onChoose: (x) => {
        if (x === ALL || x.startsWith(ALL_IN)) {
          this.#commodity = undefined;
          const to = x.slice(ALL_IN.length);
          if (x !== ALL) this.#convertTo = to === report ? undefined : to;
        } else this.#commodity = x;
        c.redraw();
      },
    }));
    button.addEventListener("click", toggle);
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
    const period = periodName(this.#bucket, periodOf(c.ledger, this.#bucket, this.#date).label);
    const title = createEl(slots.title, "button", {
      cls: "hueke-menu-button",
      text: period,
      attr: { "aria-label": `${period}, ${t("overview.bucket")}`, "aria-haspopup": "menu" },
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
    if (this.#view === "reports") {
      this.#reports.render(c, el);
      return;
    }
    this.#leftToReconcile(c, el);
    if (this.#view === "changes") {
      this.#changesOf(c, el);
      if (this.#cash) this.#cashFlow(c, el);
      else this.#changes(c, el);
    } else this.#charts(c, el);
  }

  /** What the account changes are of, every account or the cash flow, as chips over them. */
  #changesOf(c: PageContext, el: HTMLElement): void {
    const chips = createDiv(el, { cls: "hueke-chips" });
    for (const cash of [false, true]) {
      const on = cash === this.#cash;
      const chip = createSpan(chips, {
        cls: `hueke-chip${on ? " is-current" : ""}`,
        text: t(cash ? "overview.cashFlow" : "overview.changes.all"),
        attr: { "aria-pressed": String(on) },
      });
      activatable(
        chip,
        () => {
          if (on) return;
          c.navigate(() => {
            this.#cash = cash;
          });
        },
        "button",
      );
    }
  }

  /**
   * That accounts are left to reconcile by the period's end, or by today while it has not ended,
   * as a line that leads to them; nothing when none is.
   */
  #leftToReconcile(c: PageContext, el: HTMLElement): void {
    const { last } = periodDays(c.ledger, this.#bucket, this.#date);
    const { at, count } = leftToReconcile(c.ledger, last);
    if (count === 0) return;
    const line = createDiv(el, {
      cls: "hueke-section-desc hueke-left-to-reconcile hueke-link",
      text: t("overview.left", { date: at, count }),
    });
    activatable(line, () => {
      c.open(reconcileLink("", ...(at === todayIn(c.ledger) ? [] : [at])));
    });
  }

  /**
   * The chart's periods and commodities: every period of the ledger on the accounting axis, up to
   * the current one at least, their income and expense, and what the chart counts: the one
   * commodity looked at alone while the ledger has any of it; else every commodity converted to the
   * one switched to, else to the report commodity. Without any, the bars are in the commodity seen
   * most in income and expense, the line in the one most asset and liability postings are in.
   * `used` is every commodity used, the most used first; `listed`, those the chosen period has
   * something in.
   */
  #chartData(c: PageContext): ChartData {
    // Kept for what it is worked out from, as the header, the chart, the links and the trees of
    // one draw all ask for it.
    const settings = c.host.settings();
    const key = JSON.stringify([
      this.#bucket,
      this.#date,
      this.#commodity ?? "",
      this.#convertTo ?? "",
      settings.reportCommodity,
      settings.fallbackPrices,
      todayIn(c.ledger),
    ]);
    const kept = this.#kept;
    if (kept?.ledger === c.ledger && kept.key === key) return kept.data;
    const data = workChartData(c, {
      bucket: this.#bucket,
      date: this.#date,
      commodity: this.#commodity,
      convertTo: this.#convertTo,
    });
    this.#kept = { ledger: c.ledger, key, data };
    return data;
  }

  /**
   * The chosen period's figures over the bars and lines of every period on one chart, then the
   * chosen period's donuts, its net worth by commodity and its assets and liabilities.
   */
  #charts(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    const chosen = periodOf(ledger, this.#bucket, this.#date);
    const {
      periods,
      at,
      plain,
      totals,
      single,
      commodity,
      sheetCommodity,
      flowMeasure,
      sheetMeasure,
      converted,
    } = this.#chartData(c);
    const end = periodEnd(ledger, this.#bucket, chosen.date);

    // The bars follow the color-blind setting, as the figures' colors do.
    const blind = c.host.settings().colorBlind ? " is-color-blind" : "";
    const part = (cls = ""): HTMLElement =>
      createDiv(el, { cls: `hueke-section hueke-dashboard-section${cls}${blind}` });
    const stats = part(" is-first");
    // Over the figures, at the right: what the chart counts, behind a button.
    const bar = createDiv(stats, { cls: "hueke-kpis-bar" });
    const about = createDiv(stats, { cls: "hueke-kpis-about" });
    about.hidden = !this.#about;
    // What the chart counts, and, as receivables and payables are counted here, that the
    // commodities are not converted.
    createDiv(about, { text: t("overview.chart.desc") });
    createDiv(about, {
      text: converted
        ? t("overview.converted", { commodity: commodity ?? "" })
        : t("overview.noConversion"),
    });
    const info = iconButton(bar, "info", t("overview.about"), () => {
      this.#about = !this.#about;
      about.hidden = !this.#about;
      info.classList.toggle("is-active", this.#about);
    });
    info.classList.toggle("is-active", this.#about);
    // A commodity looked at alone that no income or expense is in, such as shares bought with
    // income in another commodity, has no bars: they would be empty.
    const flows = totals.some((p) =>
      [...p.income, ...p.expense].some((a) => a.commodity === commodity),
    );
    if (single !== undefined && !flows)
      createDiv(stats, {
        cls: "hueke-empty",
        text: t("overview.noFlow", { commodity: single }),
      });
    const rows = accountChanges(ledger, this.#bucket, chosen.label);
    const worth =
      sheetMeasure === undefined
        ? undefined
        : netWorthIn(ledger, this.#bucket, periods, sheetMeasure, "accounting");
    // Converted, the commodities with no price to convert by at the period's end are named.
    if (converted && sheetMeasure) {
      const held = sheetCommodities(ledger).map((x) => ({ value: "1", commodity: x }));
      const flowed = [...(plain[at]?.income ?? []), ...(plain[at]?.expense ?? [])];
      const missing = leftOut(ledger, sheetMeasure, [...held, ...flowed], end);
      if (missing.length > 0)
        createDiv(stats, {
          cls: "hueke-note",
          text: t("overview.leftOut", { commodities: missing.join(", ") }),
        });
    }
    const before = at > 0 ? at - 1 : undefined;
    this.#figures(c, stats, {
      totals: totals[at],
      ...(before !== undefined && { before: totals[before] }),
      changes: rows,
      ...(sheetMeasure?.converted && {
        convert: (amounts: readonly Amount[]) => asList(ledger, sheetMeasure, amounts, end),
      }),
      ...(flows && commodity !== undefined && { commodity }),
      ...(sheetCommodity !== undefined &&
        worth !== undefined && {
          sheetCommodity,
          netWorth: worth[at] ?? "0",
          ...(before !== undefined && { netWorthBefore: worth[before] ?? "0" }),
        }),
    });
    this.#chart(
      c,
      stats,
      periods,
      totals,
      chosen.label,
      flows ? commodity : undefined,
      sheetCommodity,
      worth,
    );

    // The chosen period, each side by category.
    const period = periodTime(this.#bucket, chosen.label);
    const filters = this.#filters(c);
    const open = (account: string): void => {
      c.open(accountLink(account, { ...filters, axis: "accounting", period }));
    };
    if (commodity !== undefined && flows)
      this.#donuts(
        c,
        part(),
        chosen.label,
        flowMeasure ?? asWritten(commodity),
        end,
        open,
        (anchor) => {
          c.open(
            tagLink(keyOfPrimary(anchor), {
              ...filters,
              axis: "accounting",
              period,
            }),
          );
        },
      );
    // Every commodity converted, the net worth by commodity.
    if (converted && sheetMeasure !== undefined && at >= 0)
      commodityWorth(
        c,
        part(),
        worthByCommodity(ledger, this.#bucket, periods, at, sheetMeasure),
        sheetMeasure.commodity,
      );
    // The assets and liabilities at the period's end, in the line's commodity.
    if (sheetMeasure !== undefined && worth !== undefined)
      this.#sheet(c, part(), sheetMeasure, period);
  }

  /**
   * The chosen period's figures, as cards over the chart: the net worth at its end in
   * `sheetCommodity`, as the chart's line has it, with the change of the assets and liabilities,
   * and of the equity when it changed, under it (with the ledger's signs: a liability that grows
   * is negative; from the roots of the changes by account, `accountChanges`, receivables and
   * payables included); and the net income in `commodity`, as the bars have it, with the income
   * and expense under it. A change, the net income, the income and the expense are in the colors
   * of a rise and a fall, a rise with a plus sign. Under each leading figure, how much it differs
   * from the period before, when there is one. A card is left out without its commodity.
   */
  #figures(
    c: PageContext,
    el: HTMLElement,
    f: {
      readonly totals: PeriodTotals | undefined;
      /** The period before's totals, when there is one, to compare with. */
      readonly before?: PeriodTotals | undefined;
      readonly changes: readonly AccountTreeRow[];
      /** Converted, the changes' amounts as one amount in the sheet's commodity. */
      readonly convert?: (amounts: readonly Amount[]) => Amount[];
      readonly commodity?: string;
      readonly sheetCommodity?: string;
      readonly netWorth?: string;
      /** The net worth at the end of the period before, when there is one. */
      readonly netWorthBefore?: string;
    },
  ): void {
    const { ledger, show } = c;
    if (f.sheetCommodity === undefined && f.commodity === undefined) return;
    const roots = flowRoots(ledger);
    const blind = c.host.settings().colorBlind;
    const row = createDiv(el, { cls: "hueke-kpis" });
    const rootChange = (types: Parameters<typeof rootTotals>[2]): Amount[] => {
      const amounts = rootTotals(ledger, f.changes, types);
      return f.convert ? f.convert(amounts) : amounts;
    };
    /**
     * A change in the colors of a rise and a fall, a rise with a plus sign; without its commodity
     * unless `unit`, as the card's leading figure has it.
     */
    const change = (
      parent: HTMLElement,
      a: Amount,
      account: string | undefined,
      cls: string,
      unit = false,
    ) => {
      const tone = amountTone(c, a, account, true);
      const exact = show.exact(a, account);
      const span = createSpan(parent, {
        cls: `hueke-amount ${cls}${toneClasses(tone, blind)}`,
        ...(exact !== undefined && { attr: { title: exact } }),
      });
      const text = unit ? show.compact(a, account) : show.value(a, account);
      amountInto(span, tonedText(tone, text));
      // Written in short, the whole figure is on hover.
      if (unit && exact === undefined && text !== show.amount(a, account))
        span.title = show.amount(a, account);
    };
    type Part = readonly [
      name: string,
      amounts: readonly Amount[] | undefined,
      account?: string | undefined,
    ];
    const card = (
      title: string,
      main: (box: HTMLElement) => void,
      versus:
        | {
            readonly value: string;
            /** The period before's figure, which the change is a rate of. */
            readonly base: string;
            readonly account?: string | undefined;
          }
        | undefined,
      commodity: string,
      caption: string | undefined,
      parts: readonly Part[],
    ): void => {
      const box = createDiv(row, { cls: "hueke-kpi" });
      createDiv(box, { cls: "hueke-kpi-label", text: title });
      main(box);
      // A row of its own even when empty, so the cards' rows line up.
      const vs = createDiv(box, { cls: "hueke-kpi-versus" });
      if (versus !== undefined) {
        // Against the period before: a triangle up or down, as the figure as shown went, in the
        // colors of a rise and a fall, and the change as a rate of the period before's figure;
        // none when that was zero, nor with amounts hidden. The change itself is on hover.
        const a = { value: versus.value, commodity };
        const tone = amountTone(c, a, versus.account, true);
        const direction = compareValues(show.shown(show.rounded(a), versus.account).value, "0");
        const ratio = ratioText(versus.value, versus.base);
        const rate = ratio !== undefined && !show.hidden ? ` ${ratio}` : "";
        const mark = direction > 0 ? "\u25b2" : direction < 0 ? "\u25bc" : "\u2013";
        createSpan(vs, {
          cls: `hueke-amount hueke-kpi-rate${toneClasses(tone, blind)}`,
          text: `${mark}${rate}`,
          ...(!show.hidden && {
            attr: {
              title: t("overview.versus", {
                amount: tonedText(tone, show.amount(a, versus.account)),
              }),
            },
          }),
        });
      }
      const list = createDiv(box, { cls: "hueke-kpi-parts" });
      if (caption !== undefined) createDiv(list, { cls: "hueke-kpi-caption", text: caption });
      for (const [name, amounts, at] of parts) {
        createSpan(list, { cls: "hueke-kpi-name", text: name });
        const a = amounts?.find((x) => x.commodity === commodity) ?? { value: "0", commodity };
        change(list, a, at, "hueke-kpi-part");
      }
    };
    if (f.sheetCommodity !== undefined) {
      const commodity = f.sheetCommodity;
      const equity = rootChange(["equity"]);
      const equityChanged = equity.some(
        (a) => a.commodity === commodity && compareValues(show.rounded(a).value, "0") !== 0,
      );
      card(
        t("overview.net"),
        (box) => {
          const worth = { value: f.netWorth ?? "0", commodity };
          const main = amountText(box, show, worth, undefined, {
            tag: "div",
            cls: "hueke-kpi-value",
          });
          // A large figure in short, the whole of it on hover.
          const short = show.compact(worth);
          if (short !== show.amount(worth)) {
            main.replaceChildren();
            amountInto(main, short);
            main.title = show.exact(worth) ?? show.amount(worth);
          }
        },
        f.netWorthBefore === undefined
          ? undefined
          : {
              value: sumValues([f.netWorth ?? "0", negateValue(f.netWorthBefore)]),
              base: f.netWorthBefore,
            },
        commodity,
        t("overview.change"),
        [
          [t("overview.assets"), rootChange(["asset"])],
          [t("overview.liabilities"), rootChange(["liability"])],
          ...(equityChanged ? [[t("overview.equity"), equity] as const] : []),
        ],
      );
    }
    if (f.commodity !== undefined) {
      const commodity = f.commodity;
      const net = f.totals?.total.find((a) => a.commodity === commodity) ?? {
        value: "0",
        commodity,
      };
      card(
        t("overview.netIncome"),
        (box) => {
          change(box, net, roots.income ?? roots.expense, "hueke-kpi-value", true);
        },
        f.before === undefined
          ? undefined
          : {
              value: sumValues([
                net.value,
                negateValue(f.before.total.find((a) => a.commodity === commodity)?.value ?? "0"),
              ]),
              base: f.before.total.find((a) => a.commodity === commodity)?.value ?? "0",
              account: roots.income ?? roots.expense,
            },
        commodity,
        undefined,
        [
          [t("col.income"), f.totals?.income, roots.income],
          [t("col.expense"), f.totals?.expense, roots.expense],
        ],
      );
    }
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
        c.open(accountLink(account, { ...this.#filters(c), axis: "accounting", period }));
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
      c.open(accountLink(account, { ...this.#filters(c), period }));
    });
    createDiv(el, { cls: "hueke-note", text: t("overview.note") });
  }

  /** Balance rows as a tree: in the one commodity looked at alone, else in every commodity. */
  #tree(
    c: PageContext,
    el: HTMLElement,
    toggled: Set<string>,
    rows: readonly AccountTreeRow[],
    onOpen: (account: string) => void,
  ): void {
    const { single } = this.#chartData(c);
    balanceTree(el, rows, single === undefined ? [] : [single], {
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
    worth: readonly string[] | undefined,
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
    const current = periodOf(ledger, this.#bucket, todayIn(ledger)).label;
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
          const net = worth[i] ?? "0";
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
   * The chosen period in one commodity by category, a donut for each side, one above the other,
   * with its total in the hole, without the commodity, which is over the chart. A category opens its account in the period. When the ledger has primary tags, a switch over the
   * donuts groups the transactions with one by it first (`primaryShares`); such a share opens the
   * query tab on the tag in the period.
   */
  #donuts(
    c: PageContext,
    el: HTMLElement,
    label: string,
    measure: Measure,
    end: string,
    open: (account: string) => void,
    openTag: (anchor: string) => void,
  ): void {
    const commodity = measure.commodity;
    const { ledger } = c;
    const roots = flowRoots(ledger);
    const box = createDiv(el, { cls: "hueke-share" });
    createDiv(box, { cls: "hueke-share-title", text: t("overview.composition") });

    const primary = tagList(ledger).some((x) => x.primary);
    if (primary)
      toggleField(
        createDiv(box, { cls: "hueke-share-switch" }),
        t("overview.byPrimaryTag"),
        this.#byPrimary,
        (on) => {
          this.#byPrimary = on;
          c.redraw();
        },
      );
    const byPrimary = primary && this.#byPrimary;
    const sharesOf = (side: Side): Share[] =>
      (byPrimary ? primaryShares : categoryShares)(ledger, this.#bucket, label, side, measure, end);
    const shares = { income: sharesOf("income"), expense: sharesOf("expense") };
    const openShare = (s: Share): void => {
      if (s.primaryTag !== undefined) openTag(s.primaryTag);
      else open(s.account);
    };
    for (const side of SIDES)
      shareDonut(
        c,
        createDiv(box, { cls: "hueke-share-part" }),
        shares[side],
        side,
        commodity,
        roots[side],
        openShare,
        false,
      );
  }

  /**
   * The assets and liabilities at the chosen period's end in one commodity, as one treemap: what is owned
   * on the left, what is owed on the right, colored by how much each changed in the period (`sheetShares`, `sheetTreemap`). An account with parts opens into them, as a
   * treemap of its own; over it the way down, each step a link back up, the last opening its
   * account. The commodity is not in the way down: it is over the chart and with each balance.
   */
  #sheet(c: PageContext, el: HTMLElement, measure: Measure, period: string): void {
    const commodity = measure.commodity;
    const filters = { ...this.#filters(c), axis: "accounting" as const, period };
    const links = {
      open: (account: string): void => {
        c.open(accountLink(account, filters));
      },
      drill: (account: string | undefined): void => {
        this.#drill = account;
        c.redraw();
      },
      entity: (entity: string): void => {
        c.open(entityLink(entity));
      },
    };
    const box = createDiv(el, { cls: "hueke-share" });
    const at = this.#drill;
    // The way down as the section's title, as the other sections have theirs.
    const crumbs = createDiv(box, { cls: "hueke-share-title hueke-treemap-crumbs" });
    const step = (text: string, account: string | undefined, last: boolean): void => {
      const s = createSpan(crumbs, { cls: "hueke-treemap-crumb", text });
      if (last) return;
      s.classList.add("hueke-link");
      activatable(s, () => {
        links.drill(account);
      });
    };
    step(t("overview.sheet"), undefined, at === undefined);
    if (at === undefined) {
      sheetTreemap(
        c,
        box,
        {
          assets: sheetShares(c.ledger, this.#bucket, this.#date, "asset", measure),
          liabilities: sheetShares(c.ledger, this.#bucket, this.#date, "liability", measure),
        },
        commodity,
        links,
      );
      return;
    }
    // The steps under the root: `Assets:Bank:Checking` is Bank › Checking.
    const segments = at.split(":");
    for (let i = 1; i < segments.length; i++) {
      createSpan(crumbs, { cls: "hueke-treemap-sep", text: "›" });
      const level = segments.slice(0, i + 1).join(":");
      step(accountName(c.ledger, level), level, i === segments.length - 1);
    }
    iconButton(crumbs, "arrow-up-right", t("overview.openAccount"), () => {
      links.open(at);
    });
    const shares = sheetShares(c.ledger, this.#bucket, this.#date, "asset", measure, at);
    sheetPartsTreemap(c, box, shares, `${at} (${commodity})`, links);
  }
}

/** A section with its title and a short line under it, the first of its tab: no rule over it. */
function section(el: HTMLElement, title: string, desc: string): HTMLElement {
  const s = createDiv(el, { cls: "hueke-section hueke-dashboard-section is-first" });
  createEl(s, "h4", { text: title });
  createDiv(s, { cls: "hueke-section-desc", text: desc });
  return s;
}

/** The commodity most of the asset and liability postings are in, for the chart's line. */
function sheetMost(ledger: Hueke): string | undefined {
  const { assets, liabilities } = sheetPostings(ledger);
  return mostUsedCommodity([...assets, ...liabilities]);
}

/** What the chart's data is worked out from, besides the ledger and the settings. */
interface ChartState {
  readonly bucket: PeriodLength;
  readonly date: string;
  readonly commodity: string | undefined;
  readonly convertTo: string | undefined;
}

/** The chart's periods, totals, commodities and measures, as `OverviewTab`'s `#chartData` has them. */
function workChartData(c: PageContext, s: ChartState) {
  const { ledger } = c;
  const range = accountingRange(ledger);
  const now = todayIn(ledger);
  const first = [range?.first ?? now, s.date].sort()[0] ?? now;
  const last = [range?.last ?? now, now, s.date].sort().at(-1) ?? now;
  const periods = periodsBetween(ledger, s.bucket, first, last);
  const chosen = periodOf(ledger, s.bucket, s.date);
  const at = periods.findIndex((p) => p.label === chosen.label);
  const settings = c.host.settings();
  const report = reportCommodity(ledger, settings.reportCommodity);
  const plain = incomeExpense(ledger, s.bucket, periods, []);
  const used = chartCommodities(ledger, plain, []);
  const single = s.commodity !== undefined && used.includes(s.commodity) ? s.commodity : undefined;
  const target = s.convertTo !== undefined && used.includes(s.convertTo) ? s.convertTo : report;
  const all =
    single === undefined && target !== undefined
      ? convertedTo(target, withReference(settings.fallbackPrices))
      : undefined;
  const totals = all ? incomeExpense(ledger, s.bucket, periods, [], all) : plain;
  const commodity = all?.commodity ?? single ?? mainCommodity(totals);
  const sheetCommodity = all?.commodity ?? single ?? sheetMost(ledger);
  const flowMeasure: Measure | undefined =
    all ?? (commodity === undefined ? undefined : asWritten(commodity));
  const sheetMeasure: Measure | undefined =
    all ?? (sheetCommodity === undefined ? undefined : asWritten(sheetCommodity));
  // What the chosen period has something in, and what is chosen.
  const active = new Set([
    ...heldCommodities(ledger, s.bucket, chosen.label),
    ...[...(plain[at]?.income ?? []), ...(plain[at]?.expense ?? [])].map((a) => a.commodity),
  ]);
  const listed = used.filter((x) => active.has(x));
  return {
    periods,
    at,
    plain,
    totals,
    report,
    target,
    single,
    used,
    listed,
    commodity,
    sheetCommodity,
    flowMeasure,
    sheetMeasure,
    converted: all !== undefined,
  };
}

type ChartData = ReturnType<typeof workChartData>;

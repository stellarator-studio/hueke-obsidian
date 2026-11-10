// The income and expense overview, by accounting time, in periods of a length chosen in the
// pinned header: one chart of every period, its income and expense as bars and the net worth at
// its end, receivables and payables included, as a line on a scale of its own, with the current
// period at the right edge at first, where a click chooses a period. Then the chosen period's
// change of the balance sheet beside its income and expense totals, its income and expense by
// category as two donuts, one above the other, in the commodity chosen, else the one seen most;
// and how much each account changed in it, as a tree. Its one condition is the commodity.

import { compareValues, sumValues, type AccountTreeRow, type Amount } from "@hueke/hueke";
import { t } from "../../i18n";
import { accountLink } from "../host";
import {
  accountChanges,
  accountingRange,
  categoryShares,
  flowRoots,
  incomeExpense,
  mainCommodity,
  periodOf,
  periodsBetween,
  periodTime,
  PERIOD_LENGTHS,
  rootTotals,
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
import { buildTree, onlyCommodity } from "../../ledger/tree";
import { mostUsedCommodity, netWorth, sheetPostings } from "../../ledger/trend";
import { comboChart, donutChart, periodAxis, type Slice } from "./chart";
import { amountText, bucketSelect } from "./controls";
import { keptConditions } from "./conditions";
import type { HeaderSlots, PageContext, PageTab } from "./page";
import { treeView } from "./tree";
import { createDiv, createEl, createSpan } from "../dom";
import { today } from "../../ledger/calendar";
import { savedObject, savedText } from "../../ledger/saved";

export const OPEN_DEPTH = 2;
/** The most slices a donut has; smaller categories beyond them become one "other" slice. */
const SLICES = 7;
/** The donuts, from top to bottom. */
const SIDES = ["income", "expense"] as const;
type Side = (typeof SIDES)[number];

export const OVERVIEW_CONDITIONS: readonly Condition[] = ["commodity"];

interface OverviewState {
  readonly filters: Filters;
  readonly bucket: Bucket;
  readonly date: string; // a local date in the chosen period
}

export class OverviewTab implements PageTab<OverviewState> {
  #bucket: Bucket = "month";
  /** A local date in the chosen period. */
  #date = today();
  readonly #toggled = new Set<string>();

  readonly conditions = keptConditions(OVERVIEW_CONDITIONS);

  parse(state: unknown): OverviewState {
    const s = savedObject(state);
    return {
      filters: onlyConditions(filtersFrom(s.filters), OVERVIEW_CONDITIONS),
      bucket: PERIOD_LENGTHS.find((b) => b === s.bucket) ?? "month",
      date: savedText(s, "date", today(), /^\d{4}-\d{2}-\d{2}$/),
    };
  }

  save(): OverviewState {
    return { filters: this.conditions.get(), bucket: this.#bucket, date: this.#date };
  }

  restore(state: OverviewState): void {
    this.conditions.set(state.filters);
    this.#bucket = state.bucket;
    this.#date = state.date;
  }

  /** The period length, on the left of the pinned header. */
  header(c: PageContext, slots: HeaderSlots): void {
    bucketSelect(slots.left, this.#bucket, (bucket) => {
      this.#bucket = bucket;
      c.redraw();
    });
  }

  /**
   * The bars and the lines of every period on one chart, then the chosen period's totals, donuts
   * and changes by account.
   */
  render(c: PageContext, el: HTMLElement): void {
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
    // The bars show one commodity: the one chosen, else the one seen most among those chosen.
    const commodity = chosenCommodities.length === 1 ? chosenCommodities[0] : mainCommodity(totals);
    // A commodity chosen that no income or expense is in, such as shares bought with income in
    // another commodity, has no bars: they would be empty.
    const flows = totals.some((p) =>
      [...p.income, ...p.expense].some((a) => a.commodity === commodity),
    );
    if (chosenCommodities.length > 0 && !flows)
      createDiv(stats, {
        cls: "hueke-empty",
        text: t("overview.noFlow", { commodity: chosenCommodities.join(", ") }),
      });
    this.#chart(
      c,
      stats,
      periods,
      totals,
      chosen.label,
      flows ? commodity : undefined,
      chosenCommodities,
    );

    // The chosen period: what changed on the balance sheet and in income and expense, then each
    // side by category, then each account's change.
    const period = periodTime(this.#bucket, chosen.label);
    const open = (account: string): void => {
      c.open(accountLink(account, { ...this.conditions.get(), axis: "accounting", period }));
    };
    const rows = accountChanges(ledger, this.#bucket, chosen.label);
    if (commodity !== undefined && flows)
      this.#donuts(
        c,
        createDiv(el, { cls: "hueke-section hueke-dashboard-section" }),
        totals.find((p) => p.period.label === chosen.label),
        rows,
        chosen.label,
        commodity,
        open,
      );

    const changes = section(
      el,
      t("overview.changes", { period: chosen.label }),
      t("overview.changes.desc"),
    );
    const all = buildTree(rows);
    const tree = chosenCommodities.length === 0 ? all : onlyCommodity(all, chosenCommodities);
    if (tree.length === 0) createDiv(changes, { cls: "hueke-empty", text: t("empty.postings") });
    treeView(changes, tree, {
      ledger,
      show: c.show,
      openDepth: OPEN_DEPTH,
      toggled: this.#toggled,
      onOpen: open,
    });
    // Receivables and payables are counted here, so only the commodities need a word.
    createDiv(el, { cls: "hueke-note", text: t("overview.noConversion") });
  }

  /**
   * One chart over every period: income and expense as bars in `commodity`, when it has any, and
   * the net worth at each period's end, receivables and payables included, as a line, on a scale
   * of its own, in the commodity chosen, else the one most of their postings
   * are in. Income and expense are shown with the signs of an income or expense account, so the
   * display settings apply. A click on a period chooses it.
   */
  #chart(
    c: PageContext,
    el: HTMLElement,
    periods: readonly Period[],
    totals: readonly PeriodTotals[],
    chosenLabel: string,
    commodity: string | undefined,
    chosenCommodities: readonly string[],
  ): void {
    const { ledger, show } = c;
    const { assets, liabilities } = sheetPostings(ledger);
    const sheetCommodity =
      chosenCommodities.length === 1
        ? chosenCommodities[0]
        : mostUsedCommodity(
            [...assets, ...liabilities].filter(
              (p) =>
                chosenCommodities.length === 0 || chosenCommodities.includes(p.amount.commodity),
            ),
          );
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
        return { ...(axis[i] ?? { label: p.label }), values, titles };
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
      },
    );
  }

  /**
   * The chosen period in one commodity: on the left, the change of the assets, the liabilities,
   * their net and the equity, receivables and payables included, from the roots of the changes by
   * account (`accountChanges`): with the ledger's signs, the net worth's change and the equity's
   * add up to what income and expense leave; on the right, the totals of income and
   * expense and the net, from the period's totals. Then by category, a donut for each side, one
   * above the other, with its total in the hole. A category opens its account in the period.
   */
  #donuts(
    c: PageContext,
    el: HTMLElement,
    totals: PeriodTotals | undefined,
    changes: readonly AccountTreeRow[],
    label: string,
    commodity: string,
    open: (account: string) => void,
  ): void {
    const { ledger, show } = c;
    const roots = flowRoots(ledger);
    const box = createDiv(el, { cls: "hueke-share" });
    createDiv(box, { cls: "hueke-period-label", text: label });
    const summary = createDiv(box, { cls: "hueke-share-summary" });
    const column = (
      title: string,
    ): ((name: string, amounts: readonly Amount[] | undefined, account?: string) => void) => {
      const rows = createDiv(summary, { cls: "hueke-share-totals" });
      createDiv(rows, { cls: "hueke-share-totals-title", text: title });
      return (name, amounts, account) => {
        const amount = amounts?.find((a) => a.commodity === commodity) ?? { value: "0", commodity };
        createSpan(rows, { cls: "hueke-sub", text: name });
        amountText(rows, show, amount, account, { cls: "hueke-amount" });
      };
    };
    // The balance sheet's change, with the ledger's signs: a liability that grows is negative.
    const sheet = column(t("overview.change"));
    sheet(t("overview.assets"), rootTotals(ledger, changes, ["asset"]));
    sheet(t("overview.liabilities"), rootTotals(ledger, changes, ["liability"]));
    sheet(t("overview.net"), rootTotals(ledger, changes, ["asset", "liability"]));
    sheet(t("overview.equity"), rootTotals(ledger, changes, ["equity"]));
    const flow = column(t("overview.incomeExpense"));
    flow(t("col.income"), totals?.income, roots.income);
    flow(t("col.expense"), totals?.expense, roots.expense);
    flow(t("col.net"), totals?.total, roots.income ?? roots.expense);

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

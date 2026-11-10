// The balances overview, by effective time, as of one date, today by default: the balances of the
// assets, liabilities and equity that are not obligations, as a tree; then the cash flow of the
// period the date falls in, from its start to the date, in periods of a length chosen in the
// pinned header: each asset account's net change, as a tree. Its one condition is the commodity.

import { t } from "../../i18n";
import { datesWithTransactions, quickTimes, today } from "../../ledger/calendar";
import {
  balanceSheet,
  cashFlow,
  periodOf,
  periodStart,
  PERIOD_LENGTHS,
  type Bucket,
} from "../../ledger/dashboard";
import { filtersFrom, list, onlyConditions, type Filters } from "../../ledger/filters";
import { savedObject, savedText } from "../../ledger/saved";
import { buildTree, onlyCommodity, type TreeNode } from "../../ledger/tree";
import { createDiv, createSpan, errorBox } from "../dom";
import { accountLink } from "../host";
import { keptConditions } from "./conditions";
import { bucketSelect } from "./controls";
import { OPEN_DEPTH, OVERVIEW_CONDITIONS, section } from "./overview";
import type { HeaderSlots, PageContext, PageTab } from "./page";
import { dateField } from "./pickers/date";
import { treeView } from "./tree";

/** A local date, the end of the cash flow's period; other time text has no period start. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

interface BalancesState {
  readonly filters: Filters;
  /** The period length of the cash flow. */
  readonly bucket: Bucket;
  /** The date as of which; "" is today. */
  readonly at: string;
}

export class BalancesTab implements PageTab<BalancesState> {
  #bucket: Bucket = "month";
  #at = "";
  /** The accounts toggled in each tree, apart, so one tree's folds leave the other's. */
  readonly #toggled = { sheet: new Set<string>(), flow: new Set<string>() };

  readonly conditions = keptConditions(OVERVIEW_CONDITIONS);

  parse(state: unknown): BalancesState {
    const s = savedObject(state);
    return {
      filters: onlyConditions(filtersFrom(s.filters), OVERVIEW_CONDITIONS),
      bucket: PERIOD_LENGTHS.find((b) => b === s.bucket) ?? "month",
      at: savedText(s, "at", ""),
    };
  }

  save(): BalancesState {
    return { filters: this.conditions.get(), bucket: this.#bucket, at: this.#at };
  }

  restore(state: BalancesState): void {
    this.conditions.set(state.filters);
    this.#bucket = state.bucket;
    this.#at = state.at;
  }

  /** The cash flow's period length, on the left of the pinned header. */
  header(c: PageContext, slots: HeaderSlots): void {
    bucketSelect(slots.left, this.#bucket, (bucket) => {
      this.#bucket = bucket;
      c.redraw();
    });
  }

  /** The date, then the balances as of it, then the cash flow of its period up to it. */
  render(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    const at = this.#at || today();
    const commodities = list(this.conditions.get().commodity);
    const only = (nodes: TreeNode[]): TreeNode[] =>
      commodities.length === 0 ? nodes : onlyCommodity(nodes, commodities);

    const atField = createDiv(el, { cls: "hueke-filters" });
    const atLabel = createDiv(atField, { cls: "hueke-field hueke-time" });
    createSpan(atLabel, { cls: "hueke-field-label", text: t("filter.at") });
    dateField(atLabel, {
      value: this.#at,
      placeholder: today(),
      weekStart: ledger.settings.weekStart,
      label: t("filter.at"),
      marked: datesWithTransactions(ledger),
      quick: () => quickTimes(ledger, today()).map((q) => [t(`date.${q.key}`), q.value] as const),
      onInput: () => {
        // Drawn again only when the date is committed.
      },
      onCommit: (v) => {
        this.#at = v.trim();
        c.redraw();
      },
    });

    // Balances of assets, liabilities and equity.
    const sheet = section(el, t("overview.balanceSheet"), t("overview.balanceSheet.desc"));
    this.#tree(
      c,
      sheet,
      this.#toggled.sheet,
      () => only(buildTree(balanceSheet(ledger, at))),
      (account) => {
        c.open(accountLink(account, { ...this.conditions.get(), at }));
      },
    );

    // The cash flow of the date's period, up to the date.
    if (!DAY.test(at)) {
      section(el, t("overview.cashFlow"), t("overview.cashFlow.day"));
      createDiv(el, { cls: "hueke-note", text: t("overview.note") });
      return;
    }
    let start: string;
    try {
      start = periodStart(ledger, this.#bucket, periodOf(ledger, this.#bucket, at));
    } catch (e) {
      errorBox(el, e);
      createDiv(el, { cls: "hueke-note", text: t("overview.note") });
      return;
    }
    const flow = section(
      el,
      t("overview.cashFlow"),
      t("overview.cashFlow.desc", { start, end: at }),
    );
    this.#tree(
      c,
      flow,
      this.#toggled.flow,
      () => only(buildTree(cashFlow(ledger, start, at))),
      (account) => {
        c.open(accountLink(account, { ...this.conditions.get(), period: `${start}..${at}` }));
      },
    );
    createDiv(el, { cls: "hueke-note", text: t("overview.note") });
  }

  /** A tree of accounts, or that there is none; an error from Core, such as on a date, says so. */
  #tree(
    c: PageContext,
    el: HTMLElement,
    toggled: Set<string>,
    nodes: () => TreeNode[],
    onOpen: (account: string) => void,
  ): void {
    let tree: TreeNode[];
    try {
      tree = nodes();
    } catch (e) {
      errorBox(el, e);
      return;
    }
    if (tree.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
      return;
    }
    treeView(el, tree, {
      ledger: c.ledger,
      show: c.show,
      openDepth: OPEN_DEPTH,
      toggled,
      onOpen,
    });
  }
}

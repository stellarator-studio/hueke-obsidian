// A donut of income or expense by category, as the overview and a primary tag's query draw it:
// the largest shares, the smallest folded into "other", with the side's total in the hole. The net
// worth by commodity, as a list with bars. And the assets and liabilities as a treemap of the
// balances, colored by their change.

import { compareValues, negateValue, sumValues, type Amount } from "@hueke/hueke";
import { t } from "../../i18n";
import type { BalancePart, Share, SheetShare } from "../../ledger/dashboard";
import { HIDDEN, negate } from "../../ledger/display";
import type { CommodityWorth } from "../../ledger/trend";
import { activatable, createDiv, createSpan } from "../dom";
import {
  barWidths,
  donutChart,
  ratioText,
  treemap,
  type Slice,
  type Tile,
  type TilePart,
} from "./chart";
import { amountInto } from "./controls";
import { entityIndex } from "../../ledger/memo";
import { amountTone } from "./feed";
import { toneClasses } from "./timeline";
import type { PageContext } from "./context";

/** The most slices a donut has; smaller categories beyond them become one "other" slice. */
const SLICES = 7;

/**
 * One side's donut of `shares` in one commodity, or a line saying it has none. The total in the
 * hole adds up the shares, so it matches the legend; over it the side's name, with the commodity
 * when `named`, as where several donuts are in different commodities. A primary tag's share has a
 * chip after its name; every share but "other" opens with `open`.
 */
export function shareDonut(
  c: PageContext,
  el: HTMLElement,
  shares: readonly Share[],
  side: "income" | "expense",
  commodity: string,
  root: string | undefined,
  open: (share: Share) => void,
  named = true,
): void {
  const { show } = c;
  const name = named ? `${t(`col.${side}`)} (${commodity})` : t(`col.${side}`);
  if (shares.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: `${name}: ${t("empty.postings")}` });
    return;
  }
  // Earned income is negative in the ledger; a share's size is what was earned or spent.
  const size = (a: Amount): string => (side === "income" ? negate(a).value : a.value);
  const total: Amount = { value: sumValues(shares.map((s) => s.amount.value)), commodity };
  const blind = c.host.settings().colorBlind;
  const tone = (a: Amount): string => {
    const x = amountTone(c, a, root, true);
    return x === "neutral" ? "" : toneClasses(x, blind);
  };
  const slices: Slice[] = folded(shares, size).map((s, i) => {
    const other = s.account === "" && s.primaryTag === undefined;
    return {
      name: other ? t("overview.other") : s.name,
      value: size(s.amount),
      // Without the commodity, which is over the chart or in the donut's name; a rise has a plus
      // sign.
      text: `${amountTone(c, s.amount, root, true) === "positive" ? "+" : ""}${show.value(s.amount, root)}`,
      negative: show.negative(s.amount, root),
      // In the colors of money in and out, as the figures over the chart have them.
      amountCls: tone(s.amount),
      cls: other ? "hueke-slice-other" : `hueke-slice-${String(i)}`,
      ...(s.primaryTag !== undefined && { chip: t("overview.tagChip") }),
      ...(!other && {
        onOpen: () => {
          open(s);
        },
      }),
    };
  });
  donutChart(el, slices, { label: name, text: show.value(total, root) }, show.hidden);
}

/**
 * The shares from largest to smallest; beyond `SLICES`, the smallest become one share with an
 * empty account and no primary tag, "other".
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

/** Where a tile of the balance sheet leads. */
interface SheetLinks {
  readonly open: (account: string) => void;
  readonly drill: (account: string) => void;
  readonly entity: (entity: string) => void;
}

/**
 * The balance sheet at a period's end as one treemap, on one scale: on the left what is owned,
 * on the right what is owed, each side as wide as its share of both, with no names over them. An account goes on the side
 * its balance is on, so an overdrawn asset is with the liabilities and a liability paid in
 * advance with the assets. Each tile is as large as its balance at the period's end, in the color of its change in
 * the period, a rise or a fall, deeper the larger the change is against its balance (`rateBase`); what it is made of as parts inside
 * it: sub-accounts, and an obligation account's obligations by entity. Pointed at, a tile shows
 * its balance with the commodity and its change, a rise with a plus sign. An account with parts opens into them with `drill`; any other opens
 * with `open`; a share of obligations with one entity opens the entity.
 */
export function sheetTreemap(
  c: PageContext,
  el: HTMLElement,
  sheet: {
    readonly assets: readonly SheetShare[];
    readonly liabilities: readonly SheetShare[];
  },
  commodity: string,
  to: SheetLinks,
): void {
  const all = [...sheet.assets, ...sheet.liabilities];
  if (all.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
    return;
  }
  const owned: Tile[] = [];
  const owed: Tile[] = [];
  for (const s of sheet.assets)
    (compareValues(s.balance.value, "0") < 0 ? owed : owned).push(sheetTile(c, s, to));
  for (const s of sheet.liabilities)
    (compareValues(s.balance.value, "0") > 0 ? owned : owed).push(sheetTile(c, s, to));
  const bySize = (a: Tile, b: Tile): number => compareValues(b.value, a.value);
  treemap(
    el,
    [{ tiles: owned.sort(bySize) }, { tiles: owed.sort(bySize) }],
    `${t("overview.sheet")} (${commodity})`,
    c.show.hidden,
  );
}

/**
 * The shares under one account of the balance sheet as a treemap, colored as `sheetTreemap`
 * colors them.
 */
export function sheetPartsTreemap(
  c: PageContext,
  el: HTMLElement,
  shares: readonly SheetShare[],
  label: string,
  to: SheetLinks,
): void {
  if (shares.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
    return;
  }
  const tiles = shares
    .map((s) => sheetTile(c, s, to))
    .sort((a, b) => compareValues(b.value, a.value));
  treemap(el, [{ tiles }], label, c.show.hidden);
}

/** A value made positive: a tile's size, or how strong its color is. */
function magnitude(a: Amount): string {
  return compareValues(a.value, "0") < 0 ? negate(a).value : a.value;
}

/**
 * What a change is a rate of: the larger of the balances before and after it, made positive, so
 * an account that opened or closed in the period changed by all of it.
 */
function rateBase(balanceThen: Amount, change: Amount): string {
  const before = magnitude({
    ...balanceThen,
    value: sumValues([balanceThen.value, negateValue(change.value)]),
  });
  const after = magnitude(balanceThen);
  return compareValues(before, after) > 0 ? before : after;
}

/** A change as the line over the treemap writes it: in the color of a rise or a fall, a rise with a plus sign. */
function changeNote(
  c: PageContext,
  change: Amount,
): { tone: Tile["tone"]; note: NonNullable<Tile["note"]> } {
  const tone = amountTone(c, change, undefined, true);
  return {
    tone,
    note: {
      text: `${tone === "positive" ? "+" : ""}${c.show.value(change)}`,
      cls: tone === "neutral" ? "" : toneClasses(tone, c.host.settings().colorBlind),
    },
  };
}

/** One account of the balance sheet, or one entity's obligations, as a tile. */
function sheetTile(c: PageContext, s: SheetShare, to: SheetLinks): Tile {
  const { show } = c;
  const parts = (list: readonly BalancePart[]): TilePart[] =>
    list.map((p) => ({
      value: magnitude(p.amount),
      ...(p.parts !== undefined && { parts: parts(p.parts) }),
    }));
  const more = s.parts !== undefined;
  const entities = s.entities;
  const names = entityIndex(c.ledger);
  const name =
    entities === undefined
      ? s.own === true
        ? t("overview.own", { name: s.name })
        : s.name
      : entities.length === 0
        ? t("overview.noEntity")
        : entities.map((e) => names.get(e)?.displayName ?? e).join(", ");
  const { tone, note } = changeNote(c, s.change);
  return {
    name,
    value: magnitude(s.balance),
    text: show.amount(s.balance),
    negative: show.negative(s.balance),
    tone,
    change: magnitude(s.change),
    base: rateBase(s.balance, s.change),
    note,
    ...(more && { more: true, parts: parts(s.parts ?? []) }),
    onOpen: () => {
      if (entities?.length === 1 && entities[0] !== undefined) to.entity(entities[0]);
      else if (more) to.drill(s.account);
      else to.open(s.account);
    },
  };
}

/**
 * The net worth by commodity at a period's end, each in `commodity` as `rows` has it converted: a
 * row each with the commodity, a bar as long as its value against the largest, in the color of an
 * asset, or of a liability below zero, its share of the net worth when that is above zero, and how
 * it changed from the period before as the figures over the chart write it: a triangle up or down
 * and the rate, in the colors of a rise and a fall. Over the rows, as the treemap has it, a line
 * with the row pointed at or chosen: what is held as the ledger has it, its value, and at the
 * right the change, split on hover into what is held and the price. With the mouse a row opens the
 * commodity's popup at a click; by touch, the first tap chooses it, and a second opens it.
 */
export function commodityWorth(
  c: PageContext,
  el: HTMLElement,
  rows: readonly CommodityWorth[],
  commodity: string,
): void {
  const { show } = c;
  const box = createDiv(el, { cls: "hueke-share" });
  createDiv(box, { cls: "hueke-share-title", text: t("overview.net") });
  if (rows.length === 0) {
    createDiv(box, { cls: "hueke-empty", text: t("empty.postings") });
    return;
  }
  const blind = c.host.settings().colorBlind;
  const values = rows.map((r) => r.value?.value ?? "0");
  const widths = barWidths(values);
  const total = sumValues(values);
  const info = createDiv(box, { cls: "hueke-treemap-info" });
  const list = createDiv(box, { cls: "hueke-worth" });
  const elements = new Map<CommodityWorth, HTMLElement>();
  let chosen: CommodityWorth | undefined;
  let pointed: CommodityWorth | undefined;
  let touch = false;
  list.addEventListener("pointerdown", (e) => {
    touch = e.pointerType === "touch" || e.pointerType === "pen";
  });

  /** The change from the period before in the measure, when both ends have a value. */
  const changeOf = (r: CommodityWorth): Amount | undefined =>
    r.value === undefined || r.before === undefined
      ? undefined
      : { value: sumValues([r.value.value, negateValue(r.before.value)]), commodity };
  const toneOf = (a: Amount): string => {
    const tone = amountTone(c, a, undefined, true);
    return tone === "neutral" ? " is-flat" : toneClasses(tone, blind);
  };
  const signed = (a: Amount): string =>
    `${compareValues(show.rounded(a).value, "0") > 0 ? "+" : ""}${show.amount(a)}`;

  /** The line over the rows: the row pointed at, else the one chosen; a hint while none is. */
  const showInfo = (): void => {
    const r = pointed ?? chosen;
    info.replaceChildren();
    for (const [x, e] of elements)
      e.classList.toggle("is-chosen", chosen !== undefined && x === chosen);
    if (!r) {
      info.append(t("overview.byCommodity.hint"));
      return;
    }
    createSpan(info, { cls: "hueke-treemap-info-name", text: r.commodity });
    amountInto(
      createSpan(info, { cls: `hueke-amount${show.negative(r.held) ? " hueke-negative" : ""}` }),
      show.amount(r.held),
    );
    if (r.held.commodity !== commodity) {
      createSpan(info, { text: "\u2248" });
      amountInto(
        createSpan(info, {
          cls: `hueke-amount${r.value && show.negative(r.value) ? " hueke-negative" : ""}`,
        }),
        r.value ? show.amount(r.value) : t("overview.byCommodity.none"),
      );
    }
    const diff = changeOf(r);
    if (diff === undefined) return;
    const right = createSpan(info, { cls: "hueke-treemap-info-change" });
    const change = createSpan(right, { cls: `hueke-amount${toneOf(diff)}` });
    amountInto(change, signed(diff));
    if (show.hidden) return;
    const quantity = r.quantity ?? { value: "0", commodity };
    const price = { value: sumValues([diff.value, negateValue(quantity.value)]), commodity };
    change.title = t("overview.byCommodity.versus", {
      amount: signed(diff),
      quantity: signed(quantity),
      price: signed(price),
    });
  };

  rows.forEach((r, i) => {
    const v = values[i] ?? "0";
    const below = compareValues(v, "0") < 0;
    const row = createDiv(list, { cls: "hueke-worth-row" });
    elements.set(r, row);
    activatable(
      row,
      () => {
        // By touch, the first tap chooses; a tap on the one chosen opens it.
        if (touch && chosen !== r) {
          chosen = r;
          showInfo();
          return;
        }
        c.host.openPopup(c.root, { kind: "commodity", id: r.commodity });
      },
      "button",
    );
    row.addEventListener("mouseenter", () => {
      pointed = r;
      showInfo();
    });
    row.addEventListener("mouseleave", () => {
      pointed = undefined;
      showInfo();
    });
    createSpan(row, { cls: "hueke-worth-name", text: r.commodity });
    const bar = createSpan(row, { cls: "hueke-worth-bar" });
    const fill = createSpan(bar, { cls: `hueke-worth-fill${below ? " is-negative" : ""}` });
    fill.style.width = widths[i] ?? "0";
    const share =
      r.value === undefined || compareValues(total, "0") <= 0
        ? ""
        : show.hidden
          ? HIDDEN
          : `${below ? "\u2212" : ""}${ratioText(v, total) ?? ""}`;
    createSpan(row, { cls: "hueke-worth-share", text: share });
    const trend = createSpan(row, { cls: "hueke-amount hueke-worth-trend" });
    const diff = changeOf(r);
    if (diff === undefined || r.before === undefined) return;
    trend.className += toneOf(diff);
    const direction = compareValues(show.rounded(diff).value, "0");
    const mark = direction > 0 ? "\u25b2" : direction < 0 ? "\u25bc" : "\u2013";
    const rate = ratioText(diff.value, r.before.value);
    trend.textContent =
      rate !== undefined && !show.hidden && direction !== 0 ? `${mark} ${rate}` : mark;
  });
  showInfo();
}

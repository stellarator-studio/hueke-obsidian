// A treemap of shares: tiles as large as their shares, in the color of their change. The amounts are
// written by the caller with its presenter; only the rates of change are worked out here.

import { t } from "../../../i18n";
import { activatable, createDiv, createSpan } from "../../dom";
import { amountInto } from "../controls";
import { percentText, toNumber } from "./numbers";

/** A treemap's height for its width: wider than high on a wide box, near square on a narrow one. */
const TREEMAP_SHAPE = { wide: 600, wideRatio: 9 / 16, narrowRatio: 0.9, least: 180, most: 380 };
const TILE_FONT = { least: 10, most: 30 }; // a tile's name, in pixels
const RATE_FONT = { least: 9, most: 16 }; // a tile's rate of change under its name, in pixels
/**
 * The least a tile is drawn, in square pixels, so its rate of change fits in it: a small share
 * is drawn larger than its size, the others a little smaller. When the box cannot give every
 * tile this much, the least is what it can give. A group is at least `GROUP_LEAST` wide.
 */
const TILE_LEAST = 1300;
const GROUP_LEAST = 44;
const PART_LEAST = 3; // a part narrower or lower than this, in pixels, has no line
/** How much of its tone's color a tile has, from no change to the deepest. */
const TILE_MIX = { least: 18, most: 90 };

/**
 * Change rates: below `least` a tile is gray, as if it did not change; at `full` and above it is
 * as deep as it gets. Between them the depth follows the rate's logarithm, so the changes of a
 * few percent that most periods have are told apart rather than all pale.
 */
const RATE = { least: 0.005, full: 0.1 };

/** A tile of a treemap: a share, with what it is made of drawn as parts inside it. */
export interface Tile {
  readonly name: string;
  /** The size of the share, as a decimal string; only shares above zero are drawn. */
  readonly value: string;
  /** The amount as shown with its commodity, for the line over the treemap and the tooltip. */
  readonly text: string;
  readonly negative: boolean;
  /**
   * The tile's color: a rise or a fall, as deep as its rate of change; neutral is gray. Blue and
   * orange for the color-blind, as the box's section sets them.
   */
  readonly tone: "positive" | "negative" | "neutral";
  /**
   * The rate of change as two decimal strings at or above zero, `change` over `base`, such as the
   * change and the larger of the balances before and after it.
   */
  readonly change: string;
  readonly base: string;
  /** A second figure, after the amount in the line over the treemap and the tooltip, such as a change. */
  readonly note?: { readonly text: string; readonly cls: string };
  /** Whether opening it shows what it is made of, rather than leaving the chart: `›` after its name. */
  readonly more?: boolean;
  readonly parts?: readonly TilePart[];
  readonly onOpen?: () => void;
}

/** A part inside a tile, with its own parts; its size as a decimal string, drawn as a line. */
export interface TilePart {
  readonly value: string;
  readonly parts?: readonly TilePart[];
}

/** A group of tiles in a treemap, such as one side of a balance sheet. */
interface TileGroup {
  readonly tiles: readonly Tile[];
}

/** A tile's rate of change, `change` over `base`, at or above zero. */
function rateOf(x: Tile): number {
  const base = Math.abs(toNumber(x.base));
  return base > 0 ? Math.abs(toNumber(x.change)) / base : 0;
}

/**
 * A rate of change as written: a rise with a plus sign, a fall with a minus, one decimal below
 * 10%; neutral, or below the least rate that colors a tile, no change, "0%".
 */
function rateText(rate: number, tone: Tile["tone"]): string {
  if (rate < RATE.least || tone === "neutral") return "0%";
  return `${tone === "positive" ? "+" : "\u2212"}${percentText(rate)}`;
}

/** A tile's rate of change as written on it. */
function tileRate(x: Tile): string {
  return rateText(rateOf(x), x.tone);
}

/**
 * A tile's rate of change as the line over the treemap writes it, as the figures over the chart
 * write theirs: a triangle up or down, "–" for no change, and the rate after it unless `hidden`.
 */
function tileTrend(x: Tile, hidden: boolean): string {
  const rate = rateOf(x);
  if (rate < RATE.least || x.tone === "neutral") return "\u2013";
  const mark = x.tone === "positive" ? "\u25b2" : "\u25bc";
  return hidden ? mark : `${mark} ${percentText(rate)}`;
}

/** A tile's color on an element: its tone's, as deep as its rate of change. */
function shade(e: HTMLElement, x: Tile): void {
  const rate = rateOf(x);
  const tone = rate < RATE.least ? "neutral" : x.tone;
  const depth =
    tone === "neutral"
      ? 0
      : Math.min(1, Math.log(rate / RATE.least) / Math.log(RATE.full / RATE.least));
  const m = Math.round(TILE_MIX.least + (TILE_MIX.most - TILE_MIX.least) * depth);
  e.classList.add(`is-${tone}`);
  e.style.setProperty("--hueke-tile-mix", `${String(m)}%`);
}

/**
 * A treemap of shares in groups side by side, each as wide as its share of the whole, so a size
 * is the same area in every group; in each, the largest tile at the top left, laid out to keep
 * tiles near square (squarified). Over it a line with the tile pointed at or chosen: its name and
 * amount, and at the right its note and rate of change. There is no legend: a tile's figures are
 * in that line. A tile's area is its size; what it is made of is drawn inside it with thin lines,
 * but only the tile's own name is written, centered and as large as the tile allows. Colors are
 * tones, as deep as the rate of change. Only tiles above zero are drawn.
 *
 * The tiles are laid out for the box's width once it has one, and again when it changes, such as
 * a phone turned; the height follows the width. With the mouse, a tile opens at a click; by touch,
 * the first tap chooses it, so its figures show, and a second opens it.
 */
export function treemap(
  el: HTMLElement,
  groups: readonly TileGroup[],
  label: string,
  /** Whether amounts are hidden: the rates of change are not written then; colors stay. */
  hidden = false,
): void {
  const rateOn = (x: Tile): string | undefined => (hidden ? undefined : tileRate(x));
  const sizes = groups.map((g) => g.tiles.map((x) => Math.max(0, toNumber(x.value))));
  const sums = sizes.map((list) => list.reduce((a, n) => a + n, 0));
  const total = sums.reduce((a, n) => a + n, 0);
  if (total <= 0) return;
  const wrap = createDiv(el, { cls: "hueke-treemap-wrap" });
  const info = createDiv(wrap, { cls: "hueke-treemap-info" });
  const box = createDiv(wrap, {
    cls: "hueke-treemap",
    attr: { role: "img", "aria-label": label },
  });
  let chosen: Tile | undefined;
  let pointed: Tile | undefined;
  /** The info line: the tile pointed at, else the one chosen. */
  const show = (): void => {
    const x = pointed ?? chosen;
    info.replaceChildren();
    for (const e of box.querySelectorAll(".hueke-tile"))
      e.classList.toggle("is-chosen", chosen !== undefined && tiles.get(e) === chosen);
    if (!x) {
      info.append(t("chart.treemap.hint"));
      return;
    }
    createSpan(info, {
      cls: "hueke-treemap-info-name",
      text: x.more === true ? `${x.name} \u203a` : x.name,
    });
    amountInto(
      createSpan(info, { cls: `hueke-amount${x.negative ? " hueke-negative" : ""}` }),
      x.text,
    );
    // The change and its rate at the right.
    const right = createSpan(info, { cls: "hueke-treemap-info-change" });
    if (x.note) amountInto(createSpan(right, { cls: `hueke-amount ${x.note.cls}` }), x.note.text);
    createSpan(right, { cls: `hueke-amount ${x.note?.cls ?? ""}`, text: tileTrend(x, hidden) });
  };
  const tiles = new Map<Element, Tile>();
  let touch = false;
  box.addEventListener("pointerdown", (e) => {
    touch = e.pointerType === "touch" || e.pointerType === "pen";
  });

  /** Lays the tiles out for a box `width` wide. */
  const layout = (width: number): void => {
    const height = Math.round(
      Math.min(
        TREEMAP_SHAPE.most,
        Math.max(
          TREEMAP_SHAPE.least,
          width *
            (width >= TREEMAP_SHAPE.wide ? TREEMAP_SHAPE.wideRatio : TREEMAP_SHAPE.narrowRatio),
        ),
      ),
    );
    box.style.height = `${String(height)}px`;
    box.replaceChildren();
    tiles.clear();
    const counts = sizes.map((list) => list.filter((n) => n > 0).length);
    const least = Math.min(
      TILE_LEAST,
      (width * height) /
        Math.max(
          1,
          counts.reduce((a, n) => a + n, 0),
        ),
    );
    const widths = atLeast(
      sums.map((sum) => (sum / total) * width),
      counts.map((n) => (n === 0 ? 0 : Math.max(GROUP_LEAST, (n * least) / height))),
      width,
    );
    let left = 0;
    groups.forEach((g, gi) => {
      const sum = sums[gi] ?? 0;
      const w = widths[gi] ?? 0;
      if (sum <= 0 || w <= 0) return;
      const order = g.tiles
        .map((x, i) => ({ x, n: sizes[gi]?.[i] ?? 0 }))
        .filter((o) => o.n > 0)
        .sort((a, b) => b.n - a.n);
      const areas = atLeast(
        order.map((o) => (o.n / sum) * w * height),
        order.map(() => Math.min(least, (w * height) / order.length)),
        w * height,
      );
      const rects = squarified(areas, w, height);
      order.forEach(({ x }, i) => {
        const local = rects[i];
        if (!local) return;
        const r = snapped({ ...local, x: local.x + left });
        const tile = createDiv(box, {
          cls: "hueke-tile",
          attr: {
            title: [x.name, x.text, x.note?.text, tileTrend(x, hidden)]
              .filter((v) => v !== undefined)
              .join(" "),
          },
        });
        tiles.set(tile, x);
        place(tile, r, width, height);
        shade(tile, x);
        activatable(
          tile,
          () => {
            // By touch, the first tap chooses; a tap on the one chosen opens it.
            if (touch && chosen !== x) {
              chosen = x;
              show();
              return;
            }
            x.onOpen?.();
          },
          "button",
        );
        tile.addEventListener("mouseenter", () => {
          pointed = x;
          show();
        });
        tile.addEventListener("mouseleave", () => {
          pointed = undefined;
          show();
        });
        // Inside the tile's border, a pixel on each side.
        if (x.parts) partLines(tile, x.parts, r.w - 2, r.h - 2);
        tileLabel(tile, x, r.w - 2, r.h - 2, rateOn(x));
      });
      // A line between groups.
      if (left > 0) {
        const line = createDiv(box, { cls: "hueke-treemap-split" });
        line.style.left = `${String((left / width) * 100)}%`;
      }
      left += w;
    });
    show();
  };

  // Laid out once the box has a width, and again whenever it changes.
  let laid = 0;
  const relayout = (): void => {
    const width = box.clientWidth;
    if (width <= 0 || width === laid) return;
    laid = width;
    layout(width);
  };
  relayout();
  const view = el.ownerDocument.defaultView;
  if (view && "ResizeObserver" in view) {
    const observer = new view.ResizeObserver(() => {
      if (!box.isConnected) {
        observer.disconnect();
        return;
      }
      relayout();
    });
    observer.observe(box);
  } else if (laid === 0) layout(TREEMAP_SHAPE.wide);
}

/** Places an element at a rectangle of a `width` by `height` box, in percentages of it. */
function place(e: HTMLElement, r: Rect, width: number, height: number): void {
  e.style.left = `${String((r.x / width) * 100)}%`;
  e.style.top = `${String((r.y / height) * 100)}%`;
  e.style.width = `${String((r.w / width) * 100)}%`;
  e.style.height = `${String((r.h / height) * 100)}%`;
}

/**
 * Parts inside a `width` by `height` element, each in its own color with a thin line around it
 * and its own parts inside.
 */
function partLines(
  el: HTMLElement,
  parts: readonly TilePart[],
  width: number,
  height: number,
): void {
  const sized = parts
    .map((p) => ({ p, n: Math.max(0, toNumber(p.value)) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const sum = sized.reduce((a, x) => a + x.n, 0);
  if (sum <= 0) return;
  const rects = squarified(
    sized.map((x) => (x.n / sum) * width * height),
    width,
    height,
  );
  sized.forEach(({ p }, i) => {
    const local = rects[i];
    if (!local) return;
    const r = snapped(local);
    if (r.w < PART_LEAST || r.h < PART_LEAST) return;
    // A part is only a line inside its tile, so each tile reads as one block of one color.
    const part = createDiv(el, { cls: "hueke-tile-part" });
    place(part, r, width, height);
    if (p.parts) partLines(part, p.parts, r.w - 2, r.h - 2);
  });
}

/**
 * The font size, in pixels, that fits a text on one line `width` wide and `height` high, at most
 * `font.most`; undefined when even the least does not fit. A Han character is about as wide as
 * the font is high, any other about six tenths of it.
 */
function textSize(
  text: string,
  width: number,
  height: number,
  font: { readonly least: number; readonly most: number },
): number | undefined {
  let ems = 0;
  for (const ch of text) ems += (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : 0.6;
  const size = Math.min(font.most, height, (width * 0.85) / Math.max(ems, 1));
  return size < font.least ? undefined : Math.floor(size);
}

/**
 * A tile's name and its rate of change under it, centered, each as large as the tile allows: the
 * rate first, then the name in the room left; the name is left out where it does not fit.
 */
function tileLabel(
  tile: HTMLElement,
  x: Tile,
  width: number,
  height: number,
  rate: string | undefined,
): void {
  const rateSize = rate === undefined ? undefined : textSize(rate, width, height * 0.4, RATE_FONT);
  const room = rateSize === undefined ? height : height - rateSize * 1.3;
  const nameSize = textSize(x.name, width, room * 0.45, TILE_FONT);
  if (nameSize === undefined && rateSize === undefined) return;
  const label = createDiv(tile, { cls: "hueke-tile-label" });
  if (nameSize !== undefined) {
    const name = createDiv(label, { cls: "hueke-tile-name", text: x.name });
    name.style.fontSize = `${String(nameSize)}px`;
  }
  if (rate !== undefined && rateSize !== undefined) {
    const e = createDiv(label, { cls: "hueke-tile-rate", text: rate });
    e.style.fontSize = `${String(rateSize)}px`;
  }
}

/**
 * Sizes kept at least as large as their `least`, the rest made smaller in proportion so they
 * still add up to `total`. A least of zero leaves its size at zero.
 */
function atLeast(sizes: readonly number[], least: readonly number[], total: number): number[] {
  const fixed = new Set<number>();
  for (;;) {
    const kept = [...fixed].reduce((a, i) => a + (least[i] ?? 0), 0);
    const free = sizes.reduce((a, n, i) => (fixed.has(i) ? a : a + n), 0);
    if (free <= 0 || kept >= total) return [...sizes];
    const scale = (total - kept) / free;
    const out = sizes.map((n, i) => (fixed.has(i) ? (least[i] ?? 0) : n * scale));
    const small = out.flatMap((n, i) => (!fixed.has(i) && n > 0 && n < (least[i] ?? 0) ? [i] : []));
    if (small.length === 0) return out;
    for (const i of small) fixed.add(i);
  }
}

/** A rectangle with its edges on whole pixels, so tiles side by side meet without seams. */
function snapped(r: Rect): Rect {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  return { x, y, w: Math.round(r.x + r.w) - x, h: Math.round(r.y + r.h) - y };
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Areas, largest first, laid out in a `width` by `height` box as rows along its shorter side,
 * each row kept while adding the next area makes its tiles no farther from square.
 */
function squarified(areas: readonly number[], width: number, height: number): Rect[] {
  const out: Rect[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  /** The worst ratio of long side to short side of a row laid along `side`. */
  const worst = (row: readonly number[], side: number): number => {
    const sum = row.reduce((a, b) => a + b, 0);
    const most = Math.max(...row);
    const least = Math.min(...row);
    return Math.max((side * side * most) / (sum * sum), (sum * sum) / (side * side * least));
  };
  const place = (row: readonly number[]): void => {
    const sum = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      // A column at the left, as wide as the row's area needs.
      const cw = sum / h;
      let cy = y;
      for (const a of row) {
        out.push({ x, y: cy, w: cw, h: a / cw });
        cy += a / cw;
      }
      x += cw;
      w -= cw;
    } else {
      // A row at the top.
      const rh = sum / w;
      let cx = x;
      for (const a of row) {
        out.push({ x: cx, y, w: a / rh, h: rh });
        cx += a / rh;
      }
      y += rh;
      h -= rh;
    }
  };
  let row: number[] = [];
  for (const a of areas) {
    const side = Math.min(w, h);
    if (row.length === 0 || worst([...row, a], side) <= worst(row, side)) {
      row.push(a);
      continue;
    }
    place(row);
    row = [a];
  }
  if (row.length > 0) place(row);
  return out;
}

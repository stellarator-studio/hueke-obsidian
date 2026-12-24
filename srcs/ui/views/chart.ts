// Charts in SVG, without a chart library: a grouped bar chart, bars and lines together, a
// calendar heatmap of days, a donut of shares, and a treemap of shares. Values are converted to numbers only to draw,
// and for a donut's percentages; the text shown, such as a tooltip, is what the caller wrote with
// its presenter, and a heatmap's levels are the caller's.
//
// Bars, points and weeks keep a fixed width, so many make the chart longer, not thinner: it
// scrolls sideways, by dragging with the mouse or by swiping. A chart narrower than its box sits
// at the right, where the latest periods are. A group can carry a marker, a line before it with a
// label, such as the start of a year.

import type { Weekday } from "@hueke/hueke";
import { monthName, t } from "../../i18n";
import { addDays, weekdayOf, weekdays } from "../../ledger/calendar";
import { axisTicks, type PeriodLength } from "../../ledger/dashboard";
import { HIDDEN } from "../../ledger/display";
import { daysCovered } from "../../ledger/events";
import { activatable, createDiv, createSpan } from "../dom";
import { amountInto } from "./controls";

const SVG = "http://www.w3.org/2000/svg";

interface BarSeries {
  readonly name: string;
  readonly cls: string; // sets the bar or line color in styles.css
}

interface BarGroup {
  readonly label: string;
  /** The group's name in full, heading its tooltip, such as a period's; the label when left out. */
  readonly name?: string;
  readonly values: readonly (string | undefined)[]; // one per series, as decimal strings
  readonly titles: readonly string[]; // tooltips, one per series
  /** A line before the group, labelled, such as "2026" where a year starts. */
  readonly marker?: string;
}

interface ChartOptions {
  /** The group shown as chosen, and scrolled into view. */
  readonly chosen?: number;
  /** The group scrolled to the right edge at first, such as the current period. */
  readonly end?: number;
  /** Makes the groups clickable. */
  readonly onChoose?: (index: number) => void;
  /**
   * Shows a clickable group's tooltip, one line per entry, as the platform draws its own, when the
   * mouse comes over it. Without it, the group has a plain title.
   */
  readonly tooltip?: (at: Element, lines: readonly string[]) => void;
}

/**
 * Where a combo chart's lines go, instead of a scale with its zero on the axis: their lowest value
 * at the height of the bar of series `low` farthest from zero, their highest at that of series
 * `high`, the lower of the two heights taking the lowest value. Indices are among the bars.
 */
interface LineBand {
  readonly low: number;
  readonly high: number;
}

const HEIGHT = 150; // bars
const TOP = 16; // marker labels
const LABEL = 18; // group labels
const BAR = 12;
const GAP = 12;
/** The width a line chart gives each group. */
const POINT = 24;
const RADIUS = 2.5;
/** With two scales, the most of the chart's height that the zero leaves below it. */
const MOST_BELOW = 0.9;
/** How far the mouse moves before a press becomes a drag rather than a click, in pixels. */
const DRAG = 4;

/** What a chart draws its groups' values with, in the frame `scrollingChart` sets up. */
interface Plot {
  readonly numbers: readonly (readonly (number | undefined)[])[];
  /** The left edge of a group's bars or point. */
  x0(i: number): number;
  /** The height of a value of series `j`, on that series' scale. */
  y(n: number, j: number): number;
  /** The width of a group's bars or point, without the gap after it. */
  readonly inner: number;
  /** Adds an element; its `title` is dropped where the groups are clickable. */
  add(tag: string, attrs: Readonly<Record<string, string | number>>, title?: string): SVGElement;
}

/** A grouped bar chart: one bar per series in each group. */
export function barChart(
  el: HTMLElement,
  series: readonly BarSeries[],
  groups: readonly BarGroup[],
  options: ChartOptions = {},
): void {
  const all = series.map((_, j) => j);
  scrollingChart(el, series, groups, options, series.length * BAR, [], (plot) => {
    drawBars(plot, series, groups, all);
  });
}

/**
 * Bars and lines over the same groups, each on a scale of its own, their zeros on one axis, or the
 * lines within `band`: the bars' series first in each group's values, then the lines'.
 */
export function comboChart(
  el: HTMLElement,
  bars: readonly BarSeries[],
  lines: readonly BarSeries[],
  groups: readonly BarGroup[],
  options: ChartOptions = {},
  band?: LineBand,
): void {
  const series = [...bars, ...lines];
  const barIndices = bars.map((_, j) => j);
  const lineIndices = lines.map((_, j) => bars.length + j);
  const scales = series.map((_, j) => (j < bars.length ? 0 : 1));
  scrollingChart(
    el,
    series,
    groups,
    options,
    Math.max(bars.length * BAR, POINT - GAP),
    scales,
    (plot) => {
      drawBars(plot, series, groups, barIndices);
      drawLines(plot, series, groups, lineIndices);
    },
    band && { scale: 1, bars: bars.length, ...band },
  );
}

/** The bars of the series `indices`, side by side in each group. */
function drawBars(
  plot: Plot,
  series: readonly BarSeries[],
  groups: readonly BarGroup[],
  indices: readonly number[],
): void {
  plot.numbers.forEach((values, i) => {
    indices.forEach((j, k) => {
      const n = values[j] ?? 0;
      const zero = plot.y(0, j);
      const y = plot.y(n, j);
      const h = Math.abs(zero - y);
      plot.add(
        "rect",
        {
          x: plot.x0(i) + k * BAR,
          y: Math.min(y, zero),
          width: BAR - 2,
          height: Math.max(h, n === 0 ? 0 : 1),
          class: series[j]?.cls ?? "",
        },
        groups[i]?.titles[j] ?? "",
      );
    });
  });
}

/** A line through the groups for each of the series `indices`, centered in each group. */
function drawLines(
  plot: Plot,
  series: readonly BarSeries[],
  groups: readonly BarGroup[],
  indices: readonly number[],
): void {
  const x = (i: number): number => plot.x0(i) + plot.inner / 2;
  for (const j of indices) {
    const s = series[j];
    if (!s) continue;
    let d = "";
    let open = false;
    plot.numbers.forEach((values, i) => {
      const n = values[j];
      if (n === undefined) {
        open = false;
        return;
      }
      d += `${open ? "L" : "M"}${String(x(i))} ${String(plot.y(n, j))}`;
      open = true;
    });
    if (d !== "") plot.add("path", { d, class: `hueke-chart-line ${s.cls}` });
    plot.numbers.forEach((values, i) => {
      const n = values[j];
      if (n === undefined) return;
      plot.add(
        "circle",
        { cx: x(i), cy: plot.y(n, j), r: RADIUS, class: `hueke-chart-point ${s.cls}` },
        groups[i]?.titles[j] ?? "",
      );
    });
  }
}

/**
 * The frame of a bar or line chart: the legend, the axis at zero, the group labels and markers,
 * the chosen group, the targets that choose a group, and scrolling sideways. `inner` is the width
 * of one group without its gap; `scales` gives each series its scale, 0 when left out; `draw`
 * adds the bars or lines. Each scale spans its own values, stretched so every zero is at the
 * same height, on the one axis; the scale of `band` instead spans the heights its series give.
 */
function scrollingChart(
  el: HTMLElement,
  series: readonly BarSeries[],
  groups: readonly BarGroup[],
  options: ChartOptions,
  inner: number,
  scales: readonly number[],
  draw: (plot: Plot) => void,
  band?: LineBand & { readonly scale: number; readonly bars: number },
): void {
  const numbers = groups.map((g) =>
    series.map((_, j) => {
      const v = g.values[j];
      return v === undefined ? undefined : toNumber(v);
    }),
  );
  const scaleOf = (j: number): number => scales[j] ?? 0;
  const valuesOf = (scale: number): number[] =>
    numbers.flatMap((values) =>
      values.filter((n, j): n is number => n !== undefined && scaleOf(j) === scale),
    );
  const scaleList = [...new Set(series.map((_, j) => scaleOf(j)))];
  const ranges = scaleList
    .filter((s) => s !== band?.scale)
    .map((scale) => {
      const all = valuesOf(scale);
      return { scale, max: Math.max(0, ...all), min: Math.min(0, ...all) };
    });
  // The share of the height below zero, the same on every scale so the zeros meet; never all of
  // it, so a scale with values above zero still has room for them.
  // One scale keeps its own zero, at the top when every value is below it.
  const own = Math.max(
    0,
    ...ranges.map((r) => (r.max - r.min === 0 ? 0 : -r.min / (r.max - r.min))),
  );
  const below = scaleList.length > 1 ? Math.min(MOST_BELOW, own) : own;
  const frames = new Map(
    ranges.map((r) => {
      // A scale with nothing but zeros still puts its zero at `below`.
      if (r.max === r.min) return [r.scale, { max: 1 - below, span: 1 }] as const;
      if (below >= 1) return [r.scale, { max: r.max, span: r.max - r.min }] as const;
      // Stretch the side that is short, so zero sits at `below` of the height.
      const max = below > 0 ? Math.max(r.max, (-r.min * (1 - below)) / below) : r.max;
      const min = Math.min(r.min, (-max * below) / (1 - below));
      return [r.scale, { max, span: max - min || 1 }] as const;
    }),
  );
  const step = inner + GAP;
  const width = groups.length * step + GAP;
  const height = TOP + HEIGHT + LABEL;

  const wrap = createDiv(el, { cls: "hueke-chart" });
  const legend = createDiv(wrap, { cls: "hueke-chart-legend" });
  for (const s of series) {
    const item = createSpan(legend, { cls: "hueke-chart-key" });
    createSpan(item, { cls: `hueke-chart-swatch ${s.cls}` });
    item.append(s.name);
  }
  const scroll = createDiv(wrap, { cls: "hueke-chart-scroll" });
  const { svg, add } = canvas(el.ownerDocument, width, height);

  const x0 = (i: number): number => GAP + i * step;
  const onScale = (n: number, j: number): number => {
    const f = frames.get(scaleOf(j)) ?? { max: 0, span: 1 };
    return TOP + ((f.max - n) / f.span) * HEIGHT;
  };
  const banded = band && bandOf(band, numbers, valuesOf(band.scale), onScale);
  const y = (n: number, j = 0): number =>
    banded !== undefined && scaleOf(j) === band?.scale ? banded(n) : onScale(n, j);
  if (options.chosen !== undefined && groups[options.chosen])
    add("rect", {
      x: x0(options.chosen) - GAP / 2,
      y: TOP,
      width: step,
      height: HEIGHT + LABEL,
      rx: 3,
      class: "hueke-chart-chosen",
    });
  // Only a scale with its zero on the axis has one; a band alone has none.
  if (ranges.length > 0)
    add("line", { x1: 0, x2: width, y1: y(0), y2: y(0), class: "hueke-chart-axis" });
  groups.forEach((g, i) => {
    if (g.marker === undefined) return;
    const x = x0(i) - GAP / 2;
    add("line", { x1: x, x2: x, y1: TOP - 2, y2: TOP + HEIGHT, class: "hueke-chart-marker" });
    add("text", { x: x + 3, y: TOP - 5, class: "hueke-chart-marker-label" }).textContent = g.marker;
  });
  // Clickable groups have a target over them with the group's tooltip; the bars and points under
  // it would never show their own.
  const mark = options.onChoose
    ? (tag: string, attrs: Parameters<typeof add>[1]) => add(tag, attrs)
    : add;
  draw({ numbers, x0, y, inner, add: mark });
  groups.forEach((g, i) => {
    add("text", {
      x: x0(i) + inner / 2,
      y: height - 4,
      "text-anchor": "middle",
      class: "hueke-chart-label",
    }).textContent = g.label;
    if (!options.onChoose) return;
    // A transparent target over the whole group, easier to hit than a bar or a point.
    const lines = [g.name ?? g.label, ...g.titles];
    const { tooltip } = options;
    const hit = add(
      "rect",
      { x: x0(i) - GAP / 2, y: 0, width: step, height, class: "hueke-chart-hit" },
      tooltip ? undefined : lines.join("\n"),
    );
    hit.setAttribute("tabindex", "0");
    hit.setAttribute("role", "button");
    hit.setAttribute("aria-label", lines.join(", "));
    if (tooltip)
      hit.addEventListener("pointerenter", (e) => {
        if (e.pointerType === "mouse") tooltip(hit, lines);
      });
    hit.addEventListener("click", () => {
      if (!dragged()) options.onChoose?.(i);
    });
    hit.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      options.onChoose?.(i);
    });
  });
  scroll.appendChild(svg);
  const dragged = dragToScroll(scroll);

  // Start with the `end` group at the right edge, or the latest; when that leaves the chosen
  // group out of view, the chosen group in the middle instead.
  const view = scroll.clientWidth;
  let target = options.end !== undefined ? x0(options.end) + step - GAP / 2 - view : width;
  const { chosen } = options;
  if (chosen !== undefined) {
    const left = Math.max(0, Math.min(target, width - view));
    if (x0(chosen) - GAP / 2 < left || x0(chosen) + step - GAP / 2 > left + view)
      target = x0(chosen) + step / 2 - view / 2;
  }
  scroll.scrollLeft = Math.max(0, target);
}

/**
 * The height of a value on a band's scale: the lowest of `values` at the lower of the heights the
 * bars of series `low` and `high` reach farthest from zero, the highest at the other; one value in
 * the middle. When the two heights are the same, or `low` or `high` is not among the `bars` first
 * series, such as with no bars at all, the chart's whole height.
 */
function bandOf(
  band: LineBand & { readonly bars: number },
  numbers: readonly (readonly (number | undefined)[])[],
  values: readonly number[],
  onScale: (n: number, j: number) => number,
): (n: number) => number {
  const farthest = (j: number): number =>
    numbers.reduce<number>((f, v) => {
      const n = v[j] ?? 0;
      return Math.abs(n) > Math.abs(f) ? n : f;
    }, 0);
  const among = Math.max(band.low, band.high) < band.bars;
  let bottom = among ? onScale(farthest(band.low), band.low) : TOP + HEIGHT;
  let top = among ? onScale(farthest(band.high), band.high) : TOP;
  if (top > bottom) [top, bottom] = [bottom, top];
  if (top === bottom) [top, bottom] = [TOP, TOP + HEIGHT];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (values.length === 0 || max === min) return () => (top + bottom) / 2;
  return (n) => bottom - ((n - min) / (max - min)) * (bottom - top);
}

/**
 * An empty chart of the given size, and how to add an element to it, with a plain title as its
 * tooltip when given one.
 */
function canvas(
  doc: Document,
  width: number,
  height: number,
): {
  readonly svg: SVGSVGElement;
  readonly add: (
    tag: string,
    attrs: Readonly<Record<string, string | number>>,
    title?: string,
  ) => SVGElement;
} {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(width)} ${String(height)}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("class", "hueke-chart-svg");
  const add = (
    tag: string,
    attrs: Readonly<Record<string, string | number>>,
    title?: string,
  ): SVGElement => {
    const e = doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (title !== undefined) {
      const tip = doc.createElementNS(SVG, "title");
      tip.textContent = title;
      e.appendChild(tip);
    }
    svg.appendChild(e);
    return e;
  };
  return { svg, add };
}

/**
 * Makes dragging with the mouse scroll `scroll` sideways; touch screens scroll natively. Returns
 * whether the last press was a drag, so a click that ends one does not choose.
 */
function dragToScroll(scroll: HTMLElement): () => boolean {
  const doc = scroll.ownerDocument;
  let dragged = false;
  scroll.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const start = e.clientX;
    const left = scroll.scrollLeft;
    dragged = false;
    // The scroll follows the pointer once a frame, however often the mouse reports.
    let to = left;
    let frame = 0;
    const view = doc.defaultView;
    const move = (m: PointerEvent): void => {
      const dx = m.clientX - start;
      if (!dragged && Math.abs(dx) > DRAG) {
        dragged = true;
        scroll.classList.add("is-dragging");
      }
      if (!dragged) return;
      to = left - dx;
      if (frame === 0 && view)
        frame = view.requestAnimationFrame(() => {
          frame = 0;
          scroll.scrollLeft = to;
        });
    };
    const up = (): void => {
      if (frame !== 0) view?.cancelAnimationFrame(frame);
      if (dragged) scroll.scrollLeft = to;
      scroll.classList.remove("is-dragging");
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
    };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
  });
  return () => dragged;
}

/** One day of a heatmap with something on it. */
export interface HeatDay {
  /** Which side of zero, and how far as one of four steps; left out for a day at zero. */
  readonly level?: { readonly side: "positive" | "negative"; readonly step: 1 | 2 | 3 | 4 };
  /** The tooltip. */
  readonly title: string;
}

interface HeatmapOptions {
  /** Blue and orange, which every kind of color vision tells apart, instead of green and red. */
  readonly colorBlind: boolean;
  /** The first and last local dates covered. */
  readonly first: string;
  readonly last: string;
  readonly weekStart: Weekday;
  /** The days with something on them, by local date; the others are blank. */
  readonly days: ReadonlyMap<string, HeatDay>;
  /** The chart's name, for its legend and for screen readers. */
  readonly name: string;
  /** Runs for a day with something on it, when it is clicked. */
  readonly onChoose?: (date: string) => void;
}

const CELL = 12;
const CELL_GAP = 2;
const WEEKDAY_WIDTH = 28;
const LABEL_ROOM = 24;
/** How far a heatmap's tooltip stands from the pointer, in pixels. */
const TIP_OFFSET = 12;

/**
 * A calendar heatmap: one column per week, one row per weekday from `weekStart`, each day a
 * square colored by its level, green above zero and red below (blue and orange for color-blind
 * readers), four steps each; days with nothing on them, and days at zero, are neutral. The
 * weekdays stay at the left while the weeks scroll sideways, the latest at the right edge at
 * first. A month's name stands over the week it
 * starts in; a year's start has a dashed line and the year instead.
 */
export function heatmap(el: HTMLElement, o: HeatmapOptions): void {
  const order = weekdays(o.weekStart);
  const start = addDays(o.first, -order.indexOf(weekdayOf(o.first)));
  const weeks = Math.floor(dayCount(start, o.last) / 7) + 1;
  const step = CELL + CELL_GAP;
  // Room after the newest week for a month's name over it, which runs past its column.
  const width = weeks * step + CELL_GAP + LABEL_ROOM;
  const height = TOP + 7 * step;

  const wrap = createDiv(el, {
    cls: `hueke-chart hueke-heatmap${o.colorBlind ? " is-color-blind" : ""}`,
  });
  const legend = createDiv(wrap, { cls: "hueke-chart-legend" });
  createSpan(legend, { cls: "hueke-chart-key", text: o.name });
  const scale = createSpan(legend, { cls: "hueke-chart-key hueke-heat-scale" });
  scale.append("−");
  for (const s of [4, 3, 2, 1])
    createSpan(scale, { cls: `hueke-heat-key hueke-heat-negative-${String(s)}` });
  createSpan(scale, { cls: "hueke-heat-key hueke-heat-zero" });
  for (const s of [1, 2, 3, 4])
    createSpan(scale, { cls: `hueke-heat-key hueke-heat-positive-${String(s)}` });
  scale.append("+");

  const body = createDiv(wrap, { cls: "hueke-heat-body" });
  // The weekdays, at the left of the rows, outside what scrolls: every other one, from the second.
  const names = createDiv(body, { cls: "hueke-heat-weekdays" });
  names.style.paddingTop = `${String(TOP + CELL_GAP)}px`;
  order.forEach((w, r) => {
    const name = createDiv(names, {
      cls: "hueke-heat-weekday",
      text: r % 2 === 1 ? t(`weekday.${w}`) : "",
    });
    name.style.height = `${String(step)}px`;
    name.style.width = `${String(WEEKDAY_WIDTH)}px`;
  });
  const scroll = createDiv(body, { cls: "hueke-chart-scroll" });
  const doc = el.ownerDocument;
  const { svg, add } = canvas(doc, width, height);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", o.name);
  const dragged = dragToScroll(scroll);

  // The day of each week and weekday, when it is in range.
  const dateAt = (w: number, r: number): string | undefined => {
    if (w < 0 || w >= weeks || r < 0 || r >= 7) return undefined;
    const date = addDays(start, w * 7 + r);
    return date < o.first || date > o.last ? undefined : date;
  };
  // The cells of one color are one path, so a few thousand days are a few elements: each cell a
  // square inset by a pixel, stroked in its own color with round joins for its rounded corners.
  const cells = new Map<string, string[]>();
  for (let w = 0; w < weeks; w++) {
    const x = CELL_GAP + w * step;
    // The week a month starts in names it; January's gives the year, with a line before it.
    const first = order
      .map((_, r) => dateAt(w, r))
      .find((d) => d !== undefined && d.endsWith("-01"));
    if (first !== undefined) {
      const month = Number(first.slice(5, 7));
      if (month === 1) {
        add("line", {
          x1: x - CELL_GAP / 2,
          x2: x - CELL_GAP / 2,
          y1: 2,
          y2: height,
          class: "hueke-chart-marker",
        });
        add("text", { x: x + 1, y: TOP - 5, class: "hueke-chart-marker-label" }).textContent =
          first.slice(0, 4);
      } else {
        add("text", { x, y: TOP - 5, class: "hueke-chart-label" }).textContent = monthName(month);
      }
    }
    for (let r = 0; r < 7; r++) {
      const date = dateAt(w, r);
      if (date === undefined) continue;
      const day = o.days.get(date);
      const level = day?.level;
      const cls = level
        ? `hueke-heat-${level.side}-${String(level.step)}`
        : day
          ? "hueke-heat-zero"
          : "hueke-heat-blank";
      const y = TOP + CELL_GAP + r * step;
      const inner = CELL - 2;
      const list = cells.get(cls) ?? [];
      list.push(
        `M${String(x + 1)} ${String(y + 1)}h${String(inner)}v${String(inner)}h-${String(inner)}z`,
      );
      cells.set(cls, list);
    }
  }
  for (const [cls, list] of cells)
    add("path", { d: list.join(""), class: `hueke-heat-cells ${cls}` });

  // One pointer listener for the whole chart: it finds the day under the pointer, outlines it and
  // shows its tooltip; a click on a day with something on it chooses it.
  const outline = add("rect", {
    width: CELL,
    height: CELL,
    rx: 2,
    class: "hueke-heat-outline",
    visibility: "hidden",
  });
  const tip = createDiv(wrap, { cls: "hueke-heat-tip" });
  tip.hidden = true;
  const dayAt = (e: MouseEvent): string | undefined => {
    const box = svg.getBoundingClientRect();
    return dateAt(
      Math.floor((e.clientX - box.left - CELL_GAP / 2) / step),
      Math.floor((e.clientY - box.top - TOP - CELL_GAP / 2) / step),
    );
  };
  const hide = (): void => {
    outline.setAttribute("visibility", "hidden");
    tip.hidden = true;
    svg.classList.remove("is-choosable");
  };
  /** Outlines a day and writes its tooltip; returns the week and weekday it is at. */
  const mark = (date: string): readonly [number, number] => {
    const w = Math.floor(dayCount(start, date) / 7);
    const r = dayCount(start, date) % 7;
    outline.setAttribute("x", String(CELL_GAP + w * step));
    outline.setAttribute("y", String(TOP + CELL_GAP + r * step));
    outline.setAttribute("visibility", "visible");
    tip.textContent = o.days.get(date)?.title ?? date;
    tip.hidden = false;
    return [w, r];
  };
  /** Puts the tooltip beside a point of the chart, on its left when it would run past the edge. */
  const tipAt = (clientX: number, clientY: number): void => {
    const box = wrap.getBoundingClientRect();
    const right = clientX - box.left + TIP_OFFSET;
    const left =
      right + tip.offsetWidth > box.width ? right - 2 * TIP_OFFSET - tip.offsetWidth : right;
    tip.style.left = `${String(Math.max(0, left))}px`;
    tip.style.top = `${String(clientY - box.top + TIP_OFFSET)}px`;
  };
  let pending: PointerEvent | undefined;
  const hover = (): void => {
    const e = pending;
    pending = undefined;
    if (!e) return;
    const date = dayAt(e);
    if (date === undefined) {
      hide();
      return;
    }
    mark(date);
    svg.classList.toggle("is-choosable", o.days.has(date) && o.onChoose !== undefined);
    tipAt(e.clientX, e.clientY);
  };
  svg.addEventListener("pointermove", (e) => {
    // Only a mouse hovers; while a button is down, the press may be a drag.
    if (e.pointerType !== "mouse" || e.buttons !== 0) {
      pending = undefined;
      hide();
      return;
    }
    const view = doc.defaultView;
    if (!view) return;
    if (pending === undefined) view.requestAnimationFrame(hover);
    pending = e;
  });
  svg.addEventListener("pointerleave", () => {
    pending = undefined;
    hide();
  });
  const choose = o.onChoose;
  if (choose) {
    svg.addEventListener("click", (e) => {
      const date = dayAt(e);
      if (date !== undefined && o.days.has(date) && !dragged()) choose(date);
    });
    // From the keyboard, the arrows go through the days with something on them, from the latest.
    const days = [...o.days.keys()].filter((d) => d >= o.first && d <= o.last).sort();
    let at = days.length - 1;
    const show = (): void => {
      const date = days[at];
      if (date === undefined) return;
      const [w, r] = mark(date);
      svg.setAttribute("aria-label", `${o.name}, ${o.days.get(date)?.title ?? date}`);
      const x = CELL_GAP + w * step;
      if (x < scroll.scrollLeft) scroll.scrollLeft = x;
      else if (x + step > scroll.scrollLeft + scroll.clientWidth)
        scroll.scrollLeft = x + step - scroll.clientWidth;
      const box = svg.getBoundingClientRect();
      tipAt(box.left + x, box.top + TOP + CELL_GAP + r * step);
    };
    svg.setAttribute("role", "button");
    svg.setAttribute("tabindex", "0");
    svg.addEventListener("focus", () => {
      // Not for a press, which has its own day.
      if (svg.matches(":focus-visible")) show();
    });
    svg.addEventListener("blur", hide);
    svg.addEventListener("keydown", (e) => {
      const date = days[at];
      if (e.key === "Enter" || e.key === " ") {
        if (date !== undefined) choose(date);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") at = Math.max(0, at - 1);
      else if (e.key === "ArrowRight" || e.key === "ArrowDown")
        at = Math.min(days.length - 1, at + 1);
      else return;
      e.preventDefault();
      show();
    });
  }
  scroll.appendChild(svg);
  // The latest week at the right edge.
  scroll.scrollLeft = width;
}

/** How many days `last` is after `first`, both local dates. */
const dayCount = (first: string, last: string): number => daysCovered(first, last) - 1;

/** The label and marker of each period on a chart's axis, from Core's period labels. */
export function periodAxis(
  bucket: PeriodLength,
  labels: readonly string[],
): { readonly label: string; readonly marker?: string }[] {
  return axisTicks(bucket, labels).map((tick, i) => ({
    label: tick.short || (labels[i] ?? ""),
    ...(tick.marker !== undefined && { marker: tick.marker }),
  }));
}

/**
 * A period's name, from Core's label: "2026 年", "2026 年第 3 季", "2026 年 11 月", "2026 年第 46
 * 禮拜" in the interface language. A month is written as the calendar's title writes it.
 */
export function periodName(bucket: PeriodLength, label: string): string {
  const year = label.slice(0, 4);
  switch (bucket) {
    case "year":
      return t("period.year", { year });
    case "quarter":
      return t("period.quarter", { year, quarter: String(Number(label.slice(6))) });
    case "month":
      return t("calendar.month", { year, month: String(Number(label.slice(5, 7))) });
    case "week":
      return t("period.week", { year, week: String(Number(label.slice(6))) });
  }
}

/**
 * The name of a cycle's period, from Core's label: its month as `periodName` writes it
 * (`2026-03`), and from the second period of a month on, its place there too (`2026-03/2`).
 */
export function labelName(label: string): string {
  const [own = "", n] = label.split("/");
  const month = periodName("month", own);
  return n === undefined ? month : t("period.inMonth", { month, n });
}

export interface Slice {
  readonly name: string;
  /** The size of the share, as a decimal string; only shares above zero are drawn. */
  readonly value: string;
  /** The amount as shown, for the legend and the tooltip. */
  readonly text: string;
  readonly negative: boolean;
  /** Classes for the amount in the legend, such as a rise's color, in place of `negative`'s. */
  readonly amountCls?: string;
  /** The class that sets the color, such as "hueke-slice-0". */
  readonly cls: string;
  /** A chip after the name in the legend, saying what kind of share it is, such as a tag. */
  readonly chip?: string;
  readonly onOpen?: () => void;
}

const DONUT = 140; // diameter
const RING = 22; // ring width
const SLICE_GAP = 2; // surface gap between slices, along the ring

/**
 * A donut of shares with a figure in the hole, and a legend with each share's amount and
 * percentage, the percentages written as hidden amounts are when `hidden`. Shares at or below
 * zero have no slice; the legend still lists them.
 */
export function donutChart(
  el: HTMLElement,
  slices: readonly Slice[],
  center: { readonly label: string; readonly text: string },
  hidden = false,
): void {
  const share = (n: number, total: number): string => (hidden ? HIDDEN : percent(n, total));
  const numbers = slices.map((s) => Math.max(0, toNumber(s.value)));
  const total = numbers.reduce((a, b) => a + b, 0);
  const wrap = createDiv(el, { cls: "hueke-donut" });
  const figure = createDiv(wrap, { cls: "hueke-donut-figure" });
  const doc = el.ownerDocument;
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(DONUT)} ${String(DONUT)}`);
  svg.setAttribute("width", String(DONUT));
  svg.setAttribute("height", String(DONUT));
  svg.setAttribute("class", "hueke-donut-svg");
  const r = (DONUT - RING) / 2;
  const length = 2 * Math.PI * r;
  const ring = (cls: string, dash?: string, offset?: number): SVGElement => {
    const c = doc.createElementNS(SVG, "circle");
    c.setAttribute("cx", String(DONUT / 2));
    c.setAttribute("cy", String(DONUT / 2));
    c.setAttribute("r", String(r));
    c.setAttribute("stroke-width", String(RING));
    c.setAttribute("class", cls);
    if (dash !== undefined) c.setAttribute("stroke-dasharray", dash);
    if (offset !== undefined) c.setAttribute("stroke-dashoffset", String(offset));
    svg.appendChild(c);
    return c;
  };
  ring("hueke-donut-track");
  // Slices clockwise from the top; each leaves a small gap after it when there are several.
  const drawn = numbers.filter((n) => n > 0).length;
  let start = 0;
  slices.forEach((s, i) => {
    const n = numbers[i] ?? 0;
    if (n <= 0 || total <= 0) return;
    const arc = (n / total) * length;
    const visible = drawn > 1 ? Math.max(arc - SLICE_GAP, 0.5) : arc;
    const slice = ring(
      `hueke-donut-slice ${s.cls}`,
      `${String(visible)} ${String(length - visible)}`,
      -start,
    );
    const title = doc.createElementNS(SVG, "title");
    title.textContent = `${s.name} ${s.text} (${share(n, total)})`;
    slice.appendChild(title);
    start += arc;
  });
  figure.appendChild(svg);
  const hole = createDiv(figure, { cls: "hueke-donut-hole" });
  createDiv(hole, { cls: "hueke-sub", text: center.label });
  // The total on one line, smaller the longer it is, so it stays inside the hole.
  const totalEl = createDiv(hole, { cls: "hueke-donut-total", text: center.text });
  totalEl.style.fontSize = `${String(holeFont(center.text))}px`;

  const legend = createDiv(wrap, { cls: "hueke-donut-legend" });
  slices.forEach((s, i) => {
    const row = createDiv(legend, { cls: "hueke-donut-row" });
    createSpan(row, { cls: `hueke-chart-swatch ${s.cls}` });
    // The name, cut short when long, and after it the share's chip, which stays whole.
    const cell = createSpan(row, { cls: "hueke-donut-name-cell" });
    const name = createSpan(cell, { cls: "hueke-donut-name", text: s.name });
    if (s.chip !== undefined)
      createSpan(cell, { cls: "hueke-chip hueke-donut-chip", text: s.chip });
    const open = s.onOpen;
    if (open) onActivate(name, open);
    amountInto(
      createSpan(row, {
        cls: `hueke-amount${s.amountCls ?? (s.negative ? " hueke-negative" : "")}`,
      }),
      s.text,
    );
    const n = numbers[i] ?? 0;
    createSpan(row, {
      cls: "hueke-donut-percent",
      text: n > 0 && total > 0 ? share(n, total) : "—",
    });
  });
}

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

/** A rate at or above zero as a percentage: one decimal below 10%, `12%` from there. */
function percentText(rate: number): string {
  const p = rate * 100;
  return `${p < 10 ? p.toFixed(1) : Math.round(p).toString()}%`;
}

/**
 * `part` as a share of `whole`, both decimal strings, as a percentage of their sizes (`percentText`):
 * `"25"` of `"-200"` is `12.5%`. Undefined when `whole` is zero.
 */
export function ratioText(part: string, whole: string): string | undefined {
  const base = Math.abs(toNumber(whole));
  return base > 0 ? percentText(Math.abs(toNumber(part)) / base) : undefined;
}

/**
 * The widths of bars for values, decimal strings, as CSS percentages of the largest size among
 * them; every width is `0` when all are zero.
 */
export function barWidths(values: readonly string[]): string[] {
  const sizes = values.map((v) => Math.abs(toNumber(v)));
  const most = Math.max(0, ...sizes);
  return sizes.map((n) => (most > 0 ? `${String((n / most) * 100)}%` : "0"));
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

/** The width inside a donut's hole for its total, and the largest and least font for it. */
const HOLE = { width: 84, most: 16, least: 9 };

/** The font size, in pixels, that keeps a donut's total on one line inside its hole. */
function holeFont(text: string): number {
  const size = HOLE.width / (Math.max(text.length, 1) * 0.6);
  return Math.max(HOLE.least, Math.min(HOLE.most, Math.floor(size)));
}

/** Makes an element act as a button, styled as a link. */
function onActivate(e: HTMLElement, run: () => void): void {
  e.classList.add("hueke-link");
  activatable(e, run, "button");
}

/** A share as a whole percentage, or with one decimal below 1%. */
function percent(n: number, total: number): string {
  const p = (n / total) * 100;
  return `${p < 1 ? p.toFixed(1) : Math.round(p).toString()}%`;
}

/** A decimal ("-12.5") or fraction ("1000/3") as a number, for drawing only. */
function toNumber(value: string): number {
  const [n = "0", d] = value.split("/");
  return d === undefined ? Number(n) : Number(n) / Number(d);
}

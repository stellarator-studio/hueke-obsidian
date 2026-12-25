// A grouped bar chart, and bars and lines together, in SVG. The text shown, such as a tooltip, is
// what the caller wrote with its presenter.
//
// Bars and points keep a fixed width, so many make the chart longer, not thinner: it scrolls
// sideways, by dragging with the mouse or by swiping. A chart narrower than its box sits at the
// right, where the latest periods are. A group can carry a marker, a line before it with a label,
// such as the start of a year.

import { axisTicks, type PeriodLength } from "../../../ledger/buckets";
import { createDiv, createSpan } from "../../dom";
import { canvas, dragToScroll, TOP } from "./canvas";
import { toNumber } from "./numbers";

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
const LABEL = 18; // group labels
const BAR = 12;
const GAP = 12;

/** The width a line chart gives each group. */
const POINT = 24;
const RADIUS = 2.5;

/** With two scales, the most of the chart's height that the zero leaves below it. */
const MOST_BELOW = 0.9;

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

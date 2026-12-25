// A calendar heatmap of days in SVG, a column a week. The levels and the text of the tooltips are the
// caller's. Weeks keep a fixed width, so many make it longer: it scrolls sideways as the bar charts
// do, the latest week at the right.

import type { Weekday } from "@hueke/hueke";
import { monthName, t } from "../../../i18n";
import { addDays, weekdayOf, weekdays } from "../../../ledger/calendar";
import { daysCovered } from "../../../ledger/events";
import { createDiv, createSpan } from "../../dom";
import { canvas, dragToScroll, TOP } from "./canvas";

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

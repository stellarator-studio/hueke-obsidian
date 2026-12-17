// A wheel to choose a time of day: the hours and the minutes, each a column turned by a swipe, a
// mouse wheel, the arrow keys or a press on a number; the middle row is the one chosen. In 24
// hours, as the ledger writes it, whatever the language.

import { t } from "../../../i18n";
import { createDiv, createSpan } from "../../dom";

/** How far a trackpad scrolls for one step, in pixels. */
const STEP = 12;
/** How far a mouse wheel's notch scrolls at least; each is one step. */
const NOTCH = 40;

const two = (n: number): string => String(n).padStart(2, "0");

export interface ClockWheel {
  /** Turns the wheel to a time, as typed beside it; one that is no time leaves it where it is. */
  set(clock: string): void;
}

/** Draws a wheel at `clock`, such as `09:30`; seconds written stay as they are. */
export function clockWheel(
  parent: HTMLElement,
  clock: string,
  onTurn: (clock: string) => void,
): ClockWheel {
  let [hour, minute, rest] = partsOf(clock) ?? [0, 0, ""];
  const say = (): void => {
    onTurn(`${two(hour)}:${two(minute)}${rest}`);
  };
  const wheel = createDiv(parent, { cls: "hueke-wheel", attr: { role: "group" } });
  const hours = column(wheel, 24, hour, t("clock.hour"), (n) => {
    hour = n;
    say();
  });
  createSpan(wheel, { cls: "hueke-wheel-colon", text: ":" });
  const minutes = column(wheel, 60, minute, t("clock.minute"), (n) => {
    minute = n;
    say();
  });
  return {
    set(text) {
      const parts = partsOf(text);
      if (!parts) return;
      [hour, minute, rest] = parts;
      hours(hour);
      minutes(minute);
    },
  };
}

/** The hour, the minute, and the seconds as written with their colon. */
function partsOf(clock: string): [number, number, string] | undefined {
  const m = /^([01]\d|2[0-3]):([0-5]\d)((?::[0-5]\d)?)$/.exec(clock);
  return m ? [Number(m[1]), Number(m[2]), m[3] ?? ""] : undefined;
}

/** One column, from 0 up to `count`; returns what turns it without telling. */
function column(
  parent: HTMLElement,
  count: number,
  start: number,
  label: string,
  onTurn: (n: number) => void,
): (n: number) => void {
  const el = createDiv(parent, {
    cls: "hueke-wheel-column",
    attr: {
      role: "spinbutton",
      tabindex: "0",
      "aria-label": label,
      "aria-valuemin": "0",
      "aria-valuemax": String(count - 1),
    },
  });
  const cells = Array.from({ length: count }, (_, n) => {
    const cell = createDiv(el, { cls: "hueke-wheel-cell", text: two(n) });
    cell.addEventListener("click", () => {
      turn(n);
    });
    return cell;
  });
  let now = -1;
  const mark = (n: number): void => {
    cells[now]?.classList.remove("is-now");
    cells[n]?.classList.add("is-now");
    el.setAttribute("aria-valuenow", String(n));
    now = n;
  };
  const height = (): number => cells[0]?.offsetHeight ?? 0;
  const show = (n: number): void => {
    // First, so the scroll this makes finds it there already.
    mark(n);
    el.scrollTop = n * height();
  };
  const turn = (to: number): void => {
    const n = Math.min(count - 1, Math.max(0, to));
    if (n === now) return;
    show(n);
    onTurn(n);
  };
  // Turned by a swipe: the number in the middle is the one chosen.
  el.addEventListener("scroll", () => {
    const h = height();
    if (h === 0) return;
    const n = Math.min(count - 1, Math.max(0, Math.round(el.scrollTop / h)));
    if (n === now) return;
    mark(n);
    onTurn(n);
  });
  let scrolled = 0;
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= NOTCH;
      scrolled = notch ? Math.sign(e.deltaY) * STEP : scrolled + e.deltaY;
      const steps = Math.trunc(scrolled / STEP);
      if (steps === 0) return;
      scrolled -= steps * STEP;
      turn(now + steps);
    },
    { passive: false },
  );
  el.addEventListener("keydown", (e) => {
    const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (by === 0) return;
    e.preventDefault();
    turn(now + by);
  });
  show(start);
  return show;
}

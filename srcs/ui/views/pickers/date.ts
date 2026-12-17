// A date field is a text field that opens a date picker when clicked, to the year, the month or
// the day, while the text stays free for any time Core reads. For a period, two picks make a
// range. Under the field, what the time finds, as the caller works it out. With a mouse the picker
// floats under the field and typing goes on in it; on a touch screen it is a sheet from the bottom
// of the window, without the keyboard, which comes only to type a time in the sheet. The month
// chooser is the grid of a year's months, as the calendar's title opens it.

import type { Weekday } from "@hueke/hueke";
import { monthName, t } from "../../../i18n";
import {
  monthGrid,
  monthKey,
  monthOf,
  pickedEnds,
  pickedRange,
  shiftMonth,
  today,
  weekdays,
} from "../../../ledger/calendar";
import { clear, createDiv, createEl, createSpan } from "../../dom";
import { iconButton, tabStrip } from "../controls";
import { closeOnOutside, fitBelow } from "./floating";
import { onTyping } from "./items";

export type Precision = "year" | "month" | "day";
const PRECISIONS: readonly Precision[] = ["year", "month", "day"];
/** Years on one page of the year picker. */
const YEARS = 12;
/** How long typing stops before what the time finds is shown again, in milliseconds. */
const TYPING = 150;
/** How much of the window a keyboard takes at least, in pixels. */
const KEYBOARD = 80;
/** How often an open sheet checks that its field is still there, in milliseconds. */
const GONE_CHECK = 500;

/** A line under a date field: what the time finds, or why it cannot be read. */
export interface DateNote {
  readonly text: string;
  readonly error: boolean;
  /** More, as a tooltip, such as Core's message. */
  readonly title?: string;
}

interface DateFieldOptions {
  readonly value: string;
  readonly placeholder: string;
  readonly weekStart: Weekday;
  /** What the time is, such as "As of": the title of the sheet a touch screen opens. */
  readonly label?: string;
  /** A period: the first pick is its start, the second its end. */
  readonly range?: boolean;
  /** Times offered in one press above the cells, such as this month: `[text, value]` each. */
  quick?(): readonly (readonly [string, string])[];
  /** The years, months and days marked as having transactions. */
  readonly marked?: ReadonlySet<string>;
  /** The line under the field for a text, once typing stops; none when undefined. */
  note?(value: string): DateNote | undefined;
  /** Gets what shows the line under the field again, for when what it depends on changes. */
  noteRefresher?(refresh: () => void): void;
  /** Runs on every change of the text, typed or picked. */
  onInput(value: string): void;
  /** Runs when a date is picked, or the text is committed (Enter or leaving it). */
  onCommit?(value: string): void;
}

/** The precision a picked time is written in: `2026`, `2026-10` or `2026-10-12`. */
const precisionOfInput = (value: string): Precision =>
  value.length === 4 ? "year" : value.length === 7 ? "month" : "day";

/**
 * A text field for a time; clicking it opens a date picker, under it or, on a touch screen, as a
 * sheet. Returns the text field.
 */
export function dateField(parent: HTMLElement, o: DateFieldOptions): HTMLInputElement {
  const wrap = createDiv(parent, { cls: "hueke-date" });
  const label = o.label ?? o.placeholder;
  const input = createEl(wrap, "input", {
    type: "text",
    value: o.value,
    placeholder: o.placeholder,
    attr: { "aria-haspopup": "dialog", "aria-expanded": "false" },
  });
  const doc = input.ownerDocument;
  const win = doc.defaultView;
  // On a touch screen the field only opens the sheet: no keyboard, caret or text menu over it.
  const touch = win?.matchMedia("(pointer: coarse)").matches === true;
  if (touch) {
    input.readOnly = true;
    input.setAttribute("inputmode", "none");
  }
  const note = createDiv(wrap, { cls: "hueke-date-note" });
  /** The picker under the field, with a mouse. */
  const under = createDiv(wrap, { cls: "hueke-date-drop", attr: { role: "dialog" } });
  under.setAttribute("aria-label", label);
  under.hidden = true;
  // A press in the picker keeps the focus in the text: a pick then is not taken for leaving the
  // field (which would commit half-typed text), and keys still reach the field after a redraw.
  under.addEventListener("mousedown", (e) => {
    e.preventDefault();
  });
  /** Where the picker is drawn: under the field, or in the sheet while it is open. */
  let drop = under;

  /** The lines under the field and, while it is open, under the sheet's text. */
  const notes = [note];
  /** The sheet's text, while the sheet is open. */
  let typed: HTMLInputElement | undefined;
  /** Drops a pause under way; set once the typing is watched. */
  let stopTyping = (): void => {};
  const showNote = (): void => {
    stopTyping();
    // Gone, as after the panel was applied.
    if (!wrap.isConnected) return;
    const n = o.note?.(input.value);
    for (const el of notes) {
      clear(el);
      el.hidden = n === undefined;
      el.classList.toggle("is-error", n?.error === true);
      if (n === undefined) continue;
      el.append(n.text);
      if (n.title !== undefined) el.setAttribute("title", n.title);
      else el.removeAttribute("title");
    }
  };
  showNote();
  o.noteRefresher?.(showNote);

  let precision: Precision = "day";
  /** The month shown on the day calendar, the year on the month grid, the first on the years. */
  let month = monthOf(today());
  let year = Number(today().slice(0, 4));
  /** Whether the day calendar's title has opened its month grid. */
  let pickingMonth = false;
  /** For a period, the first pick while the second is awaited. */
  let pending: string | undefined;
  /** The text last committed, so closing the sheet commits what was typed in it once. */
  let committed = input.value;

  /** Moves the picker to where the text is, when it is a time the picker writes. */
  const follow = (fallback: boolean): void => {
    const ends = pickedEnds(input.value);
    const start = ends?.[0] ?? (fallback ? today() : undefined);
    if (start === undefined) return;
    precision = ends === undefined ? "day" : precisionOfInput(start);
    year = Number(start.slice(0, 4));
    month = start.length >= 7 ? start.slice(0, 7) : `${start.slice(0, 4)}-01`;
    pickingMonth = false;
  };

  const setText = (value: string): void => {
    input.value = value;
    if (typed) typed.value = value;
    o.onInput(value);
    showNote();
  };
  const commit = (value: string): void => {
    committed = value;
    o.onCommit?.(value);
  };
  /** Sets the time and closes the picker. */
  const choose = (value: string): void => {
    pending = undefined;
    setText(value);
    commit(value);
    setOpen(false);
    if (!touch) input.focus();
  };
  const pick = (value: string): void => {
    if (o.range === true && pending === undefined) {
      // The start of a period; the picker stays for its end.
      pending = value;
      setText(value);
      draw();
      return;
    }
    choose(pending === undefined ? value : pickedRange(pending, value));
  };

  let isOpen = false;
  /** What undoes opening: the outside press watched, or the sheet. */
  let undo: (() => void) | undefined;
  const setOpen = (value: boolean): void => {
    if (value === isOpen) return;
    isOpen = value;
    pending = undefined;
    input.setAttribute("aria-expanded", String(value));
    undo?.();
    undo = undefined;
    if (!value) return;
    follow(true);
    if (touch) undo = openSheet();
    else {
      drop.hidden = false;
      // The field and the picker are inside; the room around them, as in a wide row, is not.
      const stop = closeOnOutside([input, drop], () => {
        setOpen(false);
      });
      undo = () => {
        stop();
        drop.hidden = true;
      };
    }
    draw();
  };

  /**
   * The picker as a sheet at the bottom of the window, the rest dimmed: a text to type a time in,
   * then the picker. Typing hides the cells, so the sheet fits above the keyboard, which it
   * follows. Returns what closes it.
   */
  const openSheet = (): (() => void) => {
    const cover = createDiv(doc.body, { cls: "hueke-sheet-cover" });
    const sheet = createDiv(doc.body, {
      cls: "hueke-sheet",
      attr: { role: "dialog", "aria-modal": "true", "aria-label": label },
    });
    const head = createDiv(sheet, { cls: "hueke-sheet-head" });
    createSpan(head, { cls: "hueke-sheet-title", text: label });
    iconButton(head, "x", t("date.close"), () => {
      close();
    });
    const text = createEl(sheet, "input", {
      type: "text",
      value: input.value,
      placeholder: o.placeholder,
      attr: { "aria-label": t("date.type") },
    });
    typed = text;
    const sheetNote = createDiv(sheet, { cls: "hueke-date-note" });
    notes.push(sheetNote);
    drop = createDiv(sheet, { cls: "hueke-sheet-body" });
    showNote();

    const close = (): void => {
      setOpen(false);
    };
    cover.addEventListener("click", close);
    // Escape closes it wherever the focus is, as after a redraw dropped the focused cell.
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    doc.addEventListener("keydown", escape, true);
    // The focus goes into the sheet, not left on the field behind it.
    sheet.tabIndex = -1;
    sheet.focus({ preventScroll: true });
    text.addEventListener("input", () => {
      input.value = text.value;
      o.onInput(text.value);
    });
    const stopSheetTyping = onTyping(
      text,
      () => {
        showNote();
        pending = undefined;
        follow(false);
        draw();
      },
      TYPING,
    );
    text.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      choose(text.value);
    });
    // Kept above the keyboard, where the window's visible part ends. While the keyboard is up
    // for the text, only the text and its line show; once it goes down, as by a phone's back
    // button, which leaves the focus in the text, the cells come back.
    const view = win?.visualViewport ?? undefined;
    const fullHeight = win?.innerHeight ?? 0;
    const place = (): void => {
      const height = win?.innerHeight ?? 0;
      const below = view ? Math.max(0, height - view.height - view.offsetTop) : 0;
      sheet.style.bottom = `${String(below)}px`;
      sheet.classList.toggle("is-raised", below > 0);
      const keyboard = below > KEYBOARD || height < fullHeight - KEYBOARD;
      const typing = keyboard && doc.activeElement === text;
      sheet.classList.toggle("is-typing", typing);
    };
    view?.addEventListener("resize", place);
    view?.addEventListener("scroll", place);
    win?.addEventListener("resize", place);
    text.addEventListener("focus", place);
    text.addEventListener("blur", place);
    place();
    // The field can go while the sheet is open, as when the page is drawn again after a file
    // changed or the view closed: the sheet goes with it, committing nothing.
    const watch = win?.setInterval(() => {
      if (wrap.isConnected) return;
      committed = input.value;
      setOpen(false);
    }, GONE_CHECK);

    return () => {
      stopSheetTyping();
      win?.clearInterval(watch);
      doc.removeEventListener("keydown", escape, true);
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
      win?.removeEventListener("resize", place);
      cover.remove();
      sheet.remove();
      notes.splice(notes.indexOf(sheetNote), 1);
      typed = undefined;
      drop = under;
      // What was typed in the sheet and not committed yet is, as leaving a field commits it.
      if (input.value !== committed) commit(input.value);
    };
  };

  // Opened by a click or ↓, not by the focus alone: a panel that starts in the field, or a
  // pick that gives the focus back, does not open it.
  input.addEventListener("click", () => {
    setOpen(true);
  });
  input.addEventListener("input", () => {
    o.onInput(input.value);
  });
  // Once typing pauses, the line under the field and the picker follow the text.
  stopTyping = onTyping(
    input,
    () => {
      showNote();
      if (!isOpen) return;
      // Typing takes over from a pick under way.
      pending = undefined;
      follow(false);
      draw();
    },
    TYPING,
  );
  input.addEventListener("change", () => {
    commit(input.value);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Tab" || (e.key === "Enter" && !e.isComposing)) setOpen(false);
    else if (e.key === "ArrowDown" && !isOpen) {
      e.preventDefault();
      setOpen(true);
    }
  });
  // Escape anywhere in the field while the picker is open closes the picker, not the panel.
  wrap.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.isComposing || !isOpen) return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
    input.focus();
  });

  /**
   * Marks a cell of the picker: the ends of the period or the time written, what is between them,
   * and whether the ledger has transactions there. While the end of a period is awaited,
   * pointing at a cell shows the period it would make.
   */
  const cell = (b: HTMLButtonElement, value: string): void => {
    b.dataset.value = value;
    const ends = pending === undefined ? pickedEnds(input.value) : ([pending, pending] as const);
    mark(b, value, ends);
    // Without transactions, the cell is faint, so the data is easy to find.
    if (o.marked !== undefined && !o.marked.has(value)) b.classList.add("hueke-date-empty");
    if (pending === undefined) return;
    const from = pending;
    const preview = (ends: readonly [string, string] | undefined): void => {
      for (const c of b.parentElement?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        if (c.dataset.value !== undefined) mark(c, c.dataset.value, ends);
    };
    b.addEventListener("pointerenter", () => {
      preview(pickedEnds(pickedRange(from, value)));
    });
    // Leaving the cells shows the start alone again.
    b.addEventListener("pointerleave", () => {
      preview([from, from]);
    });
  };

  const pad = (n: number, width: number): string => String(n).padStart(width, "0");
  const step = (el: HTMLElement, name: string, label: string, go: () => void): void => {
    iconButton(el, name, label, (e) => {
      e.preventDefault();
      go();
      draw();
    });
  };
  const choice = (el: HTMLElement, text: string, value: string): void => {
    const b = createEl(el, "button", { text });
    cell(b, value);
    b.addEventListener("click", (e) => {
      e.preventDefault();
      pick(value);
    });
  };

  const draw = (): void => {
    clear(drop);
    if (pending !== undefined)
      createDiv(drop, { cls: "hueke-date-hint", text: t("date.pickEnd", { start: pending }) });
    // Times in one press, such as this month: a whole period, or the date as of which.
    const quick = o.quick?.() ?? [];
    if (quick.length > 0) {
      const row = createDiv(drop, { cls: "hueke-date-quick" });
      for (const [text, value] of quick) {
        const b = createEl(row, "button", {
          cls: value === input.value.trim() ? "is-active" : "",
          text,
          attr: { title: value },
        });
        b.addEventListener("click", (e) => {
          e.preventDefault();
          choose(value);
        });
      }
    }
    tabStrip(
      drop,
      PRECISIONS.map((p) => [p, t(`date.${p}`)] as const),
      precision,
      (p) => {
        precision = PRECISIONS.find((q) => q === p) ?? "day";
        pickingMonth = false;
        // The ends of a period are of one precision.
        pending = undefined;
        draw();
      },
    ).classList.add("hueke-date-precision");
    const body = createDiv(drop, { cls: "hueke-date-body" });
    switch (precision) {
      case "year": {
        const start = Math.floor(year / YEARS) * YEARS;
        const head = createDiv(body, { cls: "hueke-picker-years" });
        step(head, "chevron-left", t("date.previousYears"), () => {
          year -= YEARS;
        });
        createSpan(head, {
          cls: "hueke-picker-year",
          text: `${String(start)} – ${String(start + YEARS - 1)}`,
        });
        step(head, "chevron-right", t("date.nextYears"), () => {
          year += YEARS;
        });
        const grid = createDiv(body, { cls: "hueke-picker-months" });
        for (let y = start; y < start + YEARS; y++) choice(grid, String(y), pad(y, 4));
        break;
      }
      case "month":
        monthChooser(body, {
          year,
          current: "",
          keepFocus: false,
          onYear: (y) => {
            year = y;
          },
          cell,
          onChoose: pick,
        });
        break;
      case "day": {
        if (pickingMonth) {
          monthChooser(body, {
            year,
            current: month,
            keepFocus: false,
            onYear: (y) => {
              year = y;
            },
            ...(o.marked && { marked: o.marked }),
            onChoose: (value) => {
              month = value;
              pickingMonth = false;
              draw();
            },
          });
          break;
        }
        const head = createDiv(body, { cls: "hueke-picker-years" });
        // The year follows the month browsed, for the month and year grids to start there.
        step(head, "chevron-left", t("calendar.previous"), () => {
          month = shiftMonth(month, -1);
          year = Number(month.slice(0, 4));
        });
        const [y = "", m = ""] = month.split("-");
        const title = createEl(head, "button", {
          cls: "hueke-title-button",
          text: t("calendar.month", { year: y, month: String(Number(m)) }),
          attr: { "aria-label": t("calendar.pick") },
        });
        title.addEventListener("click", (e) => {
          e.preventDefault();
          year = Number(y);
          pickingMonth = true;
          draw();
        });
        step(head, "chevron-right", t("calendar.next"), () => {
          month = shiftMonth(month, 1);
          year = Number(month.slice(0, 4));
        });
        const grid = createDiv(body, { cls: "hueke-date-days" });
        for (const w of weekdays(o.weekStart))
          createSpan(grid, { cls: "hueke-date-weekday", text: t(`weekday.${w}`) });
        const now = today();
        for (const week of monthGrid(month, o.weekStart))
          for (const day of week) {
            const b = createEl(grid, "button", {
              cls: [
                monthOf(day) === month ? "" : "hueke-outside",
                day === now ? "hueke-today" : "",
              ].join(" "),
              text: String(Number(day.slice(8))),
            });
            cell(b, day);
            b.addEventListener("click", (e) => {
              e.preventDefault();
              pick(day);
            });
          }
        break;
      }
    }
    // What the faint cells mean, when the ledger tells.
    if (o.marked !== undefined) {
      const legend = createDiv(drop, { cls: "hueke-date-legend" });
      createSpan(legend, { text: t("date.marked") });
      createSpan(legend, { cls: "hueke-date-legend-empty", text: t("date.unmarked") });
    }
    // The hint and the precision change its height.
    if (!touch) fitBelow(drop);
  };
  return input;
}

/** Marks a cell as an end of the period `ends`, or inside it; ends are of one precision. */
function mark(b: HTMLElement, value: string, ends: readonly [string, string] | undefined): void {
  const [start, end] = ends ?? ["", ""];
  const same = ends !== undefined && value.length === start.length;
  const isEnd = same && (value === start || value === end);
  b.classList.toggle("mod-cta", isEnd);
  b.classList.toggle("hueke-in-range", same && !isEnd && start < value && value < end);
}

interface MonthChooserOptions {
  /** The year shown first. */
  readonly year: number;
  /** The month marked as chosen, such as "2026-11". */
  readonly current: string;
  /** Whether the chosen month takes the focus once drawn. */
  readonly focus?: boolean;
  /**
   * Whether ‹ or › keeps the focus once the year is drawn again; not in a date picker, whose
   * text keeps the focus.
   */
  readonly keepFocus?: boolean;
  /** After ‹ or › moved to another year, for the caller to start there next time. */
  onYear?(year: number): void;
  /** The months with transactions, `2026-10`; the others are faint. Absent: none is faint. */
  readonly marked?: ReadonlySet<string>;
  /** Marks a month's button further, such as a date picker's period. */
  cell?(button: HTMLButtonElement, month: string): void;
  onChoose(month: string): void;
}

/**
 * A year with ‹ › and its twelve months to choose from, drawn into `el` in place of what it holds.
 * Moving between years draws the chooser alone and keeps the focus on the arrow pressed.
 */
export function monthChooser(el: HTMLElement, o: MonthChooserOptions): void {
  let year = o.year;
  const draw = (focus?: string): void => {
    clear(el);
    const head = createDiv(el, { cls: "hueke-picker-years" });
    const step = (name: string, label: string, n: number): void => {
      const b = iconButton(head, name, label, (e) => {
        e.preventDefault();
        year += n;
        o.onYear?.(year);
        draw(name);
      });
      if (focus === name && o.keepFocus !== false) b.focus();
    };
    step("chevron-left", t("calendar.previousYear"), -1);
    createSpan(head, { cls: "hueke-picker-year", text: String(year) });
    step("chevron-right", t("calendar.nextYear"), 1);
    const grid = createDiv(el, { cls: "hueke-picker-months" });
    for (let m = 1; m <= 12; m++) {
      const value = monthKey(year, m);
      const b = createEl(grid, "button", {
        cls: value === o.current ? "mod-cta" : "",
        text: monthName(m),
      });
      if (o.marked !== undefined && !o.marked.has(value)) b.classList.add("hueke-date-empty");
      o.cell?.(b, value);
      b.addEventListener("click", (e) => {
        e.preventDefault();
        o.onChoose(value);
      });
      if (focus === "month" && value === o.current) b.focus();
    }
  };
  draw(o.focus === true ? "month" : undefined);
}

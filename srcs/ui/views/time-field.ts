// A time in its parts, as a form asks for it: the date, then its time of day with its zone as one
// chip, for the transaction form's effective and accounting times; or all of it as one chip, for a
// posting's own.

import type { Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import {
  halfWidth,
  NO_TIME,
  timeParts,
  timeText,
  zoneNow,
  type TimeParts,
} from "../../ledger/input";
import { perLedger } from "../../ledger/memo";
import { zoneName } from "../../ledger/timeline";
import { createDiv, createSpan } from "../dom";
import { icon } from "../icons";
import {
  addChip,
  addText,
  clockChip,
  clockInputs,
  inPlace,
  inSheet,
  valueChip,
  zoneInto,
  type AddPlace,
  type InnerPlace,
  type Place,
} from "./chips";
import { knownTimeZones } from "./options";
import { dateField } from "./pickers/date";
import type { PickerItem } from "./pickers/items";
import { isTouch } from "./pickers/sheet";

interface TimeFieldOptions {
  readonly value: TimeParts;
  /** What the time is, such as "Effective": the title of its date picker. */
  readonly label: string;
  readonly placeholder: string;
  readonly ledger: Hueke;
  /** The time the calendar opens at while there is none; today by default. */
  near?(): string;
  /** Opens the date picker at once, as when a press asked for the time. */
  readonly open?: boolean;
  onChange(value: TimeParts): void;
  /** Runs when the date picker closes. */
  onClose?(): void;
}

/** The zones to choose from: those the ledger writes first, then all. */
const zoneItems = perLedger((ledger: Hueke): readonly PickerItem[] => {
  const used = new Set([ledger.settings.timezone]);
  for (const tx of ledger.transactions) {
    const { zone } = timeParts(tx.effective.literal);
    if (zone !== "") used.add(zone);
  }
  return [...new Set([...used, ...knownTimeZones()])].map((z) => ({ id: z, label: z }));
});

/** The zone a text names: in full, or by the last part of its name, such as `tokyo`. */
function readZone(text: string): string {
  const name = text.toLowerCase();
  if (name === "") return "";
  return (
    knownTimeZones().find((z) => z.toLowerCase() === name || zoneName(z).toLowerCase() === name) ??
    text
  );
}

/** The date of a time, in a box of its own. */
function dateInput(
  row: HTMLElement,
  o: TimeFieldOptions,
  onInput: (date: string) => void,
): HTMLInputElement {
  const date = dateField(createDiv(row, { cls: "hueke-form-date" }), {
    value: o.value.date,
    placeholder: o.placeholder,
    weekStart: o.ledger.settings.weekStart,
    label: o.label,
    near: () => o.near?.() ?? "",
    onInput: (text) => {
      onInput(halfWidth(text));
    },
    ...(o.onClose && {
      onClose: () => {
        o.onClose?.();
      },
    }),
  });
  date.setAttribute("aria-label", o.label);
  return date;
}

/** What the time of day and its zone are asked with. */
const clockOf = (ledger: Hueke, value: TimeParts) => ({
  clock: value.clock,
  zone: value.zone,
  usual: ledger.settings.timezone,
  field: t("form.clock"),
  zoneNow: () => zoneNow(ledger.settings.timezone),
  zones: () => zoneItems(ledger),
  readZone,
});

/** Draws the date and the time of day with its zone into a row. */
export function timeField(row: HTMLElement, o: TimeFieldOptions): void {
  let value = o.value;
  const change = (part: Partial<TimeParts>): void => {
    value = { ...value, ...part };
    o.onChange(value);
  };
  const date = dateInput(row, o, (text) => {
    change({ date: text });
  });
  clockChip(row, {
    ...clockOf(o.ledger, value),
    onChange: (clock, zone) => {
      change({ clock, zone });
    },
  });
  if (o.open !== true) return;
  date.focus();
  date.click();
}

/**
 * A time as one chip, `2026-10-12 09:30 Tokyo`; its date, its time of day and its zone side by
 * side while typed, on a touch screen in one sheet. The time of day may be left out.
 */
export function timeChip(
  parent: HTMLElement,
  o: Omit<TimeFieldOptions, "open" | "onClose"> & AddPlace,
): Place {
  let { value } = o;
  const change = (part: Partial<TimeParts>): void => {
    value = { ...value, ...part };
    o.onChange(value);
  };
  const fields = (el: HTMLElement, close: () => void): void => {
    const touch = isTouch(el);
    const date = dateInput(
      el,
      {
        ...o,
        value,
        // The calendar closed without a date, where it came first: the time was not wanted.
        onClose: () => {
          if (touch && timeText(value) === "") close();
        },
      },
      (text) => {
        change({ date: text });
      },
    );
    date.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      close();
    });
    // Escape with the calendar open closes that alone, and does not get here.
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    });
    clockInputs(
      touch ? el : createDiv(el, { cls: "hueke-form-clock-field" }),
      {
        ...clockOf(o.ledger, value),
        onChange: (clock, zone) => {
          change({ clock, zone });
        },
      },
      close,
    );
    // By touch the calendar is another sheet, over this one: at once only while there is no date.
    if (touch && value.date !== "") return;
    date.focus();
    date.click();
  };
  const chips = (p: InnerPlace): void => {
    const open = (): void => {
      if (isTouch(p.box)) inSheet(p, o.label, fields);
      else p.open();
    };
    const text = timeText(value);
    if (text === "") {
      addChip(p.adds, addText(o.label), open);
      return;
    }
    valueChip(p.box, text, {
      title: `${o.label}: ${text}`,
      draw: (el) => {
        icon(createSpan(el, { cls: "hueke-form-time-icon" }), "calendar-clock");
        el.append([value.date, value.clock].filter((x) => x !== "").join(" "));
        if (value.clock === "" && value.zone === "") return;
        el.append(" ");
        zoneInto(el, value.zone, o.ledger.settings.timezone);
      },
      edit: open,
      remove: () => {
        change(NO_TIME);
        p.close();
      },
    });
  };
  return inPlace(
    parent,
    "hueke-form-time",
    chips,
    (p): undefined => {
      // New each time, as what listens on it goes with the fields.
      fields(createDiv(p.box, { cls: "hueke-form-time-fields" }), () => {
        p.close();
      });
      return undefined;
    },
    o.adds,
  );
}

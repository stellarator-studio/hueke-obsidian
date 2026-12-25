// What the details of a record share, laid out as its form (form-foot.ts) but only to read: its
// fields in the form's order, each under its name, only those with something in them; times,
// comments, and names with their values one after the other.

import type { Hueke } from "@hueke/hueke";
import { timeZones, withoutZones, type Time } from "../../ledger/timeline";
import { createDiv, createSpan } from "../dom";
import { zoneChip } from "./controls";
import { formField, formRow } from "./form-foot";

/** A form to read: its fields are text, without frames. */
export const readForm = (el: HTMLElement): HTMLElement =>
  createDiv(el, { cls: "hueke-form is-read" });

/**
 * A row of fields side by side; `draw` asks for each it has by its name and draws its value where
 * it is told. A row with no fields is not there.
 */
export function readRow(
  form: HTMLElement,
  draw: (field: (name: string) => HTMLElement) => void,
): void {
  const fields = formRow(form);
  draw((name) => formField(fields, name).row);
  if (fields.childElementCount === 0) fields.remove();
}

/** A time as the form lays it out: the date, the time of day, then zones not the ledger's. */
export function timeInto(el: HTMLElement, time: Time, ledger: Hueke): void {
  createSpan(el, {
    cls: "hueke-card-time",
    text: withoutZones(time.literal).replace(/T(?=\d)/g, " "),
  });
  for (const zone of timeZones(ledger, time)) zoneChip(el, zone);
}

/** Comments as a block set off by a bar, one a line; nothing for none. */
export function noteBlock(el: HTMLElement, comments: readonly string[]): void {
  if (comments.length > 0) createDiv(el, { cls: "hueke-note-block", text: comments.join("\n") });
}

export interface InlineFacts {
  /** A fact with this name; returns where its value is drawn. */
  fact(name: string): HTMLElement;
  text(name: string, value: string): void;
  /** Takes the list away when it has nothing; whether it had none. */
  end(): boolean;
}

/** Names and values one after the other, onto the next line where they do not fit. */
export function inlineFacts(parent: HTMLElement): InlineFacts {
  const list = createDiv(parent, { cls: "hueke-inline-facts" });
  const fact = (name: string): HTMLElement => {
    const el = createSpan(list, { cls: "hueke-inline-fact" });
    createSpan(el, { cls: "hueke-inline-key", text: name });
    return createSpan(el, { cls: "hueke-inline-value" });
  };
  return {
    fact,
    text(name, value) {
      fact(name).textContent = value;
    },
    end() {
      const empty = list.childElementCount === 0;
      if (empty) list.remove();
      return empty;
    },
  };
}

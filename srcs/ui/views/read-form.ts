// What the details of a record share, laid out as its form (forms/foot.ts) but only to read: its
// fields in the form's order, each under its name, only those with something in them; times,
// comments, entities and tags, where it is written, and names with their values one after the other.

import type { Hueke, Reference, Tag } from "@hueke/hueke";
import { timeZones, withoutZones, type Time } from "../../ledger/timeline";
import { activatable, createDiv, createSpan } from "../dom";
import { entityChip, zoneChip } from "./controls";
import { formField, formRow } from "./forms/foot";
import { t } from "../../i18n";
import { type Place, placeText } from "../../ledger/place";
import { icon } from "../icons";
import type { PageContext } from "./context";
import { anchorOfKey, keyOfPrimary, tagText, tagKey, primaryOfKey } from "../../ledger/tags";
import { entityLink, statementLink, tagLink } from "../host";
import { referenceLabel, referenceText } from "../../ledger/notes";
import { statementOf } from "../../ledger/statements";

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

/** Where a record is written, as one link that opens the ledger file there. */
export function sourceLink(c: PageContext, el: HTMLElement, place: Place): void {
  const open = createSpan(el, {
    cls: "hueke-link hueke-source",
    attr: { title: t("transaction.openSource") },
  });
  createSpan(open, { cls: "hueke-source-text", text: placeText(place) });
  icon(createSpan(open, { cls: "hueke-source-icon" }), "external-link");
  activatable(open, () => {
    c.host.reveal(place);
  });
}

/** A primary tag as a chip, which opens the tag. */
export function primaryChip(c: PageContext, el: HTMLElement, tag: string): void {
  const chip = createSpan(el, {
    cls: "hueke-chip hueke-primary-tag hueke-link",
    text: `^${tag}`,
    attr: { title: t("transaction.primaryTag") },
  });
  activatable(chip, () => {
    c.open(tagLink(keyOfPrimary(tag)));
  });
}

/** Entities as text that opens them, by their display names: `@Alice`. */
export function entityTexts(c: PageContext, el: HTMLElement, refs: readonly Reference[]): void {
  for (const r of refs) {
    const { text, name } = referenceLabel(c.ledger, r);
    entityChip(el, {
      text: name === undefined ? text : text === "@" ? `@${name}` : `${text} ${name}`,
      title: referenceText(r),
      onOpen: () => {
        c.open(entityLink(r.entity));
      },
    });
  }
}

/**
 * Tag chips that open the tag: a plain tag's query; a payment's statement; another scope's linked
 * records, by anchor, except `system`'s.
 */
export function tagChips(c: PageContext, el: HTMLElement, tags: readonly Tag[]): void {
  for (const x of tags) {
    // A `system` tag marks what Core generates, such as a pad's transaction; it links nothing.
    if (x.scope === "system") {
      createSpan(el, { cls: "hueke-chip", text: tagText(x) });
      continue;
    }
    const chip = createSpan(el, { cls: "hueke-chip hueke-link", text: tagText(x) });
    const key = tagKey(x);
    // A payment for a statement, `#statement:card/2026-10`, leads to that statement.
    const paid = x.scope === "statement" ? statementOf(c.ledger, anchorOfKey(key)) : undefined;
    activatable(chip, () => {
      if (paid) c.open(statementLink(paid.account, paid.statement));
      // A group ledger's `#shared:<name>` groups records as a plain tag does.
      else if (primaryOfKey(key) !== undefined) c.open(tagLink(key));
      else c.popup({ kind: "linked", subject: { obligations: [], anchors: [anchorOfKey(key)] } });
    });
  }
}

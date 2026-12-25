// The metadata dialog: one key's settings as Core gives them (hueke docs/core/metadata.md), read
// only, and the values the ledger writes for it, those written most first, each with how many times
// and whether it does not fit the key's type. A key without a declaration can be given one.

import type { MetadataType } from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import { metadataDetails, type WrittenValue } from "../../ledger/metadata";
import { createDiv, createEl, createSpan } from "../dom";
import { declaredFact, diagnosticLine, dialogHeading, factList } from "./controls";
import { metadataFact, metadataValue } from "./metadata";
import type { PageContext, PopupContent } from "./context";
import { drawInSteps } from "./steps";

/** The name of each type of a key's values. */
export const TYPE_NAMES: Readonly<Record<MetadataType, MessageKey>> = {
  date: "metadataInfo.type.date",
  number: "metadataInfo.type.number",
  file: "metadataInfo.type.file",
  url: "metadataInfo.type.url",
  choice: "metadataInfo.type.choice",
};

/** How many values are drawn at a time: an invoice number has one for each invoice. */
const STEP = 30;

export class MetadataInfo implements PopupContent {
  #shown = 0;

  constructor(readonly key: string) {}

  title(): string {
    return t("catalog.metadata");
  }

  heading(_c: PageContext, el: HTMLElement): void {
    dialogHeading(el, this.title(), this.key);
  }

  render(c: PageContext, el: HTMLElement): void {
    const details = metadataDetails(c.ledger, c.diagnostics, this.key);
    if (!details) {
      createDiv(el, { cls: "hueke-empty", text: t("metadataInfo.gone") });
      return;
    }
    const { key, values } = details;
    if (key.displayName !== undefined)
      createDiv(el, { cls: "hueke-commodity-name", text: key.displayName });

    const fact = factList(createEl(el, "dl", { cls: "hueke-facts" }));
    declaredFact(
      fact,
      c.host,
      t("commodity.declared"),
      details.place,
      t(details.builtin ? "metadataInfo.builtin" : "commodity.undeclared"),
      () => {
        c.popup({ kind: "declareForm", seed: { kind: "metadata", id: this.key } });
      },
    );
    fact(
      t("metadataInfo.type"),
      t(key.type === undefined ? "metadataInfo.type.text" : TYPE_NAMES[key.type]),
    );
    const { choices } = key;
    // Not as the value: that is drawn as an amount is.
    if (choices)
      fact(t("metadataInfo.choices"), undefined, (dd) => {
        dd.append(choices.join(", "));
      });
    metadataFact(c, fact, t("commodity.metadata"), key.meta);
    fact(t("metadataInfo.used"), String(details.count));
    for (const d of details.diagnostics) diagnosticLine(el, c.host, c.ledger, d);
    if (values.length === 0) return;

    const section = createDiv(el, { cls: "hueke-section" });
    createEl(section, "h4", { text: t("metadataInfo.values") });
    const list = createDiv(section);
    drawInSteps(
      list,
      values,
      (v) => {
        this.#value(c, list, v, key.type === "file");
      },
      {
        step: STEP,
        shown: this.#shown,
        more: (left) => t("list.more", { count: left }),
        onShown: (n) => {
          this.#shown = n;
        },
      },
    );
  }

  #value(c: PageContext, list: HTMLElement, v: WrittenValue, file: boolean): void {
    const row = createDiv(list, { cls: "hueke-metadata-value" });
    const text = createSpan(row, { cls: "hueke-metadata-text" });
    if (v.value === "") {
      text.classList.add("hueke-sub");
      text.textContent = t("metadataInfo.empty");
    }
    // A path is read from the folder of the module it is in, which differs among those with it.
    else if (file) text.textContent = v.value;
    else metadataValue(c, text, c.ledger.root, this.key, v.value);
    if (v.misfit())
      createSpan(row, {
        cls: "hueke-metadata-misfit",
        text: t("metadataInfo.misfit"),
      });
    createSpan(row, { cls: "hueke-catalog-note", text: `(${String(v.count)})` });
  }
}

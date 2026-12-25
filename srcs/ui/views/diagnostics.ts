// The diagnostics tab: every diagnostic of the ledger, as `hueke check` lists them, with a switch
// for each severity; a click opens the place. The messages come from Core and are shown as they
// are.

import type { Diagnostic } from "@hueke/hueke";
import { t } from "../../i18n";
import { diagnosticPlace, placeText } from "../../ledger/place";
import { savedObject } from "../../ledger/saved";
import { createDiv, createEl, createSpan } from "../dom";
import { linkTo, table, toggleField } from "./controls";
import type { PageContext, PageTab } from "./context";

type Severity = Diagnostic["severity"];
const SEVERITIES: readonly Severity[] = ["error", "warning", "info"];
const SHOWN: readonly Severity[] = ["error", "warning"];

interface DiagnosticsState {
  readonly shown: readonly Severity[];
}

export class DiagnosticsTab implements PageTab<DiagnosticsState> {
  #shown = new Set<Severity>(SHOWN);

  parse(state: unknown): DiagnosticsState {
    const shown: unknown = savedObject(state).shown;
    return {
      shown: Array.isArray(shown) ? SEVERITIES.filter((s) => shown.includes(s)) : SHOWN,
    };
  }

  save(): DiagnosticsState {
    return { shown: SEVERITIES.filter((s) => this.#shown.has(s)) };
  }

  restore(state: DiagnosticsState): void {
    this.#shown = new Set(state.shown);
  }

  render(c: PageContext, el: HTMLElement): void {
    const { diagnostics } = c;
    const row = createDiv(el, { cls: "hueke-filters" });
    for (const s of SEVERITIES) {
      const count = diagnostics.filter((d) => d.severity === s).length;
      toggleField(row, `${t(`severity.${s}`)} ${String(count)}`, this.#shown.has(s), (on) => {
        if (on) this.#shown.add(s);
        else this.#shown.delete(s);
        c.redraw();
      });
    }
    const shown = diagnostics.filter((d) => this.#shown.has(d.severity));
    if (shown.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("diagnostics.none") });
      return;
    }
    const body = table(el, [t("col.where"), t("col.severity"), t("col.code"), t("col.message")]);
    for (const d of shown) {
      const place = diagnosticPlace(c.ledger, d);
      const tr = createEl(body, "tr", { cls: `hueke-${d.severity}` });
      linkTo(createSpan(createEl(tr, "td"), { text: placeText(place) }), c.host, place);
      createEl(tr, "td", { text: t(`severity.${d.severity}`) });
      createEl(tr, "td", { text: d.code });
      createEl(tr, "td", { text: d.message });
    }
  }
}

// The form that declares a commodity or an entity, in a dialog over the page: a new one, from the
// catalog, or one the ledger uses without a declaration, from where that is said. Its ID, display
// name and, for a commodity, its precision, an alias and whether it is counted one by one. Core
// writes the declaration to the root module, where declarations take effect.

import { addRecords, serialize, type DeclarationData, type PropertyLine } from "@hueke/hueke";
import { t } from "../../i18n";
import { halfWidth } from "../../ledger/input";
import { property } from "../../ledger/lines";
import { entityIndex } from "../../ledger/memo";
import { createDiv, createEl } from "../dom";
import type { DeclareSeed } from "../host";
import { icon } from "../icons";
import { flagChip, menuChip, textChip } from "./chips";
import { FormFoot, formField, formHeading, formRow, recordProblem, type Field } from "./form-foot";
import type { PageContext, PopupContent } from "./page";

/** What each kind is called, and what its ID is. */
const HEADINGS = {
  commodity: "commodity.title",
  entity: "transaction.entities",
} as const;
const LABELS = {
  commodity: "declare.code",
  entity: "transaction.id",
} as const;

export class DeclareForm implements PopupContent {
  #id: string;
  #displayName = "";
  #precision = "";
  #alias = "";
  #position: "prefix" | "suffix" = "prefix";
  #item = false;
  readonly #foot = new FormFoot();
  #ready = false;

  constructor(readonly seed: DeclareSeed) {
    this.#id = seed.id ?? "";
  }

  title(): string {
    return t(`declare.${this.seed.kind}`);
  }

  heading(_c: PageContext, el: HTMLElement): void {
    const { kind } = this.seed;
    formHeading(el, t(HEADINGS[kind]), this.title());
  }

  render(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    const { kind } = this.seed;
    const form = this.#foot.form(el);
    const label = t(LABELS[kind]);
    const named = formField(formRow(form), label);
    const id = createEl(named.row, "input", {
      type: "text",
      value: this.#id,
      cls: "hueke-form-name",
      placeholder: kind === "commodity" ? "USD" : "",
      attr: { "aria-label": label },
    });
    id.addEventListener("input", () => {
      this.#id = halfWidth(id.value).replace(/^@/, "");
      this.#foot.changed();
    });
    const fields = formRow(form);
    textChip(formField(fields, t("entity.displayName")).row, {
      value: this.#displayName,
      field: t("entity.displayName"),
      onChange: (v) => {
        this.#displayName = v;
        this.#foot.changed();
      },
    });
    const told = kind === "commodity" ? this.#drawCommodity(c, fields) : [];
    this.#foot.draw(c, form, {
      // Declarations take effect in the root alone.
      file: ledger.root,
      hint: () => (this.#declared(c) ? t("accountForm.exists", { name: this.#id }) : ""),
      text: () => serialize(c.ledger, this.#record()),
      read: () => {
        const head = `${this.seed.kind} ${this.#id}`;
        const problem = this.#id === "" ? undefined : recordProblem(c.ledger, head);
        named.tell(problem);
        const others = told.map(({ key, tell }) => {
          const line = this.#lines().find((l) => l.key === key);
          const found =
            line && recordProblem(c.ledger, `${this.seed.kind} X\n    ${key} ${line.value}`);
          tell(found);
          return found;
        });
        return [problem, ...others].some((x) => x !== undefined);
      },
      unfilled: () => this.#id === "",
      patch: () => addRecords(c.ledger, { source: c.ledger.root, records: [this.#record()] }),
    });
    if (this.#ready) return;
    this.#ready = true;
    id.focus();
  }

  /** What only a commodity has; each field Core can refuse, with the property it writes. */
  #drawCommodity(
    c: PageContext,
    fields: HTMLElement,
  ): readonly { readonly key: string; readonly tell: Field["tell"] }[] {
    const precision = formField(fields, t("commodity.precision"));
    textChip(precision.row, {
      value: this.#precision,
      field: t("commodity.precision"),
      read: halfWidth,
      onChange: (v) => {
        this.#precision = v;
        this.#foot.changed();
      },
    });
    const alias = formField(fields, t("commodity.aliases"));
    textChip(alias.row, {
      value: this.#alias,
      field: t("commodity.aliases"),
      onChange: (v) => {
        this.#alias = v;
        where.hidden = v === "";
        this.#foot.changed();
      },
    });
    // Where it stands is asked once there is one.
    const where = createDiv(alias.row);
    where.hidden = this.#alias === "";
    menuChip(where, c.host, {
      choices: (["prefix", "suffix"] as const).map((x) => ({
        value: x,
        title: t(`declare.${x}`),
      })),
      value: this.#position,
      field: t("commodity.aliases"),
      always: true,
      onChange: (v) => {
        this.#position = v;
        this.#foot.changed();
      },
    });
    flagChip(formField(fields, t("commodity.item")).row, {
      value: this.#item,
      text: t("commodity.item.value"),
      lead: (el) => {
        icon(el, "check");
      },
      onChange: (v) => {
        this.#item = v;
        this.#foot.changed();
      },
    });
    return [
      { key: "precision", tell: precision.tell },
      { key: "alias", tell: alias.tell },
    ];
  }

  /** Whether the ledger already declares it: used alone, it can still be declared. */
  #declared(c: PageContext): boolean {
    switch (this.seed.kind) {
      case "commodity":
        return c.ledger.commodities.some((x) => x.id === this.#id && x.span !== undefined);
      case "entity":
        return entityIndex(c.ledger).get(this.#id)?.span !== undefined;
    }
  }

  #lines(): PropertyLine[] {
    const displayName = this.#displayName.trim();
    return [
      ...(displayName === "" ? [] : [property("display-name", displayName)]),
      ...(this.#item ? [property("item", "")] : []),
      ...(this.#precision === "" ? [] : [property("precision", this.#precision)]),
      ...(this.#alias === "" ? [] : [property("alias", `${this.#alias} ${this.#position}`)]),
    ];
  }

  #record(): DeclarationData {
    return { kind: this.seed.kind, args: [this.#id], lines: this.#lines(), postings: [] };
  }
}

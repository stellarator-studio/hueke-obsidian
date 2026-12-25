// The form that declares a commodity, an entity or a metadata key, in a dialog over the page: a
// new one, from the catalog, or one the ledger uses without a declaration, from where that is
// said. Its ID, display name and, for a commodity, its precision, an alias and whether it is
// counted one by one; for a key, the type of its values, and what a choice is among. Core writes
// the declaration to the root module, where declarations take effect.

import {
  addRecords,
  serialize,
  type DeclarationData,
  type MetadataType,
  type PropertyLine,
} from "@hueke/hueke";
import { t } from "../../i18n";
import { halfWidth } from "../../ledger/input";
import { property } from "../../ledger/lines";
import { entityIndex } from "../../ledger/memo";
import { builtinType, METADATA_TYPES } from "../../ledger/metadata";
import { createDiv, createEl } from "../dom";
import type { DeclareSeed } from "../host";
import { icon } from "../icons";
import { addText, chipField, flagChip, menuChip, textChip } from "./chips";
import { FormFoot, formField, formHeading, formRow, recordProblem, type Field } from "./form-foot";
import { metaValueItems } from "./form-items";
import { TYPE_NAMES } from "./metadata-info";
import type { PageContext, PopupContent } from "./context";
import type { PickerItem } from "./pickers/items";

/** What each kind is called, and what its ID is. */
const HEADINGS = {
  commodity: "commodity.title",
  entity: "transaction.entities",
  metadata: "catalog.metadata",
} as const;
const LABELS = {
  commodity: "declare.code",
  entity: "transaction.id",
  metadata: "form.meta.key",
} as const;

export class DeclareForm implements PopupContent {
  #id: string;
  #displayName = "";
  #precision = "";
  #alias = "";
  #position: "prefix" | "suffix" = "prefix";
  #item = false;
  #type: MetadataType | "" = "";
  #choices: readonly string[] = [];
  readonly #foot = new FormFoot();
  #ready = false;

  constructor(readonly seed: DeclareSeed) {
    this.#id = seed.id ?? "";
    // A built-in key keeps its type, so it is not said to take any text.
    if (seed.kind === "metadata") this.#type = builtinType(this.#id) ?? "";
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
    if (kind === "metadata") this.#drawMetadata(c, fields);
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
      // Core takes no choice without what it is among.
      unfilled: () => this.#id === "" || (this.#type === "choice" && this.#choices.length === 0),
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

  /** What only a metadata key has: its type, and once that is a choice, what it is among. */
  #drawMetadata(c: PageContext, fields: HTMLElement): void {
    const type = formField(fields, t("metadataInfo.type"));
    const among = createDiv(fields);
    among.hidden = this.#type !== "choice";
    menuChip<MetadataType | "">(type.row, c.host, {
      choices: [
        { value: "", title: t("metadataInfo.type.text") },
        ...METADATA_TYPES.map((x) => ({ value: x, title: t(TYPE_NAMES[x]) })),
      ],
      value: this.#type,
      field: t("metadataInfo.type"),
      always: true,
      onChange: (v) => {
        this.#type = v;
        among.hidden = v !== "choice";
        this.#foot.changed();
      },
    });
    const name = t("metadataInfo.choices");
    const used = (): readonly PickerItem[] => metaValueItems(c.ledger, this.#id);
    chipField(formField(among, name).row, {
      // What the ledger already writes for the key, to choose from.
      get items() {
        return used();
      },
      selected: this.#choices,
      add: addText(name),
      sheet: name,
      onChange: (v) => {
        this.#choices = v;
        this.#foot.changed();
      },
    });
  }

  /** Whether the ledger already declares it: used alone, it can still be declared. */
  #declared(c: PageContext): boolean {
    const { commodities, metadataKeys } = c.ledger;
    switch (this.seed.kind) {
      case "commodity":
        return commodities.some((x) => x.id === this.#id && x.span !== undefined);
      case "entity":
        return entityIndex(c.ledger).get(this.#id)?.span !== undefined;
      case "metadata":
        return metadataKeys.some((x) => x.key === this.#id && x.span !== undefined);
    }
  }

  #lines(): PropertyLine[] {
    const displayName = this.#displayName.trim();
    return [
      ...(displayName === "" ? [] : [property("display-name", displayName)]),
      ...(this.#item ? [property("item", "")] : []),
      ...(this.#precision === "" ? [] : [property("precision", this.#precision)]),
      ...(this.#alias === "" ? [] : [property("alias", `${this.#alias} ${this.#position}`)]),
      ...(this.#type === "" ? [] : [property("type", this.#type)]),
      ...(this.#type === "choice" ? this.#choices.map((x) => property("choice", x)) : []),
    ];
  }

  #record(): DeclarationData {
    return { kind: this.seed.kind, args: [this.#id], lines: this.#lines(), postings: [] };
  }
}

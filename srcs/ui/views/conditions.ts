// A tab's query conditions: the panel that sets them, opened from the view's filter button, and
// the chips that show the ones set. The panel edits a copy; nothing changes until it is applied,
// with its button or Enter, and Escape or its other button closes it as it was. Accounts,
// commodities and entities are chosen with pickers that search, accounts as a tree; times are
// text with a date picker, and a period can be picked as a range.

import type { Hueke, Weekday } from "@hueke/hueke";
import { t } from "../../i18n";
import { accountsWithoutObligations, catalog, type AccountNode } from "../../ledger/catalog";
import {
  AXES,
  isSet,
  lines,
  list,
  NO_FILTERS,
  checkTime,
  timeCondition,
  withoutCondition,
  withTime,
  type Condition,
  type Filters,
  type TimeCheck,
  type TimeCondition,
} from "../../ledger/filters";
import { datesWithTransactions, quickTimes, today } from "../../ledger/calendar";
import { accountText } from "../../ledger/navigation";
import { accountMarker } from "../../ledger/tree";
import { entitiesByUse } from "../../ledger/entities";
import { keyOfTag, primaryOfKey, tagsByUse, textOfKey } from "../../ledger/tags";
import { clear, createDiv, createEl, createSpan } from "../dom";
import { chipField } from "./chips";
import { breakdownItems } from "./query/breakdown";
import { filterChip, tabStrip } from "./controls";
import { dateField, type DateNote } from "./pickers/date";
import { countedItems, type PickerItem } from "./pickers/items";
import type { TabConditions } from "./page";

interface ConditionPanel {
  readonly ledger: Hueke;
  readonly filters: Filters;
  /** The conditions offered, in this order. */
  readonly conditions: readonly Condition[];
  /** The first day of the week on the date picker's calendar. */
  readonly weekStart: Weekday;
  apply(filters: Filters): void;
  close(): void;
}

/**
 * The ledger's accounts as a tree for a picker, each with the marker of its type; obligation
 * accounts without the obligations under them.
 */
export function accountItems(ledger: Hueke): PickerItem[] {
  const item = (n: AccountNode): PickerItem => ({
    id: n.account,
    label: n.name,
    title: n.displayName === undefined ? n.account : `${n.account} · ${n.displayName}`,
    marker: n.type ?? "none",
    children: n.children.map(item),
  });
  return accountsWithoutObligations(ledger).map(item);
}

/** An entity for a picker: the display name, with `@id` at the end when it differs. */
function entityItem(e: { readonly id: string; readonly name: string }): PickerItem {
  return { id: e.id, label: e.name, title: e.id, ...(e.name !== e.id && { note: `@${e.id}` }) };
}

/**
 * The ledger's entities for a picker, those written most first, each with how often it is: the
 * picker is where an entity is chosen on the page, as the catalog lists them.
 */
export function entityItems(ledger: Hueke): PickerItem[] {
  return countedItems(entitiesByUse(ledger), entityItem, (e) => e.count);
}

/**
 * The ledger's plain tags, of the scope `tag`, and group ledgers' `shared:<name>`, for a picker,
 * those written most first, each with how often it is: as written, `#travel`, its value the key
 * Core reads, `tag:travel`. Primary tags are among them, marked, and found by `^travel` too.
 */
function tagItems(ledger: Hueke): PickerItem[] {
  return countedItems(
    tagsByUse(ledger).filter((x) => primaryOfKey(x.key) !== undefined),
    (x) => ({
      id: x.key,
      label: x.text,
      title: x.primary ? `${x.key} ^${primaryOfKey(x.key) ?? ""}` : x.key,
      ...(x.primary && { note: t("tag.primary") }),
    }),
    (x) => x.count,
  );
}

/**
 * The ledger's commodities for a picker, by code, with the display name and whether it is an item
 * faint beside it; the search finds the display name too.
 */
function commodityItems(ledger: Hueke): PickerItem[] {
  return catalog(ledger).commodities.map((c) => {
    const note = [c.displayName, c.item ? t("catalog.item") : undefined].filter(
      (x): x is string => x !== undefined,
    );
    return {
      id: c.id,
      label: c.id,
      ...(c.displayName !== undefined && { title: `${c.id} · ${c.displayName}` }),
      ...(note.length > 0 && { note: note.join(" · ") }),
    };
  });
}

export function conditionPanel(parent: HTMLElement, p: ConditionPanel): void {
  let draft = p.filters;
  const panel = createDiv(parent, { cls: "hueke-conditions" });
  const fields = createDiv(panel, { cls: "hueke-filters" });
  const label = (text: string, cls = ""): HTMLLabelElement => {
    const field = createEl(fields, "label", { cls: `hueke-field ${cls}` });
    createSpan(field, { text });
    return field;
  };
  // A picker's field is not a label: a click inside a label goes to its first control.
  const group = (text: string, cls = ""): HTMLElement => {
    const field = createDiv(fields, {
      cls: `hueke-field hueke-picker-field-wrap ${cls}`,
      attr: { role: "group", "aria-label": text },
    });
    createSpan(field, { cls: "hueke-field-label", text });
    return field;
  };
  const picker = (
    text: string,
    items: readonly PickerItem[],
    value: string,
    set: (value: string) => void,
    how: {
      readonly nested?: boolean;
      readonly label?: (id: string) => string;
      readonly marker?: (id: string) => string;
      /** A value as the list has it, from how it was written before. */
      readonly key?: (value: string) => string;
      /** One a line, as for breakdown names, which may hold a comma; else comma-separated. */
      readonly lines?: boolean;
    } = {},
  ): void => {
    const { key = (v: string) => v, lines: perLine, ...chip } = how;
    chipField(group(text), {
      ...chip,
      items,
      selected: (perLine ? lines(value) : list(value)).map(key),
      // The condition's name is before it.
      add: t("picker.choose"),
      create: false,
      sheet: text,
      onChange: (selected) => {
        set(selected.join(perLine ? "\n" : ","));
      },
    });
  };
  /** What shows each time field's line again, for when the axis changes. */
  const notes: (() => void)[] = [];
  // A date field marks where the ledger has transactions, and says under it what the time finds
  // on its own, on the axis chosen in the panel.
  const date = (
    parent: HTMLElement,
    time: TimeCondition,
    placeholder: string,
    set: (value: string) => void,
  ): HTMLInputElement =>
    dateField(parent, {
      value: time.text,
      placeholder,
      weekStart: p.weekStart,
      label: t(time.ranged ? "filter.period" : "filter.at"),
      range: time.ranged,
      quick: () => quickTimes(p.ledger, today()).map((q) => [t(`date.${q.key}`), q.value] as const),
      marked: datesWithTransactions(p.ledger),
      note: (text) => timeNote(checkTime(p.ledger, { ...time, text }, draft.axis)),
      noteRefresher: (refresh) => {
        notes.push(refresh);
      },
      onInput: set,
    });
  const select = (
    parent: HTMLElement,
    value: string,
    options: readonly (readonly [string, string])[],
    set: (value: string) => void,
  ): void => {
    const e = createEl(parent, "select", { cls: "dropdown" });
    for (const [v, shown] of options) createEl(e, "option", { value: v, text: shown });
    e.value = value;
    e.addEventListener("change", () => {
      set(e.value);
    });
  };
  const check = (parent: HTMLElement, value: boolean, set: (value: boolean) => void): void => {
    const input = createEl(parent, "input", { type: "checkbox" });
    input.checked = value;
    input.addEventListener("change", () => {
      set(input.checked);
    });
  };

  for (const c of p.conditions)
    switch (c) {
      case "accounts":
        picker(
          t("filter.accounts"),
          accountItems(p.ledger),
          draft.accounts,
          (v) => {
            draft = { ...draft, accounts: v };
          },
          // An obligation, such as from its repayment history, is not in the list.
          {
            nested: true,
            label: (id) => accountLabel(p.ledger, id),
            marker: (id) => accountMarker(p.ledger, id),
          },
        );
        break;
      case "commodity":
        picker(t("page.commodity"), commodityItems(p.ledger), draft.commodity, (v) => {
          draft = { ...draft, commodity: v };
        });
        break;
      case "involves": {
        // Only the transactions that have every commodity chosen, such as exchanges.
        const field = createEl(fields, "label", { cls: "hueke-field hueke-toggle" });
        check(field, draft.involves, (v) => {
          draft = { ...draft, involves: v };
        });
        createSpan(field, { text: t("filter.involves") });
        break;
      }
      case "time": {
        // A date as of which or a period, as tabs, and one field for either; the text stays when
        // the tab changes.
        let time = timeCondition(draft);
        const field = group(t("filter.time"), "hueke-time");
        const body = createDiv(field, { cls: "hueke-time-body" });
        const draw = (focus: boolean): void => {
          clear(body);
          tabStrip(
            body,
            [
              ["at", t("filter.at")],
              ["period", t("filter.period")],
            ],
            time.ranged ? "period" : "at",
            (v) => {
              time = { ...time, ranged: v === "period" };
              draft = withTime(draft, time);
              draw(true);
            },
          );
          const input = date(body, time, time.ranged ? "2026-10..2026-12" : "2026-10-31", (v) => {
            time = { ...time, text: v };
            draft = withTime(draft, time);
          });
          if (focus) input.focus();
        };
        draw(false);
        break;
      }
      case "at":
        date(
          group(t("filter.at"), "hueke-time"),
          { ranged: false, text: draft.at },
          today(),
          (v) => {
            draft = { ...draft, at: v };
          },
        );
        break;
      case "axis":
        select(
          label(t("filter.axis")),
          draft.axis,
          [["", t("axis.default")], ...AXES.map((a) => [a, t(`axis.${a}`)] as const)],
          (v) => {
            draft = { ...draft, axis: AXES.find((a) => a === v) ?? "" };
            // What a time finds depends on the axis.
            for (const refresh of notes) refresh();
          },
        );
        break;
      case "who":
        picker(t("filter.who"), entityItems(p.ledger), draft.who, (v) => {
          draft = { ...draft, who: v };
        });
        break;
      case "tag":
        picker(
          t("filter.tag"),
          tagItems(p.ledger),
          draft.tag,
          (v) => {
            draft = { ...draft, tag: v };
          },
          // Tags written by hand before, such as `#travel`, become the keys the list has.
          { label: textOfKey, key: keyOfTag },
        );
        break;
      case "breakdown":
        picker(
          t("filter.breakdown"),
          breakdownItems(p.ledger),
          draft.breakdown,
          (v) => {
            draft = { ...draft, breakdown: v };
          },
          { lines: true },
        );
        break;
      case "all":
      case "names": {
        const field = createEl(fields, "label", { cls: "hueke-field hueke-toggle" });
        check(field, draft[c], (v) => {
          draft = { ...draft, [c]: v };
        });
        createSpan(field, { text: t(`filter.${c}`) });
        break;
      }
    }

  const buttons = createDiv(panel, { cls: "hueke-conditions-buttons" });
  const cancel = createEl(buttons, "button", { text: t("filter.cancel") });
  cancel.addEventListener("click", () => {
    p.close();
  });
  const apply = createEl(buttons, "button", { cls: "mod-cta", text: t("filter.apply") });
  apply.addEventListener("click", () => {
    p.apply(draft);
  });
  panel.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      p.close();
    } else if (e.key === "Enter" && (e.target as Element).matches("input")) {
      e.preventDefault();
      p.apply(draft);
    }
  });
  // The first control: a chip, which opens its list once pressed, or a field.
  panel.querySelector<HTMLElement>("input, select, .hueke-chip-edit")?.focus();
}

/** The conditions set, as chips with × that removes each. */
export function conditionChips(
  parent: HTMLElement,
  ledger: Hueke,
  f: Filters,
  conditions: readonly Condition[],
  onChange: (filters: Filters) => void,
): void {
  for (const c of conditions) {
    // "Every one of them" shows in the commodities' chip, as `TWD ⇄ JPY`.
    if (c === "involves" || !isSet(f, c)) continue;
    filterChip(parent, chipText(ledger, f, c), () => {
      onChange(withoutCondition(f, c));
    });
  }
}

function chipText(ledger: Hueke, f: Filters, c: Condition): string {
  switch (c) {
    case "accounts":
      return `${t("filter.accounts")}: ${list(f.accounts)
        .map((a) => accountLabel(ledger, a))
        .join(", ")}`;
    case "commodity":
      return `${t("page.commodity")}: ${commoditiesText(f)}`;
    case "time":
      return f.period.trim() !== ""
        ? `${t("filter.period")}: ${f.period}`
        : `${t("filter.at")}: ${f.at}`;
    case "at":
      return `${t("filter.at")}: ${f.at}`;
    case "axis":
      return `${t("filter.axis")}: ${f.axis === "" ? "" : t(`axis.${f.axis}`)}`;
    case "who":
      return `${t("filter.who")}: ${f.who}`;
    case "tag":
      return `${t("filter.tag")}: ${list(f.tag).map(keyOfTag).map(textOfKey).join(", ")}`;
    case "breakdown":
      return `${t("filter.breakdown")}: ${lines(f.breakdown).join(", ")}`;
    case "involves":
    case "all":
    case "names":
      return t(`filter.${c}`);
  }
}

/** The commodities chosen: `TWD, JPY`; `TWD ⇄ JPY` when a transaction must have them all. */
export function commoditiesText(f: Filters): string {
  return list(f.commodity).join(f.involves ? " ⇄ " : ", ");
}

/**
 * An account as the interface writes it: an obligation as its repayment history (`accountText`).
 */
function accountLabel(ledger: Hueke, account: string): string {
  return accountText(ledger, account, t("obligation.history"));
}

/** Conditions a tab only keeps: `get` gives back what `set` was last given, at first none. */
export function keptConditions(offered: readonly Condition[]): TabConditions {
  let filters = NO_FILTERS;
  return {
    offered,
    get: () => filters,
    set: (f) => {
      filters = f;
    },
  };
}

/** The line under a time field for what Core made of the time; none for an empty one. */
function timeNote(check: TimeCheck | undefined): DateNote | undefined {
  if (check === undefined) return undefined;
  return check.ok
    ? { text: t("transactions.count", { count: check.count }), error: false }
    : { text: t("time.invalid"), error: true, title: check.message };
}

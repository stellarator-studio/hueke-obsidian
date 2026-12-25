// The custom reports, a view of the overview: pick a saved report or make one, edit its grouping
// and how it is shown above the result, and its accounts and filters as the tab's conditions; see
// the result as a table or a bar chart. Definitions are saved in the settings; edits wait for
// "Save".

import type { Amount } from "@hueke/hueke";
import { t } from "../../../i18n";
import { NO_FILTERS, type Condition, type Filters } from "../../../ledger/filters";
import { shownName } from "../../../ledger/format";
import {
  GROUP_KEYS,
  newReport,
  runReport,
  type Display,
  type Measure,
  type ReportDefinition,
  type ReportResult,
} from "../../../ledger/reports";
import { metadataName } from "../../../ledger/metadata";
import { savedObject, savedText } from "../../../ledger/saved";
import type { Host } from "../../host";
import { barChart } from "../charts/bars";
import { menuField } from "../chips";
import { amountText, button, table, textField } from "../controls";
import type { PageContext, PageTab, TabConditions } from "../context";
import { createDiv, createEl } from "../../dom";

const NONE = "";
const OTHER = "meta:";

/** A report's accounts and filters, as the tab's conditions set them. */
const CONDITIONS: readonly Condition[] = ["accounts", "time", "axis", "who", "tag", "names"];

export interface ReportsState {
  readonly report: string;
}

/** A grouping's name; a period length is named as the period controls name it. */
function groupName(k: (typeof GROUP_KEYS)[number]): string {
  switch (k) {
    case "day":
    case "week":
    case "month":
    case "quarter":
    case "year":
      return t(`bucket.${k}`);
    default:
      return t(`groupKey.${k}`);
  }
}

export class ReportsTab implements PageTab<ReportsState> {
  #id = "";
  /** The definition being edited; saved only on request. */
  #draft: ReportDefinition | undefined;

  readonly #host: Host;

  constructor(host: Host) {
    this.#host = host;
  }

  readonly conditions: TabConditions = {
    offered: CONDITIONS,
    get: () => {
      const current = this.#current();
      // A definition with no accounts of its own runs on its filters' accounts (`runReport`).
      return current
        ? { ...current.filters, accounts: current.accounts || current.filters.accounts }
        : NO_FILTERS;
    },
    set: (filters: Filters) => {
      const current = this.#current();
      if (current)
        this.#draft = {
          ...current,
          accounts: filters.accounts,
          filters: { ...filters, accounts: "" },
        };
    },
  };

  parse(state: unknown): ReportsState {
    return { report: savedText(savedObject(state), "report", "") };
  }

  save(): ReportsState {
    return { report: this.#id };
  }

  restore(state: ReportsState): void {
    if (state.report !== this.#id) this.#draft = undefined;
    this.#id = state.report;
  }

  #saved(): readonly ReportDefinition[] {
    return this.#host.settings().reports;
  }

  #current(): ReportDefinition | undefined {
    this.#draft ??= this.#saved().find((r) => r.id === this.#id) ?? this.#saved()[0];
    // Falling back to the first, the tab is on it, so a saved state reopens that one.
    if (this.#draft) this.#id = this.#draft.id;
    return this.#draft;
  }

  async #save(reports: readonly ReportDefinition[]): Promise<void> {
    this.#draft = undefined;
    await this.#host.update({ reports }, false);
  }

  /** The choice of report, its buttons, and the grouping and display of the one shown. */
  #form(c: PageContext, el: HTMLElement): void {
    const top = createDiv(el, { cls: "hueke-filters" });
    const saved = this.#saved();
    const current = this.#current();
    if (saved.length > 0)
      menuField(top, this.#host, {
        choices: saved.map((r) => ({ value: r.id, title: r.name })),
        value: current?.id ?? "",
        field: t("reports.report"),
        onChange: (id) => {
          this.#id = id;
          this.#draft = undefined;
          c.redraw();
        },
      });
    button(top, t("reports.new"), () => {
      const report = newReport(
        `r${Date.now().toString(36)}`,
        t("reports.untitled", { n: saved.length + 1 }),
      );
      this.#id = report.id;
      void this.#save([...saved, report]);
    });
    if (!current) return;

    const set = (change: Partial<ReportDefinition>): void => {
      this.#draft = { ...current, ...change };
      c.redraw();
    };
    button(top, t("reports.save"), () => {
      void this.#save(saved.map((r) => (r.id === current.id ? current : r)));
    }).classList.add("mod-cta");
    button(top, t("reports.delete"), () => {
      this.#id = "";
      void this.#save(saved.filter((r) => r.id !== current.id));
    }).classList.add("mod-warning");

    const grouping = createDiv(el, { cls: "hueke-filters" });
    textField(grouping, t("reports.name"), current.name, "", (name) => {
      set({ name: name.trim() || current.name });
    });
    const keys = [
      { value: NONE, title: "—" },
      ...GROUP_KEYS.map((k) => ({ value: k, title: groupName(k) })),
      { value: OTHER, title: t("groupKey.meta") },
    ];
    for (const i of [0, 1]) {
      const key = current.groupBy[i] ?? NONE;
      const isMeta = key.startsWith(OTHER);
      menuField(grouping, this.#host, {
        choices: keys,
        value: isMeta ? OTHER : key,
        field: t(i === 0 ? "reports.groupBy" : "reports.thenBy"),
        onChange: (v) => {
          set({ groupBy: withKey(current.groupBy, i, v === OTHER ? "meta:key" : v) });
        },
      });
      if (isMeta)
        textField(grouping, t("reports.metaKey"), key.slice(OTHER.length), "place", (v) => {
          set({
            groupBy: withKey(current.groupBy, i, v.trim() === "" ? NONE : `meta:${v.trim()}`),
          });
        }).classList.add("hueke-narrow");
    }
    menuField<Measure>(grouping, this.#host, {
      choices: [
        { value: "sum", title: t("measure.sum") },
        { value: "count", title: t("measure.count") },
      ],
      value: current.measure,
      field: t("reports.measure"),
      onChange: (measure) => {
        set({ measure });
      },
    });
    menuField<Display>(grouping, this.#host, {
      choices: [
        { value: "table", title: t("display.table") },
        { value: "bar", title: t("display.bar") },
      ],
      value: current.display,
      field: t("reports.display"),
      onChange: (display) => {
        set({ display });
      },
    });
    if (this.#draft !== saved.find((r) => r.id === current.id))
      createDiv(el, { cls: "hueke-note", text: t("reports.unsaved") });
  }

  render(c: PageContext, el: HTMLElement): void {
    const { ledger, show } = c;
    this.#form(c, el);
    const report = this.#current();
    if (!report) {
      createDiv(el, { cls: "hueke-empty", text: t("reports.none") });
      return;
    }
    const result = runReport(ledger, report);
    if (result.rows.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
      return;
    }
    const name = shownName(ledger, report.filters.names);
    const label = (key: string, value: string | null): string => {
      if (value === null) return t("reports.noneGroup");
      if (key === "account") return name.account(value);
      if (key === "entity") return name.entity(value);
      return value;
    };
    // Amounts are shown with an account's signs only when the rows are by account.
    const by = result.keys.indexOf("account");
    const accountOf = (key: readonly (string | null)[]): string | undefined =>
      by < 0 ? undefined : (key[by] ?? undefined);
    const amount = (a: Amount): string => show.amount(a);
    if (report.display === "bar") chart(el, result, report.measure, label, amount);
    const headers = [
      ...result.keys.map((k) => {
        const known = GROUP_KEYS.find((g) => g === k);
        if (known) return groupName(known);
        return k.startsWith(OTHER) ? metadataName(ledger, ledger.root, k.slice(OTHER.length)) : k;
      }),
      report.measure === "count" ? t("measure.count") : t("measure.sum"),
    ];
    const body = table(el, headers, "", [headers.length - 1]);
    for (const r of result.rows) {
      const row = createEl(body, "tr");
      r.key.forEach((v, i) => createEl(row, "td", { text: label(result.keys[i] ?? "", v) }));
      const td = createEl(row, "td", { cls: "hueke-amount" });
      if (report.measure === "count") td.textContent = String(r.count);
      else
        r.amounts.forEach((a, i) => {
          if (i > 0) createEl(td, "br");
          amountText(td, show, a, accountOf(r.key));
        });
    }
  }
}

/** A bar per row of the first group key: counts, or sums in the most common commodity. */
function chart(
  el: HTMLElement,
  result: ReportResult,
  measure: Measure,
  label: (key: string, value: string | null) => string,
  amount: (a: Amount) => string,
): void {
  const keys = result.keys;
  const labelOf = (key: readonly (string | null)[]): string =>
    key.map((v, i) => label(keys[i] ?? "", v)).join(" · ") || t("measure.sum");
  if (measure === "count") {
    barChart(
      el,
      [{ name: t("measure.count"), cls: "hueke-bar-income" }],
      result.rows.map((r) => ({
        label: labelOf(r.key),
        values: [String(r.count)],
        titles: [String(r.count)],
      })),
    );
    return;
  }
  const seen = new Map<string, number>();
  for (const r of result.rows)
    for (const a of r.amounts) seen.set(a.commodity, (seen.get(a.commodity) ?? 0) + 1);
  const commodity = [...seen].sort((x, y) => y[1] - x[1])[0]?.[0];
  if (commodity === undefined) return;
  barChart(
    el,
    [{ name: commodity, cls: "hueke-bar-income" }],
    result.rows.map((r) => {
      const value = r.amounts.find((a) => a.commodity === commodity)?.value;
      return {
        label: labelOf(r.key),
        values: [value],
        titles: [amount({ value: value ?? "0", commodity })],
      };
    }),
  );
}

function withKey(keys: readonly string[], i: number, key: string): string[] {
  const next = [keys[0] ?? NONE, keys[1] ?? NONE];
  next[i] = key;
  return next.filter((k) => k !== NONE);
}

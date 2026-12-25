// The form of a schedule or an installment plan: the same for a new one and to change one, from a
// period on or from the start.

import { Hueke, parse } from "@hueke/hueke";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../srcs/i18n";
import type { RuleSeed } from "../../srcs/ui/host";
import { PlanningTab } from "../../srcs/ui/views/planning";
import { RuleForm } from "../../srcs/ui/views/forms/rule";
import { after, contextOf, DECLARATIONS, settle, surface, type FakeElement } from "../helpers";

const TODAY = "2026-12-10";
const TEXT = `${DECLARATIONS}
schedule %rent "Rent"
    from 2026-10-05
    every 1 month
    skip 2027-02
    Expenses:Housing   15000 NTD
    Bank:Checking

2026-10-01 "Scooter"
    Assets:Scooter     60000 NTD
    Liabilities:Loan  -60000 NTD  #installment:scooter

installment %scooter "Scooter"
    principal 60000 NTD
    count 12
    method amortized
    rate 6%
    from 2026-11-15
    every 1 month
    override n7..n12 rate 4.8%
    Liabilities:Loan    amount
    Expenses:Interest   interest
    Bank:Checking
`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00+08:00`) });
});
afterEach(() => {
  vi.useRealTimers();
});

function open(seed: RuleSeed) {
  const hueke = new Hueke({ now: TODAY });
  hueke.load("main.hueke", parse("main.hueke", TEXT));
  hueke.init("main.hueke");
  const context = contextOf(hueke, { settings: { flipIncomeExpense: false } });
  const form = new RuleForm(seed);
  let el: FakeElement;
  const draw = (): void => {
    const s = surface();
    el = s.el;
    form.render(context.c, s.html);
  };
  context.redrawWith(draw);
  draw();
  const input = (label: string): FakeElement => {
    const found = el.tags("input").find((x) => x.getAttribute("aria-label") === label);
    if (!found) throw new Error(`no field ${label}`);
    return found;
  };
  const press = (chip: string): void => {
    const found = [...el.all("hueke-chip-edit"), ...el.all("hueke-chip")].find((x) =>
      x.textContent.includes(chip),
    );
    if (!found) throw new Error(`no chip ${chip}`);
    found.fire("click");
  };
  return {
    ...context,
    form,
    input,
    text: () => el.textContent,
    labels: () => el.all("hueke-form-label").map((x) => x.textContent),
    hint: () => el.one("hueke-form-hint").textContent,
    preview: () => el.one("hueke-form-preview").textContent,
    /** Presses a chip that says so, then the entry of the menu it opens. */
    choose: (chip: string, entry: string): void => {
      press(chip);
      const item = context.menus.at(-1)?.find((m) => m.title === entry);
      if (!item) throw new Error(`no entry ${entry}`);
      item.onClick();
    },
    press,
    /** Takes a chip out of the form. */
    remove: (chip: string): void => {
      const found = el.all("hueke-chip").find((x) => x.textContent.includes(chip));
      const button = found?.all("hueke-chip-remove")[0];
      if (!button) throw new Error(`no chip to remove ${chip}`);
      button.fire("click");
    },
    write: async (): Promise<string> => {
      const button = el.tags("button").find((b) => b.textContent === t("form.write"));
      button?.fire("click");
      await settle();
      return after(context.written[0]?.edits ?? [], "main.hueke") ?? "";
    },
  };
}

const since = (n: string, period: string): string => t("ruleForm.from", { n, period });

describe("the form to change a rule", () => {
  it("starts from the next period, with what the rule says there", () => {
    const { form, text, input } = open({ kind: "schedule", id: "rent" });
    expect(form.title()).toBe(t("ruleForm.edit.schedule"));
    expect(text()).toContain(since("4", "2027-01"));
    expect(input(t("ruleForm.first")).value).toBe("2027-01-05");
    expect(input(t("form.description")).value).toBe("Rent");
  });

  it("writes another day as a segment, and closes", async () => {
    const { input, write, counts } = open({ kind: "schedule", id: "rent" });
    input(t("ruleForm.first")).type("2027-01-10");
    expect(await write()).toContain("    from 2027-01-10\n    every 1 month\n    skip 2027-02\n");
    expect(counts.closed).toBe(1);
  });

  it("from the start, shows how it was first set, and says which past periods follow", () => {
    const { choose, input, hint } = open({ kind: "schedule", id: "rent" });
    input(t("form.description")).type("Flat");
    choose(since("4", "2027-01"), t("ruleForm.whole"));
    expect(input(t("ruleForm.first")).value).toBe("2026-10-05");
    // What was typed before stays.
    expect(input(t("form.description")).value).toBe("Flat");
    expect(hint()).toBe(t("ruleForm.posted", { count: "3" }));
  });

  it("asks for a plan's principal and count only from the start", () => {
    const { labels, choose, input, preview } = open({ kind: "installment", id: "scooter" });
    expect(labels()).not.toContain(t("ruleFact.principal"));
    input(t("ruleForm.rate")).type("5");
    expect(preview()).toContain("override n2..n12 rate 5%");
    choose(since("2", "2026-12"), t("ruleForm.whole"));
    expect(labels()).toContain(t("ruleFact.principal"));
    expect(preview()).toContain("    rate 5%");
  });

  it("shows the rate of the period chosen", () => {
    const { choose, input } = open({ kind: "installment", id: "scooter" });
    expect(input(t("ruleForm.rate")).value).toBe("6%");
    choose(since("2", "2026-12"), since("8", "2027-06"));
    expect(input(t("ruleForm.rate")).value).toBe("4.8%");
  });

  it("says when the ledger no longer has it", () => {
    expect(open({ kind: "schedule", id: "gone" }).text()).toContain(t("rule.gone"));
  });
});

describe("the form of a new rule", () => {
  it("is the same form, empty, from a month from now", () => {
    const { form, input, labels } = open({ kind: "schedule" });
    expect(form.title()).toBe(t("ruleForm.new.schedule"));
    expect(input(t("ruleForm.first")).value).toBe("2027-01-10");
    expect(labels()).not.toContain(t("ruleForm.since"));
  });

  it("names it by its description until an ID is typed", () => {
    const { input } = open({ kind: "schedule" });
    input(t("form.description")).type("Home net");
    expect(input(t("transaction.id")).value).toBe("Home-net");
    input(t("transaction.id")).type("net");
    input(t("form.description")).type("Internet");
    expect(input(t("transaction.id")).value).toBe("net");
  });

  it("says that periods in the past are recorded at once", () => {
    const { input, hint } = open({ kind: "schedule" });
    input(t("ruleForm.first")).type("2026-09-10");
    expect(hint()).toBe(t("ruleForm.past", { date: "2026-09-10" }));
  });
});

const period = (n: string, date: string): string => `${t("rule.number", { n })} · ${date}`;

describe("exceptions of a rule in the ledger", () => {
  it("are offered once, and again when taken out of the form", () => {
    const { choose, menus, press, remove } = open({ kind: "schedule", id: "rent" });
    const offered = (): (string | undefined)[] => {
      press(t("ruleForm.skip"));
      return menus.at(-1)?.map((m) => m.title) ?? [];
    };
    // February is skipped in the ledger.
    expect(offered()).not.toContain(period("5", "2027-02-05"));
    choose(t("ruleForm.skip"), period("6", "2027-03-05"));
    expect(offered()).not.toContain(period("6", "2027-03-05"));
    remove("2027-02");
    expect(offered()).toContain(period("5", "2027-02-05"));
  });
});

describe("exceptions of a new rule", () => {
  it("are chosen from the periods its days give, before the rest is filled in", () => {
    const { choose, menus, input, text } = open({ kind: "schedule" });
    choose(t("ruleForm.skip"), period("2", "2027-02-10"));
    expect(text()).toContain(
      t("ruleFact.change", { periods: "2027-02", change: t("period.skipped") }),
    );
    input(t("ruleForm.first")).type("2027-03-31");
    choose(t("ruleForm.skip"), period("2", "2027-04-30"));
    // Those taken are not offered again.
    choose(t("ruleForm.skip"), period("3", "2027-05-31"));
    expect(menus.at(-1)?.map((m) => m.title)).not.toContain(period("2", "2027-04-30"));
  });

  it("of a plan are by number, once it says how many", () => {
    const { choose, input, menus, press, text } = open({ kind: "installment" });
    press(t("ruleForm.skip"));
    expect(menus).toEqual([]);
    expect(text()).toContain(t("ruleForm.noPeriods"));
    input(t("ruleForm.count")).type("3");
    choose(t("ruleForm.skip"), period("3", "2027-03-10"));
    expect(text()).not.toContain(t("ruleForm.noPeriods"));
    expect(text()).toContain(
      t("ruleFact.change", {
        periods: t("rule.number", { n: "3" }),
        change: t("period.skipped"),
      }),
    );
  });
});

describe("the planning tab", () => {
  it("opens the form for a new rule from the list", () => {
    const hueke = new Hueke({ now: TODAY });
    hueke.load("main.hueke", parse("main.hueke", TEXT));
    hueke.init("main.hueke");
    const { el, html } = surface();
    const { c, popups } = contextOf(hueke);
    const tab = new PlanningTab();
    tab.restore(tab.parse({ view: "rules" }));
    tab.render(c, html);
    for (const add of el.all("hueke-rule-new")) add.fire("click");
    expect(popups).toEqual([
      { kind: "ruleForm", seed: { kind: "schedule" } },
      { kind: "ruleForm", seed: { kind: "installment" } },
    ]);
  });
});

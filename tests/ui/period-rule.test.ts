// The form of a period of a schedule or an installment plan: what its rule says over it, and what
// the form holds otherwise, with the way back. And the chip of such a transaction.

import { Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { transactionIndex } from "../../srcs/ledger/memo";
import { TransactionForm } from "../../srcs/ui/views/forms/transaction";
import { transactionCard } from "../../srcs/ui/views/feed";
import { TransactionDetails } from "../../srcs/ui/views/transaction";
import { after, contextOf, DECLARATIONS, settle, surface, type FakeElement } from "../helpers";

const TEXT = `${DECLARATIONS}
schedule %rent "Rent" @landlord #home
    from 2026-10-05
    every 1 month
    Expenses:Housing   15000 NTD
    Bank:Checking

2026-11-06 %rent/2026-11 "Rent and repairs" @NAT
    Expenses:Housing   15800 NTD
    Bank:Checking

2026-12-09 %lunch "Lunch"
    Expenses:Food   120 NTD
    Assets:Cash
`;

function load(text = TEXT): Hueke {
  const hueke = new Hueke({ now: "2026-12-10" });
  hueke.load("main.hueke", parse("main.hueke", text));
  hueke.init("main.hueke");
  return hueke;
}

function editing(id: string, text = TEXT) {
  const context = contextOf(load(text), { settings: { flipIncomeExpense: false } });
  const form = new TransactionForm({ mode: "edit", id });
  let el: FakeElement;
  const draw = (): void => {
    const s = surface();
    el = s.el;
    form.render(context.c, s.html);
  };
  context.redrawWith(draw);
  draw();
  const press = (within: FakeElement, label: string): void => {
    const found = [...within.all("hueke-link"), ...within.tags("button")].find(
      (x) => x.textContent === label,
    );
    if (!found) throw new Error(`nothing says ${label}`);
    found.fire("click");
  };
  return {
    ...context,
    rule: () => el.all("hueke-form-rule")[0],
    foot: () => el.one("hueke-form-rule-foot").textContent,
    /** What is said under the fields that differ. */
    notes: () =>
      el
        .all("hueke-form-was")
        .map((x) => x.textContent)
        .filter((x) => x !== ""),
    preview: () => el.one("hueke-form-preview").textContent,
    /** Presses the way back under the field whose note starts so. */
    follow: (was: string) => {
      const note = el
        .all("hueke-form-was")
        .find((x) => x.textContent.startsWith(t("rule.was", { value: was })));
      if (!note) throw new Error(`no note of ${was}`);
      press(note, t("rule.follow"));
    },
    followAll: () => {
      press(el.one("hueke-form-rule-foot"), t("rule.followAll"));
    },
    write: async () => {
      press(el.one("hueke-form-buttons"), t("form.write"));
      await settle();
    },
  };
}

const was = (value: string): string => `${t("rule.was", { value })}${t("rule.follow")}`;

describe("the form of a period", () => {
  it("shows what the rule says, and that nothing differs from it", () => {
    const form = editing("rent/2026-12");
    const text = form.rule()?.textContent ?? "";
    for (const part of ["Rent", "2026-12-05", "Expenses:Housing", "15,000 NTD", "-15,000 NTD"])
      expect(text).toContain(part);
    expect(form.foot()).toBe(t("rule.same"));
    expect(form.notes()).toEqual([]);
    expect(form.preview()).toBe("2026-12-05 %rent/2026-12");
  });

  it("says under each field that differs what the rule says", () => {
    const form = editing("rent/2026-11");
    expect(form.notes()).toEqual([
      was("Rent"),
      was("2026-11-05"),
      was("@landlord"),
      was("#home"),
      was("15,000 NTD"),
    ]);
    for (const name of [
      t("form.description"),
      t("transaction.time"),
      t("transaction.entities"),
      t("transaction.tags"),
      t("col.amount"),
    ])
      expect(form.foot()).toContain(name);
  });

  it("goes back to the rule for one field, then for all of them", () => {
    const form = editing("rent/2026-11");
    form.follow("15,000 NTD");
    expect(form.notes()).not.toContain(was("15,000 NTD"));
    expect(form.notes()).toContain(was("Rent"));
    form.followAll();
    expect(form.notes()).toEqual([]);
    expect(form.foot()).toBe(t("rule.same"));
    expect(form.preview()).toBe("2026-11-05 %rent/2026-11");
  });

  it("counts an account the rule has not, and one that is missing", () => {
    const form = editing(
      "rent/2026-11",
      TEXT.replace("15800 NTD\n    Bank:Checking", "15000 NTD\n    Assets:Cash"),
    );
    expect(form.foot()).toContain("Bank:Checking");
    expect(form.foot()).toContain("Assets:Cash");
    form.followAll();
    expect(form.foot()).toBe(t("rule.same"));
  });

  it("writes a period Core posted with only what differs", async () => {
    const form = editing("rent/2026-12");
    await form.write();
    expect(after(form.written[0]?.edits ?? [], "main.hueke")).toContain(
      "\n2026-12-05 %rent/2026-12\n",
    );
  });

  it("has no rule for any other transaction", () => {
    expect(editing("lunch").rule()).toBeUndefined();
  });
});

describe("the chip of a period", () => {
  it("is on its card, dashed while nothing is written for it", () => {
    const { c } = contextOf(load());
    const chip = (id: string) => {
      const tx = transactionIndex(c.ledger).get(id);
      if (!tx) throw new Error(`no ${id}`);
      const { el, html } = surface();
      transactionCard(c, html, tx);
      const [found] = el.all("hueke-kind-period");
      return found && [found.textContent, found.classList.contains("is-posted")];
    };
    expect(chip("rent/2026-12")).toEqual([t("period.schedule"), true]);
    expect(chip("rent/2026-11")).toEqual([t("period.schedule"), false]);
    expect(chip("lunch")).toBeUndefined();
  });

  it("opens the schedule from the transaction's details", () => {
    const { c, opened } = contextOf(load());
    const { el, html } = surface();
    new TransactionDetails("rent/2026-12").render(c, html);
    el.one("hueke-kind-period").fire("click");
    expect(opened).toEqual([{ tab: "planning", rule: "rent" }]);
  });
});

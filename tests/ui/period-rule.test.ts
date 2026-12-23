// The chip of a transaction that is a period of a schedule or an installment plan.

import { Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { transactionIndex } from "../../srcs/ledger/memo";
import { transactionCard } from "../../srcs/ui/views/feed";
import { TransactionDetails } from "../../srcs/ui/views/transaction";
import { contextOf, DECLARATIONS, surface } from "../helpers";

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

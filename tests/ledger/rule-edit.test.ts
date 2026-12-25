// What the form of a schedule or an installment plan writes: a new one; and a change, from a period
// on or from the start, with what is written of a period still of that period.

import { check, Hueke, parse, periods } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { findRule } from "../../srcs/ledger/period-list";
import { applyPatches } from "../../srcs/ledger/patch";
import {
  addedRule,
  changeable,
  changedRule,
  newRule,
  ruleDraft,
  type RuleDraft,
  type RuleEdit,
} from "../../srcs/ledger/rule-edit";
import { DECLARATIONS } from "../helpers";

const AT = "2026-12-10";
const WORDS = { unreadable: "unreadable", noAccount: "no account" };

function load(text: string): Hueke {
  const hueke = new Hueke({ now: AT });
  hueke.load("main.hueke", parse("main.hueke", `${DECLARATIONS}\n${text}`));
  hueke.init("main.hueke");
  return hueke;
}

/** The ledger's text after the declarations, once the patches are applied. */
function after(ledger: Hueke, edit: RuleEdit | undefined): string {
  const base = ledger.data.get("main.hueke")?.text ?? "";
  const text = edit && applyPatches(base, base, edit.patches);
  if (text === undefined) throw new Error("nothing written");
  const now = text.slice(DECLARATIONS.length + 1);
  const bad = check(load(now)).filter((d) => d.severity !== "info");
  expect(bad.map((d) => `${d.code}: ${d.message}`)).toEqual([]);
  return now;
}

/** Changes a rule from its next period on, or from the start. */
function change(text: string, id: string, edit: (d: RuleDraft) => void, start = false): string {
  const ledger = load(text);
  const rule = findRule(ledger, id);
  if (!rule) throw new Error(`no rule ${id}`);
  const since = start ? undefined : changeable(ledger, rule, AT)[0]?.n;
  const was = ruleDraft(ledger, rule, AT, since);
  const now = ruleDraft(ledger, rule, AT, since);
  if (!was || !now) throw new Error("no draft");
  edit(now);
  return after(ledger, changedRule(ledger, id, was, now, AT, WORDS));
}

const RENT = `schedule %rent "Rent" @landlord #home
    from 2026-10-05
    every 1 month
    until 2027-06-30
    skip 2027-02
    override 2027-03 date 2027-03-08
    Expenses:Housing   15,000 NTD
    Bank:Checking
`;
const SCOOTER = `2026-10-01 "Scooter"
    Assets:Scooter     60000 NTD
    Liabilities:Loan  -60000 NTD  #installment:scooter

installment %scooter "Scooter"
    principal 60,000 NTD
    count 12
    method amortized
    rate 6%
    from 2026-11-15
    every 1 month
    override n7..n12 rate 4.8%
    override n5 date 2027-03-18
    Liabilities:Loan   amount
    Expenses:Interest  interest
    Bank:Checking
`;

describe("a new rule", () => {
  it("is written with what the form holds", () => {
    const ledger = load("");
    const d = newRule("schedule", "2027-01-10", "NTD");
    d.words.anchor = "net";
    d.words.entities = "HiNet";
    d.description = "Internet";
    d.automatic = false;
    const [first, second] = d.lines;
    if (first && second) {
      Object.assign(first, { account: "Expenses:Net", number: "599" });
      second.account = "Bank:Checking";
    }
    expect(after(ledger, addedRule(ledger, d, WORDS)).trim())
      .toBe(`schedule %net ! "Internet" @HiNet
    from 2027-01-10
    every 1 month
    Expenses:Net  599 NTD
    Bank:Checking`);
  });

  it("of a plan leaves out the lines of what it has not", () => {
    const ledger = load("");
    const d = newRule("installment", "2027-01-10", "NTD");
    d.words.anchor = "phone";
    d.count = "3";
    d.principal.number = "3000";
    const accounts = ["Liabilities:Plan", "", "", "Bank:Checking"];
    d.lines.forEach((l, i) => (l.account = accounts[i] ?? ""));
    const text = addedRule(ledger, d, WORDS).text;
    expect(text).toBe(`installment %phone
    principal 3,000 NTD
    count 3
    method zero-rate
    from 2027-01-10
    every 1 month
    Liabilities:Plan  amount
    Bank:Checking
`);
    d.method = "amortized";
    d.rate = "6";
    expect(() => addedRule(ledger, d, WORDS)).toThrow("no account");
    const interest = d.lines[1];
    if (interest) interest.account = "Expenses:Interest";
    expect(addedRule(ledger, d, WORDS).text).toContain("    rate 6%\n");
  });
});

describe("a schedule changed from its next period on", () => {
  const PAID = `
2026-11-05 * %rent/2026-11

2027-03-08 %rent/2027-03 "Paid ahead"
`;

  it("with another amount ends, and another goes on, each period still the same", () => {
    const now = change(RENT + PAID, "rent", (d) => {
      const [line] = d.lines;
      if (line) line.number = "16,000";
    });
    expect(now.trim()).toBe(`schedule %rent "Rent" @landlord #home
    from 2026-10-05
    every 1 month
    until 2026-12-05
    Expenses:Housing  15,000 NTD
    Bank:Checking

2026-11-05 * %rent/2026-11

2027-03-08 %rent-2/2027-03 "Paid ahead"

schedule %rent-2 "Rent" @landlord #home
    from 2027-01-05
    every 1 month
    until 2027-06-30
    skip 2027-02
    override 2027-03 date 2027-03-08
    Expenses:Housing  16,000 NTD
    Bank:Checking`);
  });

  it("leaves the comments before the next record there, once", () => {
    const now = change(`${RENT}\n; what was paid\n${PAID}`, "rent", (d) => {
      const [line] = d.lines;
      if (line) line.number = "16,000";
    });
    expect(now).toContain("    Bank:Checking\n\n; what was paid\n\n2026-11-05");
    expect(now.match(/what was paid/g)).toHaveLength(1);
  });

  it("splits a range at the change, and counts what is left", () => {
    const text = RENT.replace("until 2027-06-30", "count 9").replace("skip 2027-02", "skip n3..n5");
    const now = change(text, "rent", (d) => {
      const [line] = d.lines;
      if (line) line.account = "Expenses:Home";
    });
    expect(now).toContain("    until 2026-12-05\n    skip 2026-12\n");
    expect(now).toContain("    count 6\n    skip 2027-01..2027-02\n");
  });

  it("on the last of a month stays there", () => {
    const text = `schedule %gym
    from 2026-08-31
    every 1 month
    Expenses:Gym  999 NTD
    Bank:Checking
`;
    const ledger = load(text);
    const rule = findRule(ledger, "gym");
    if (!rule) throw new Error("no rule");
    const february = changeable(ledger, rule, AT).find((p) => p.label === "2027-02")?.n;
    const was = ruleDraft(ledger, rule, AT, february);
    const now = ruleDraft(ledger, rule, AT, february);
    if (!was || !now?.lines[0]) throw new Error("no draft");
    now.lines[0].number = "1099";
    const next = load(after(ledger, changedRule(ledger, "gym", was, now, AT, WORDS)));
    const dates = periods(next, { cycle: "gym-2", at: AT, range: "2027-02..2027-05" });
    expect(dates.map((p) => p.nominal)).toEqual([
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
    ]);
  });

  it("with another day goes on in a segment, and keeps its exceptions", () => {
    const now = change(RENT + PAID, "rent", (d) => (d.from = "2027-01-10"));
    expect(now).toContain("    every 1 month\n    from 2027-01-10\n    every 1 month\n    until");
    expect(now).toContain("skip 2027-02\n    override 2027-03 date 2027-03-08");
    expect(now).toContain("%rent/2027-03");
  });

  it("with another name or mark is changed in place", () => {
    const now = change(RENT, "rent", (d) => {
      d.description = "Flat";
      d.automatic = false;
      d.exceptions = d.exceptions.filter((x) => x.key !== "skip");
    });
    expect(now).toContain('schedule %rent ! "Flat" @landlord #home\n    from 2026-10-05');
    expect(now).not.toContain("skip");
    expect(now.match(/schedule/g)).toHaveLength(1);
  });
});

describe("a schedule whose amount already changes from a period on", () => {
  const RAISED = RENT.replace(
    "    Expenses:Housing",
    "    override 2026-12.. posting Expenses:Housing 15,500 NTD\n" +
      "    override 2027-04.. posting Expenses:Housing 17,000 NTD\n    Expenses:Housing",
  );

  it("fills the form with the amount in effect", () => {
    const ledger = load(RAISED);
    const rule = findRule(ledger, "rent");
    if (!rule) throw new Error("no rule");
    const since = changeable(ledger, rule, AT)[0]?.n;
    expect(ruleDraft(ledger, rule, AT, since)?.lines[0]?.number).toBe("15,500");
    expect(ruleDraft(ledger, rule, AT)?.lines[0]?.number).toBe("15,000");
  });

  it("ends with what it had, and goes on with the new amount until the one set for later", () => {
    const now = change(RAISED, "rent", (d) => {
      const [line] = d.lines;
      if (line) line.number = "16,000";
    });
    const [ended = "", begun = ""] = now.split("schedule %rent-2");
    expect(ended).toContain("override 2026-12 posting Expenses:Housing 15,500 NTD");
    expect(ended).not.toContain("17,000");
    expect(begun).toContain("Expenses:Housing  16,000 NTD");
    expect(begun).toContain("override 2027-04.. posting Expenses:Housing 17,000 NTD");
    expect(begun).not.toContain("15,500");
  });
});

describe("the amounts a schedule has in some periods", () => {
  const YEAR = RENT.replace(
    "    Expenses:Housing",
    "    override 2026-12..2027-05 posting Expenses:Housing 15,500 NTD\n" +
      "    override 2027-04.. posting Expenses:Housing 17,000 NTD\n    Expenses:Housing",
  );

  it("give way to the amount typed, until those set for later", () => {
    const now = change(YEAR, "rent", (d) => {
      const [line] = d.lines;
      expect(line?.number).toBe("15,500");
      if (line) line.number = "16,000";
    });
    const [, begun = ""] = now.split("schedule %rent-2");
    expect(begun).not.toContain("15,500");
    expect(begun).toContain("override 2027-04.. posting Expenses:Housing 17,000 NTD");
  });

  it.each([true, false])("go with a line to its new account (from the start: %s)", (start) => {
    const now = change(
      YEAR,
      "rent",
      (d) => {
        const [line] = d.lines;
        if (line) line.account = "Expenses:Food";
      },
      start,
    );
    const changed = start ? now : (now.split("schedule %rent-2")[1] ?? "");
    expect(changed).toContain("override 2027-04.. posting Expenses:Food 17,000 NTD");
    expect(changed).not.toContain("Expenses:Housing");
  });
});

describe("a schedule changed from the start", () => {
  it("has another amount for all", () => {
    const now = change(
      RENT,
      "rent",
      (d) => {
        const [line] = d.lines;
        if (line) line.number = "16000";
      },
      true,
    );
    expect(now).toContain("    Expenses:Housing  16,000 NTD\n");
    expect(now.match(/schedule/g)).toHaveLength(1);
  });

  it("starting earlier, names periods as before, not by numbers that moved", () => {
    const text = `${RENT.replace("skip 2027-02", "skip n5")}
2026-11-05 * %rent/n2 "November"
`;
    const now = change(text, "rent", (d) => (d.from = "2026-09-05"), true);
    expect(now).toContain("    from 2026-09-05\n");
    expect(now).toContain("    skip 2027-02\n");
    expect(now).toContain('%rent/2026-11 "November"');
  });
});

describe("a plan changed from its next period on", () => {
  it("has another rate until one set for later, and keeps what is for one period", () => {
    const now = change(SCOOTER, "scooter", (d) => (d.rate = "5"));
    expect(now).toContain(`    rate 6%
    from 2026-11-15
    every 1 month
    override n2..n12 rate 5%
    override n7..n12 rate 4.8%
    override n5 date 2027-03-18
`);
  });

  it("cuts the line it is under", () => {
    const text = SCOOTER.replace("n7..n12", "n2..n12").replace(
      "from 2026-11-15",
      "from 2026-10-15",
    );
    const ledger = load(text);
    const rule = findRule(ledger, "scooter");
    if (!rule) throw new Error("no rule");
    const was = ruleDraft(ledger, rule, AT, 4);
    const now = ruleDraft(ledger, rule, AT, 4);
    if (!was || !now) throw new Error("no draft");
    expect(was.rate).toBe("4.8%");
    now.rate = "4%";
    expect(after(ledger, changedRule(ledger, "scooter", was, now, AT, WORDS))).toContain(
      "    override n2..n3 rate 4.8%\n    override n4..n12 rate 4%\n",
    );
  });

  it("changes the rate it began with only from the start", () => {
    const now = change(SCOOTER, "scooter", (d) => (d.rate = "5%"), true);
    expect(now).toContain("    rate 5%\n");
    expect(now).toContain("    override n7..n12 rate 4.8%\n");
  });

  it("without interest any more, has no rate set for later either", () => {
    const text = change(SCOOTER, "scooter", (d) => (d.method = "zero-rate"), true);
    expect(text).toContain("method zero-rate");
    expect(text).not.toContain("rate 6%");
    expect(text).not.toContain("rate 4.8%");
    expect(text).toContain("override n5 date 2027-03-18");
  });

  it("on another day keeps the numbers of its periods", () => {
    const paid = `${SCOOTER}
2026-11-15 * %scooter/n1

2027-03-18 %scooter/n5 "Ahead"
`;
    const now = change(paid, "scooter", (d) => (d.from = "2026-12-20"));
    expect(now).toContain("    from 2026-12-20\n    every 1 month\n    override n7");
    expect(now).toContain('%scooter/n5 "Ahead"');
    expect(findRule(load(now), "scooter")?.record).toMatchObject({ count: 12 });
  });
});

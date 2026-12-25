// Periods of schedules and installment plans that Core posts by itself: which transactions they
// are, and what changing one writes.

import {
  addTransaction,
  check,
  Hueke,
  parse,
  replaceTransaction,
  type TextPatch,
  type Transaction,
  type TransactionData,
} from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { inputProblem } from "../../srcs/ledger/input";
import { applyPatches } from "../../srcs/ledger/patch";
import {
  isChangeable,
  isPosted,
  markPatches,
  occurrencePatches,
  periodRecord,
  recordOf,
  rulePeriod,
} from "../../srcs/ledger/periods";
import { DECLARATIONS } from "../helpers";

const NOW = "2026-12-10";
const TEXT = `${DECLARATIONS}
schedule %rent "Rent" @landlord #home
    ;; contract: A-12
    from 2026-11-05
    every 1 month
    Expenses:Housing   15000 NTD  #housing
        ;; note: "second floor"
        - Room  = 15000 NTD
    Bank:Checking

schedule %dollars "Dollars"
    from 2026-12-01
    every 1 month
    Bank:USD        10.50 USD @ 32 NTD
    Bank:Checking

2026-10-01 "Scooter"
    Assets:Scooter     12000 NTD
    Liabilities:Loan  -12000 NTD  #installment:scooter

installment %scooter "Scooter"
    principal 12000 NTD
    count 12
    method amortized
    rate 12%
    from 2026-11-15
    every 1 month
    override n1 interest 0 NTD
    Liabilities:Loan   amount
    Expenses:Interest  interest
    Bank:Checking
`;

function load(text: string, now = NOW): Hueke {
  const hueke = new Hueke({ now });
  hueke.load("main.hueke", parse("main.hueke", text));
  hueke.init("main.hueke");
  return hueke;
}

function of(ledger: Hueke, id: string): Transaction {
  const tx = ledger.transactions.find((t) => t.id === id);
  if (!tx) throw new Error(`no transaction ${id}`);
  return tx;
}

/** The ledger with the patches written. */
function written(ledger: Hueke, patches: readonly TextPatch[]): Hueke {
  const base = ledger.data.get("main.hueke")?.text ?? "";
  const text = applyPatches(base, base, patches);
  if (text === undefined) throw new Error("the patches do not apply");
  return load(text);
}

/** What a transaction says, without where it is written and its mark. */
const said = (t: Transaction) => ({
  effective: t.effective.localDate,
  accounting: t.accounting.literal,
  description: t.description,
  refs: t.refs,
  tags: t.tags.filter((g) => g.scope !== "system"),
  postings: t.postings.map((p) => ({
    account: p.account,
    amount: p.amount,
    price: p.price,
    tags: p.tags.filter((g) => g.scope !== "system"),
    meta: p.meta,
    breakdown: p.breakdown,
  })),
});

describe("the ID of a period", () => {
  const problem = (id: string, text = TEXT) =>
    inputProblem(load(text), `2000-01-01 %${id}`, "nothing to read");

  it("can be typed for a schedule, an installment plan and a card's statement", () => {
    const card = `${TEXT}
account Liabilities:Card %card
    statement
        from 2026-01-25
        every 1 month
`;
    for (const id of ["rent/2026-11", "scooter/n1", "card/2026-10"])
      expect(problem(id, card)).toBeUndefined();
  });

  it("is refused where nothing has periods by that name", () => {
    expect(problem("nothing/2026-11")).toContain("period");
  });
});

describe("periods Core posted", () => {
  it("are told from what is written", () => {
    const ledger = load(TEXT);
    expect(ledger.transactions.map((t) => [t.id, isPosted(t), isChangeable(ledger, t)])).toEqual([
      ["~1", false, true],
      ["rent/2026-11", true, true],
      ["scooter/n1", true, true],
      ["dollars/2026-12", true, true],
      ["rent/2026-12", true, true],
    ]);
  });

  it.each(["rent/2026-11", "dollars/2026-12", "scooter/n1"])(
    "%s is written in full when it is marked cleared, and says the same",
    (id) => {
      const ledger = load(TEXT);
      const before = of(ledger, id);
      const next = written(ledger, markPatches(ledger, "main.hueke", before, undefined, "cleared"));
      const after = of(next, id);
      expect(check(next)).toEqual(check(ledger));
      expect(after.origin).toBeDefined();
      expect(after.postings.every((p) => p.origin && p.status === "cleared")).toBe(true);
      expect(said(after)).toEqual(said(before));
      expect(next.transactions).toHaveLength(ledger.transactions.length);
    },
  );

  it("keep their amounts once written, when the schedule changes", () => {
    const ledger = load(TEXT);
    const tx = of(ledger, "rent/2026-11");
    const next = written(ledger, markPatches(ledger, "main.hueke", tx, undefined, "cleared"));
    const text = next.data.get("main.hueke")?.text ?? "";
    const raised = load(
      text.replace("Expenses:Housing   15000 NTD", "Expenses:Housing   16000 NTD"),
    );
    expect(of(raised, "rent/2026-11").postings[0]?.amount.value).toBe("15000");
    expect(of(raised, "rent/2026-12").postings[0]?.amount.value).toBe("16000");
  });

  it.each([
    ["16000 NTD", "16000"],
    ["(50000/3) NTD", "50000/3"],
  ])("are written with the amount changed from their period on: %s", (amount, value) => {
    const ledger = load(
      TEXT.replace(
        "    Expenses:Housing   15000",
        `    override 2026-12.. posting Expenses:Housing ${amount}\n    Expenses:Housing   15000`,
      ),
    );
    for (const [id, expected] of [
      ["rent/2026-11", "15000"],
      ["rent/2026-12", value],
    ] as const) {
      const tx = of(ledger, id);
      const next = written(ledger, markPatches(ledger, "main.hueke", tx, undefined, "cleared"));
      expect(said(of(next, id))).toEqual(said(tx));
      expect(of(next, id).postings[0]?.amount.value).toBe(expected);
    }
  });

  it("are written with the mark on one posting alone", () => {
    const ledger = load(TEXT);
    const tx = of(ledger, "rent/2026-11");
    const next = written(ledger, markPatches(ledger, "main.hueke", tx, tx.postings[1], "cleared"));
    expect(of(next, "rent/2026-11").postings.map((p) => p.status)).toEqual(["none", "cleared"]);
  });

  it("are written with the ledger's decimal mark", () => {
    const text = `option decimal-mark ,\n${TEXT}`
      .replace("precision 0", "precision 2")
      .replace("10.50", "10,50")
      .replace("    override n1 interest 0 NTD\n", "");
    const ledger = load(text);
    const before = of(ledger, "scooter/n1");
    expect(before.postings[0]?.amount.value).toContain(".");
    const next = written(ledger, markPatches(ledger, "main.hueke", before, undefined, "cleared"));
    expect(said(of(next, "scooter/n1"))).toEqual(said(before));
  });

  it.each(["planned", "cancelled"] as const)("no longer count once made %s", (occurrence) => {
    const ledger = load(TEXT);
    const tx = of(ledger, "rent/2026-11");
    const next = written(ledger, occurrencePatches(ledger, "main.hueke", tx, occurrence));
    expect(of(next, "rent/2026-11").occurrence).toBe(occurrence);
    expect(next.transactions.filter((t) => t.id === "rent/2026-11")).toHaveLength(1);
    expect(check(next)).toEqual(check(ledger));
  });

  it("start the form as they would be written", () => {
    const ledger = load(TEXT);
    expect(recordOf(ledger, of(ledger, "rent/2026-11"))).toMatchObject({
      effective: "2026-11-05",
      anchor: { name: "rent", period: "2026-11" },
      description: "Rent",
    });
  });
});

describe("a written period that takes lines from its schedule", () => {
  it("is marked by itself on one posting, and unmarked as a whole while it takes lines", () => {
    const text = (mark: string) => `${TEXT}
2026-11-05 ${mark}%rent/2026-11
    Expenses:Housing  15800 NTD
`;
    const mark = (from: string, status: "cleared" | "none") => {
      const ledger = load(from);
      const tx = of(ledger, "rent/2026-11");
      const bank = tx.postings[1];
      expect(bank?.origin).toBeUndefined();
      const next = written(ledger, markPatches(ledger, "main.hueke", tx, bank, status));
      return of(next, "rent/2026-11").postings.map((p) => [p.status, p.amount.value]);
    };
    expect(mark(text(""), "cleared")).toEqual([
      ["none", "15800"],
      ["cleared", "-15800"],
    ]);
    expect(mark(text("* "), "none")).toEqual([
      ["none", "15800"],
      ["none", "-15800"],
    ]);
  });
});

describe("what is written of a period", () => {
  /** `rent/2026-11`, or another period, changed and written, and what the ledger then says. */
  function change(id: string, to: Partial<TransactionData>, text = TEXT) {
    const ledger = load(text);
    const tx = of(ledger, id);
    const rule = rulePeriod(ledger, tx);
    const record = recordOf(ledger, tx);
    if (!rule || !record) throw new Error(`${id} has no rule`);
    const full = { ...record, ...to };
    const transaction = periodRecord(ledger, rule, full);
    const patch = tx.origin
      ? replaceTransaction(ledger, { id, transaction })
      : addTransaction(ledger, { source: "main.hueke", transaction });
    const inFull = tx.origin
      ? replaceTransaction(ledger, { id, transaction: full })
      : addTransaction(ledger, { source: "main.hueke", transaction: full });
    const next = written(ledger, [patch]);
    expect(check(next).filter((d) => d.severity === "error")).toEqual([]);
    // Whatever is left out, it says what the whole does.
    expect(said(of(next, id))).toEqual(said(of(written(ledger, [inFull]), id)));
    return { text: patch.text.trim(), next, transaction, full };
  }
  const lines = (id: string, amounts: Record<string, string>) => {
    const ledger = load(TEXT);
    return (recordOf(ledger, of(ledger, id))?.postings ?? []).map((p) => {
      const amount = amounts[p.account];
      return amount === undefined ? p : { ...p, amount };
    });
  };

  it("is only what differs from the rule while it is not cleared", () => {
    expect(change("rent/2026-11", {}).text).toBe("2026-11-05 %rent/2026-11");
    expect(change("rent/2026-11", { description: "Rent and repairs" }).text).toBe(
      '2026-11-05 %rent/2026-11 "Rent and repairs"',
    );
    const { transaction } = change("dollars/2026-12", {
      postings: lines("dollars/2026-12", { "Bank:USD": "12 USD" }),
    });
    expect(transaction.postings.map((p) => p.account)).toEqual(["Bank:USD"]);
  });

  it("takes an amount written another way for the same", () => {
    const { transaction } = change("dollars/2026-12", {
      postings: lines("dollars/2026-12", { "Bank:USD": "10.5 USD" }),
    });
    expect(transaction.postings).toEqual([]);
  });

  it("keeps the figures of an installment plan's other lines", () => {
    const { transaction } = change("scooter/n1", {
      postings: lines("scooter/n1", { "Liabilities:Loan": "900 NTD" }),
    });
    expect(transaction.postings.map((p) => p.account)).toEqual(["Liabilities:Loan"]);
  });

  it("is the whole when it is cleared, or says what the rule cannot give back", () => {
    for (const to of [
      { mark: "*" as const },
      { refs: [] },
      { tags: [] },
      {
        postings: [
          ...lines("rent/2026-11", {}).slice(0, 1),
          { cleared: false, account: "Assets:Cash", refs: [], tags: [], lines: [] },
        ],
      },
    ]) {
      const { transaction, full } = change("rent/2026-11", to);
      expect(transaction).toEqual(full);
    }
    const untitled: { -readonly [K in keyof TransactionData]: TransactionData[K] } = {
      ...change("rent/2026-11", {}).full,
    };
    delete untitled.description;
    const ledger = load(TEXT);
    const rule = rulePeriod(ledger, of(ledger, "rent/2026-11"));
    expect(rule && periodRecord(ledger, rule, untitled)).toEqual(untitled);
  });

  it("is read back whole from what differs, and marking it cleared writes it whole", () => {
    const text = `${TEXT}
2026-12-06 %dollars/2026-12 "Fewer dollars"
    Bank:USD   8 USD @ 32 NTD
`;
    const ledger = load(text);
    const tx = of(ledger, "dollars/2026-12");
    expect(recordOf(ledger, tx)).toMatchObject({
      effective: "2026-12-06",
      description: "Fewer dollars",
      postings: [{ account: "Bank:USD", amount: "8 USD" }, { account: "Bank:Checking" }],
    });
    const next = written(ledger, markPatches(ledger, "main.hueke", tx, undefined, "cleared"));
    const after = of(next, "dollars/2026-12");
    expect(after.postings.every((p) => p.origin && p.status === "cleared")).toBe(true);
    expect(said(after)).toEqual(said(tx));
    const [first, second] = tx.postings;
    const one = of(
      written(ledger, markPatches(ledger, "main.hueke", tx, second, "cleared")),
      "dollars/2026-12",
    );
    expect(first && one.postings.map((p) => p.status)).toEqual(["none", "cleared"]);
  });

  it("follows the day an override gives the period", () => {
    const text = TEXT.replace(
      "    Expenses:Housing   15000 NTD",
      "    override 2026-12 date 2026-12-08\n    Expenses:Housing   15000 NTD",
    );
    const ledger = load(text);
    const day = (id: string) => rulePeriod(ledger, of(ledger, id))?.record.effective;
    expect([day("rent/2026-11"), day("rent/2026-12")]).toEqual(["2026-11-05", "2026-12-08"]);
  });
});

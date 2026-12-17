import { Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  postingNotes,
  postingCardNotes,
  postingReferences,
  referenceLabel,
  priceText,
  referenceText,
  transactionNotes,
} from "../../srcs/ledger/notes";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-12 * "Dinner" @NAT ; birthday
    ; booked a week ahead
    Expenses:Food     1200 NTD  ; set menu
        ; two people
        - Steak  = 800 NTD  ; medium
        ;; place: Daan
    Assets:Cash      -1200 NTD @KEN
`);
const [tx] = hueke.transactions;

describe("notes", () => {
  it("collects the comments of a transaction and of each posting, without metadata", () => {
    expect(tx && transactionNotes(hueke, tx)).toEqual(["birthday", "booked a week ahead"]);
    expect(tx?.postings.map((p) => postingNotes(hueke, p))).toEqual([
      ["set menu", "two people"],
      [],
    ]);
  });

  it("puts a posting's own comments before its transaction's on a posting card", () => {
    const [food, cash] = tx?.postings ?? [];
    expect(tx && food && postingCardNotes(hueke, tx, food)).toEqual([
      "set menu",
      "two people",
      "birthday",
      "booked a week ahead",
    ]);
    expect(tx && cash && postingCardNotes(hueke, tx, cash)).toEqual([
      "birthday",
      "booked a week ahead",
    ]);
  });

  it("reads the comments of a transaction converted from a group ledger from what is written there", () => {
    const group = new Hueke();
    const files = {
      "main.hueke": `option timezone Asia/Taipei
account-root Shared shared
account Shared:trip
    source trip.hueke as tokyo
    self @ME
    map Expenses -> Expenses:Travel
    map Pay -> Assets:Cash
`,
      "trip.hueke": `module shared "Tokyo"
    share @ME 1
    share @AMY 1
account-root Pay asset

2026-10-20 * %dinner "Dinner" ; ramen
    ; near the station
    Expenses:Food   1000 NTD  ; two bowls
    Pay:Card       -1000 NTD @ME
        ; on the trip card
`,
    };
    for (const [path, text] of Object.entries(files)) group.load(path, parse(path, text));
    group.init("main.hueke");
    const [dinner] = group.transactions;
    expect(dinner?.origin).toBeUndefined();
    expect(dinner && transactionNotes(group, dinner)).toEqual(["ramen", "near the station"]);
    // Each converted posting by the span of the group posting it comes from; the shared
    // account's, which conversion adds, has none.
    expect(dinner?.postings.map((p) => [p.account, postingNotes(group, p)])).toEqual([
      ["Expenses:Travel:Food", ["two bowls"]],
      ["Assets:Cash:Card", ["on the trip card"]],
      ["Shared:trip", []],
    ]);
  });

  it("names the entities of a posting, falling back to its transaction's", () => {
    const [food, cash] = tx?.postings ?? [];
    expect(tx && food && postingReferences(tx, food).map(referenceText)).toEqual(["@NAT"]);
    expect(tx && cash && postingReferences(tx, cash).map(referenceText)).toEqual(["@KEN"]);
  });
});

describe("priceText", () => {
  const priced = ledger(`${DECLARATIONS}
commodity AAPL

2026-10-13 * "Exchange"
    Assets:Cash     1000 USD @ 32.10 NTD
    Assets:Cash   -32100 NTD

2026-10-14 * "Sell"
    Assets:Cash       -5 AAPL {{750 USD}} @@ 850 USD
    Assets:Cash      850 USD
    Income:Gain     -100 USD

2026-10-15 * "Buy"
    Assets:Cash        2 AAPL {150 USD}
    Assets:Cash     -300 USD
`);
  it("gives the cost and price as written, a unit price as a unit price", () => {
    const postings = priced.transactions.flatMap((x) => x.postings);
    expect(postings.map((p) => priceText(p, false))).toEqual([
      "@ 32.10 NTD",
      undefined,
      "{{750 USD}} @@ 850 USD",
      undefined,
      undefined,
      "{150 USD}",
      undefined,
    ]);
  });

  it("hides the amounts but keeps whether each is a unit or total figure", () => {
    const postings = priced.transactions.flatMap((x) => x.postings);
    expect(postings.map((p) => priceText(p, true))).toEqual([
      "@ ****",
      undefined,
      "{{****}} @@ ****",
      undefined,
      undefined,
      "{****}",
      undefined,
    ]);
  });
});

describe("referenceLabel", () => {
  it("shows `@` and the display name apart when there is one, else the ID with `@`", () => {
    const named = ledger(`${DECLARATIONS}
entity NAT
    display-name "Natalie"
`);
    expect(referenceLabel(named, { role: "person", entity: "NAT" })).toEqual({
      text: "@",
      name: "Natalie",
    });
    expect(referenceLabel(named, { role: "person", entity: "KEN" })).toEqual({ text: "@KEN" });
    expect(referenceLabel(named, { role: "payer", entity: "NAT" })).toEqual({
      text: "@payer",
      name: "Natalie",
    });
    expect(referenceLabel(named, { role: "payer", entity: "KEN" })).toEqual({
      text: "payer: @KEN",
    });
  });
});

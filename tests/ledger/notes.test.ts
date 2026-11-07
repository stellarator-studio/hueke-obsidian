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
    expect(tx && transactionNotes(tx)).toEqual(["birthday", "booked a week ahead"]);
    expect(tx?.postings.map(postingNotes)).toEqual([["set menu", "two people"], []]);
  });

  it("puts a posting's own comments before its transaction's on a posting card", () => {
    const [food, cash] = tx?.postings ?? [];
    expect(tx && food && postingCardNotes(tx, food)).toEqual([
      "set menu",
      "two people",
      "birthday",
      "booked a week ahead",
    ]);
    expect(tx && cash && postingCardNotes(tx, cash)).toEqual(["birthday", "booked a week ahead"]);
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

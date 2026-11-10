import { describe, expect, it } from "vitest";
import type { Transaction } from "@hueke/hueke";
import {
  anchorsByTransaction,
  linkedRecords,
  linkedSubject,
  subjectRecords,
} from "../../srcs/ledger/linked";
import { tagList } from "../../srcs/ledger/tags";
import type { FeedItem } from "../../srcs/ledger/timeline";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Hotel" #travel
    Expenses:Lodging     3000 NTD
    Assets:Cash

2026-10-13 * %t_taxi "Taxi"
    Expenses:Transport    100 NTD
    Assets:Cash

2026-10-14 * "Taxi refunded" #refund:t_taxi
    Assets:Cash           100 NTD
    Expenses:Transport

2026-10-15 * %t_mug "Mug"
    Expenses:Home         200 NTD
    Assets:Cash          -200 NTD

2026-10-16 ! "Mug refund, planned" #refund:t_mug
    Assets:Cash           200 NTD
    Expenses:Home        -200 NTD
`);

const id = (description: string): string =>
  hueke.transactions.find((x) => x.description === description)?.id ?? "";

const described = (x: FeedItem): string | undefined =>
  (x.kind === "transaction" ? x.transaction : x.row.transaction).description;

describe("linkedRecords", () => {
  it("gathers by anchor the records tags of other scopes carry, with the anchor's record", () => {
    expect(
      [...linkedRecords(hueke).values()].map((g) => ({
        anchor: g.anchor,
        tags: g.tags.map((x) => x.text),
        defining: g.defining?.description,
        items: g.items.map(described),
      })),
    ).toEqual([
      // Core's queries leave planned transactions out unless asked for: the mug's refund is not
      // there, and its anchor links nothing.
      { anchor: "t_mug", tags: ["#refund:t_mug"], defining: "Mug", items: [] },
      { anchor: "t_taxi", tags: ["#refund:t_taxi"], defining: "Taxi", items: ["Taxi refunded"] },
    ]);
  });

  it("leaves plain tags out", () => {
    expect(linkedRecords(hueke).has("travel")).toBe(false);
  });

  it("leaves out the tags Core puts on what it generates", () => {
    const padded = ledger(`${DECLARATIONS}
2026-10-01 * "Opening"
    Assets:Cash        1000 NTD
    Equity:Opening

2026-10-05 balance Assets:Cash 900 NTD pad -> Expenses:Misc
`);
    expect(tagList(padded).map((x) => x.key)).toContain("system:balance");
    expect(linkedRecords(padded).size).toBe(0);
  });
});

describe("the anchors that link a transaction", () => {
  it("links the original and its refunds by the refund tag's anchor", () => {
    const anchors = anchorsByTransaction(hueke);
    expect(anchors.get(id("Taxi"))).toEqual(["t_taxi"]);
    expect(anchors.get(id("Taxi refunded"))).toEqual(["t_taxi"]);
    expect(anchors.has(id("Hotel"))).toBe(false);
  });
});

describe("a refund of a posting on an obligation", () => {
  const lottery = ledger(`${DECLARATIONS}
2026-10-05 * %t_lottery "Stock lottery" @broker
    Assets:Receivable:lottery-1005    50000 NTD  %p_subscription @broker
    Expenses:Fees                        20 NTD
    Bank:Checking                    -50020 NTD

2026-10-08 * "Lottery not won" #refund:p_subscription
    Assets:Receivable:lottery-1005   -50000 NTD
    Bank:Checking                     50000 NTD
`);
  const original = lottery.transactions.find(
    (x) => x.description === "Stock lottery",
  ) as Transaction;

  it("links the transaction that holds the posting to its obligation and the refund", () => {
    expect(linkedSubject(lottery, original)).toEqual({
      obligations: ["Assets:Receivable:lottery-1005"],
      anchors: ["p_subscription"],
    });
  });

  it("shows the original first and the refund once, though it is also on the obligation", () => {
    const { items, members } = subjectRecords(lottery, linkedSubject(lottery, original));
    expect(items.map((x) => [x.kind, described(x)])).toEqual([
      ["transaction", "Stock lottery"],
      ["transaction", "Lottery not won"],
    ]);
    expect(members.map(described)).toEqual(["Lottery not won"]);
  });

  it("lists the obligation's postings alone, with its balance, for the obligation alone", () => {
    const { items, running } = subjectRecords(lottery, {
      obligations: ["Assets:Receivable:lottery-1005"],
      anchors: [],
    });
    expect(
      items.map((x) =>
        x.kind === "posting" ? [described(x), running.get(x.row.posting)?.value] : [],
      ),
    ).toEqual([
      ["Stock lottery", "50000"],
      ["Lottery not won", "0"],
    ]);
  });
});

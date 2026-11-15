import { check } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  accountDetails,
  accountViewMeta,
  metaFields,
  viewMetaKeys,
} from "../../srcs/ledger/account";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
account Bank:Checking %checking
    display-name Main checking account
    pad-account Equity:Adjust
    ;; view_meta: summary, memo,,summary
    ;; bank_code: 808

2026-10-05 * "Rent"
    ;; summary: Transfer
    Expenses:Rent      12000 NTD
    Bank:Checking     -12000 NTD
        ;; memo: October
        ;;   rent

2026-10-08 * "ATM"
    Assets:Cash        3000 NTD
    Bank:Checking     -3000 NTD
        ;; summary: ATM withdrawal
`);

describe("accountDetails", () => {
  it("gives the account, where it is declared and the keys its view_meta names", () => {
    const d = accountDetails(hueke, check(hueke), "Bank:Checking");
    expect(d?.account.displayName).toBe("Main checking account");
    expect(d?.account.anchor).toBe("checking");
    expect(d?.account.padAccount).toBe("Equity:Adjust");
    expect(d?.place).toEqual({ source: "main.hueke", line: 15, column: 1 });
    expect(d?.viewMeta).toEqual(["summary", "memo"]);
    expect(d?.diagnostics).toEqual([]);
  });

  it("has no place for an account used without a declaration", () => {
    const d = accountDetails(hueke, check(hueke), "Expenses:Rent");
    expect(d && "place" in d).toBe(false);
    expect(d?.viewMeta).toEqual([]);
  });

  it("lists the diagnostics on the declaration only", () => {
    const strict = ledger(`${DECLARATIONS}
account Bank:Checking
account Bank:Checking
`);
    const diagnostics = check(strict);
    expect(diagnostics.map((x) => x.code)).toContain("declaration.duplicate");
    // A second declaration is reported on itself, not on the one that takes effect.
    expect(accountDetails(strict, diagnostics, "Bank:Checking")?.diagnostics).toEqual([]);
  });

  it("is undefined for an account the ledger does not have", () => {
    expect(accountDetails(hueke, [], "Assets:Nowhere")).toBeUndefined();
  });
});

describe("view_meta", () => {
  it("reads only the account's own declaration, not the accounts above it", () => {
    expect(accountViewMeta(hueke, "Bank:Checking")).toEqual(["summary", "memo"]);
    expect(accountViewMeta(hueke, "Bank")).toEqual([]);
    expect(viewMetaKeys(undefined)).toEqual([]);
  });

  it("takes each value from the posting, else from its transaction", () => {
    const keys = accountViewMeta(hueke, "Bank:Checking");
    const fields = hueke.transactions.flatMap((tx) =>
      tx.postings.filter((p) => p.account === "Bank:Checking").map((p) => metaFields(tx, p, keys)),
    );
    expect(fields).toEqual([
      [
        { key: "summary", value: "Transfer" },
        { key: "memo", value: "October\nrent" },
      ],
      [{ key: "summary", value: "ATM withdrawal" }],
    ]);
  });
});

describe("metadata keys that objects inherit", () => {
  it("are not values", () => {
    const odd = ledger(`${DECLARATIONS}
account Bank:Checking
    ;; view_meta: constructor, memo

2026-10-05 * "Rent"
    Expenses:Rent      100 NTD
    Bank:Checking     -100 NTD
`);
    const keys = accountViewMeta(odd, "Bank:Checking");
    expect(keys).toEqual(["constructor", "memo"]);
    const tx = odd.transactions[0];
    const posting = tx?.postings.find((p) => p.account === "Bank:Checking");
    expect(tx && posting && metaFields(tx, posting, keys)).toEqual([]);
    expect(accountViewMeta(odd, "Assets:Cash")).toEqual([]);
  });
});

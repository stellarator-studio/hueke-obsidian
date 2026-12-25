import { describe, expect, it } from "vitest";
import { tokens } from "../../srcs/ledger/tokens";

const typed = (line: string): [string, string][] =>
  tokens(line).map((t) => [line.slice(t.from, t.to), t.type]);

describe("tokens", () => {
  it("colors a transaction header", () => {
    expect(typed('2026-10-11 * "Lunch" %lunch @NAT #trip ^tag:travel ; paid')).toEqual([
      ["2026-10-11", "time"],
      ["*", "mark"],
      ['"Lunch"', "string"],
      ["%lunch", "anchor"],
      ["@NAT", "entity"],
      ["#trip", "tag"],
      ["^tag:travel", "tag"],
      ["; paid", "comment"],
    ]);
  });

  it("colors a posting", () => {
    expect(typed("    * Assets:Cash   -1,000 NTD @ 30 USD [2026-10-14]")).toEqual([
      ["*", "mark"],
      ["Assets:Cash", "account"],
      ["-1,000", "number"],
      ["@", "operator"],
      ["30", "number"],
      ["[2026-10-14]", "time"],
    ]);
  });

  it("colors declarations and metadata", () => {
    expect(typed("account Bank:Checking %esun")).toEqual([
      ["account", "keyword"],
      ["Bank:Checking", "account"],
      ["%esun", "anchor"],
    ]);
    expect(typed("    precision 0")).toEqual([
      ["precision", "keyword"],
      ["0", "number"],
    ]);
    expect(typed("    ;; memo: first line")).toEqual([
      [";; ", "meta"],
      ["memo", "key"],
      [": first line", "meta"],
    ]);
  });

  it("colors the key of a metadata where it is declared and where it is written", () => {
    expect(typed("metadata invoice_date ; as printed")).toEqual([
      ["metadata", "keyword"],
      ["invoice_date", "key"],
      ["; as printed", "comment"],
    ]);
    // A key may look like something else.
    expect(typed("metadata pad")).toEqual([
      ["metadata", "keyword"],
      ["pad", "key"],
    ]);
    expect(typed("    choice ATM")).toEqual([["choice", "keyword"]]);
    expect(typed("    Assets:Cash 1 NTD ;;channel:")).toEqual([
      ["Assets:Cash", "account"],
      ["1", "number"],
      [";;", "meta"],
      ["channel", "key"],
      [":", "meta"],
    ]);
    // Not a key: the colon has no space after it, or there is none; nor in a comment.
    expect(typed(";; see https://example.com")).toEqual([[";; see https://example.com", "meta"]]);
    expect(typed("; rule: no key")).toEqual([["; rule: no key", "comment"]]);
  });

  it("colors a group ledger's declaration and the shared account's source", () => {
    expect(typed('module shared "Tokyo trip"')).toEqual([
      ["module", "keyword"],
      ['"Tokyo trip"', "string"],
    ]);
    expect(typed("    source trips/tokyo.hueke as tokyo-trip")).toEqual([
      ["source", "keyword"],
      ["as", "keyword"],
      ["tokyo-trip", "anchor"],
    ]);
    expect(typed('    source "trips/tokyo trip.hueke" as tokyo')).toEqual([
      ["source", "keyword"],
      ['"trips/tokyo trip.hueke"', "string"],
      ["as", "keyword"],
      ["tokyo", "anchor"],
    ]);
    expect(typed("    source trips/tokyo.hueke as ^tokyo-trip")).toEqual([
      ["source", "keyword"],
      ["as", "keyword"],
      ["^tokyo-trip", "tag"],
    ]);
    expect(typed('2026-10-18 %shared:tokyo-trip "Tokyo trip" ^shared:tokyo-trip')).toEqual([
      ["2026-10-18", "time"],
      ["%shared:tokyo-trip", "anchor"],
      ['"Tokyo trip"', "string"],
      ["^shared:tokyo-trip", "tag"],
    ]);
    expect(typed("    display-name as")).toEqual([["display-name", "keyword"]]);
  });

  it("keeps a semicolon inside a string", () => {
    expect(typed('2026-10-11 "a;b"')).toEqual([
      ["2026-10-11", "time"],
      ['"a;b"', "string"],
    ]);
  });
});

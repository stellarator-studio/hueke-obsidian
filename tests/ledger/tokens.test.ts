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
    expect(typed("    ;; memo: first line")).toEqual([[";; memo: first line", "meta"]]);
  });

  it("keeps a semicolon inside a string", () => {
    expect(typed('2026-10-11 "a;b"')).toEqual([
      ["2026-10-11", "time"],
      ['"a;b"', "string"],
    ]);
  });
});

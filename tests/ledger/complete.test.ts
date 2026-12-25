import { describe, expect, it } from "vitest";
import { completionAt } from "../../srcs/ledger/complete";

/** What is wanted at the `|` of a text, as `kind:query`, with what follows the cursor it takes. */
function at(text: string): string | undefined {
  const lines = text.split("\n");
  const line = lines.findIndex((x) => x.includes("|"));
  const ch = lines[line]?.indexOf("|") ?? 0;
  const plain = lines.map((x) => x.replace("|", ""));
  const found = completionAt((n) => plain[n] ?? "", line, ch);
  if (!found) return undefined;
  expect(plain[line]?.slice(found.from, ch)).toBe(found.query);
  const key = found.kind === "metaValue" ? `(${found.key})` : "";
  return `${found.kind}${key}:${found.query}${"+".repeat(found.to - ch)}`;
}

const TX = '2026-10-01 "Lunch"\n';

describe("completionAt", () => {
  it("wants an account where a posting starts, under what has postings", () => {
    expect(at(`${TX}    Exp|`)).toBe("account:Exp");
    expect(at(`${TX}    * Exp|`)).toBe("account:Exp");
    expect(at("schedule %rent\n    Exp|")).toBe("account:Exp");
    expect(at("commodity NTD\n    pre|")).toBeUndefined();
    expect(at("Exp|")).toBeUndefined();
  });

  it("wants an account after the words that take one", () => {
    expect(at("2026-10-01 balance Ass|")).toBe("account:Ass");
    expect(at("2026-10-01 balance Assets:Cash 5 NTD pad -> Equ|")).toBe("account:Equ");
    expect(at("option pad-account Equ|")).toBe("account:Equ");
    expect(at("    override 2027-01.. posting Exp|")).toBe("account:Exp");
  });

  it("wants a commodity after a number, and after the words that take one", () => {
    expect(at(`${TX}    Assets:Cash  -1,000 N|`)).toBe("commodity:N");
    expect(at(`${TX}    Assets:Fund  2 X {150 U|`)).toBe("commodity:U");
    expect(at("2026-10-01 price U|")).toBe("commodity:U");
    expect(at("    principal 100 N|")).toBe("commodity:N");
    expect(at("    override n3 fee 100 N|")).toBe("commodity:N");
    expect(at("    override 2027-01.. posting Expenses:Rent 100 N|")).toBe("commodity:N");
    expect(at("    override 2027 da|")).toBeUndefined();
    expect(at("    map commodity TWD -> N|")).toBe("commodity:N");
  });

  it("wants what its sigil says", () => {
    expect(at("2026-10-01 #|")).toBe("tag:");
    expect(at("2026-10-01 ^tr|")).toBe("primary:tr");
    expect(at("2026-10-01 @payer:mi|")).toBe("entity:mi");
    expect(at("    map @ME -> @m|")).toBe("entity:m");
  });

  it("takes a sigil in a breakdown's name or a text as a character", () => {
    expect(at(`${TX}    Expenses:Food\n        - Set #2|`)).toBeUndefined();
    expect(at(`${TX}    Expenses:Food\n        - Set @A|`)).toBeUndefined();
    expect(at("entity x\n    display-name Card #2|")).toBeUndefined();
    expect(at("metadata plan\n    choice Plan @A|")).toBeUndefined();
  });

  it("wants no name of the group ledger a shared account refers to", () => {
    expect(at("account Shared:trip\n    self @M|")).toBeUndefined();
    expect(at("account Shared:trip\n    map @M|")).toBeUndefined();
  });

  it("wants a commodity in a breakdown only after a price or a total", () => {
    const line = `${TX}    Expenses:Food\n        - Tea`;
    expect(at(`${line}  = 55 N|`)).toBe("commodity:N");
    expect(at(`${line}  2 cu|`)).toBeUndefined();
  });

  it("wants a metadata key, then its value", () => {
    expect(at(`${TX}    ;; no|`)).toBe("metaKey:no");
    expect(at(`${TX}    ;; note: he|`)).toBe("metaValue(note):he");
    // Further right than the key above it, it goes on with that one's value.
    expect(at(`${TX}    ;; note: a\n    ;;   b|`)).toBeUndefined();
  });

  it("wants nothing in a string or a comment", () => {
    expect(at('2026-10-01 "Lunch #|')).toBeUndefined();
    expect(at(`${TX}    ; Exp|`)).toBeUndefined();
  });

  it("takes the whole name the cursor is within, and of a value what is before it", () => {
    expect(at(`${TX}    Assets:C|ash  5 NTD`)).toBe("account:Assets:C+++");
    expect(at(`${TX}    ;; me|mo: x`)).toBe("metaKey:me++");
    expect(at(`${TX}    ;; memo: a|b`)).toBe("metaValue(memo):a");
  });
});

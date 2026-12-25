import { check } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { catalog } from "../../srcs/ledger/catalog";
import { isFileKey, metadataDetails, metadataName, misfit } from "../../srcs/ledger/metadata";
import { metaKeyItems } from "../../srcs/ui/views/form-items";
import { ledger } from "../helpers";

const TEXT = `option decimal-mark ,
metadata issued
    type date
    display-name Issued on
metadata rate
    type number
metadata channel
    type choice
    choice ATM
metadata scan
    type file
    ;; document: folder/

2026-10-12 * "Lunch"
    ;; issued: 2026-10-13
    Expenses:Food  180 NTD
    Assets:Cash
`;

describe("misfit", () => {
  const h = ledger(TEXT);
  it.each([
    ["issued", "not yet", "date"],
    ["issued", "2026-10-12", undefined],
    ["issued", "", undefined],
    // Read in the ledger's marks.
    ["rate", "1.500,5", undefined],
    ["rate", "1,500.5", "number"],
    ["channel", "ATM", undefined],
    ["channel", "atm", "choice"],
    ["scan", "scans/", "file"],
    // Built in, though another value of it in the ledger does not fit.
    ["document", "a.pdf", undefined],
    ["document", "a/", "file"],
    ["memo", "anything", undefined],
  ])("%s: %s", (key, value, type) => {
    expect(misfit(h, h.root, key, value)?.type).toBe(type);
  });
});

describe("declared keys", () => {
  const h = ledger(TEXT);
  it("are shown by their display names, in the ledger's own modules only", () => {
    expect(metadataName(h, h.root, "issued")).toBe("Issued on");
    expect(metadataName(h, h.root, "rate")).toBe("rate");
    expect(metadataName(h, "trips/tokyo.hueke", "issued")).toBe("issued");
  });
  it("name files when they are of that type, as the built-in one does anywhere", () => {
    expect(["scan", "document", "rate"].map((k) => isFileKey(h, h.root, k))).toEqual([
      true,
      true,
      false,
    ]);
    expect(isFileKey(h, "trips/tokyo.hueke", "document")).toBe(true);
    expect(isFileKey(h, "trips/tokyo.hueke", "scan")).toBe(false);
  });
  it("are offered after those in use, with their display names", () => {
    expect(metaKeyItems(h).map((i) => [i.id, i.note])).toEqual([
      ["issued", "Issued on"],
      ["document", undefined],
      ["rate", undefined],
      ["channel", undefined],
      ["scan", undefined],
    ]);
  });
  it("have their display names in the catalog", () => {
    expect(catalog(h).metadata).toContainEqual({
      key: "issued",
      displayName: "Issued on",
      count: 1,
    });
  });
});

describe("metadataDetails", () => {
  const h = ledger(`${TEXT}
2026-10-13 * "Coffee"
    ;; channel: atm
    ;; place: Taipei
    Expenses:Food  80 NTD
        ;; channel: ATM
    Assets:Cash
        ;; channel: ATM
`);
  const details = (key: string) => metadataDetails(h, check(h), key);

  it("tells where a key is declared, and the values written, those written most first", () => {
    const found = details("channel");
    expect(found?.place).toMatchObject({ source: "main.hueke", line: 7 });
    expect(found?.key).toMatchObject({ type: "choice", choices: ["ATM"] });
    expect(found?.count).toBe(3);
    expect(found?.values.map((v) => [v.value, v.count, v.misfit()])).toEqual([
      ["ATM", 2, false],
      ["atm", 1, true],
    ]);
  });

  it("knows a key declared and not used, one used and not declared, and the built-in one", () => {
    expect(details("rate")).toMatchObject({ count: 0, values: [], builtin: false });
    expect(details("place")).toMatchObject({ key: { key: "place" }, count: 1 });
    expect(details("place")?.place).toBeUndefined();
    expect(details("document")).toMatchObject({ builtin: true, key: { type: "file" } });
    expect(details("gone")).toBeUndefined();
  });

  it("is listed in the catalog before it is used", () => {
    expect(catalog(h).metadata).toContainEqual({ key: "rate", count: 0 });
    expect(catalog(h).metadata.map((m) => m.key)).not.toContain("document");
  });
});

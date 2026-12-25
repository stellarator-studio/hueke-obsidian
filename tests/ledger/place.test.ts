import { describe, expect, it } from "vitest";
import { check, Hueke, parse } from "@hueke/hueke";
import { commodityPlace, diagnosticPlace, entityPlace } from "../../srcs/ledger/place";
import { DECLARATIONS, ledger } from "../helpers";

describe("entityPlace", () => {
  it("finds the module and line of an entity's declaration, and none for one only used", () => {
    const hueke = new Hueke();
    hueke.load(
      "main.hueke",
      parse(
        "main.hueke",
        `option timezone Asia/Taipei

include people.hueke

entity AMY

2026-10-11 * "Lunch" @KEN
    Expenses:Food     300 NTD
    Assets:Cash
`,
      ),
    );
    // A declaration in an included module is ignored, but it stands at the same offset as one
    // in the root could: the ID tells them apart.
    hueke.load("people.hueke", parse("people.hueke", "entity NAT\n"));
    hueke.init("main.hueke");
    const place = (id: string): unknown => {
      const entity = hueke.entities.find((e) => e.id === id);
      return entity ? entityPlace(hueke, entity) : "absent";
    };
    expect(place("AMY")).toMatchObject({ source: "main.hueke", line: 5 });
    expect(place("KEN")).toBeUndefined();
  });
});

describe("commodityPlace", () => {
  it("finds the module and line of a commodity's declaration, and none for one only used", () => {
    const hueke = new Hueke();
    hueke.load(
      "main.hueke",
      parse(
        "main.hueke",
        `option timezone Asia/Taipei

include stocks.hueke

commodity TWSE
commodity TWSE:0050

2026-10-11 * "Buy"
    Assets:Broker     1 TWSE:2330 @ 1000 NTD
    Assets:Cash   -1000 NTD
`,
      ),
    );
    // A declaration in an included module is not read, though it may stand at the same offset as
    // one in the root: the code tells them apart.
    hueke.load("stocks.hueke", parse("stocks.hueke", "commodity NTD\n"));
    hueke.init("main.hueke");
    const place = (id: string): unknown => {
      const commodity = hueke.commodities.find((c) => c.id === id);
      return commodity ? commodityPlace(hueke, commodity) : "absent";
    };
    expect(place("TWSE")).toEqual({ source: "main.hueke", line: 5, column: 1 });
    expect(place("TWSE:0050")).toEqual({ source: "main.hueke", line: 6, column: 1 });
    expect(place("TWSE:2330")).toBeUndefined();
    expect(place("NTD")).toBeUndefined();
  });

  it("tells a commodity from an entity declared at the same offset of another module", () => {
    const hueke = new Hueke();
    hueke.load(
      "main.hueke",
      parse("main.hueke", "entity NTD\noption timezone Asia/Taipei\ninclude more.hueke\n"),
    );
    hueke.load("more.hueke", parse("more.hueke", "commodity NTD\n"));
    hueke.init("main.hueke");
    const ntd = hueke.entities.find((e) => e.id === "NTD");
    expect(ntd && entityPlace(hueke, ntd)).toEqual({ source: "main.hueke", line: 1, column: 1 });
  });
});

describe("declaration places, whatever the order modules are loaded in", () => {
  /**
   * A ledger whose root declares `NTD` as a commodity and `NAT` as an entity at the top. An
   * included module, and a module of another ledger, declare the same at the same offsets and are
   * loaded before the root.
   */
  function loadedAfterOthers(): Hueke {
    const hueke = new Hueke();
    const same = "commodity NTD\nentity NAT\n";
    hueke.load("other.hueke", parse("other.hueke", same));
    hueke.load("shared.hueke", parse("shared.hueke", same));
    hueke.load(
      "main.hueke",
      parse(
        "main.hueke",
        `${same}option timezone Asia/Taipei
include shared.hueke
`,
      ),
    );
    hueke.init("main.hueke");
    return hueke;
  }

  it("finds a commodity's declaration in the root", () => {
    const hueke = loadedAfterOthers();
    const ntd = hueke.commodities.find((c) => c.id === "NTD");
    expect(ntd && commodityPlace(hueke, ntd)).toEqual({
      source: "main.hueke",
      line: 1,
      column: 1,
    });
  });

  it("finds an entity's declaration in the root", () => {
    const hueke = loadedAfterOthers();
    const nat = hueke.entities.find((e) => e.id === "NAT");
    expect(nat && entityPlace(hueke, nat)).toEqual({ source: "main.hueke", line: 2, column: 1 });
  });
});

describe("diagnosticPlace", () => {
  it("gives the line and column of a diagnostic", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-12 * "Unbalanced"
    Expenses:Food     100 NTD
    Assets:Cash       -90 NTD
`);
    const [d] = check(hueke).filter((x) => x.code === "txn.unbalanced");
    expect(d && diagnosticPlace(hueke, d)).toEqual({ source: "main.hueke", line: 15, column: 1 });
  });
});

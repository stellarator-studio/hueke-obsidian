import { describe, expect, it } from "vitest";
import { Hueke, parse } from "@hueke/hueke";
import { entityPlace } from "../../srcs/ledger/place";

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

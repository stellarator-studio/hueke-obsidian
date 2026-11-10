import { describe, expect, it } from "vitest";
import { ICON_FILE, ICON_SVG } from "../../srcs/ui/icon";

describe("Hueke icon", () => {
  it("gives the drawing inside the svg element, for registering by content", () => {
    expect(ICON_FILE).toContain("<svg");
    expect(ICON_SVG).not.toContain("<svg");
    expect(ICON_SVG).not.toContain("</svg>");
    expect(ICON_SVG).not.toContain("<!--");
    expect(ICON_SVG.startsWith("<")).toBe(true);
  });
});

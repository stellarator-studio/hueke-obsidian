import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { ModuleReader } from "../../srcs/ui/views/module";
import { DECLARATIONS, hostOf, surface } from "../helpers";

const TEXT = `${DECLARATIONS}
2026-10-11 * "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash
`;

describe("ModuleReader", () => {
  it("has the file's name as a note's title, without its folder and extension", () => {
    const reader = new ModuleReader(hostOf(), {
      path: "books/2026/01.hueke",
      text: () => TEXT,
      edit: () => undefined,
    });
    const { el, html } = surface();
    reader.mount(html);
    expect(el.one("inline-title").textContent).toBe("01");
    expect(el.one("hueke-reader-path").textContent).toBe("books/2026/01.hueke");
    // The platform's header has the buttons that open the ledger and edit the file.
    expect(el.one("hueke-reader-head").all("clickable-icon")).toEqual([]);
  });

  it("counts the metadata keys declared, and sums each up by its name and type", () => {
    const text = `metadata channel
    display-name Channel used
    type choice
    choice ATM
    choice Online
metadata memo
`;
    const reader = new ModuleReader(hostOf(), {
      path: "main.hueke",
      text: () => text,
      edit: () => undefined,
    });
    const { el, html } = surface();
    reader.mount(html);
    expect(el.one("hueke-reader-kinds").textContent).toContain("metadata 2");
    const [channel, memo] = el.all("hueke-reader-main");
    expect(channel?.all("hueke-reader-part").map((p) => p.textContent)).toEqual([
      "channel",
      "Channel used",
      "choice: ATM, Online",
    ]);
    expect(memo?.textContent).toBe("memo");
  });

  it("draws nothing until the platform has read the file, then what is in it", () => {
    let text: string | undefined;
    const reader = new ModuleReader(hostOf(), {
      path: "main.hueke",
      text: () => text,
      edit: () => undefined,
    });
    const { el, html } = surface();
    const stop = reader.mount(html);
    // Not an empty file: nothing is said of it.
    expect(el.children).toEqual([]);
    expect(el.textContent).toBe("");

    text = TEXT;
    reader.refresh();
    expect(el.one("hueke-reader-path").textContent).toBe("main.hueke");
    expect(el.textContent).toContain("Taxi");

    // An empty file is drawn, with no directives.
    text = "";
    reader.refresh();
    expect(el.one("hueke-reader-path").textContent).toBe("main.hueke");
    expect(el.textContent).toContain(t("reader.empty"));

    stop();
    expect(el.children).toEqual([]);
    reader.refresh();
    expect(el.children).toEqual([]);
  });
});

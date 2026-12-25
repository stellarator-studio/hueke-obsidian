// The documents records name: links in a transaction's details, and files to choose in its form.

import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { transactionIndex } from "../../srcs/ledger/memo";
import { markPatches } from "../../srcs/ledger/periods";
import { TransactionForm } from "../../srcs/ui/views/forms/transaction";
import { documentItems, metaKeyItems } from "../../srcs/ui/items";
import { TransactionDetails } from "../../srcs/ui/views/transaction";
import {
  contextOf,
  DECLARATIONS,
  hostOf,
  ledger,
  ledgerOf,
  surface,
  type FakeElement,
} from "../helpers";

const IN_FOLDER = {
  "main.hueke": `${DECLARATIONS}\ninclude years/2026.hueke\n`,
  "years/2026.hueke": `2026-10-12 %lunch "Lunch"
    ;; document: scans/lunch.png
    Expenses:Food   120 NTD
        ;; document: scans/gone.png
    Assets:Cash
        ;; document: https://example.com/slip
`,
};

describe("a document in a transaction's details", () => {
  const context = contextOf(ledgerOf(IN_FOLDER), { documents: ["years/scans/lunch.png"] });
  const { el, html } = surface();
  new TransactionDetails("lunch").render(context.c, html);

  it("opens the file it names from the folder of the file it is written in", () => {
    const links = el.all("hueke-document");
    expect(links.map((x) => x.textContent)).toEqual(["scans/lunch.png"]);
    links[0]?.fire("click");
    expect(context.files).toEqual(["years/scans/lunch.png"]);
  });

  it("says when there is no such file", () => {
    const missing = el.all("hueke-document-missing");
    expect(missing.map((x) => x.textContent)).toEqual([` (${t("catalog.file.missing")})`]);
  });

  it("links to a web address", () => {
    expect(el.tags("a").map((x) => x.getAttribute("href"))).toEqual(["https://example.com/slip"]);
  });
});

describe("a document a period takes from its rule", () => {
  const files = {
    "main.hueke": `${DECLARATIONS}
include years/2026.hueke
schedule %rent "Rent"
    from 2026-10-05
    every 1 month
    Expenses:Housing   15000 NTD
        ;; document: lease.pdf
    Bank:Checking
`,
    "years/2026.hueke": `2026-10-06 %rent/2026-10
    Bank:Checking   -15000 NTD
`,
  };
  const context = contextOf(ledgerOf(files), { documents: ["lease.pdf"] });
  const { ledger: hueke } = context.c;

  it("opens from the rule's folder", () => {
    const { el, html } = surface();
    new TransactionDetails("rent/2026-10").render(context.c, html);
    el.one("hueke-document").fire("click");
    expect(context.files).toEqual(["lease.pdf"]);
  });

  it("is written in full as the period's own file finds it", () => {
    const tx = transactionIndex(hueke).get("rent/2026-10");
    if (!tx) throw new Error("no period");
    const [patch] = markPatches(hueke, "main.hueke", tx, undefined, "cleared");
    expect(patch?.source).toBe("years/2026.hueke");
    expect(patch?.text).toContain(";; document: ../lease.pdf");
  });
});

describe("a document in the transaction form", () => {
  it("is a key to choose though the ledger has none, once", () => {
    const documents = (text: string): number =>
      metaKeyItems(ledger(text)).filter((i) => i.id === "document").length;
    expect(documents(DECLARATIONS)).toBe(1);
    expect(
      documents(
        `${DECLARATIONS}\n2026-10-12 "A"\n    ;; document: a.png\n    Expenses:Food  1 NTD\n    Assets:Cash\n`,
      ),
    ).toBe(1);
  });

  it("lists the files by name, written from the ledger file's folder", () => {
    const host = hostOf({ documents: () => ["scans/b.png", "a.png"] });
    expect(documentItems(host, "years/2026.hueke")).toEqual([
      { id: "../scans/b.png", label: "b.png", title: "scans/b.png", note: "scans" },
      { id: "../a.png", label: "a.png", title: "a.png" },
    ]);
  });

  it("is found from the other file when the transaction goes there", () => {
    const context = contextOf(ledgerOf(IN_FOLDER), { documents: ["a.png"] });
    const form = new TransactionForm({ mode: "new" });
    let el: FakeElement = surface().el;
    const draw = (): void => {
      const s = surface();
      el = s.el;
      form.render(context.c, s.html);
    };
    context.redrawWith(draw);
    draw();
    const add = el
      .all("hueke-chip-edit")
      .find((x) => x.textContent === t("form.add", { field: t("form.meta") }));
    add?.fire("click");
    const [key] = el.all("hueke-form-meta-key");
    const [value] = el.all("hueke-form-meta-value");
    if (!key || !value) throw new Error("no metadata field");
    key.value = "document";
    key.fire("input");
    value.value = "a.png";
    value.fire("input");
    el.one("hueke-form-file").fire("click");
    context.menus
      .at(-1)
      ?.find((m) => m.title === "years/2026.hueke")
      ?.onClick();
    expect(el.all("hueke-chip-edit").map((x) => x.textContent)).toContain("document: ../a.png");
  });
});

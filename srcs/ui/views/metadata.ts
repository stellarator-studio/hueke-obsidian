// Metadata as the details of a record or a declaration show it: its declared name, and its value as
// text, but for one that names a file or a web address, which opens it.

import { t } from "../../i18n";
import { documentTarget } from "../../ledger/documents";
import { metadataKey, metadataName } from "../../ledger/metadata";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import type { factList } from "./controls";
import type { PageContext } from "./context";
import type { InlineFacts } from "./read-form";

/** Draws the value of a metadata written in the module at `source`. */
export function metadataValue(
  c: PageContext,
  el: HTMLElement,
  source: string,
  key: string,
  value: string,
): void {
  const declared = metadataKey(c.ledger, source, key);
  // Under another name, the key as written is told by the tooltip.
  if (declared?.displayName !== undefined) el.title = key;
  const target =
    declared?.type === "file" || declared?.type === "url"
      ? documentTarget(source, value)
      : undefined;
  if (!target || (declared?.type === "url" && !("url" in target))) {
    el.append(value);
    return;
  }
  if ("url" in target) {
    createEl(el, "a", {
      cls: "external-link",
      text: value,
      attr: { href: target.url, target: "_blank", rel: "noopener" },
    });
    return;
  }
  const { path } = target;
  if (!c.host.hasFile(path)) {
    el.append(value);
    createSpan(el, { cls: "hueke-document-missing", text: ` (${t("catalog.file.missing")})` });
    return;
  }
  activatable(
    createSpan(el, {
      cls: "hueke-link hueke-document",
      text: value,
      attr: { title: declared?.displayName === undefined ? path : `${key}: ${path}` },
    }),
    () => {
      c.openFile(path);
    },
  );
}

/** The metadata of a record in the module at `source`, a fact for each key. */
export function metadataFacts(
  c: PageContext,
  facts: InlineFacts,
  source: string,
  meta: Readonly<Record<string, string>>,
): void {
  for (const [key, value] of Object.entries(meta))
    metadataValue(c, facts.fact(metadataName(c.ledger, source, key)), source, key, value);
}

/** The metadata of a declaration, which is in the root module: a line for each key, if any. */
export function metadataFact(
  c: PageContext,
  fact: ReturnType<typeof factList>,
  label: string,
  meta: Readonly<Record<string, string>>,
): void {
  const entries = Object.entries(meta);
  if (entries.length > 0)
    fact(label, undefined, (dd) => {
      for (const [key, value] of entries)
        metadataValue(
          c,
          createDiv(dd, { text: `${metadataName(c.ledger, c.ledger.root, key)}: ` }),
          c.ledger.root,
          key,
          value,
        );
    });
}

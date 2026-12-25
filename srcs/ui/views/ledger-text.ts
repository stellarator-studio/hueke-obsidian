// Ledger text as the views show it.

import { HIDDEN } from "../../ledger/display";
import { tokens } from "../../ledger/tokens";
import { createSpan } from "../dom";

/** Ledger text, colored as the editor colors it; with `hide`, its numbers as `HIDDEN`. */
export function highlighted(pre: HTMLElement, text: string, hide: boolean): void {
  text.split("\n").forEach((line, i) => {
    if (i > 0) pre.append("\n");
    let at = 0;
    for (const tok of tokens(line)) {
      if (tok.from > at) pre.append(line.slice(at, tok.from));
      const written = line.slice(tok.from, tok.to);
      createSpan(pre, {
        cls: `hueke-tok-${tok.type}`,
        text: hide && tok.type === "number" ? HIDDEN : written,
      });
      at = tok.to;
    }
    if (at < line.length) pre.append(line.slice(at));
  });
}

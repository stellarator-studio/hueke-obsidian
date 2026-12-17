// A new ledger: the path of its root file, from what is typed and the ledger scope, and the text
// it starts with, which Core writes as it writes any other change. Draws nothing.

import { Hueke, parse, setOption } from "@hueke/hueke";
import { applyPatches } from "./patch";
import { inScope, scopeEntries } from "./roots";
import { isLedgerPath } from "./store";

const NAME = "main.hueke";

/** Where a new ledger goes unless another path is typed: the first place the scope looks in. */
export function usualPath(scope: string): string {
  const first = scopeEntries(scope)[0];
  if (first === undefined) return NAME;
  return isLedgerPath(first) ? first : `${first}/${NAME}`;
}

/**
 * The vault path typed for a new ledger, with the extension added when it is left out; a path
 * ending in "/" is a folder. "\" separates names too, and a no-break space is a space, as the
 * platform takes them. Empty when nothing is typed.
 */
export function ledgerPath(typed: string): string {
  const parts = typed
    .normalize("NFC")
    .replace(/[\u00a0\u202f]/g, " ")
    .split(/[\\/]/)
    .map((part) => part.trim());
  const names = parts.filter((part) => part !== "");
  if (names.length === 0) return "";
  if (parts.at(-1) === "") names.push(NAME);
  const path = names.join("/");
  return isLedgerPath(path) ? path : `${path}.hueke`;
}

/** Whether a name in the path starts with ".": hidden, or a step out of the vault, as "..". */
export function isHiddenPath(path: string): boolean {
  return path.split("/").some((name) => name.startsWith("."));
}

/** The scope with a new root added, when it does not look there yet; else as it is. */
export function scopeWith(scope: string, path: string): string {
  return inScope(path, scopeEntries(scope)) ? scope : `${scope.trimEnd()}\n${path}`;
}

/** The text of a new ledger: its time zone, which Core warns about when a ledger has none. */
export function newLedgerText(path: string, zone: string): string {
  const ledger = new Hueke();
  ledger.load(path, parse(path, ""));
  ledger.init(path);
  return applyPatches("", "", setOption(ledger, "timezone", zone)) ?? "";
}

/** The device's time zone. */
export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

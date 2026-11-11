// A ledger's settings as its root module writes them (hueke docs/core/settings.md): for each
// setting, what is written, where, and what Core reports about it. The value in effect is Core's
// `ledger.settings`; only the root module's settings take effect, so the others are not read.

import type { DeclarationData, Diagnostic, Hueke, SourceSpan } from "@hueke/hueke";

/** The settings, in the order of Core's table. */
export const OPTION_NAMES = [
  "timezone",
  "pad-account",
  "week-start",
  "strict",
  "income-expense",
  "decimal-mark",
  "group-mark",
] as const;

export type OptionName = (typeof OPTION_NAMES)[number];

export interface OptionState {
  readonly name: OptionName;
  /** The value of its first writing in the root module; absent when it is not written. */
  readonly written?: string;
  /** Where the root module writes it, in written order. */
  readonly spans: readonly SourceSpan[];
  /** What Core reports about it: diagnostics on its writings, and a missing time zone. */
  readonly diagnostics: readonly Diagnostic[];
}

/** Every setting of the ledger, in the order of `OPTION_NAMES`. */
export function optionStates(ledger: Hueke, diagnostics: readonly Diagnostic[]): OptionState[] {
  const root = ledger.data.get(ledger.root);
  const items = root?.items ?? [];
  return OPTION_NAMES.map((name) => {
    const writings = items.filter(
      (i): i is DeclarationData & { readonly span: SourceSpan } =>
        i.kind === "option" && i.args[0] === name && i.span !== undefined,
    );
    const spans = writings.map((w) => w.span);
    const starts = new Set(spans.map((s) => s.start));
    const about = diagnostics.filter(
      (d) =>
        d.source === ledger.root &&
        ((d.span !== undefined && d.code.startsWith("option.") && starts.has(d.span.start)) ||
          (name === "timezone" && d.code === "option.missing-timezone")),
    );
    const [first] = writings;
    return {
      name,
      ...(first && { written: first.args.slice(1).join(" ") }),
      spans,
      diagnostics: about,
    };
  });
}

/** How a number is written with these marks, as an example: `1,234.56`. */
export function numberExample(decimalMark: string, groupMark: string | null): string {
  return `1${groupMark ?? ""}234${decimalMark}56`;
}

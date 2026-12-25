// Where something is written: a module's logical path and, when known, its line and column.

import {
  position,
  type Account,
  type Commodity,
  type Diagnostic,
  type Entity,
  type Hueke,
  type MetadataKey,
} from "@hueke/hueke";

/** A place in a module: its logical path and, when known, 1-based line and column. */
export interface Place {
  readonly source: string;
  readonly line?: number;
  readonly column?: number;
}

/** Where a span of a module is, or undefined when the record has no source. */
export function placeOf(
  ledger: Hueke,
  source: string | undefined,
  span: { readonly start: number } | undefined,
): Place | undefined {
  if (source === undefined) return undefined;
  const data = ledger.data.get(source);
  return data && span ? { source, ...position(data, span.start) } : { source };
}

/** Where an entity is declared, or undefined when it is used without a declaration. */
export const entityPlace = (ledger: Hueke, entity: Entity): Place | undefined =>
  declarationPlace(ledger, "entity", entity);

/** Where a commodity is declared, or undefined when it is used without a declaration. */
export const commodityPlace = (ledger: Hueke, commodity: Commodity): Place | undefined =>
  declarationPlace(ledger, "commodity", commodity);

/** Where an account is declared, or undefined when it is used without a declaration. */
export const accountPlace = (ledger: Hueke, account: Account): Place | undefined =>
  declarationPlace(ledger, "account", account);

/** Where a metadata key is declared, or undefined when it is used or built in without one. */
export const metadataPlace = (ledger: Hueke, key: MetadataKey): Place | undefined =>
  declarationPlace(ledger, "metadata", { id: key.key, ...(key.span && { span: key.span }) });

/**
 * Where a declaration is. Core gives the declaration's span but not its module; only the root
 * module's declarations take effect (hueke docs/core/modules.md, "Declarations in included
 * modules"), so it is in the root module, checked to have a declaration of that kind and ID at that
 * span.
 */
function declarationPlace(
  ledger: Hueke,
  kind: "account" | "entity" | "commodity" | "metadata",
  declared: { readonly id: string; readonly span?: { readonly start: number } },
): Place | undefined {
  const span = declared.span;
  if (!span) return undefined;
  const data = ledger.data.get(ledger.root);
  const found = data?.items.some(
    (i) => i.kind === kind && i.span?.start === span.start && i.args[0] === declared.id,
  );
  return found ? placeOf(ledger, ledger.root, span) : undefined;
}

/** The diagnostics Core reports at a place: on the record that starts where `span` does. */
export const diagnosticsAt = (
  diagnostics: readonly Diagnostic[],
  source: string | undefined,
  span: { readonly start: number } | undefined,
): Diagnostic[] =>
  span === undefined
    ? []
    : diagnostics.filter((d) => d.source === source && d.span?.start === span.start);

export function diagnosticPlace(ledger: Hueke, d: Diagnostic): Place | undefined {
  return placeOf(ledger, d.source, d.span);
}

export function placeText(place: Place | undefined): string {
  if (!place) return "";
  return [place.source, place.line, place.column].filter((x) => x !== undefined).join(":");
}

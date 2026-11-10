// Where something is written: a module's logical path and, when known, its line and column.

import { position, type Diagnostic, type Entity, type Hueke } from "@hueke/hueke";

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

/**
 * Where an entity is declared, or undefined when it is used without a declaration. Core gives the
 * declaration's span but not its module, so the module is the one with an `entity` declaration of
 * that ID at that span: offsets alone repeat across files, such as a declaration at the top of
 * each.
 */
export function entityPlace(ledger: Hueke, entity: Entity): Place | undefined {
  const span = entity.span;
  if (!span) return undefined;
  for (const [source, data] of ledger.data)
    if (
      data.items.some(
        (i) => i.kind === "entity" && i.span?.start === span.start && i.args[0] === entity.id,
      )
    )
      return placeOf(ledger, source, span);
  return undefined;
}

export function diagnosticPlace(ledger: Hueke, d: Diagnostic): Place | undefined {
  return placeOf(ledger, d.source, d.span);
}

export function placeText(place: Place | undefined): string {
  if (!place) return "";
  return [place.source, place.line, place.column].filter((x) => x !== undefined).join(":");
}

// The editor extension for .hueke files: syntax highlighting of the visible lines, the ledger's
// diagnostics underlined where they are, and a class on the editor for its own styles, such as a
// monospace font. The platform tells which file an editor shows; other files are left alone.

import { RangeSetBuilder, StateEffect, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import { tokens } from "../ledger/tokens";
import type { LedgerStore } from "../ledger/store";

/** Sent to every editor when the ledger reloads. */
const reloaded = StateEffect.define();

const marks = new Map<string, Decoration>();
const markOf = (cls: string, title?: string): Decoration => {
  if (title !== undefined) return Decoration.mark({ class: cls, attributes: { title } });
  let m = marks.get(cls);
  if (!m) marks.set(cls, (m = Decoration.mark({ class: cls })));
  return m;
};

function highlight(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    let line = view.state.doc.lineAt(from);
    for (;;) {
      for (const t of tokens(line.text))
        builder.add(line.from + t.from, line.from + t.to, markOf(`hueke-tok-${t.type}`));
      if (line.to >= to || line.number >= view.state.doc.lines) break;
      line = view.state.doc.line(line.number + 1);
    }
  }
  return builder.finish();
}

/**
 * The diagnostics of this file. Their offsets are into the text the ledger was loaded from, so
 * they are shown only while the editor holds that text; edits after that map them along.
 */
function diagnostics(view: EditorView, store: LedgerStore, path: string): DecorationSet {
  const text = store.textOf(path);
  if (text === undefined || text !== view.state.doc.toString()) return Decoration.none;
  const length = view.state.doc.length;
  const ranges = store
    .diagnosticsIn(path)
    .filter((d) => d.span !== undefined)
    .map((d) => {
      const from = Math.min(d.span?.start ?? 0, length);
      let to = Math.min(d.span?.end ?? 0, length);
      // An empty span still gets a visible mark: the rest of its line.
      if (to <= from) to = view.state.doc.lineAt(from).to;
      return { from, to, d };
    })
    .filter((r) => r.to > r.from)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  return Decoration.set(
    ranges.map((r) =>
      markOf(`hueke-diag hueke-diag-${r.d.severity}`, `${r.d.code}: ${r.d.message}`).range(
        r.from,
        r.to,
      ),
    ),
  );
}

/** `pathOf` gives the path of the ledger file an editor shows, or undefined for any other file. */
export function ledgerEditor(
  store: LedgerStore,
  pathOf: (view: EditorView) => string | undefined,
): Extension {
  class Ledger implements PluginValue {
    highlight: DecorationSet;
    diagnostics: DecorationSet;
    /** The ledger file shown, followed on every update: an editor may move to another file. */
    #path: string | undefined;
    readonly #unsubscribe: () => void;

    constructor(view: EditorView) {
      this.#path = pathOf(view);
      this.highlight = this.#path ? highlight(view) : Decoration.none;
      this.diagnostics = this.#path ? diagnostics(view, store, this.#path) : Decoration.none;
      // Only an editor showing a ledger file reacts to a reload.
      this.#unsubscribe = store.on(() => {
        if (pathOf(view) !== undefined) view.dispatch({ effects: reloaded.of(null) });
      });
    }

    update(u: ViewUpdate): void {
      const path = pathOf(u.view);
      if (path !== this.#path) {
        // Another file: drawn anew, or nothing for a file that is not a ledger's.
        this.#path = path;
        this.highlight = path ? highlight(u.view) : Decoration.none;
        this.diagnostics = path ? diagnostics(u.view, store, path) : Decoration.none;
        return;
      }
      if (!path) return;
      if (u.docChanged || u.viewportChanged) this.highlight = highlight(u.view);
      if (u.transactions.some((t) => t.effects.some((e) => e.is(reloaded))))
        this.diagnostics = diagnostics(u.view, store, path);
      else if (u.docChanged) this.diagnostics = this.diagnostics.map(u.changes);
    }

    destroy(): void {
      this.#unsubscribe();
    }
  }

  const plugin = ViewPlugin.fromClass(Ledger);
  return [
    plugin,
    EditorView.decorations.of((view) => view.plugin(plugin)?.highlight ?? Decoration.none),
    EditorView.decorations.of((view) => view.plugin(plugin)?.diagnostics ?? Decoration.none),
    // Asked again on every update, so an editor that moves to another file follows it.
    EditorView.editorAttributes.of((view) =>
      pathOf(view) === undefined ? null : { class: "hueke-editor" },
    ),
  ];
}

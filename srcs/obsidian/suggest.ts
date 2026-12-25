// Obsidian's popup for the names listed while a .hueke file is typed.

import {
  EditorSuggest,
  type Editor,
  type EditorPosition,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
  type Plugin,
  type TFile,
} from "obsidian";
import { completionAt, type Completion } from "../ledger/complete";
import { suggestions, type Suggestion } from "../ui/completion";
import type { Host } from "../ui/host";
import { rowText } from "../ui/views/pickers/items";

class LedgerSuggest extends EditorSuggest<Suggestion> {
  /** What the text wants at the cursor, as last asked. */
  #wanted: Completion | undefined;

  constructor(
    plugin: Plugin,
    private readonly host: Host,
  ) {
    super(plugin.app);
  }

  override onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    file: TFile | null,
  ): EditorSuggestTriggerInfo | null {
    if (file?.extension !== "hueke") return null;
    this.#wanted = completionAt((line) => editor.getLine(line), cursor.line, cursor.ch);
    if (!this.#wanted) return null;
    const { from, query } = this.#wanted;
    return { start: { line: cursor.line, ch: from }, end: cursor, query };
  }

  override getSuggestions({ editor, file, start }: EditorSuggestContext): Suggestion[] {
    const { store } = this.host;
    const root = store.rootOf(file.path);
    const ledger = root === undefined ? undefined : store.ledgers.get(root)?.ledger;
    if (!ledger || !this.#wanted) return [];
    const rest = editor.getLine(start.line).slice(this.#wanted.to);
    return suggestions(ledger, this.host, file.path, this.#wanted, rest);
  }

  override renderSuggestion({ item }: Suggestion, el: HTMLElement): void {
    el.addClass("hueke-completion");
    rowText(el, item);
  }

  override selectSuggestion({ text }: Suggestion): void {
    const { context } = this;
    const wanted = this.#wanted;
    this.close();
    if (!context || !wanted) return;
    const { editor, start } = context;
    editor.replaceRange(text, start, { line: start.line, ch: wanted.to });
    editor.setCursor({ line: start.line, ch: start.ch + text.length });
  }
}

/** Lists the ledger's names in .hueke files until the plugin unloads. */
export function registerLedgerSuggest(plugin: Plugin, host: Host): void {
  const suggest = new LedgerSuggest(plugin, host);
  plugin.registerEditorSuggest(suggest);
  // Obsidian asks each list in turn and stops at the first that takes the place: its own of the
  // vault's tags would take every `#`. Not a public API; without it only tags are not listed.
  const { editorSuggest } = plugin.app.workspace as unknown as {
    readonly editorSuggest?: { readonly suggests?: unknown };
  };
  const all = editorSuggest?.suggests;
  if (!Array.isArray(all) || !all.includes(suggest)) return;
  all.splice(all.indexOf(suggest), 1);
  all.unshift(suggest);
}

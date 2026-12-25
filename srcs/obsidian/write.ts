// Writing ledger files in the vault, for the views: a write of Core's patches, with a notice that
// undoes it, and a new file. The ledgers reload at once after each rather than wait for the files
// to settle, so the next change is made on the new text.

import { normalizePath, Notice, type TFile, type Vault } from "obsidian";
import { t } from "../i18n";
import { applyEdits, restore, type TextFiles, type Written } from "../ledger/apply";
import type { Host } from "../ui/host";

/** How long the notice of a write, with its undo button, stays, in milliseconds. */
const UNDO_NOTICE_MS = 10_000;

/** What the host writes with; `reload` loads the ledgers again. */
export function vaultWriter(
  vault: Vault,
  reload: () => Promise<void>,
): Pick<Host, "applyEdits" | "createFile"> {
  const files: TextFiles<TFile> = {
    find: (path) => vault.getFileByPath(path) ?? undefined,
    read: (file) => vault.read(file),
    process: (file, change) => vault.process(file, change),
  };

  /** A notice of a write, with a button that puts each file back, while all are as written. */
  const undoNotice = (done: string, written: readonly Written<TFile>[]): void => {
    const fragment = createFragment();
    fragment.createSpan({ text: done });
    const undo = fragment.createEl("button", { cls: "hueke-undo", text: t("write.undo") });
    const notice = new Notice(fragment, UNDO_NOTICE_MS);
    undo.addEventListener("click", (e) => {
      e.stopPropagation();
      notice.hide();
      void restore(files, written).then(async (all) => {
        await reload();
        new Notice(t(all ? "write.undone" : "write.undoChanged"));
      });
    });
  };

  return {
    applyEdits: async (edits, done) => {
      const written = await applyEdits(files, edits);
      await reload();
      if (!written) return "changed";
      undoNotice(done, written);
      return "applied";
    },

    createFile: async (path, text) => {
      const at = normalizePath(path);
      // Asked of the disk: on one that ignores case, a name that differs only in it is the same file.
      if (await vault.adapter.exists(at)) return "exists";
      const folder = at.slice(0, Math.max(at.lastIndexOf("/"), 0));
      if (folder !== "" && !(await vault.adapter.exists(folder))) await vault.createFolder(folder);
      await vault.create(at, text);
      await reload();
      return "created";
    },
  };
}

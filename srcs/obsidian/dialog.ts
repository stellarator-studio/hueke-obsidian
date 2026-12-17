// A dialog of the views as an Obsidian modal: the rest of the window dimmed, closed by Esc or a
// click outside; on a phone, Obsidian shows it full screen. Its body is a view's, so the views'
// styles and their narrow layouts apply in it.

import { Modal, type App } from "obsidian";
import type { Dialog } from "../ui/host";

class DialogModal extends Modal {
  constructor(
    app: App,
    readonly dialog: Dialog,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass("hueke-dialog");
    this.titleEl.setText(this.dialog.title);
    this.contentEl.addClass("hueke-view");
    // Before the content, as the modal's own ×: in the order they are seen, for the Tab key.
    const tools = createDiv("hueke-dialog-tools");
    this.modalEl.insertBefore(tools, this.contentEl);
    this.dialog.draw(this.contentEl, this.titleEl, tools);
  }

  override onClose(): void {
    this.contentEl.empty();
    this.dialog.onClose();
  }
}

/** Opens a dialog; returns what closes it. */
export function openDialog(app: App, dialog: Dialog): () => void {
  const modal = new DialogModal(app, dialog);
  modal.open();
  return () => {
    modal.close();
  };
}

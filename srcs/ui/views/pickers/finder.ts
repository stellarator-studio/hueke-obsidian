// A finder: a button that opens the search list of the pickers to choose one item, such as an
// account to go to: floating under it, or in a sheet on a touch screen.

import { t } from "../../../i18n";
import { createDiv } from "../../dom";
import { choicePicker, type ChoiceOptions } from "./choice";
import { closeOnOutside, fitBelow } from "./floating";
import { isTouch, sheetPicker } from "./sheet";

interface FinderOptions extends Pick<
  ChoiceOptions,
  "items" | "suggested" | "now" | "opened" | "within"
> {
  readonly onChoose: (id: string) => void;
}

/**
 * Gives what a press on `button` runs: it opens the list, under `anchor`, which holds the button,
 * or closes it again. `options` is asked each time it opens; `label` titles the sheet. Escape or
 * a press outside the anchor closes it too, without drawing the page again, as the press may be
 * on something about to be clicked; the focus goes back to the button when it was in the list.
 */
export function finder(
  button: HTMLElement,
  anchor: HTMLElement,
  label: string,
  options: () => FinderOptions,
): () => void {
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  let close: (() => void) | undefined;
  return () => {
    if (close) {
      close();
      return;
    }
    const { onChoose, ...list } = options();
    const choice = {
      ...list,
      selected: [],
      single: true,
      placeholder: t("picker.search"),
      onChange: ([id]: readonly string[]) => {
        if (id !== undefined) onChoose(id);
      },
    };
    if (isTouch(button)) {
      sheetPicker(button, label, choice);
      return;
    }
    const box = createDiv(anchor, { cls: "hueke-floating hueke-finder" });
    const shut = (): void => {
      if (close !== shut) return;
      close = undefined;
      stop();
      const focused = box.contains(box.ownerDocument.activeElement);
      box.remove();
      button.setAttribute("aria-expanded", "false");
      if (focused) button.focus({ preventScroll: true });
    };
    const stop = closeOnOutside(anchor, shut);
    close = shut;
    button.setAttribute("aria-expanded", "true");
    choicePicker(box, { ...choice, boxed: true, onClose: shut });
    fitBelow(box);
  };
}

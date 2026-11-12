// A tooltip in Obsidian's style over any element, an SVG one included, which Obsidian's own
// `displayTooltip` does not show over. It is Obsidian's tooltip element, placed above the element
// (below it when there is no room above), and goes once the pointer leaves it or is over something
// else, such as when a redraw replaces the element, or leaves the window.

/** How far the tooltip stands from the element, and at least from the window's edges, in pixels. */
const GAP = 8;

let shown: { readonly tip: HTMLElement; readonly stop: () => void } | undefined;

/** Shows a tooltip over `at`, one line per entry, in place of the one shown before. */
export function showTooltip(at: Element, lines: readonly string[]): void {
  hideTooltip();
  const doc = at.ownerDocument;
  const tip = doc.body.createDiv({ cls: "tooltip hueke-tooltip" });
  for (const line of lines) tip.createDiv({ text: line });
  const box = at.getBoundingClientRect();
  const width = doc.documentElement.clientWidth;
  const left = Math.max(
    GAP,
    Math.min(box.left + box.width / 2 - tip.offsetWidth / 2, width - tip.offsetWidth - GAP),
  );
  const above = box.top - tip.offsetHeight - GAP;
  tip.addClass(above >= GAP ? "mod-top" : "mod-bottom");
  tip.style.left = `${String(left)}px`;
  tip.style.top = `${String(above >= GAP ? above : box.bottom + GAP)}px`;
  const leave = (e: Event): void => {
    if (e.target !== at) hideTooltip();
  };
  doc.addEventListener("pointermove", leave);
  doc.addEventListener("pointerdown", hideTooltip);
  doc.addEventListener("wheel", hideTooltip, { passive: true });
  doc.documentElement.addEventListener("pointerleave", hideTooltip);
  at.addEventListener("pointerleave", hideTooltip);
  shown = {
    tip,
    stop: () => {
      doc.removeEventListener("pointermove", leave);
      doc.removeEventListener("pointerdown", hideTooltip);
      doc.removeEventListener("wheel", hideTooltip);
      doc.documentElement.removeEventListener("pointerleave", hideTooltip);
      at.removeEventListener("pointerleave", hideTooltip);
    },
  };
}

/** Hides the tooltip shown, if any. */
export function hideTooltip(): void {
  shown?.stop();
  shown?.tip.remove();
  shown = undefined;
}

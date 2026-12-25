// What the charts in SVG are drawn on, without a chart library: an empty chart to add elements to,
// and a wide one that scrolls sideways by dragging with the mouse.

export const SVG = "http://www.w3.org/2000/svg";

/** The room over a chart for its marker labels, in pixels. */
export const TOP = 16;

/** How far the mouse moves before a press becomes a drag rather than a click, in pixels. */
const DRAG = 4;

/**
 * An empty chart of the given size, and how to add an element to it, with a plain title as its
 * tooltip when given one.
 */
export function canvas(
  doc: Document,
  width: number,
  height: number,
): {
  readonly svg: SVGSVGElement;
  readonly add: (
    tag: string,
    attrs: Readonly<Record<string, string | number>>,
    title?: string,
  ) => SVGElement;
} {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(width)} ${String(height)}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("class", "hueke-chart-svg");
  const add = (
    tag: string,
    attrs: Readonly<Record<string, string | number>>,
    title?: string,
  ): SVGElement => {
    const e = doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (title !== undefined) {
      const tip = doc.createElementNS(SVG, "title");
      tip.textContent = title;
      e.appendChild(tip);
    }
    svg.appendChild(e);
    return e;
  };
  return { svg, add };
}

/**
 * Makes dragging with the mouse scroll `scroll` sideways; touch screens scroll natively. Returns
 * whether the last press was a drag, so a click that ends one does not choose.
 */
export function dragToScroll(scroll: HTMLElement): () => boolean {
  const doc = scroll.ownerDocument;
  let dragged = false;
  scroll.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const start = e.clientX;
    const left = scroll.scrollLeft;
    dragged = false;
    // The scroll follows the pointer once a frame, however often the mouse reports.
    let to = left;
    let frame = 0;
    const view = doc.defaultView;
    const move = (m: PointerEvent): void => {
      const dx = m.clientX - start;
      if (!dragged && Math.abs(dx) > DRAG) {
        dragged = true;
        scroll.classList.add("is-dragging");
      }
      if (!dragged) return;
      to = left - dx;
      if (frame === 0 && view)
        frame = view.requestAnimationFrame(() => {
          frame = 0;
          scroll.scrollLeft = to;
        });
    };
    const up = (): void => {
      if (frame !== 0) view?.cancelAnimationFrame(frame);
      if (dragged) scroll.scrollLeft = to;
      scroll.classList.remove("is-dragging");
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
    };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
  });
  return () => dragged;
}

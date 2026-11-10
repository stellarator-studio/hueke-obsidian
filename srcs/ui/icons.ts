// Icons by name, drawn by the platform: Obsidian has its own icon set, a web page brings one. The
// names are Lucide's, plus Hueke's own `ICON`. Set once at start-up, like the locale.

export type IconDrawer = (el: HTMLElement, name: string) => void;

let drawer: IconDrawer = () => {
  // No icons until the platform gives a drawer.
};

export function setIconDrawer(draw: IconDrawer): void {
  drawer = draw;
}

/** Puts the named icon into `el`. */
export function icon(el: HTMLElement, name: string): void {
  drawer(el, name);
}

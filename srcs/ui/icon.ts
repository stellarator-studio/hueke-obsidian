// Hueke's own icon, a hen with a flame for a tail on an open ledger, kept as an SVG file in Core
// (`hueke/assets/hueke.svg`) so it can be viewed and edited as an image. Platforms that register
// icons by their content, such as Obsidian's `addIcon`, take what is inside the `<svg>` element.

import svg from "@hueke/hueke/assets/hueke.svg";

export const ICON = "hueke";

/** The whole SVG document, for platforms that take a file, such as a favicon. */
export const ICON_FILE = svg;

/** The drawing inside the `<svg>` element, without comments. */
export const ICON_SVG = svg
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/^[\s\S]*?<svg[^>]*>/, "")
  .replace(/<\/svg>[\s\S]*$/, "")
  .trim();

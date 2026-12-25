// SVG files are bundled as their text (esbuild's `text` loader; a Vitest plugin in tests).
declare module "*.svg" {
  const svg: string;
  export default svg;
}

// So are Markdown files, such as Core's instructions for AI agents.
declare module "*.md" {
  const text: string;
  export default text;
}

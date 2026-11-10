// SVG files are bundled as their text (esbuild's `text` loader; a Vitest plugin in tests).
declare module "*.svg" {
  const svg: string;
  export default svg;
}

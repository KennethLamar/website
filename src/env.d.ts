/// <reference path="../.astro/types.d.ts" />

declare module 'virtual:katex-css.css?inline' {
  const css: string;
  export default css;
}
declare module '*.woff2?url' {
  const src: string;
  export default src;
}

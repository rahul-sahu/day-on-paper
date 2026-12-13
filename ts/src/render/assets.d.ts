// A .woff2 import is the file as base64 text, inlined by esbuild (scripts/build.mjs) and by the
// plugin in vitest.config.ts.
declare module "*.woff2" {
  const base64: string;
  export default base64;
}

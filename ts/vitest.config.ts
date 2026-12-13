import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      // the same as esbuild's base64 loader in scripts/build.mjs: a .woff2 import is its bytes as base64
      name: "woff2-base64",
      enforce: "pre",
      load(id) {
        const file = id.split("?")[0]!;
        if (file.endsWith(".woff2")) return `export default ${JSON.stringify(readFileSync(file).toString("base64"))};`;
        return null;
      },
    },
  ],
});

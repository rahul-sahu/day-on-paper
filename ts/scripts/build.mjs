// Bundle the server into one file with its WebAssembly beside it, laid out as a .mcpb folder:
//   dist/bundle/manifest.json, dist/bundle/server/index.js, dist/bundle/server/pdfium.wasm
// The npm package ships the same server folder (package.json "files" and "bin"), so `npx day-on-paper`
// and the Claude Desktop extension run the very same index.js, which needs no node_modules.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist", "bundle");
// the version is kept in package.json alone; write it into src/version.ts and the manifests first
execFileSync(process.execPath, [join(root, "scripts", "stamp-version.mjs")], { stdio: "inherit" });
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "server"), { recursive: true });

await build({
  entryPoints: [join(root, "src", "server", "main.ts")],
  outfile: join(out, "server", "index.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // the fonts go inside the bundle as base64, so it reads no font file at run time (src/render/fonts.ts)
  loader: { ".woff2": "base64" },
  legalComments: "external",
  // some dependencies still call require(); give them one inside the ES module
  // the shebang makes index.js the npm package's `day-on-paper` command
  banner: { js: '#!/usr/bin/env node\nimport { createRequire as __dopRequire } from "node:module"; const require = __dopRequire(import.meta.url);' },
  logLevel: "warning",
});

copyFileSync(join(root, "node_modules", "@embedpdf", "pdfium", "dist", "pdfium.wasm"), join(out, "server", "pdfium.wasm"));
copyFileSync(join(root, "mcpb", "manifest.json"), join(out, "manifest.json"));
copyFileSync(join(root, "..", "LICENSE"), join(out, "LICENSE"));

// licence notices for everything inside the bundle
const notices = ["Day on Paper is MIT licensed. It bundles these libraries:\n"];
for (const pkg of ["@modelcontextprotocol/server", "@modelcontextprotocol/core", "zod", "@embedpdf/pdfium", "smol-toml"]) {
  const dir = join(root, "node_modules", ...pkg.split("/"));
  const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8"));
  notices.push(`- ${pkg} ${meta.version} (${meta.license})`);
}
notices.push("\nPDFium is BSD-3-Clause and Apache-2.0 licensed: https://pdfium.googlesource.com/pdfium/+/main/LICENSE");
writeFileSync(join(out, "THIRD_PARTY_NOTICES.txt"), notices.join("\n") + "\n");
console.error(`built ${out}`);

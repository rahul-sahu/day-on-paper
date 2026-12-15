// The version lives in one place, ts/package.json. This writes it everywhere else that carries it:
//   ts/src/version.ts                         the server's own VERSION (--version, serverInfo, archive)
//   ts/mcpb/manifest.json                     the Claude Desktop extension
//   plugin/.claude-plugin/plugin.json         the Claude Code plugin that runs the npm package
//   plugin/.mcp.json                          the server the plugin runs (`npx -y day-on-paper@latest mcp`)
//   plugin/**/*.md, ts/README.md, README.md,  `day-on-paper@latest` wherever the docs say
//     docs/SKILL.md, docs/index.html            `npx -y day-on-paper@...`
//   server.json                               the MCP Registry entry (npm package + the release's .mcpb)
//
// The plugin and the docs run `day-on-paper@latest`, so an app picks up each release the next time it
// starts the server: npx checks npm for the newest version on every start (and uses its cached copy
// when offline). Every x.y.z release is published under the `latest` dist-tag; prereleases go
// under `next`. (Anthropic's plugin directory refuses @latest: a listed copy would need an exact version.)
//
//   node scripts/stamp-version.mjs                 write them (npm run build and `npm version` run this)
//   node scripts/stamp-version.mjs --check         exit 1, naming the files, if any is out of date
//   node scripts/stamp-version.mjs --print-tag     print the npm dist-tag this version publishes under
//   node scripts/stamp-version.mjs --mcpb <file>   also put <file>'s SHA-256 into server.json (release time)
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ts = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(ts, "..");
const pkg = JSON.parse(readFileSync(join(ts, "package.json"), "utf-8"));
const { name, version } = pkg;
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`package.json version ${version} is not x.y.z or x.y.z-pre`);

/** The npm dist-tag a version publishes under (release.yml): latest for x.y.z, next for prereleases (1.0.0-rc.1). */
const distTag = version.includes("-") ? "next" : "latest";
const REPO_URL = "https://github.com/rahul-sahu/day-on-paper";
const PLACEHOLDER_SHA = "0".repeat(64);

const args = process.argv.slice(2);
if (args[0] === "--print-tag") {
  process.stdout.write(`${distTag}\n`);
  process.exit(0);
}
const check = args.includes("--check");
const mcpbAt = args.indexOf("--mcpb");
const mcpbSha = mcpbAt >= 0 ? createHash("sha256").update(readFileSync(args[mcpbAt + 1])).digest("hex") : null;

const json = (v) => JSON.stringify(v, null, 2) + "\n";
const readJson = (p) => JSON.parse(readFileSync(p, "utf-8"));

/** [path, what the file should hold] */
const want = [];

want.push([join(ts, "src", "version.ts"),
  `// The app's version, stamped from package.json by scripts/stamp-version.mjs (do not edit by hand);
// the archive records it with every paper.
export const VERSION = ${JSON.stringify(version)};
`]);

const manifestPath = join(ts, "mcpb", "manifest.json");
want.push([manifestPath, json({ ...readJson(manifestPath), version })]);

const pluginPath = join(repo, "plugin", ".claude-plugin", "plugin.json");
want.push([pluginPath, json({ ...readJson(pluginPath), name, version })]);

const mcpPath = join(repo, "plugin", ".mcp.json");
want.push([mcpPath, json({ mcpServers: { [name]: { command: "npx", args: ["-y", `${name}@latest`, "mcp"] } } })]);

// day-on-paper@next, @latest or @x.y.z(-pre) in the docs becomes day-on-paper@latest
const spec = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}@(next|latest|\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?)(?![0-9A-Za-z.-]*[0-9A-Za-z])`, "g");
const docs = [join(ts, "README.md"), join(repo, "README.md"), join(repo, "docs", "SKILL.md"), join(repo, "docs", "index.html"),
  ...readdirSync(join(repo, "plugin"), { recursive: true }).filter((f) => String(f).endsWith(".md")).map((f) => join(repo, "plugin", String(f)))];
for (const path of docs) want.push([path, readFileSync(path, "utf-8").replace(spec, `${name}@latest`)]);

const serverPath = join(repo, "server.json");
const server = readJson(serverPath);
if (server.name !== pkg.mcpName) throw new Error(`server.json name ${server.name} is not package.json mcpName ${pkg.mcpName}`);
server.version = version;
for (const p of server.packages) {
  if (p.registryType === "npm") {
    p.identifier = name;
    p.version = version;
  } else if (p.registryType === "mcpb") {
    p.identifier = `${REPO_URL}/releases/download/v${version}/${name}.mcpb`;
    // the committed file holds a placeholder: the real hash exists only once the release's .mcpb is built
    p.fileSha256 = mcpbSha ?? (check ? p.fileSha256 : PLACEHOLDER_SHA);
  }
}
want.push([serverPath, json(server)]);

const stale = [];
for (const [path, text] of want) {
  let have = null;
  try {
    have = readFileSync(path, "utf-8");
  } catch {}
  if (have === text) continue;
  if (check) stale.push(relative(repo, path));
  else writeFileSync(path, text);
}
if (stale.length) {
  process.stderr.write(`Out of date with ts/package.json ${version}: ${stale.join(", ")}\nRun: npm run stamp (in ts/)\n`);
  process.exit(1);
}

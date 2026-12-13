// Pack the npm package the way `npm publish` would, install the tarball into an empty folder with
// nothing else, and check it works there: `npx day-on-paper --version`, `--help`, and an MCP stdio
// handshake that lists the twelve tools with nothing but JSON-RPC on stdout.
//   node scripts/smoke-pack.mjs [--keep] [--out <dir>]
//   --out leaves the tested tarball in <dir> (the release workflow publishes that very file)
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
const TOOLS = ["get_newspaper_spec", "get_reader_profile", "save_reader_profile", "get_quotes", "render_newspaper",
  "get_headlines", "get_weather", "get_daily_quote", "print_newspaper", "show_newspaper", "save_delivery_preference", "list_printers"];
const work = mkdtempSync(join(tmpdir(), "dop-pack-"));
const fail = (msg) => {
  process.stderr.write(`smoke-pack: ${msg}\n`);
  process.exit(1);
};

// 1. npm pack (its prepack script builds the bundle first)
const packed = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", work], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "inherit"] }))[0];
const tgz = join(work, packed.filename);
const files = packed.files.map((f) => f.path).sort();
const kb = (n) => `${(n / 1024).toFixed(0)} kB`;
const report = [`${packed.filename}: ${kb(packed.size)} packed, ${kb(packed.unpackedSize)} unpacked, ${files.length} files`,
  ...packed.files.map((f) => `  ${f.path} (${kb(f.size)})`)];
console.log(report.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### npm package\n\n\`\`\`\n${report.join("\n")}\n\`\`\`\n`);

// 2. what it holds: the bundle and the files npm always adds, never the source, tests or parity harness
const allowed = (p) => p.startsWith("dist/bundle/") || ["package.json", "README.md"].includes(p);
const stray = files.filter((p) => !allowed(p) || /^(src|test|parity|scripts|node_modules)\//.test(p));
if (stray.length) fail(`unexpected files in the tarball: ${stray.join(", ")}`);
for (const need of [pkg.bin["day-on-paper"], "dist/bundle/server/pdfium.wasm", "dist/bundle/LICENSE", "package.json", "README.md"])
  if (!files.includes(need)) fail(`the tarball lacks ${need}`);
if (pkg.dependencies && Object.keys(pkg.dependencies).length) fail(`the package must have no runtime dependencies: ${Object.keys(pkg.dependencies).join(", ")}`);

// 3. install it into an empty folder, with nothing else
const app = join(work, "app");
mkdirSync(app);
writeFileSync(join(app, "package.json"), JSON.stringify({ name: "smoke", private: true }) + "\n");
execFileSync("npm", ["install", tgz, "--omit=dev", "--no-audit", "--no-fund"], { cwd: app, stdio: ["ignore", "inherit", "inherit"] });
const installed = readdirSync(join(app, "node_modules")).filter((n) => !n.startsWith("."));
if (installed.join() !== pkg.name) fail(`node_modules should hold only ${pkg.name}, not ${installed.join(", ")}`);

const home = join(work, "home");
mkdirSync(home);
const env = { ...process.env, HOME: home, USERPROFILE: home, DAYONPAPER_OUT: join(work, "out"), DAYONPAPER_ARCHIVE: "off" };
const npx = (args) => spawnSync("npx", ["day-on-paper", ...args], { cwd: app, env, encoding: "utf-8" });

// 4. --version and --help
const v = npx(["--version"]);
if (v.status !== 0 || v.stdout.trim() !== pkg.version) fail(`npx day-on-paper --version gave ${v.status}: ${v.stdout}${v.stderr}`);
const h = npx(["--help"]);
if (h.status !== 0 || !h.stdout.startsWith("usage: ") || !h.stdout.includes("start")) fail(`npx day-on-paper --help gave ${h.status}: ${h.stdout}${h.stderr}`);
console.log(`npx day-on-paper --version: ${v.stdout.trim()}; --help: ok`);

// 5. the MCP handshake over stdio
const lines = await new Promise((done, reject) => {
  const child = spawn("npx", ["day-on-paper", "mcp"], { cwd: app, env, stdio: ["pipe", "pipe", "inherit"] });
  const got = [];
  let buf = "";
  const timer = setTimeout(() => { child.kill(); reject(new Error(`no answer to tools/list after 60 s; stdout so far: ${got.join("\n")}`)); }, 60_000);
  child.on("error", reject);
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      got.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
      let msg;
      try {
        msg = JSON.parse(got.at(-1));
      } catch {
        msg = null;
      }
      if (msg?.id === 2) {
        clearTimeout(timer);
        child.stdin.end();
        child.kill();
        done(got);
      }
    }
  });
  for (const m of [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
  ]) child.stdin.write(JSON.stringify(m) + "\n");
}).catch((e) => fail(e.message));
const msgs = lines.map((l) => {
  try {
    const m = JSON.parse(l);
    if (m.jsonrpc !== "2.0") throw new Error();
    return m;
  } catch {
    fail(`stdout held a line that is not JSON-RPC: ${l}`);
  }
});
const init = msgs.find((m) => m.id === 1);
if (init?.result?.serverInfo?.version !== pkg.version) fail(`initialize gave ${JSON.stringify(init)}`);
const names = msgs.find((m) => m.id === 2)?.result?.tools?.map((t) => t.name) ?? [];
if (JSON.stringify(names) !== JSON.stringify(TOOLS)) fail(`tools/list gave ${names.length} tools: ${names.join(", ")}`);
console.log(`npx day-on-paper mcp: initialize ok (${init.result.serverInfo.name} ${init.result.serverInfo.version}), ${names.length} tools, ${lines.length} stdout lines, all JSON-RPC`);

const outAt = process.argv.indexOf("--out");
if (outAt >= 0) {
  const dest = join(process.argv[outAt + 1], packed.filename);
  mkdirSync(process.argv[outAt + 1], { recursive: true });
  copyFileSync(tgz, dest);
  console.log(`tarball: ${dest}`);
}
if (!process.argv.includes("--keep")) rmSync(work, { recursive: true, force: true });
else console.log(`kept ${work}`);

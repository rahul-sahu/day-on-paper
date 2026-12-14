// The bundle must run on its own (no node_modules), as Claude Desktop runs a .mcpb, and must
// write nothing but MCP protocol to stdout.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let dir = "";
// CI also runs the bundle under Electron's Node, the way Claude Desktop runs a .mcpb (DOP_RUNTIME=path to electron)
const RUNTIME = process.env.DOP_RUNTIME || process.execPath;

beforeAll(() => {
  execFileSync(process.execPath, ["scripts/build.mjs"], { stdio: "ignore" });
  dir = mkdtempSync(join(tmpdir(), "dop-bundle-"));
  cpSync("dist/bundle", dir, { recursive: true }); // a folder with no node_modules anywhere above it
  mkdirSync(join(dir, "home")); // no config: the reader is new
}, 60_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function talk(messages: object[], waitForIds: number[]): Promise<{ lines: string[]; replies: Map<number, any> }> {
  return new Promise((done, fail) => {
    const child = spawn(RUNTIME, [join(dir, "server", "index.js"), "mcp"], {
      cwd: dir, env: { ...process.env, HOME: join(dir, "home"), DAYONPAPER_OUT: join(dir, "out"), DAYONPAPER_ARCHIVE: "off", ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "pipe"],
    });
    const lines: string[] = [];
    const replies = new Map<number, any>();
    let buf = "";
    const timer = setTimeout(() => { child.kill(); fail(new Error(`timed out; got ${lines.length} lines`)); }, 100_000);
    child.stdout.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        lines.push(line);
        const msg = JSON.parse(line); // throws if anything but protocol reached stdout
        if (typeof msg.id === "number") replies.set(msg.id, msg);
        if (waitForIds.every((id) => replies.has(id))) {
          clearTimeout(timer);
          child.kill();
          done({ lines, replies });
        }
      }
    });
    for (const m of messages) child.stdin.write(JSON.stringify(m) + "\n");
  });
}

const TOOL_NAMES = ["get_newspaper_spec", "get_reader_profile", "save_reader_profile", "get_quotes", "render_newspaper",
  "get_headlines", "get_weather", "get_daily_quote", "print_newspaper", "show_newspaper", "save_delivery_preference", "list_printers",
  "save_day_plan_preference"];
const SAMPLE = JSON.parse(readFileSync(new URL("../../examples/sample_edition.json", import.meta.url), "utf-8"));

describe("the bundled server", () => {
  it("starts with no node_modules, lists its tools and answers calls, with only protocol on stdout", async () => {
    const call = (id: number, name: string, args: object) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    const { lines, replies } = await talk([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      call(3, "get_reader_profile", {}),
      call(4, "get_daily_quote", { mood: "good", style: "stoic" }),
      call(5, "render_newspaper", { edition: SAMPLE, model_label: "Claude" }),
    ], [1, 2, 3, 4, 5]);
    expect(lines.every((l) => JSON.parse(l).jsonrpc === "2.0")).toBe(true);
    expect(replies.get(1).result.serverInfo.name).toBe("dayonpaper");
    expect(replies.get(1).result.instructions).toMatch(/Day on Paper/);
    expect(replies.get(2).result.tools.map((t: any) => t.name)).toEqual(TOOL_NAMES);
    const profile = JSON.parse(replies.get(3).result.content[0].text);
    expect(profile.first_paper).toBe(true);
    const quote = JSON.parse(replies.get(4).result.content[0].text);
    expect(typeof quote.text).toBe("string");
    // The real renderer: the HTML always, and the PDF where the runner has a browser (GitHub's do).
    const r = JSON.parse(replies.get(5).result.content[0].text);
    expect(r.ok).toBe(true);
    expect(existsSync(r.html_path)).toBe(true);
    if (r.pdf_path) expect(r.pages).toBe(2);
    else expect(r.note).toMatch(/^No PDF engine found/);
  }, 120_000);
});

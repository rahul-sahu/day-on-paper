// The bundle must run on its own (no node_modules), as Claude Desktop runs a .mcpb, and must
// write nothing but MCP protocol to stdout.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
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
}, 60_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function talk(messages: object[], waitForIds: number[]): Promise<{ lines: string[]; replies: Map<number, any> }> {
  return new Promise((done, fail) => {
    const child = spawn(RUNTIME, [join(dir, "server", "index.js"), "mcp"], {
      cwd: dir, env: { ...process.env, DAYONPAPER_OUT: join(dir, "out"), ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "pipe"],
    });
    const lines: string[] = [];
    const replies = new Map<number, any>();
    let buf = "";
    const timer = setTimeout(() => { child.kill(); fail(new Error(`timed out; got ${lines.length} lines`)); }, 20_000);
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

describe("the bundled server", () => {
  it("starts with no node_modules, lists its tools and answers a call, with only protocol on stdout", async () => {
    const { lines, replies } = await talk([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "spike_environment", arguments: {} } },
    ], [1, 2, 3]);
    expect(lines.every((l) => JSON.parse(l).jsonrpc === "2.0")).toBe(true);
    expect(replies.get(1).result.serverInfo.name).toBe("day-on-paper-spike");
    expect(replies.get(2).result.tools.map((t: any) => t.name).sort()).toEqual(["spike_environment", "spike_render_sample"]);
    const env = JSON.parse(replies.get(3).result.content[0].text);
    if (process.env.DOP_RUNTIME) expect(env.electron).toBeTruthy();
    else expect(env.node).toBe(process.version);
  }, 30_000);
});

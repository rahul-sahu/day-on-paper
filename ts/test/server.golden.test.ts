// The MCP server's twelve tools (src/server/tools.ts), each called with the arguments an assistant
// sends in a sandbox (test/cases/core_env.ts: a fresh HOME and output folder, the reader's config or
// none, programs on PATH and canned HTTP answers), plus the tools' names, descriptions, parameters
// and defaults, the server's instructions and `dayonpaper tool`. The JSON each returns, the files
// left behind and the requests made are kept in test/golden/server.json (see test/golden.ts); before
// the Python version was removed every case matched dayonpaper/server.py, evened out as below.
// Runs on Linux, where these suites were checked against Python (the sandbox's fake programs are
// shell scripts, and the paths and platform checks are Linux's).
//
// What is evened out before keeping, and why:
// - the rendered HTML itself, and the size and SHA-256 of an archived HTML paper: Python's chess
//   diagram came from python-chess, which was stood in for, and test/render.golden.test.ts keeps
//   the page itself
// - the wording of the schema's type errors (zod's, not pydantic's), as in
//   test/schema.golden.test.ts; their fields, and the schema's own "Value error, ..." messages, are
//   kept
// - the wording of JSON parse errors in `dayonpaper tool`'s "Couldn't read the arguments" (V8's,
//   not Python's json's)
// No PDF is made (no browser on PATH), so render_newspaper's note is kept too.
import { describe, expect, it } from "vitest";
import { tool as cliTool } from "../src/server/cli.js";
import { checkArgs, DESCRIPTIONS, INSTRUCTIONS, TOOLS, type ToolName } from "../src/server/tools.js";
import { PyError } from "../src/render/py.js";
import { serverCases } from "./cases/server_cases.js";
import { numbers, runCase, sortedFiles, type CoreCase, type Outcome } from "./cases/core_env.js";
import { Golden } from "./golden.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function callTool(name: ToolName, kwargs: Record<string, unknown>): Promise<unknown> {
  const wrong = checkArgs(name, kwargs);
  if (wrong) throw new PyError("TypeError", wrong);
  return TOOLS[name].call(numbers(kwargs) as Record<string, unknown>);
}

const TS: Record<string, (...a: any[]) => unknown> = {
  "server.instructions": () => INSTRUCTIONS,
  "server.tools": () => Object.keys(TOOLS),
  "server.description": (name: ToolName) => DESCRIPTIONS[name],
  "server.signature": (name: ToolName) => TOOLS[name].params.map((p) => ("default" in p ? { name: p.name, default: p.default } : { name: p.name })),
  "cli.tool": async (name, raw) => {
    let out = "", err = "";
    const code = await cliTool(name ?? undefined, raw, { out: (t) => { out += t; }, err: (t) => { err += t; }, stdin: () => "" });
    return { code, out, err };
  },
  ...Object.fromEntries(Object.keys(TOOLS).map((n) => [`server.${n}`, (kwargs: Record<string, unknown>) => callTool(n as ToolName, kwargs)])),
};

function normal(c: CoreCase, o: Outcome): unknown {
  const files = Object.fromEntries(Object.entries(sortedFiles(o.files)).map(([k, v]) => [k, k.endsWith(".html") ? "(html)" : v]));
  let text = JSON.stringify({ ...o, files });
  // an archived HTML paper's size and hash (see the header)
  text = text.replace(/\\"html\\": \{\\n(\s*)\\"name\\": \\"paper\.html\\",\\n\s*\\"bytes\\": \d+,\\n\s*\\"sha256\\": \\"[0-9a-f]{64}\\"/g,
    '\\"html\\": {\\n$1\\"name\\": \\"paper.html\\", (size and hash)');
  const out = JSON.parse(text);
  // the schema's own rules ("Value error, ...") must read the same; type errors are worded by zod,
  // not pydantic, so only their field is kept (as in test/schema.golden.test.ts)
  if (c.fn === "server.render_newspaper" && out.ok?.ok === false) {
    out.ok.errors = out.ok.errors.map((e: { field: string; problem: string }) => ({ field: e.field, problem: e.problem.startsWith("Value error, ") ? e.problem : "(type)" }));
  }
  if (c.fn === "cli.tool" && "ok" in out) out.ok.err = out.ok.err.replace(/^(Couldn't read the arguments: )(?!arguments must|\[Errno).*/s, "$1(parser's wording)\n");
  return out;
}

describe.skipIf(process.platform !== "linux")("the MCP server keeps its results", () => {
  const cases = serverCases();

  it("gives the same JSON, files, requests and errors for every tool", async () => {
    const golden = new Golden("server");
    const diffs: string[] = [];
    const counts: Record<string, number> = {};
    for (const [i, c] of cases.entries()) {
      const f = TS[c.fn];
      if (!f) throw new Error(`no TypeScript call for ${c.fn}`);
      const ts = await runCase(c, (args) => f(...args));
      counts[c.fn] = (counts[c.fn] ?? 0) + 1;
      const d = golden.check(i, `${c.fn}(${JSON.stringify(c.args ?? []).slice(0, 200)})`, normal(c, ts));
      if (d) diffs.push(d);
    }
    diffs.push(...golden.finish());
    expect(diffs.slice(0, 10)).toEqual([]);
    console.log(`server, ${cases.length} cases: ` + Object.entries(counts).map(([fn, n]) => `${fn} ${n}`).join(", "));
    for (const fn of Object.keys(TS)) expect(counts[fn], fn).toBeGreaterThan(0);
  }, 300_000);
});

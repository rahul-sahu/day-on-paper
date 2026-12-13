// The `dayonpaper` command, as far as the server needs it: `mcp` runs the MCP server on stdio and
// `tool` runs one of its tools from a terminal (dayonpaper/cli.py's _tool), for an assistant that
// has the skill but hasn't loaded the server yet. The rest of Python's command line (start, setup,
// run, schedule, archive and the others) comes later and goes here too.
import { readFileSync } from "node:fs";
import { PyError } from "../render/py.js";
import { pyRepr } from "../schema.js";
import { pyDumps } from "../core/py.js";
import { VERSION } from "../version.js";
import { serve } from "./mcp.js";
import { checkArgs, TOOLS, type Shown, type ToolName } from "./tools.js";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  stdin: () => string;
}

const processIo: Io = {
  out: (t) => process.stdout.write(t),
  err: (t) => process.stderr.write(t),
  stdin: () => readFileSync(0, "utf-8"),
};



/** Read the arguments: JSON text, @file.json, or - for stdin. Throws with Python's wording for a missing file. */
function readArgs(raw: string, io: Io): unknown {
  let text: string;
  if (raw === "-") text = io.stdin();
  else if (raw.startsWith("@")) {
    try {
      text = readFileSync(raw.slice(1), "utf-8");
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") throw new Error(`[Errno 2] No such file or directory: ${pyRepr(raw.slice(1))}`);
      if (code === "EISDIR") throw new Error(`[Errno 21] Is a directory: ${pyRepr(raw.slice(1))}`);
      throw e;
    }
  } else text = raw;
  return JSON.parse(text || "{}");
}

/** `dayonpaper tool NAME ARGS`: call a tool without an MCP client and print its JSON. */
export async function tool(name: string | undefined, raw = "{}", io: Io = processIo): Promise<number> {
  if (!name || !(name in TOOLS)) {
    if (name) io.err(`No tool named ${pyRepr(name)}.\n`);
    (name ? io.err : io.out)("Tools: " + Object.keys(TOOLS).join(", ") + "\n");
    return name ? 2 : 0;
  }
  let args: Record<string, unknown>;
  try {
    const parsed = readArgs(raw, io);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("arguments must be a JSON object");
    args = parsed as Record<string, unknown>;
  } catch (e) {
    io.err(`Couldn't read the arguments: ${(e as Error).message}\n`);
    return 2;
  }
  const wrong = checkArgs(name, args);
  if (wrong) {
    io.err(`Wrong arguments for ${name}: ${wrong}\n`);
    return 2;
  }
  let result: unknown;
  try {
    result = await TOOLS[name as ToolName].call(args);
  } catch (e) {
    if (e instanceof PyError && e.pyType === "TypeError") {
      io.err(`Wrong arguments for ${name}: ${e.message.slice("TypeError: ".length)}\n`);
      return 2;
    }
    throw e;
  }
  if (result && typeof result === "object" && "images" in result && "note" in result) {
    result = (result as Shown).note; // show_newspaper: a note plus page pictures a terminal can't show
  }
  io.out((typeof result === "string" ? result : pyDumps(result, { ascii: false, indent: 1 })) + "\n");
  return result && typeof result === "object" && (result as { ok?: unknown }).ok === false ? 1 : 0;
}

const USAGE = "usage: dayonpaper {mcp,tool} ...\n" +
  "  dayonpaper mcp                 run the MCP server on stdio (for Claude Desktop etc.)\n" +
  "  dayonpaper tool [NAME] [ARGS]  run one of the server's tools and print JSON; ARGS is a JSON object,\n" +
  "                                 @file.json to read it from a file, or - for stdin\n";

/** The command line. Resolves to the exit code; `mcp` keeps running until the client goes away. */
export async function main(argv: string[], io: Io = processIo): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd === "mcp") {
    if (rest.includes("--http")) {
      io.err("Serving over HTTP isn't in this version yet; run `dayonpaper mcp` for stdio.\n");
      return 2;
    }
    serve();
    return 0;
  }
  if (cmd === "tool") return tool(rest[0], rest[1] ?? "{}", io);
  if (cmd === "--version") {
    io.out(`${VERSION}\n`);
    return 0;
  }
  if (cmd === "-h" || cmd === "--help") {
    io.out(USAGE);
    return 0;
  }
  io.err(cmd ? `This version of dayonpaper can't run \`${cmd}\` yet.\n${USAGE}` : USAGE);
  return 2;
}

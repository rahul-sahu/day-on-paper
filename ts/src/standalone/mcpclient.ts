// Just enough of an MCP client to call one tool of a server that runs over stdio: start the
// program, say hello (initialize, then notifications/initialized), call the tool, stop the program.
// dayonpaper/calendar_mcp.py does the same through the Python MCP SDK's stdio_client and
// ClientSession; the server's stderr is thrown away there too.
//
// Messages are JSON-RPC 2.0, one per line, as the MCP stdio transport has them.
import { spawn } from "node:child_process";
import { pyRepr } from "../schema.js";
import { VERSION } from "../version.js";

export interface ToolResult {
  /** the text of every text block, joined (other blocks count as "") */
  text: string;
  isError: boolean;
}

/** An error the server sent, or a lost connection, as the SDK's McpError names it. */
export class McpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpError";
  }
}

/** What Python's subprocess raises when the program can't be started, by name. */
export class OsError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

const PROTOCOL = "2025-06-18";

export interface CallOptions {
  /** seconds to wait for the tool's answer (the SDK's read_timeout_seconds) */
  timeout?: number;
}

/**
 * Start `command args` with `env`, call `tool` with `args`, and give back its text. Throws OsError
 * (FileNotFoundError, PermissionError) when the program can't start, McpError when the server
 * answers with an error, goes away or takes longer than the timeout.
 */
export function callTool(command: string, args: readonly string[], env: Record<string, string | undefined>,
  tool: string, toolArgs: Record<string, unknown>, opts: CallOptions = {}): Promise<ToolResult> {
  const timeout = opts.timeout ?? 60;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const child = spawn(command, [...args], { env, stdio: ["pipe", "pipe", "ignore"] });
    const finish = (err: Error | null, value?: ToolResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      child.stdin.end();
      // give the server a moment to leave on its own, as the SDK does, then make sure it has
      const stop = setTimeout(() => child.kill("SIGKILL"), 2000);
      stop.unref();
      child.once("exit", () => clearTimeout(stop));
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      if (err) reject(err);
      else resolve(value!);
    };
    child.on("error", (e: NodeJS.ErrnoException) => {
      // Python: FileNotFoundError: [Errno 2] No such file or directory: 'npx'
      if (e.code === "ENOENT") finish(new OsError("FileNotFoundError", `[Errno 2] No such file or directory: ${pyRepr(command)}`));
      else if (e.code === "EACCES") finish(new OsError("PermissionError", `[Errno 13] Permission denied: ${pyRepr(command)}`));
      else finish(e);
    });
    child.stdin.on("error", () => { /* the server left; its exit is reported below */ });

    const waiting = new Map<number, (msg: Record<string, unknown>) => void>();
    const send = (msg: object) => {
      if (!child.stdin.destroyed) child.stdin.write(JSON.stringify(msg) + "\n");
    };
    const request = (id: number, method: string, params: object, seconds: number | null) =>
      new Promise<Record<string, unknown>>((done) => {
        waiting.set(id, done);
        send({ jsonrpc: "2.0", id, method, params });
        if (seconds !== null) {
          timer = setTimeout(() => finish(new McpError(
            `Timed out while waiting for response to ClientRequest. Waited ${seconds.toFixed(1)} seconds.`)), seconds * 1000);
        }
      });

    let buf = "";
    child.stdout.setEncoding("utf-8");
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue; // not a protocol message
        }
        const done = typeof msg.id === "number" && "method" in msg === false ? waiting.get(msg.id) : undefined;
        if (done) {
          waiting.delete(msg.id as number);
          done(msg);
        }
      }
    });
    child.on("close", () => finish(new McpError("Connection closed")));

    const failed = (msg: Record<string, unknown>) => {
      const e = msg.error as { message?: unknown } | undefined;
      return e ? new McpError(String(e.message ?? "")) : null;
    };
    (async () => {
      const hello = await request(1, "initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "dayonpaper", version: VERSION } }, null);
      const bad = failed(hello);
      if (bad) return finish(bad);
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      const reply = await request(2, "tools/call", { name: tool, arguments: toolArgs }, timeout);
      const err = failed(reply);
      if (err) return finish(err);
      const result = (reply.result ?? {}) as { content?: unknown; isError?: unknown };
      const blocks = Array.isArray(result.content) ? result.content : [];
      const text = blocks.map((b) => (b && typeof (b as { text?: unknown }).text === "string" ? (b as { text: string }).text : "")).join("");
      finish(null, { text, isError: result.isError === true });
    })().catch((e: unknown) => finish(e as Error));
  });
}

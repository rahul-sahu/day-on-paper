// The MCP server: dayonpaper/server.py's twelve tools over stdio. Nothing but protocol may go to
// stdout; anything else goes to stderr.
//
// createServer() builds the server for any transport. Python can also serve over streamable HTTP
// (`dayonpaper-mcp --http`); that is left for later and would take createServer() as it is.
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { VERSION } from "../version.js";
import { DESCRIPTIONS, INSTRUCTIONS, TOOLS, type Shown, type ToolName } from "./tools.js";

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

/** What a Python tool's return value becomes: text as it is, anything else as JSON (indent 2). */
export function toContent(result: unknown): Content[] {
  if (typeof result === "string") return [{ type: "text", text: result }];
  if (result && typeof result === "object" && "images" in result && "note" in result) {
    const shown = result as Shown;
    return [{ type: "text", text: shown.note },
      ...shown.images.map((png) => ({ type: "image" as const, data: png.toString("base64"), mimeType: "image/png" }))];
  }
  return [{ type: "text", text: JSON.stringify(result, null, 2) }];
}

// The arguments as Python's type hints declare them
const SCHEMAS: Record<ToolName, z.ZodObject> = {
  get_newspaper_spec: z.object({}),
  get_reader_profile: z.object({}),
  save_reader_profile: z.object({
    name: z.string(), city: z.string(), latitude: z.number(), longitude: z.number(),
    interests: z.array(z.string()), puzzles: z.array(z.string()), quote_style: z.string(),
    timezone: z.string().default(""), fahrenheit: z.boolean().nullable().default(null),
  }),
  get_quotes: z.object({ symbols: z.array(z.string()).nullable().default(null) }),
  render_newspaper: z.object({ edition: z.record(z.string(), z.unknown()), model_label: z.string().default("") }),
  get_headlines: z.object({ feeds: z.record(z.string(), z.string()).nullable().default(null) }),
  get_weather: z.object({ latitude: z.number(), longitude: z.number(), fahrenheit: z.boolean().default(true) }),
  get_daily_quote: z.object({ mood: z.string().default("good"), style: z.string().default("") }),
  print_newspaper: z.object({ pdf_path: z.string(), printer: z.string().default(""), duplex: z.boolean().default(true) }),
  show_newspaper: z.object({ pdf_path: z.string() }),
  save_delivery_preference: z.object({ method: z.string(), printer: z.string().default("") }),
  list_printers: z.object({}),
  save_day_plan_preference: z.object({ enabled: z.boolean(), bedtime: z.string().default("") }),
};

export function createServer(): McpServer {
  const server = new McpServer({ name: "dayonpaper", version: VERSION }, { instructions: INSTRUCTIONS });
  for (const name of Object.keys(TOOLS) as ToolName[]) {
    server.registerTool(name, { description: DESCRIPTIONS[name], inputSchema: SCHEMAS[name] },
      async (args: Record<string, unknown>) => ({ content: toContent(await TOOLS[name].call(args)) }));
  }
  return server;
}

/** Serve over stdin and stdout until the client goes away. */
export function serve(): void {
  serveStdio(createServer);
}

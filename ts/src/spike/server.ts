// Spike server: the go or no-go check for the TypeScript rewrite (step 0 of the plan).
// It answers two questions on a real computer: does Claude's runtime start a Node server from a
// .mcpb, and do Chrome PDFs and WebAssembly page pictures work there?
// Nothing but MCP protocol may go to stdout; anything else goes to stderr.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { findChrome, htmlToPdf, PdfError } from "../node/chrome.js";
import { pageImages } from "../node/pages.js";
import { SAMPLE_HTML } from "./sample.js";

const STARTED = Date.now();
export const VERSION = "0.0.0-spike";

export function environment(): Record<string, unknown> {
  return {
    node: process.version,
    electron: process.versions.electron ?? null, // set when Claude Desktop runs us on its own Node
    exec_path: process.execPath,
    platform: process.platform,
    arch: process.arch,
    chrome: findChrome(),
    seconds_since_start: Math.round((Date.now() - STARTED) / 100) / 10,
  };
}

export function outputDir(): string {
  const d = process.env.DAYONPAPER_OUT ? process.env.DAYONPAPER_OUT : join(homedir(), "DayOnPaper", "spike");
  mkdirSync(d, { recursive: true });
  return d;
}

export async function renderSample(): Promise<{ result: Record<string, unknown>; images: Buffer[] }> {
  const t0 = Date.now();
  const out = outputDir();
  const htmlPath = join(out, "spike.html");
  const pdfPath = join(out, "spike.pdf");
  writeFileSync(htmlPath, SAMPLE_HTML, "utf-8");
  try {
    const r = await htmlToPdf(htmlPath, pdfPath);
    const t1 = Date.now();
    const pdf = readFileSync(pdfPath);
    const images = await pageImages(pdf);
    const pages = images.length;
    const t2 = Date.now();
    return {
      result: { ok: true, html_path: htmlPath, pdf_path: pdfPath, pages, chrome: r.chrome,
                pdf_seconds: (t1 - t0) / 1000, pictures_seconds: (t2 - t1) / 1000, environment: environment() },
      images,
    };
  } catch (e) {
    if (!(e instanceof PdfError)) throw e;
    return { result: { ok: false, html_path: htmlPath, note: `No PDF: ${e.message}`, environment: environment() }, images: [] };
  }
}

// One list, used here and checked against mcpb/manifest.json by a test, so the install screen
// and Claude describe the tools the same way.
export const TOOLS = {
  spike_environment: "Which Node runs this server, which browser it found, and how long since it started.",
  spike_render_sample: "Render a two-page sample sheet to PDF with the computer's Chrome, Edge, Brave or Chromium, and return the pages as pictures with timings.",
} as const;

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "day-on-paper-spike", version: VERSION },
    { instructions: "Spike build of Day on Paper in TypeScript. Call spike_render_sample to check that PDFs and page pictures work on this computer, then report the numbers it returns." },
  );
  server.registerTool(
    "spike_environment",
    { description: TOOLS.spike_environment },
    async () => ({ content: [{ type: "text", text: JSON.stringify(environment(), null, 2) }] }),
  );
  server.registerTool(
    "spike_render_sample",
    { description: TOOLS.spike_render_sample },
    async () => {
      const { result, images } = await renderSample();
      return {
        content: [
          { type: "text", text: JSON.stringify(result, null, 2) },
          ...images.map((png) => ({ type: "image" as const, data: png.toString("base64"), mimeType: "image/png" })),
        ],
      };
    },
  );
  return server;
}

export function main(argv: string[]): void {
  const cmd = argv[0] ?? "mcp";
  if (cmd === "mcp") {
    serveStdio(createServer);
    return;
  }
  if (cmd === "--version") {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  process.stderr.write(`Usage: day-on-paper-spike mcp\n`);
  process.exitCode = 2;
}

// The server's own pieces that Python can't be asked about: the command line's other words, how a
// tool's result becomes MCP content, and show_newspaper's page pictures.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cmd } from "../src/core/command.js";
import { main } from "../src/server/cli.js";
import { toContent } from "../src/server/mcp.js";
import { showNewspaper, TOOLS } from "../src/server/tools.js";
import { VERSION } from "../src/version.js";
import { decodePng } from "./helpers.js";

function io() {
  const got = { out: "", err: "" };
  return { got, io: { out: (t: string) => { got.out += t; }, err: (t: string) => { got.err += t; }, stdin: () => "" } };
}

describe("the command line", () => {
  it("prints the version and the usage", async () => {
    const a = io();
    expect(await main(["--version"], a.io)).toBe(0);
    expect(a.got.out).toBe(`${VERSION}\n`);
    const b = io();
    expect(await main(["--help"], b.io)).toBe(0);
    expect(b.got.out).toMatch(/^usage: day-on-paper \[-h\]/);
    expect(b.got.out).toMatch(/Your day on paper\./);
  });

  it("names its commands as the reader runs them: the installed command, or the npx line", () => {
    const was = process.env.npm_command;
    try {
      delete process.env.npm_command;
      expect(cmd("setup")).toBe("day-on-paper setup");
      process.env.npm_command = "exec"; // what npx sets
      expect(cmd("setup")).toBe(`npx -y day-on-paper@${VERSION} setup`);
    } finally {
      if (was === undefined) delete process.env.npm_command; else process.env.npm_command = was;
    }
  });

  it("reads the words as Python's argparse does, with its errors on stderr and exit code 2", async () => {
    const a = io();
    expect(await main(["mcp", "--http"], a.io)).toBe(2);
    expect(a.got.err).toMatch(/dayonpaper: error: unrecognized arguments: --http\n$/);
    expect(a.got.out).toBe("");
    const b = io();
    expect(await main(["paper"], b.io)).toBe(2);
    expect(b.got.err).toMatch(/argument cmd: invalid choice: 'paper'/);
  });

  it("lists the tools for `tool` with no name, on stdout", async () => {
    const a = io();
    expect(await main(["tool"], a.io)).toBe(0);
    expect(a.got.out).toBe(`Tools: ${Object.keys(TOOLS).join(", ")}\n`);
  });

  it("reads the arguments from stdin for -", async () => {
    let out = "";
    const code = await main(["tool", "get_daily_quote", "-"], { out: (t) => { out += t; }, err: () => {}, stdin: () => '{"mood": "tired", "style": "funny"}' });
    expect(code).toBe(0);
    expect(Object.keys(JSON.parse(out))).toEqual(["text", "author", "work"]);
  });
});

describe("MCP content", () => {
  it("is the text itself for a string and JSON with an indent of 2 for anything else, as Python's SDK writes it", () => {
    expect(toContent("hello")).toEqual([{ type: "text", text: "hello" }]);
    expect(toContent({ ok: true, city: "Zürich" })).toEqual([{ type: "text", text: '{\n  "ok": true,\n  "city": "Zürich"\n}' }]);
  });
});

describe("show_newspaper", () => {
  let out = "";
  const saved = process.env.DAYONPAPER_OUT;
  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), "dop-show-"));
    process.env.DAYONPAPER_OUT = out;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.DAYONPAPER_OUT;
    else process.env.DAYONPAPER_OUT = saved;
    rmSync(out, { recursive: true, force: true });
  });

  it("shows both pages as pictures 1100 pixels wide, with where the PDF is", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    doc.addPage([612, 792]);
    const pdf = join(out, "dayonpaper-2026-12-13.pdf");
    writeFileSync(pdf, await doc.save());
    const shown = await showNewspaper({ pdf_path: pdf });
    if (typeof shown === "string") throw new Error(shown);
    expect(shown.note).toBe(`Here's today's Day on Paper (2 pages). The PDF is saved at ${realpathSync(pdf)}; open it to print or share it.`);
    expect(shown.images.map((png) => decodePng(png).width)).toEqual([1100, 1100]);
    const content = toContent(shown);
    expect(content.map((c) => c.type)).toEqual(["text", "image", "image"]);
    expect(content[1]).toMatchObject({ mimeType: "image/png" });
  });

  it("refuses a PDF outside the output folder", async () => {
    mkdirSync(join(out, "sub"));
    writeFileSync(join(out, "sub", "x.pdf"), "%PDF");
    expect(await showNewspaper({ pdf_path: join(out, "sub", "x.pdf") })).toBe("That isn't an edition in the Day on Paper folder. Render the paper first.");
  });
});

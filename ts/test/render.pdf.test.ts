// The ported page has to print on exactly two Letter pages, as the Python one does.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { findChrome, htmlToPdf } from "../src/node/chrome.js";
import { renderHtml, type Puzzle } from "../src/render/template.js";
import { checkEdition } from "../src/schema.js";

const SAMPLE = JSON.parse(readFileSync(new URL("../../examples/sample_edition.json", import.meta.url), "utf-8"));
const PUZZLES: Record<string, Puzzle[]> = JSON.parse(readFileSync(new URL("../parity/puzzles.json", import.meta.url), "utf-8"));

// GitHub's runners have Chrome; a computer without one skips this.
describe.skipIf(!findChrome())("the sample edition in Chrome", () => {
  it.each(["chess_riddle", "sudoku_wordsearch"])("prints on exactly two pages with %s", async (set) => {
    const checked = checkEdition(SAMPLE);
    if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
    const dir = mkdtempSync(join(tmpdir(), "dop-render-"));
    try {
      const html = join(dir, "edition.html");
      const pdf = join(dir, "edition.pdf");
      writeFileSync(html, renderHtml(checked.edition, { puzzles: PUZZLES[set]!, model_label: "Claude" }), "utf-8");
      await htmlToPdf(html, pdf);
      const doc = await PDFDocument.load(readFileSync(pdf));
      expect(doc.getPageCount()).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findChrome } from "../src/node/chrome.js";
import { renderSample } from "../src/spike/server.js";

// GitHub's runners have Chrome; a computer without one skips this.
describe.skipIf(!findChrome())("Chrome PDF", () => {
  it("renders the sample to a two-page PDF and two pictures", async () => {
    const out = mkdtempSync(join(tmpdir(), "dop-chrome-"));
    process.env.DAYONPAPER_OUT = out;
    try {
      const { result, images } = await renderSample();
      expect(result.ok).toBe(true);
      expect(result.pages).toBe(2);
      expect(images).toHaveLength(2);
    } finally {
      delete process.env.DAYONPAPER_OUT;
      rmSync(out, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("without a browser", () => {
  it("returns a note and the HTML instead of failing", async () => {
    const out = mkdtempSync(join(tmpdir(), "dop-nochrome-"));
    process.env.DAYONPAPER_OUT = out;
    process.env.DAYONPAPER_CHROME = join(out, "no-such-browser");
    try {
      const { result, images } = await renderSample();
      expect(result.ok).toBe(false);
      expect(String(result.note)).toMatch(/No PDF/);
      expect(images).toHaveLength(0);
    } finally {
      delete process.env.DAYONPAPER_OUT;
      delete process.env.DAYONPAPER_CHROME;
      rmSync(out, { recursive: true, force: true });
    }
  });
});

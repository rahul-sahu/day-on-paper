// render's build() with the computer's browser: the PDF, the note when there is none, and the
// switches Chrome gets.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { build } from "../src/core/build.js";
import { findChrome } from "../src/core/pdf.js";
import { checkEdition, type Edition } from "../src/schema.js";
import { showNewspaper } from "../src/server/tools.js";

const SAMPLE = JSON.parse(readFileSync(new URL("../../examples/sample_edition.json", import.meta.url), "utf-8"));
const sample = (): Edition => {
  const c = checkEdition(SAMPLE);
  if (!c.ok) throw new Error(JSON.stringify(c.errors));
  return c.edition;
};

let out = "";
const saved = { ...process.env };
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), "dop-chrome-"));
  process.env.DAYONPAPER_OUT = out;
});
afterEach(() => {
  for (const k of ["DAYONPAPER_OUT", "DAYONPAPER_CHROME", "PATH"]) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(out, { recursive: true, force: true });
});

// GitHub's runners have Chrome; a computer without one skips this.
describe.skipIf(!findChrome())("Chrome PDF", () => {
  it("renders the sample to a two-page PDF that show_newspaper turns into two pictures", async () => {
    const r = await build(sample(), "Claude");
    expect(r.pdf_path).toBe(join(out, `dayonpaper-${SAMPLE.date}.pdf`));
    expect(r.pages).toBe(2);
    expect(r.engine).toBe("chrome");
    const shown = await showNewspaper({ pdf_path: r.pdf_path! });
    if (typeof shown === "string") throw new Error(shown);
    expect(shown.images).toHaveLength(2);
    expect(shown.note).toMatch(/^Here's today's Day on Paper \(2 pages\)\. The PDF is saved at /);
  }, 120_000);
});

const MAC_BROWSER = ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"].some((a) => existsSync(`/Applications/${a}.app`));
describe.skipIf(MAC_BROWSER)("without a browser", () => {
  it("writes the HTML and says, as Python does, that there is no PDF", async () => {
    process.env.PATH = out; // nothing to run here
    delete process.env.DAYONPAPER_CHROME;
    const r = await build(sample(), "Claude");
    expect(r.pdf_path).toBeNull();
    expect(r.pages).toBeNull();
    expect(existsSync(r.html_path)).toBe(true);
    expect(r.note).toBe("No PDF engine found, so only the HTML was written (it prints well from any browser). " +
      "Install Google Chrome to get PDFs and automatic printing. Details: chrome: no Chrome, Edge, Brave or Chromium found");
  });
});

describe("a browser that fails", () => {
  it("never passes off the last run's PDF as this run's", async () => {
    const stale = join(out, `dayonpaper-${SAMPLE.date}.pdf`);
    writeFileSync(stale, "%PDF-1.4 left over from an earlier run");
    const fake = join(out, "fake-browser.sh"); // starts, writes no PDF, says why and exits 3
    writeFileSync(fake, "#!/bin/sh\necho 'fake browser crashed' >&2\nexit 3\n", { mode: 0o755 });
    process.env.DAYONPAPER_CHROME = fake;
    const r = await build(sample(), "Claude");
    expect(r.pdf_path).toBeNull();
    expect(r.note).toMatch(/Details: chrome: the browser did not write a PDF \(the browser stopped with exit code 3; fake browser crashed\)$/);
    expect(existsSync(stale)).toBe(false);
  });
});

describe("browser switches", () => {
  it("turn off Chrome's app clone and keychain, which make macOS ask for App Management or a keychain", async () => {
    const log = join(out, "args.txt");
    const fake = join(out, "fake-browser.sh"); // records its arguments, writes no PDF
    writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\nexit 1\n`, { mode: 0o755 });
    process.env.DAYONPAPER_CHROME = fake;
    await build(sample(), "Claude");
    const args = readFileSync(log, "utf-8").trim().split("\n");
    const disabled = args.filter((a) => a.startsWith("--disable-features="));
    expect(disabled).toHaveLength(1); // Chrome reads only one
    expect(disabled[0]!.split("=")[1]!.split(",")).toContain("MacAppCodeSignClone");
    expect(args).toEqual(expect.arrayContaining(["--use-mock-keychain", "--password-store=basic"])); // no keychain prompt
    expect(args).toContain(`--print-to-pdf=${join(out, `dayonpaper-${SAMPLE.date}.pdf`)}`);
  });
});

// On macOS, Google Chrome clones its app into <user temp>/X/com.google.Chrome.code_sign_clone
// unless MacAppCodeSignClone is off. That clone is what made macOS ask for App Management.
const CLONE = join(dirname(tmpdir()), "X", "com.google.Chrome.code_sign_clone");
describe.skipIf(process.platform !== "darwin" || !findChrome()?.includes("Google Chrome.app"))("Chrome on macOS", () => {
  it("makes the PDF without cloning Chrome's app, so macOS has nothing to ask about", async () => {
    if (process.env.CI) rmSync(CLONE, { recursive: true, force: true });
    if (existsSync(CLONE)) return; // left by the reader's own Chrome; only a clean start can tell
    const r = await build(sample(), "Claude");
    expect(r.pages).toBe(2);
    await new Promise((res) => setTimeout(res, 2000)); // the clone is made just after start
    expect(existsSync(CLONE)).toBe(false);
  }, 120_000);
});

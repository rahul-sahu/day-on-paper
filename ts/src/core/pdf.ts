// HTML -> PDF with a browser most people already have, the same way dayonpaper/pdf.py does it.
//
// Python also knows two engines that need a pip install (playwright, weasyprint); this version has
// only the browser the reader already has, so DAYONPAPER_PDF_ENGINE changes nothing here.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pageCount } from "./pages.js";
import { which } from "./which.js";

const MAC_APPS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
];
const PATH_NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser", "chrome"];

export class PdfError extends Error {}

export function findChrome(): string | null {
  if (process.env.DAYONPAPER_CHROME) return process.env.DAYONPAPER_CHROME;
  for (const p of MAC_APPS) if (existsSync(p)) return p;
  for (const n of PATH_NAMES) {
    const p = which(n);
    if (p) return p;
  }
  return null;
}

/** The browser's part of html_to_pdf: write the PDF or throw PdfError saying why. */
export async function chromePdf(htmlPath: string, pdfPath: string): Promise<string> {
  const exe = findChrome();
  if (!exe) throw new PdfError("no Chrome, Edge, Brave or Chromium found");
  const profile = mkdtempSync(join(tmpdir(), "dayonpaper-chrome-")); // never touch the reader's real browser profile
  const args = [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--disable-extensions", "--metrics-recording-only", "--no-service-autorun",
    // At every start, Google Chrome on macOS clones its own app bundle into a temp folder
    // (code_sign_clone_manager.mm). macOS counts that as changing another app and asks the
    // reader to give App Management to whatever started Chrome: Claude, here. This switch
    // turns the clone off. Chrome reads only one --disable-features, so add to this one.
    "--disable-features=MacAppCodeSignClone",
    // Chrome reaches for the macOS keychain at start. Where it finds none (a HOME without
    // ~/Library/Keychains, as in tests) macOS shows "Keychain Not Found". A PDF needs no saved
    // passwords, so use a stand-in keychain and Chrome's own plain store.
    "--use-mock-keychain", "--password-store=basic",
    `--user-data-dir=${profile}`, "--no-pdf-header-footer", "--print-to-pdf-no-header",
    "--run-all-compositor-stages-before-draw", "--virtual-time-budget=5000",
    `--print-to-pdf=${resolve(pdfPath)}`, pathToFileURL(resolve(htmlPath)).href,
  ];
  if (process.env.DAYONPAPER_CHROME_NO_SANDBOX) args.unshift("--no-sandbox"); // containers and CI only
  // A PDF left from an earlier run must never pass for this run's
  rmSync(pdfPath, { force: true });
  let failure = "";
  let output = "";
  try {
    // execFile, not a shell: nothing in a path can run as a command
    await new Promise<void>((done) => {
      execFile(exe, args, { timeout: 90_000 }, (err, out, errText) => {
        // err.message repeats every argument; the exit code or signal says enough, and stderr follows
        if (err) failure = err.killed ? "the browser timed out after 90 seconds"
          : typeof err.code === "string" ? `could not start the browser: ${err.code}`
          : `the browser stopped with ${err.signal ?? `exit code ${err.code}`}`;
        output = `${errText || out}`;
        done();
      });
    });
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
  if (failure || !existsSync(pdfPath) || statSync(pdfPath).size === 0) {
    const detail = [failure, output.trim().slice(-300)].filter(Boolean).join("; ");
    throw new PdfError(`the browser did not write a PDF (${detail || "no output"})`);
  }
  return exe;
}

export interface PdfResult { engine: "chrome"; pages: number; chrome: string }

/**
 * html_to_pdf: the PDF and its page count. Throws PdfError("chrome: <why>"), the way Python lists
 * each engine it tried, so render's note reads the same when there is no browser.
 */
export async function htmlToPdf(htmlPath: string, pdfPath: string): Promise<PdfResult> {
  let exe: string;
  try {
    exe = await chromePdf(htmlPath, pdfPath);
  } catch (e) {
    if (e instanceof PdfError) throw new PdfError(`chrome: ${e.message}`);
    throw e;
  }
  return { engine: "chrome", pages: await pageCount(readFileSync(pdfPath)), chrome: exe };
}

/** Engines that look usable on this computer (for `dayonpaper doctor`). */
export function available(): string[] {
  return findChrome() ? ["chrome"] : [];
}

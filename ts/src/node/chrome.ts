// HTML -> PDF with a browser most people already have, the same way dayonpaper/pdf.py does it.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MAC_APPS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
];
const PATH_NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser", "chrome"];

export class PdfError extends Error {}

function onPath(name: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, name);
    if (existsSync(p)) return p;
  }
  return null;
}

export function findChrome(): string | null {
  if (process.env.DAYONPAPER_CHROME) return process.env.DAYONPAPER_CHROME;
  for (const p of MAC_APPS) if (existsSync(p)) return p;
  for (const n of PATH_NAMES) {
    const p = onPath(n);
    if (p) return p;
  }
  return null;
}

export async function htmlToPdf(htmlPath: string, pdfPath: string): Promise<{ engine: string; chrome: string }> {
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
  return { engine: "chrome", chrome: exe };
}

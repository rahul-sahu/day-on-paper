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
const WIN_APPS = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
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
  for (const p of [...MAC_APPS, ...WIN_APPS]) if (existsSync(p)) return p;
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
    `--user-data-dir=${profile}`, "--no-pdf-header-footer", "--print-to-pdf-no-header",
    "--run-all-compositor-stages-before-draw", "--virtual-time-budget=5000",
    `--print-to-pdf=${resolve(pdfPath)}`, pathToFileURL(resolve(htmlPath)).href,
  ];
  if (process.env.DAYONPAPER_CHROME_NO_SANDBOX) args.unshift("--no-sandbox"); // containers and CI only
  let stderr = "";
  try {
    // execFile, not a shell: nothing in a path can run as a command
    await new Promise<void>((done) => {
      execFile(exe, args, { timeout: 90_000 }, (_err, out, err) => {
        stderr = `${err || out}`;
        done();
      });
    });
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
  if (!existsSync(pdfPath) || statSync(pdfPath).size === 0) {
    throw new PdfError(`Chrome did not write a PDF (${stderr.trim().slice(-300)})`);
  }
  return { engine: "chrome", chrome: exe };
}

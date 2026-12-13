// Print through CUPS, which macOS and Linux both use (`lp` and `lpstat`): ported from
// dayonpaper/printing.py. Commands run with execFile, never a shell.
import { execFile } from "node:child_process";
import { which } from "./which.js";

interface Ran { code: number; stdout: string; stderr: string }

function run(cmd: string, args: string[]): Promise<Ran> {
  return new Promise((done) => {
    execFile(cmd, args, { encoding: "utf-8" }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      done({ code, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

export interface Printers { printers: string[]; default: string | null; error?: string }

/** list_printers: the printers CUPS knows and the system default. */
export async function listPrinters(): Promise<Printers> {
  const lpstat = which("lpstat");
  if (!lpstat) return { printers: [], default: null, error: "lpstat not found (CUPS not installed?)" };
  const out = (await run(lpstat, ["-p", "-d"])).stdout;
  const lines = out.split(/\r\n|[\n\r]/);
  const printers = lines.filter((l) => l.startsWith("printer ")).map((l) => l.trim().split(/\s+/)[1]!).filter(Boolean);
  const d = lines.find((l) => l.includes("default destination"));
  const after = d === undefined ? null : d.indexOf(":") >= 0 ? d.slice(d.indexOf(":") + 1).trim() : null;
  return { printers, default: after };
}

/** build_command: one Letter copy, fitted to the page, two-sided unless asked not to. */
export function buildCommand(pdfPath: string, printer?: string | null, duplex = true, copies = 1): string[] {
  const cmd = ["lp", "-n", String(copies), "-o", "media=Letter", "-o", "fit-to-page"];
  cmd.push("-o", duplex ? "sides=two-sided-long-edge" : "sides=one-sided");
  if (printer) cmd.push("-d", printer);
  cmd.push("-t", "Day on Paper", pdfPath);
  return cmd;
}

export type Printed = { ok: true; job: string } | { ok: false; error: string };

/** print_pdf: send a PDF to the printer. */
export async function printPdf(pdfPath: string, printer?: string | null, duplex = true, copies = 1): Promise<Printed> {
  const lp = which("lp");
  if (!lp) return { ok: false, error: "lp not found. Printing needs CUPS (built into macOS)." };
  const [, ...args] = buildCommand(pdfPath, printer, duplex, copies);
  const p = await run(lp, args);
  if (p.code !== 0) return { ok: false, error: Array.from((p.stderr || p.stdout).trim()).slice(0, 300).join("") };
  return { ok: true, job: p.stdout.trim() };
}

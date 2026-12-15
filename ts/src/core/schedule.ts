// The daily paper on macOS, through launchd: ported from dayonpaper/schedule.py. launchd (unlike
// cron) runs a missed calendar job when the Mac wakes, so a paper set for 6:00 still prints if the
// laptop was asleep at 6:00.
//
// Python's job runs `python -m dayonpaper.cli run`. Here the job runs this same bundle with the
// same Node that runs it now (Claude Desktop's own, when it started the server). The bundle is
// copied to ~/.dayonpaper/app first, because Claude replaces its own copy when it updates the
// extension, and a job pointing there would break.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pyInt, pyMod } from "../logic/py.js";
import { divmod, PyError } from "../render/py.js";
import { pyRepr } from "../schema.js";
import { dopHome } from "./config.js";
import { which } from "./which.js";

export const LABEL = "com.dayonpaper.daily";
export const plistPath = () => join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
/** Keys the run needs that launchd won't see from your shell (it starts with a bare environment). */
export const PASS_ENV = ["ANTHROPIC_API_KEY"];

export class ScheduleError extends Error {}

/** parse_time: "HH:MM", 24-hour, as [hour, minute]. */
export function parseTime(at: string | null | undefined): [number, number] {
  const m = /^([01]?\p{Nd}|2[0-3]):([0-5]\p{Nd})$/u.exec((at ?? "").trim());
  if (!m) throw new ScheduleError(`Use a 24-hour time like 06:00 or 18:30 (got ${at == null ? "None" : pyRepr(at)}).`);
  return [pyInt(m[1]!), pyInt(m[2]!)];
}

// ---- what the job runs ---------------------------------------------------------------------------

/** The folder this code runs from: the bundle's server folder once built. */
const here = () => dirname(fileURLToPath(import.meta.url));
/** True when running from the built bundle (index.js with pdfium.wasm beside it). */
const bundled = () => existsSync(join(here(), "pdfium.wasm")) && existsSync(join(here(), "index.js"));
export const appDir = () => join(dopHome(), "app");

export interface Runner {
  /** The Node that runs the job: this one (Electron's, under Claude Desktop). */
  executable: string;
  /** The script it runs, in the copy the job keeps. */
  script: string;
}

export function runner(): Runner {
  return { executable: process.execPath, script: bundled() ? join(appDir(), "index.js") : (process.argv[1] ?? "") };
}

/** Copy the running bundle to ~/.dayonpaper/app, replacing an older copy in one step. */
export function copyApp(): string {
  if (!bundled()) return runner().script; // running from source (tests, development): nothing to copy
  const dest = appDir();
  const fresh = `${dest}.new`;
  rmSync(fresh, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(here(), fresh, { recursive: true });
  rmSync(dest, { recursive: true, force: true });
  renameSync(fresh, dest);
  return join(dest, "index.js");
}

// ---- the launchd job -----------------------------------------------------------------------------

export type PlistValue = string | number | boolean | PlistValue[] | { [k: string]: PlistValue };

export interface PlistOptions {
  runner?: Runner;
  /** shutil.which, for npx and node (tests pass their own) */
  which?: (name: string) => string | null;
  env?: Record<string, string | undefined>;
  /** true when this Node is Electron's, which must be told to act as plain Node */
  electron?: boolean;
}

/** plist_dict: the launchd job, run daily at hour:minute, logging into `logDir`. */
export function plistDict(hour: number, minute: number, logDir: string, opts: PlistOptions = {}): Record<string, PlistValue> {
  const r = opts.runner ?? runner();
  const find = opts.which ?? which;
  const env = opts.env ?? process.env;
  // launchd starts with a bare PATH; npx and node live in Homebrew paths.
  const dirs = [dirname(r.executable), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin",
    ...["npx", "node"].map(find).filter((p): p is string => !!p).map((p) => dirname(p))];
  const vars: Record<string, PlistValue> = { PATH: [...new Set(dirs)].join(":") };
  for (const k of PASS_ENV) if (env[k]) vars[k] = env[k]!;
  if (opts.electron ?? !!process.versions.electron) vars.ELECTRON_RUN_AS_NODE = "1";
  return {
    Label: LABEL,
    ProgramArguments: [r.executable, r.script, "run"],
    StartCalendarInterval: { Hour: hour, Minute: minute },
    EnvironmentVariables: vars,
    StandardOutPath: join(logDir, "daily.log"),
    StandardErrorPath: join(logDir, "daily.err.log"),
    RunAtLoad: false,
  };
}

function escape(s: string): string {
  // plistlib refuses control characters other than tab, newline and carriage return
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)) throw new PyError("ValueError", "strings can't contain control characters; use bytes instead");
  return s.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function plistLines(v: PlistValue, depth: number, out: string[]): void {
  const pad = "\t".repeat(depth);
  if (typeof v === "boolean") out.push(`${pad}<${v}/>`);
  else if (typeof v === "number") out.push(`${pad}<integer>${v}</integer>`);
  else if (typeof v === "string") out.push(`${pad}<string>${escape(v)}</string>`);
  else if (Array.isArray(v)) {
    if (!v.length) { out.push(`${pad}<array/>`); return; }
    out.push(`${pad}<array>`);
    for (const x of v) plistLines(x, depth + 1, out);
    out.push(`${pad}</array>`);
  } else {
    const keys = Object.keys(v).sort(byCodePoint);
    if (!keys.length) { out.push(`${pad}<dict/>`); return; }
    out.push(`${pad}<dict>`);
    for (const k of keys) {
      out.push(`${pad}\t<key>${escape(k)}</key>`);
      plistLines(v[k]!, depth + 1, out);
    }
    out.push(`${pad}</dict>`);
  }
}

/** plistlib.dumps(d): Apple's XML property list, keys sorted, as Python writes it. */
export function plistXml(d: Record<string, PlistValue>): string {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">'];
  plistLines(d, 0, out);
  out.push("</plist>");
  return out.join("\n") + "\n";
}

function checkMacos(at?: string): void {
  if (process.platform === "darwin" && which("launchctl")) return;
  let line = "";
  if (at) {
    const [h, m] = parseTime(at);
    const r = runner();
    line = `\nOn Linux you can add this line with \`crontab -e\` instead:\n  ${m} ${h} * * * ${r.executable} ${r.script} run`;
  }
  throw new ScheduleError("`day-on-paper schedule` uses launchd, which only exists on macOS." + line);
}

const uid = () => (process.getuid ? process.getuid() : 0);

/** install: run the paper every day at `at` ("HH:MM"); returns what to tell the reader. */
export function install(at: string, logDir: string): string[] {
  const [hour, minute] = parseTime(at);
  checkMacos(at);
  mkdirSync(logDir, { recursive: true });
  const plist = plistPath();
  mkdirSync(dirname(plist), { recursive: true });
  const script = copyApp();
  spawnSync("launchctl", ["bootout", `gui/${uid()}`, plist], { stdio: "ignore" });
  writeFileSync(plist, plistXml(plistDict(hour, minute, logDir, { runner: { executable: process.execPath, script } })));
  chmodSync(plist, 0o600); // it may hold your API key
  const p = spawnSync("launchctl", ["bootstrap", `gui/${uid()}`, plist], { encoding: "utf-8" });
  const [wakeH, wakeM] = divmod(hour * 60 + minute - 5, 60);
  const msgs = [`Scheduled daily at ${at} (${plist}).`];
  if (p.status !== 0) msgs.push(`launchctl said: ${String(p.stderr ?? "").trim()}`);
  msgs.push("To wake the Mac 5 minutes early (needs your password, run once):");
  msgs.push(`  sudo pmset repeat wakeorpoweron MTWRFSU ${String(pyMod(wakeH, 24)).padStart(2, "0")}:${String(wakeM).padStart(2, "0")}:00`);
  msgs.push("Keep the MacBook plugged in; a closed lid on battery may not wake.");
  return msgs;
}

/** uninstall: remove the daily job. */
export function uninstall(): string {
  checkMacos();
  const plist = plistPath();
  spawnSync("launchctl", ["bootout", `gui/${uid()}`, plist], { stdio: "ignore" });
  if (existsSync(plist)) unlinkSync(plist);
  return "Daily schedule removed. (Wake timer: `sudo pmset repeat cancel`.)";
}

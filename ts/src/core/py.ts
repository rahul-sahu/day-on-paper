// Python habits the computer's side depends on: json.dumps, reading a text file, expanduser,
// str.splitlines and how an exception prints. The number and date habits are in src/render/py.ts
// and src/logic/py.ts.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pyFloat, PyError, PyFloat, toordinal } from "../render/py.js";
import { fromordinal, isLeap, isoDate, pyDate } from "../logic/py.js";
import { pyRepr } from "../schema.js";

// ---- json.dumps ----------------------------------------------------------------------------------

export interface DumpOptions {
  /** json.dumps(indent=n); without it, Python separates with ", " and ": " on one line. */
  indent?: number;
  /** ensure_ascii, Python's default: everything outside space to "~" as \uXXXX. */
  ascii?: boolean;
}

function dumpString(s: string, ascii: boolean): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const ch = s[i]!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (c < 0x20 || (ascii && c > 0x7e)) out += `\\u${c.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return `"${out}"`;
}

/**
 * Python's json.dumps for values parsed from JSON or built in code. A number with no fraction is
 * written as an int, so a Python float like 72.0 comes out as 72 (JSON readers see the same value),
 * unless it is wrapped in PyFloat; NaN and the infinities are written as Python writes them.
 */
export function pyDumps(v: unknown, opts: DumpOptions = {}, depth = 0): string {
  const ascii = opts.ascii ?? true;
  if (v === null || v === undefined) return "null";
  if (v === true) return "true";
  if (v === false) return "false";
  if (typeof v === "number") {
    if (Number.isNaN(v)) return "NaN";
    if (!Number.isFinite(v)) return v > 0 ? "Infinity" : "-Infinity";
    return Number.isInteger(v) && !Object.is(v, -0) ? String(v) : pyFloat(v);
  }
  if (typeof v === "string") return dumpString(v, ascii);
  if (v instanceof PyFloat) return Number.isFinite(v.value) ? pyFloat(v.value) : pyDumps(v.value);
  if (v instanceof Date) return dumpString(String(v.toISOString()), ascii); // default=str
  const entries: [string | null, unknown][] = Array.isArray(v) ? v.map((x) => [null, x]) : Object.entries(v as object);
  const [open, close] = Array.isArray(v) ? ["[", "]"] : ["{", "}"];
  if (entries.length === 0) return open + close;
  const item = ([k, x]: [string | null, unknown]) => (k === null ? "" : `${dumpString(k, ascii)}: `) + pyDumps(x, opts, depth + 1);
  if (opts.indent === undefined) return open + entries.map(item).join(", ") + close;
  const pad = " ".repeat(opts.indent * (depth + 1));
  const end = " ".repeat(opts.indent * depth);
  return `${open}\n${entries.map((e) => pad + item(e)).join(",\n")}\n${end}${close}`;
}

// ---- files and paths -----------------------------------------------------------------------------

/** Path.read_text(): the text with universal newlines, so "\r\n" and "\r" read as "\n". */
export function readText(path: string): string {
  return readFileSync(path, "utf-8").replace(/\r\n?/g, "\n");
}

/** Path.expanduser() for "~" and "~/...", read from HOME at the time of the call, as Python does. */
export function expanduser(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return join(homedir(), p.slice(2));
  return p;
}

/** str.splitlines(): every line ending Python knows, none kept, no empty last line. */
export function pySplitlines(s: string): string[] {
  const out = s.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

// ---- exceptions ----------------------------------------------------------------------------------

/**
 * f"{type(e).__name__}: {e}" for an error raised while fetching or reading: the Python exception's
 * name where the port raises one (KeyError quotes its key with repr, as Python does), otherwise
 * the JavaScript error's own name.
 */
export function errorText(e: unknown): string {
  const os = osError(e);
  if (os) return `${os.name}: ${os.message}`;
  if (e instanceof PyError) {
    const msg = e.message.slice(e.pyType.length + 2);
    if (e.pyType === "KeyError" && msg.startsWith('"')) return `KeyError: ${pyRepr(JSON.parse(msg) as string)}`;
    return e.message;
  }
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return `Error: ${String(e)}`;
}

const OS_ERRORS: Record<string, [string, number, string]> = {
  ENOENT: ["FileNotFoundError", 2, "No such file or directory"], EEXIST: ["FileExistsError", 17, "File exists"],
  ENOTDIR: ["NotADirectoryError", 20, "Not a directory"], EISDIR: ["IsADirectoryError", 21, "Is a directory"],
  EACCES: ["PermissionError", 13, "Permission denied"], EPERM: ["PermissionError", 1, "Operation not permitted"],
  ENOSPC: ["OSError", 28, "No space left on device"], EROFS: ["OSError", 30, "Read-only file system"],
};

/** Node's error from the file system as Python's OSError names it: NotADirectoryError, "[Errno 20] Not a directory: 'path'". */
export function osError(e: unknown): { name: string; message: string } | null {
  const err = e as NodeJS.ErrnoException & { dest?: string };
  if (!(e instanceof Error) || typeof err.code !== "string" || typeof err.syscall !== "string") return null;
  const known = OS_ERRORS[err.code];
  if (!known) return null;
  const [name, errno, text] = known;
  const where = (err.path !== undefined ? `: ${pyRepr(err.path)}` : "") + (err.dest !== undefined ? ` -> ${pyRepr(err.dest)}` : "");
  return { name, message: `[Errno ${errno}] ${text}${where}` };
}

/** str(e): the message alone, without the exception's name. */
export function errorMessage(e: unknown): string {
  const t = errorText(e);
  const name = osError(e)?.name ?? (e instanceof PyError ? e.pyType : e instanceof Error ? e.name : "Error");
  return t.slice(name.length + 2);
}

// ---- date.fromisoformat --------------------------------------------------------------------------

/**
 * date.fromisoformat(s) as Python 3.11 and later read it: YYYY-MM-DD, YYYYMMDD and the ISO week
 * forms YYYY-Www, YYYY-Www-D, YYYYWww and YYYYWwwD, with ASCII digits only. "YYYY-MM-DD" or
 * ValueError.
 */
export function dateFromIsoformat(s: unknown): string {
  if (typeof s !== "string") throw new PyError("TypeError", `fromisoformat: argument must be str`);
  const bad = () => new PyError("ValueError", `Invalid isoformat string: ${pyRepr(s)}`);
  let m = /^([0-9]{4})-?W([0-9]{2})(?:-?([0-9]))?$/.exec(s);
  if (m && [7, 8, 10].includes(s.length)) {
    // the dash after the year and the one before the day go together
    const dashed = s[4] === "-";
    if ((m[3] !== undefined) && (dashed !== (s.length === 10))) throw bad();
    if (m[3] === undefined && s.length !== (dashed ? 8 : 7)) throw bad();
    const year = +m[1]!, week = +m[2]!, day = m[3] === undefined ? 1 : +m[3];
    // Python's C reader reports a bad year, week or day of an ISO week as a bad string
    if (year < 1 || year > 9999) throw bad();
    if (!(week > 0 && week < 53)) {
      const first = toordinal(isoDate(year, 1, 1)) % 7;
      if (!(week === 53 && (first === 4 || (first === 3 && isLeap(year))))) throw bad();
    }
    if (!(day > 0 && day < 8)) throw bad();
    const firstday = toordinal(isoDate(year, 1, 1));
    const firstweekday = (firstday + 6) % 7;
    let monday = firstday - firstweekday;
    if (firstweekday > 3) monday += 7;
    return fromordinal(monday + (week - 1) * 7 + (day - 1));
  }
  m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(s) ?? /^([0-9]{4})([0-9]{2})([0-9]{2})$/.exec(s);
  if (!m) throw bad();
  return pyDate(+m[1]!, +m[2]!, +m[3]!);
}

/** json.loads for a web answer: JSONDecodeError (by name) when it isn't JSON. */
export function jsonLoads(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    const err = new Error((e as Error).message);
    err.name = "JSONDecodeError";
    throw err;
  }
}

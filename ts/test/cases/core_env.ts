// The sandbox the golden suites run each case in (test/core.golden.test.ts, server.golden.test.ts,
// standalone.golden.test.ts): a fresh folder ("<T>") with HOME, DAYONPAPER_OUT and PATH inside it,
// the case's files and programs, canned HTTP answers in place of the network, and the time fixed at
// 2026-12-13 12:00 UTC. Results are spelled the way the Python version spelled them (these suites
// were checked against it, case by case, before it was removed), so the kept digests still hold.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { clock } from "../../src/core/clock.js";
import { PyFloat } from "../../src/core/config.js";
import { net } from "../../src/core/http.js";
import { errorMessage } from "../../src/core/py.js";
import { PyError } from "../../src/render/py.js";
import { pyRepr } from "../../src/schema.js";

export const NOW = new Date("2026-12-13T12:00:00Z");

export interface Canned { status?: number; body?: string; raise?: "ConnectError" | "ReadTimeout"; msg?: string }

export interface CoreCase {
  fn: string;
  args?: unknown[];
  files?: Record<string, string>;
  env?: Record<string, string | null>;
  bin?: Record<string, string>;
  /** one answer for every call to the URL, or a list used one call at a time */
  http?: Record<string, Canned | Canned[]>;
  /** process.platform for the case, e.g. "darwin" for launchd */
  platform?: string;
}

/** A request made; a POST has its method and its JSON body too. */
export interface Request { url: string; ua: string | null; timeout: number; follow: boolean; method?: "POST"; body?: unknown }
export type Outcome = ({ ok: unknown } | { error: string; msg: string }) & { files: Record<string, string>; requests: Request[] };

// ---- values ----------------------------------------------------------------------------------------

/** Inputs: "<T>" is the case's folder, {"float": x} a number Python holds as a float. */
export function unplain(v: unknown, t: string): unknown {
  if (typeof v === "string") return v.replaceAll("<T>", t);
  if (Array.isArray(v)) return v.map((x) => unplain(x, t));
  if (v && typeof v === "object") {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === "float") return new PyFloat((v as { float: number }).float);
    if (keys.length === 1 && keys[0] === "nonfinite") return Number((v as { nonfinite: string }).nonfinite.replace("inf", "Infinity").replace("nan", "NaN"));
    if (keys.length === 1 && keys[0] === "negzero") return -0;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [unplain(k, t), unplain(x, t)]));
  }
  return v;
}

/** PyFloat back to a plain number, for the functions that take numbers. */
export function numbers(v: unknown): unknown {
  if (v instanceof PyFloat) return v.value;
  if (Array.isArray(v)) return v.map(numbers);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, numbers(x)]));
  return v;
}

/** Results spelled as the Python version spelled them (inf, nan and -0 written out). */
export function plain(v: unknown): unknown {
  if (v instanceof PyFloat) return v.value;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return { nonfinite: Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf" };
    if (Object.is(v, -0)) return { negzero: true };
    return v;
  }
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v === undefined ? null : v;
}

/** The Python exception a TypeScript error stands for, with its str(). */
export function pyError(e: unknown): { error: string; msg: string } {
  // a caller that already worked out the Python error (test/standalone.golden.test.ts)
  if (e && typeof e === "object" && "asPy" in e) return (e as { asPy: { error: string; msg: string } }).asPy;
  if (e instanceof PyError) return { error: e.pyType, msg: errorMessage(e) };
  const err = e as Error & { code?: string };
  // Node's wording for a missing file, in Python's
  if (err?.code === "ENOENT") return { error: "FileNotFoundError", msg: `[Errno 2] No such file or directory: ${pyRepr((err as { path?: string }).path ?? "")}` };
  if (err?.constructor?.name === "TomlError") return { error: "TOMLDecodeError", msg: err.message };
  if (err instanceof SyntaxError) return { error: "JSONDecodeError", msg: err.message };
  if (err?.constructor?.name === "ConfigMissing") return { error: "FileNotFoundError", msg: err.message };
  if (err?.constructor?.name === "ScheduleError") return { error: "ScheduleError", msg: err.message };
  if (err?.constructor?.name === "ParseError") return { error: "ParseError", msg: err.message };
  throw e;
}

// ---- the sandbox -----------------------------------------------------------------------------------

const CLEARED = ["DAYONPAPER_CHROME", "DAYONPAPER_ARCHIVE", "DAYONPAPER_TICKERS", "DAYONPAPER_CHROME_NO_SANDBOX",
  "ANTHROPIC_API_KEY", "DAYONPAPER_OUT", "XDG_CONFIG_HOME", "GOOGLE_CALENDAR_MCP_TOKEN_PATH", "GOOGLE_OAUTH_CREDENTIALS",
  "ENABLED_TOOLS", "BROWSER", "DISPLAY", "WAYLAND_DISPLAY"];

function snapshot(t: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      const rel = relative(t, p).split(sep).join("/");
      if (rel === "bin") continue;
      if (statSync(p).isDirectory()) walk(p);
      else files[rel] = readFileSync(p).toString("utf-8");
    }
  };
  walk(t);
  return sortedFiles(files);
}

/** Run `call` in the case's sandbox and spell the outcome as the Python version did. */
export async function runCase(c: CoreCase, call: (args: unknown[], t: string) => unknown): Promise<Outcome> {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "dop-core-ts-")));
  const savedEnv = { ...process.env };
  const savedFetch = net.fetch, savedNow = clock.now, savedTimeout = AbortSignal.timeout;
  const requests: Request[] = [];
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  const http: Record<string, Canned | Canned[]> = JSON.parse(JSON.stringify(c.http ?? {})); // lists are used up
  try {
    if (c.platform) Object.defineProperty(process, "platform", { ...platform, value: c.platform });
    mkdirSync(join(t, "home"));
    mkdirSync(join(t, "bin"));
    for (const k of CLEARED) delete process.env[k];
    Object.assign(process.env, { HOME: join(t, "home"), PATH: join(t, "bin"), DAYONPAPER_OUT: join(t, "out"), DAYONPAPER_PDF_ENGINE: "chrome" });
    for (const [k, v] of Object.entries(c.env ?? {})) {
      if (v === null) delete process.env[k];
      else process.env[k] = v.replaceAll("<T>", t);
    }
    for (const [rel, text] of Object.entries(c.files ?? {})) {
      const p = join(t, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, text.replaceAll("<T>", t));
    }
    for (const [name, text] of Object.entries(c.bin ?? {})) {
      writeFileSync(join(t, "bin", name), text.replaceAll("<T>", t));
      chmodSync(join(t, "bin", name), 0o755);
    }
    clock.now = () => new Date(NOW);
    let lastTimeout = NaN;
    AbortSignal.timeout = (ms: number) => { lastTimeout = ms; return savedTimeout.call(AbortSignal, ms); };
    net.fetch = async (input, init) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      const req: Request = { url: input, ua: headers["User-Agent"] ?? null, timeout: lastTimeout / 1000, follow: init.redirect === "follow" };
      if (init.method === "POST") Object.assign(req, { method: "POST", body: JSON.parse(init.body as string) });
      requests.push(req);
      const entry = http[input.split("?")[0]!];
      const canned = Array.isArray(entry) ? entry.shift() : entry;
      if (!canned) throw Object.assign(new TypeError("fetch failed"), { cause: { message: "[Errno -2] Name or service not known" } });
      if (canned.raise === "ReadTimeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      if (canned.raise) throw Object.assign(new TypeError("fetch failed"), { cause: { message: canned.msg ?? "" } });
      return new Response(canned.body ?? "", { status: canned.status ?? 200 });
    };
    let out: { ok: unknown } | { error: string; msg: string };
    try {
      out = { ok: plain(await call(unplain(c.args ?? [], t) as unknown[], t)) };
    } catch (e) {
      out = pyError(e);
    }
    const outcome = { ...out, files: snapshot(t), requests: requests.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)) };
    // launchctl targets carry the user id (gui/501 on a Mac, gui/1001 on CI), so keep it out of the digest
    const uid = process.getuid ? process.getuid() : 0;
    return JSON.parse(JSON.stringify(outcome).replaceAll(t, "<T>").replaceAll(`gui/${uid}`, "gui/<UID>"));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
    Object.assign(process.env, savedEnv);
    Object.defineProperty(process, "platform", platform);
    net.fetch = savedFetch;
    clock.now = savedNow;
    AbortSignal.timeout = savedTimeout;
    rmSync(t, { recursive: true, force: true });
  }
}

/** Files by path, so outcomes compare as JSON. */
export function sortedFiles(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

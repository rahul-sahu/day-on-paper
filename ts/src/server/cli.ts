// The `dayonpaper` command line, ported from dayonpaper/cli.py: every subcommand, with the same
// words, flags, output and exit codes.
//
//   dayonpaper start            step 1: your first paper in under a minute, nothing to set up
//   dayonpaper setup            step 2: five quick questions to make it yours (about 2 minutes)
//   dayonpaper schedule 07:00   step 3: print it every morning (about a minute)
//   dayonpaper init             write ~/.dayonpaper/config.toml
//   dayonpaper calendar-auth    one-time Google sign-in for the calendar server
//   dayonpaper doctor           check model, calendar, printer, PDF engine
//   dayonpaper run              make (and print) today's paper
//   dayonpaper run --demo       no model, no calendar: see the paper in 30 seconds
//   dayonpaper mood tired       log how today felt (great, good, meh, tired, stressed)
//   dayonpaper archive          list the papers kept in ~/DayOnPaper/archive
//   dayonpaper printers         list printers
//   dayonpaper schedule 06:00   print every morning (macOS)
//   dayonpaper unschedule
//   dayonpaper mcp              run the MCP server (for Claude Desktop etc.)
//   dayonpaper tool NAME ARGS   run one of the MCP server's tools and print JSON
//
// Where Python stops with a traceback (no config.toml for `run`, a --date that isn't a date), this
// prints the traceback's last line, such as "FileNotFoundError: No config at ...", and exits with 1
// (set DAYONPAPER_DEBUG=1 for the whole stack). Two things differ on purpose: `--version` prints
// the version, which Python's command doesn't have, and `setup` stops (exit 1) when its input ends
// before the reader gave a name, where Python asks again forever.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as archive from "../core/archive.js";
import { ConfigMissing, configPath, defaults, dopHome, init, load, outDir, QUOTE_STYLES, saveProfile, type Answers, type Config } from "../core/config.js";
import { getUnchecked } from "../core/http.js";
import { available, findChrome } from "../core/pdf.js";
import { listPrinters } from "../core/printing.js";
import { dateFromIsoformat, errorText, expanduser, pyDumps } from "../core/py.js";
import { install, ScheduleError, uninstall } from "../core/schedule.js";
import { buildFeeds, geocode, getHeadlines, type Headline } from "../core/sources.js";
import { logMood } from "../logic/mood.js";
import { pyGet, pyStrip, pyTruthy } from "../logic/py.js";
import { PyError, pyFixed } from "../render/py.js";
import { pyRepr } from "../schema.js";
import { calendarSource, pathStr } from "../standalone/calendar.js";
import { repr, str } from "../standalone/repr.js";
import { run } from "../standalone/runner.js";
import { VERSION } from "../version.js";
import { Exit, parseArgs, type Parsed } from "./args.js";
import { serve } from "./mcp.js";
import { checkArgs, PRIVACY, PUZZLE_NAMES, SETUP_QUESTIONS, TOOLS, type Shown, type ToolName } from "./tools.js";
import SAMPLE from "../../assets/data/sample_news.json" with { type: "json" };
import { cmd as command } from "../core/command.js";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  /** all of standard input (`dayonpaper tool NAME -`) */
  stdin: () => string;
  /** one line of standard input without its newline, or null at its end (setup's questions) */
  readLine?: () => string | null;
}

/** One line from standard input, read a byte at a time so a terminal answers one question at a time. */
function readLineSync(): string | null {
  const bytes: number[] = [];
  const one = Buffer.alloc(1);
  for (;;) {
    let n: number;
    try {
      n = readSync(0, one, 0, 1, null);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "EAGAIN") continue;
      if (code === "EOF") n = 0;
      else throw e;
    }
    if (n === 0) return bytes.length ? Buffer.from(bytes).toString("utf-8") : null;
    if (one[0] === 0x0a) return Buffer.from(bytes).toString("utf-8");
    bytes.push(one[0]!);
  }
}

const processIo: Io = {
  out: (t) => process.stdout.write(t),
  err: (t) => process.stderr.write(t),
  stdin: () => readFileSync(0, "utf-8"),
  readLine: readLineSync,
};

const say = (io: Io, line = "") => io.out(line + "\n");

// ---- tool ------------------------------------------------------------------------------------------

/** Read the arguments: JSON text, @file.json, or - for stdin. Throws with Python's wording for a missing file. */
function readArgs(raw: string, io: Io): unknown {
  let text: string;
  if (raw === "-") text = io.stdin();
  else if (raw.startsWith("@")) {
    try {
      text = readFileSync(raw.slice(1), "utf-8");
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") throw new Error(`[Errno 2] No such file or directory: ${pyRepr(raw.slice(1))}`);
      if (code === "EISDIR") throw new Error(`[Errno 21] Is a directory: ${pyRepr(raw.slice(1))}`);
      throw e;
    }
  } else text = raw;
  return JSON.parse(text || "{}");
}

/** `dayonpaper tool NAME ARGS`: call a tool without an MCP client and print its JSON. */
export async function tool(name: string | undefined, raw = "{}", io: Io = processIo): Promise<number> {
  if (!name || !(name in TOOLS)) {
    if (name) io.err(`No tool named ${pyRepr(name)}.\n`);
    (name ? io.err : io.out)("Tools: " + Object.keys(TOOLS).join(", ") + "\n");
    return name ? 2 : 0;
  }
  let args: Record<string, unknown>;
  try {
    const parsed = readArgs(raw, io);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("arguments must be a JSON object");
    args = parsed as Record<string, unknown>;
  } catch (e) {
    io.err(`Couldn't read the arguments: ${(e as Error).message}\n`);
    return 2;
  }
  const wrong = checkArgs(name, args);
  if (wrong) {
    io.err(`Wrong arguments for ${name}: ${wrong}\n`);
    return 2;
  }
  let result: unknown;
  try {
    result = await TOOLS[name as ToolName].call(args);
  } catch (e) {
    if (e instanceof PyError && e.pyType === "TypeError") {
      io.err(`Wrong arguments for ${name}: ${e.message.slice("TypeError: ".length)}\n`);
      return 2;
    }
    throw e;
  }
  if (result && typeof result === "object" && "images" in result && "note" in result) {
    result = (result as Shown).note; // show_newspaper: a note plus page pictures a terminal can't show
  }
  io.out((typeof result === "string" ? result : pyDumps(result, { ascii: false, indent: 1 })) + "\n");
  return result && typeof result === "object" && (result as { ok?: unknown }).ok === false ? 1 : 0;
}

// ---- doctor ----------------------------------------------------------------------------------------

async function doctor(cfg: Config, io: Io): Promise<number> {
  let ok = true;
  const line = (good: unknown, msg: string, fix = "") => {
    const g = pyTruthy(good);
    ok = ok && g;
    say(io, (g ? "  ✓ " : "  ✗ ") + msg + (g || !fix ? "" : `\n      → ${fix}`));
  };
  say(io, "Day on Paper doctor");
  const m = cfg.model;
  const provider = pyGet(m, "provider");
  if (provider === "ollama") {
    try {
      const base = pyGet(m, "ollama_url", "http://localhost:11434");
      if (typeof base !== "string") throw new Error("not a string");
      const tags = JSON.parse((await getUnchecked(base.replace(/\/+$/, "") + "/api/tags", { timeout: 3 })).text) as unknown;
      if (!tags || typeof tags !== "object" || Array.isArray(tags)) throw new Error("no .get");
      const models = pyGet(tags, "models", []);
      if (!Array.isArray(models)) throw new Error("not a list"); // (a dict or string iterates in Python; rare enough)
      const names = models.map((t) => {
        if (!t || typeof t !== "object" || Array.isArray(t) || !("name" in t)) throw new Error("KeyError");
        return (t as { name: unknown }).name;
      });
      line(true, "Ollama is running");
      const want = pyGet(m, "name", "");
      const found = names.some((n) => {
        if (n === want) return true;
        if (typeof n !== "string") throw new Error("no .split"); // Python's AttributeError, after the ✓ above
        return n.split(":")[0] === want;
      });
      line(found, `model ${str(want)} is pulled`, `ollama pull ${str(want)}`);
    } catch {
      line(false, "Ollama is running", "Install from ollama.com and open the app (or `ollama serve`)");
    }
  } else if (provider === "claude") {
    line(!!process.env.ANTHROPIC_API_KEY, "ANTHROPIC_API_KEY is set", "export ANTHROPIC_API_KEY=...");
  } else {
    line(true, "demo mode (no model)");
  }

  if (pyTruthy(pyGet(cfg.calendar, "enabled"))) {
    for (const c of calendarSource(cfg.calendar).status()) line(c.good, c.msg, c.fix);
  } else {
    line(true, "calendar disabled");
  }

  const engines = available();
  line(engines.length > 0, "PDF engine: " + (engines.length ? engines[0]! + (engines[0] === "chrome" ? ` (${findChrome()})` : "") : "none"),
    "Install Google Chrome (or Edge/Brave/Chromium); nothing else needed");

  if (pyTruthy(pyGet(cfg.printer, "enabled"))) {
    const lp = await listPrinters();
    const name = pyGet(cfg.printer, "name");
    const want = pyTruthy(name) ? name : lp.default;
    line(pyTruthy(want) && lp.printers.includes(want as string), `printer ${pyTruthy(want) ? str(want) : "(no default)"} available`,
      lp.printers.length ? "Set [printer] name to one of: " + lp.printers.join(", ") : "Add a printer in System Settings");
  }
  say(io, ok ? "All good." : `Fix the ✗ items above, then run \`${command("run")}\`.`);
  return ok ? 0 : 1;
}

// ---- start and setup -------------------------------------------------------------------------------

const STEP_2 = () => `Step 2, about 2 minutes: make it yours with five quick questions:  ${command("setup")}`;
const STEP_3 = () => `Step 3, about a minute: print it every morning, for example at 7:  ${command("schedule 07:00")}`;

/** Stories from the bundled sample edition, for a first paper when the news feeds can't be reached. */
function sampleHeadlines(): Headline[] {
  const ed = SAMPLE as unknown as { news_world?: Record<string, string>[]; news_local?: Record<string, string>[] };
  return [...(ed.news_world ?? []), ...(ed.news_local ?? [])].map((n) => ({
    title: n.headline, description: n.summary, source: n.source, section: `Fun/${n.topic || "Sample"}`,
  }) as unknown as Headline);
}

/** webbrowser.open(Path(path).resolve().as_uri()): the paper in the computer's viewer, quietly. */
function openUri(path: string): void {
  try {
    const p = spawn(process.platform === "darwin" ? "open" : "xdg-open", [pathToFileURL(resolve(path)).href], { stdio: "ignore", detached: true });
    p.on("error", () => {});
    p.unref();
  } catch {
    // like Python's `except Exception: pass`
  }
}

/** Step 1: a first paper with no account, model, calendar or questions, then the next two steps. */
async function start(noOpen: boolean, io: Io): Promise<number> {
  const t0 = performance.now();
  const cfg = existsSync(configPath()) ? load() : defaults();
  cfg.model = { provider: "demo" };
  cfg.calendar = { ...cfg.calendar, enabled: false };
  let headlines = (await getHeadlines(buildFeeds(cfg.news, cfg.city))).items;
  const sample = headlines.length === 0;
  if (sample) headlines = sampleHeadlines();
  const result = await run(cfg, { headlines, doPrint: false, log: (l) => say(io, l) });
  const path = result.pdf_path || result.html_path;
  if (!path) return 1;
  say(io);
  say(io, `Your first Day on Paper is ready in ${pyFixed((performance.now() - t0) / 1000, 0)} seconds: ${path}`);
  if (sample) say(io, "The news feeds couldn't be reached, so today's stories are samples.");
  if (!noOpen) openUri(path);
  say(io);
  say(io, existsSync(configPath()) ? STEP_3() : STEP_2());
  return 0;
}

class EndOfInput extends Error {}

/** _ask: input(prompt), stripped, or the default for an empty answer. The prompt goes to stdout. */
function ask(io: Io, prompt: string, dflt = "", required = false): string {
  io.out(`${prompt} `);
  const got = (io.readLine ?? readLineSync)();
  if (got === null && required) throw new EndOfInput();
  return pyStrip(got ?? "") || dflt;
}

const cut = (s: string, n: number) => Array.from(s).slice(0, n).join("");
const answersOf = (s: string) => s.split(" and ").join(",").split(",");

/** Step 2: the five setup questions in the terminal, saved to ~/.dayonpaper/config.toml. */
async function setup(io: Io): Promise<number> {
  say(io, PRIVACY);
  say(io);
  let name = "";
  try {
    while (!name) name = cut(ask(io, "1. " + SETUP_QUESTIONS[0], "", true), 40);
  } catch (e) {
    if (!(e instanceof EndOfInput)) throw e;
    say(io);
    return 1;
  }
  const city = cut(ask(io, "2. " + SETUP_QUESTIONS[1]), 60);
  const interests = answersOf(ask(io, "3. " + SETUP_QUESTIONS[2])).filter((i) => pyStrip(i)).map(pyStrip).slice(0, 8);
  const puzzles: string[] = [];
  for (const p of answersOf(ask(io, "4. " + SETUP_QUESTIONS[3], "chess, riddles"))) {
    const said = pyStrip(p).toLowerCase();
    const k = Object.hasOwn(PUZZLE_NAMES, said) ? PUZZLE_NAMES[said] : undefined;
    if (k && !puzzles.includes(k)) puzzles.push(k);
  }
  const said = ask(io, "5. " + SETUP_QUESTIONS[4], "mix").toLowerCase();
  const style = QUOTE_STYLES.find((q) => said.startsWith(q) || said.includes(q)) ?? "mix";
  const answers: Answers = { reader: name, quote_style: style };
  if (interests.length) answers.interests = interests;
  if (puzzles.length) answers.puzzles = puzzles.slice(0, 2);
  if (city) {
    answers.city = city;
    const place = await geocode(city);
    if (place) {
      for (const [k, v] of Object.entries(place)) if (v !== "") (answers as Record<string, unknown>)[k] = v;
    } else {
      say(io, `I couldn't look up ${city}, so the paper will skip the weather until you add its latitude and ` +
        `longitude to ${configPath()}.`);
    }
  }
  const path = saveProfile(answers);
  say(io);
  say(io, `Saved to ${path}. Your next paper is yours:  ${command("start")}`);
  say(io, STEP_3());
  return 0;
}

// ---- the command line ------------------------------------------------------------------------------

/** subprocess.call: the exit code, or minus the number of the signal that stopped it. */
function call(cmd: string, args: string[], env: NodeJS.ProcessEnv): number {
  const r = spawnSync(cmd, args, { env, stdio: "inherit" });
  if (r.error) {
    const code = (r.error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw new PyError("FileNotFoundError", `[Errno 2] No such file or directory: ${pyRepr(cmd)}`);
    if (code === "EACCES") throw new PyError("PermissionError", `[Errno 13] Permission denied: ${pyRepr(cmd)}`);
    throw r.error;
  }
  if (r.status !== null) return r.status;
  const signals: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGABRT: 6, SIGKILL: 9, SIGTERM: 15 };
  return -(signals[r.signal ?? ""] ?? 1);
}

async function dispatch(a: Parsed, io: Io): Promise<number> {
  const cmd = a.cmd;
  if (cmd === "start") return start(a.no_open === true, io);
  if (cmd === "setup") return setup(io);
  if (cmd === "init") {
    say(io, `Config at ${init()}. Edit it, then run \`${command("doctor")}\`.`);
    return 0;
  }
  if (cmd === "mcp") {
    serve();
    return 0;
  }
  if (cmd === "tool") return tool((a.name as string | null) ?? undefined, a.args as string, io);
  if (cmd === "mood") {
    let m: string;
    try {
      m = logMood(a.feeling as string, undefined, join(dopHome(), "mood.json"));
    } catch (e) {
      // a ValueError, or mood.json that isn't JSON (Python's JSONDecodeError is a ValueError)
      if (e instanceof PyError && e.pyType === "ValueError") say(io, e.message.slice("ValueError: ".length));
      else if (e instanceof SyntaxError) say(io, e.message);
      else throw e;
      return 1;
    }
    say(io, `Noted: today felt ${m}. Tomorrow's paper opens with something for that.`);
    return 0;
  }
  if (cmd === "printers") {
    say(io, repr(await listPrinters()));
    return 0;
  }
  if (cmd === "unschedule") {
    try {
      say(io, uninstall());
    } catch (e) {
      if (!(e instanceof ScheduleError)) throw e;
      say(io, e.message);
      return 1;
    }
    return 0;
  }

  const cfg = ((cmd === "run" && a.demo) || cmd === "archive") && !existsSync(configPath()) ? defaults() : load();

  if (cmd === "archive") {
    const base = archive.root(outDir(cfg));
    const kept = archive.days(base, a.year as number | null);
    say(io, `${kept.length} paper${kept.length === 1 ? "" : "s"} kept in ${base}`);
    for (const d of kept) {
      say(io, `  ${str(d.date)}  ${d.folder}/${str(d.file)}` + (pyTruthy(d.lead) ? `  · ${str(d.lead)}` : ""));
    }
    if (!archive.enabled(cfg)) say(io, "Keeping new papers is off ([archive] enabled = false, or DAYONPAPER_ARCHIVE=off).");
    return 0;
  }
  if (cmd === "doctor") return doctor(cfg, io);
  if (cmd === "calendar-auth") {
    const cred = pathStr(expanduser(str(pyGet(cfg.calendar, "credentials", ""))));
    return call("npx", ["-y", "@cocal/google-calendar-mcp", "auth"], { ...process.env, GOOGLE_OAUTH_CREDENTIALS: cred });
  }
  if (cmd === "schedule") {
    let msgs: string[];
    try {
      msgs = install(a.at as string, join(outDir(cfg), "logs"));
    } catch (e) {
      if (!(e instanceof ScheduleError)) throw e;
      say(io, e.message);
      return 1;
    }
    for (const m of msgs) say(io, m);
    return 0;
  }
  if (cmd === "run") {
    if (a.demo) {
      cfg.model = { provider: "demo" };
      cfg.calendar = { ...cfg.calendar, enabled: false };
    }
    const result = await run(cfg, {
      day: a.date ? dateFromIsoformat(a.date) : null,
      doPrint: a.no_print ? false : null,
      keep: !(a.demo || a.no_archive), // demo papers are samples, not your days
      log: (l) => say(io, l),
    });
    return result.html_path ? 0 : 1;
  }
  return 1;
}

/** The last line of the traceback Python prints for an error nobody caught. */
export function tracebackLine(e: unknown): string {
  if (e instanceof ConfigMissing) return `FileNotFoundError: ${e.message}`;
  if (e instanceof Error && e.constructor.name === "TomlError") return `TOMLDecodeError: ${e.message}`;
  if (e instanceof SyntaxError) return `JSONDecodeError: ${e.message}`;
  return errorText(e);
}

/** The command line. Resolves to the exit code; `mcp` keeps running until the client goes away. */
export async function main(argv: string[], io: Io = processIo): Promise<number> {
  if (argv.length === 1 && argv[0] === "--version") {
    io.out(`${VERSION}\n`);
    return 0;
  }
  let a: Parsed;
  try {
    a = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof Exit)) throw e;
    if (e.out) io.out(e.out);
    if (e.err) io.err(e.err);
    return e.code;
  }
  try {
    return await dispatch(a, io);
  } catch (e) {
    if (process.env.DAYONPAPER_DEBUG && e instanceof Error) io.err(`${e.stack}\n`);
    io.err(`${tracebackLine(e)}\n`);
    return 1;
  }
}

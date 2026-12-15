// Day on Paper on its own: the `dayonpaper` command line (every subcommand, its output, exit codes
// and the files it writes: config.toml, mood.json, the archive, the launchd plist), the daily run
// (its log, its result, the edition it keeps, the requests it sends to the model with their
// prompts), the calendar (through a fake calendar MCP server that it really starts and talks to),
// the model client and the writer. Each case runs in a fresh folder with its files, programs and
// canned HTTP answers (test/cases/standalone_cases.ts), and what it gives is kept in
// test/golden/standalone.json (see test/golden.ts); before the Python version was removed every
// case matched dayonpaper's own modules, evened out as below.
// Runs on Linux, where these suites were checked against Python (the sandbox's fake programs are
// shell scripts, and the paths and platform checks are Linux's).
//
// What is evened out before keeping, and why (each was a difference from the Python version):
// - how long a run took ("Done in 3s", "ready in 2 seconds")
// - the program the launchd job runs (Python: `python -m dayonpaper.cli run`; here: node and the
//   copied bundle's index.js, then `run`), and the folder of that program at the head of the
//   job's PATH; the same in the crontab line `schedule` suggests off a Mac
// - the wording of JSON parse errors (V8's, not Python's json's); the error's type still counts
// - Chrome's failure detail in a run's note (the fake browser fails the same way for both)
// - Python 3.12's argparse wraps the main usage line one word earlier than 3.13's
// - the chess board's picture: python-chess was stood in for on the Python side, so the archived
//   HTML's size and hash were evened out too
// - the TOML parser's wording (smol-toml's, not tomllib's) and pydantic's own words for a field
//   it refuses (the port words them as zod does); which fields, and how many, still count
// - /usr/bin in the job's PATH, which Python's list drops when python3 itself is in /usr/bin
// - the sudoku and word search grids: the port draws its own random numbers (see
//   test/logic.golden.test.ts); which puzzles, and the rest of the record, still count
// - a run's result is compared with its keys sorted (it's a dict for the caller, not output)
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { configPath, defaults, load, type Config } from "../src/core/config.js";
import { errorText } from "../src/core/py.js";
import { editionJson } from "../src/schema.js";
import { main, type Io } from "../src/server/cli.js";
import { buildSchedule, listEvents } from "../src/standalone/calendar.js";
import { completeJson, extractJson, label, timing } from "../src/standalone/llm.js";
import { run } from "../src/standalone/runner.js";
import { assemble, writeGifts, writeNews, writeNotes, writePoem } from "../src/standalone/writer.js";
import { standaloneCases } from "./cases/standalone_cases.js";
import { pyError, runCase, sortedFiles, type CoreCase, type Outcome } from "./cases/core_env.js";
import { Golden } from "./golden.js";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A Python exception's name and message for the errors the ported code raises by name. */
function asPy(e: unknown): { error: string; msg: string } {
  if (e instanceof Error && e.name !== "Error" && !(e.constructor === TypeError || e.constructor === RangeError || e.constructor === SyntaxError)) {
    if (e.name === "PyError") return pyError(e);
    return { error: e.name, msg: e.message };
  }
  return pyError(e);
}

/** f(..., log) with the log's lines: {"value", "log"} or {"error": "Type: message", "log"}. */
async function logged(f: (log: (l: string) => void) => unknown): Promise<unknown> {
  const lines: string[] = [];
  try {
    const value = await f((l) => lines.push(l));
    return { value, log: lines };
  } catch (e) {
    return { error: errorText(e), log: lines };
  }
}

async function cli(argv: string[], stdin = ""): Promise<unknown> {
  const got = { out: "", err: "" };
  const lines = stdin.split("\n");
  const io: Io = {
    out: (t) => { got.out += t; },
    err: (t) => { got.err += t; },
    stdin: () => stdin,
    readLine: () => (lines.length && !(lines.length === 1 && lines[0] === "") ? lines.shift()! : null),
  };
  const code = await main(argv, io);
  return { code, ...got };
}

async function runner(kwargs: Record<string, any>): Promise<unknown> {
  const cfg: Config = existsSync(configPath()) ? load() : defaults();
  const lines: string[] = [];
  try {
    const value = await run(cfg, {
      day: kwargs.day ?? null, doPrint: kwargs.do_print ?? null, events: kwargs.events ?? null, yesterdayEvents: kwargs.yesterday_events ?? null,
      moodLog: kwargs.mood_log ?? null, weather: kwargs.weather ?? null, birthdayEvents: kwargs.birthday_events ?? null,
      headlines: kwargs.headlines ?? null, market: kwargs.market ?? null, openOnScreen: kwargs.open_on_screen ?? true, keep: kwargs.keep ?? true,
      log: (l) => lines.push(l),
    });
    return { value, log: lines };
  } catch (e) {
    return { error: errorText(e), log: lines };
  }
}

const TS: Record<string, (...a: any[]) => unknown> = {
  cli,
  "runner.run": runner,
  "calendar.list_events": (cal, day, tz, days = 1, calendars = null) => listEvents(cal, day, tz, days, calendars),
  "calendar.build_schedule": (events, tz, skip, max = 3, day = null) => buildSchedule(events, tz, skip, max, day),
  "llm.complete_json": (cfg, system, user, schema) => completeJson(cfg, system, user, schema),
  "llm._extract_json": (t) => extractJson(t),
  "llm.label": (m) => label(m),
  "writer.write_news": (cfg, h, i, city, tone = "fun") => logged((log) => writeNews(cfg, h, i, city, tone, log)),
  "writer.write_notes": (cfg, s) => logged((log) => writeNotes(cfg, s, log)),
  "writer.write_gifts": (cfg, o) => logged((log) => writeGifts(cfg, o, log)),
  "writer.assemble": (cfg, d) => logged(async (log) => editionJson(await assemble(cfg, d, log))),
  "writer.write_poem": (cfg, day, kind, ctx) => writePoem(cfg, day, kind, ctx),
};

const JSON_WORDING = /JSONDecodeError: .*?(?=\); using the no-model fallback|\)\. Run `day-on-paper doctor`|$)/gm;
const sortKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sortKeys(x)])) : v;

/** Every text in a result, file and log line, evened out. */
function evenText(s: string): string {
  return s
    .replace(/Done in \d+s/g, "Done in Ns")
    // Some Python releases quote argparse's choices and some don't
    .replace(/(invalid choice: '[^']*' \(choose from )([^)]*)\)/g, (_m, head: string, list: string) => `${head}${list.replace(/'/g, "")})`)
    .replace(/ready in \d+ seconds/g, "ready in N seconds")
    .replace(/(\* \* \* ).*? run$/gm, "$1(program) run")
    .replace(/<key>ProgramArguments<\/key>\n\t<array>(\n\t\t<string>[^<]*<\/string>)*\n\t<\/array>/g, "<key>ProgramArguments</key>(program)")
    .replace(/(<key>PATH<\/key>\n\t\t<string>)[^:<]*:/g, "$1(program's folder):")
    .replace(/(<key>PATH<\/key>\n\t\t<string>[^<]*?):\/usr\/bin(?=[:<])/g, "$1")
    .replace(/^(TOMLDecodeError: )[\s\S]*/, "$1(parser's wording)")
    .replace(/^((?:pydantic_core\._pydantic_core\.)?ValidationError: )?(\d+ validation errors? for Edition\n)([\s\S]*)$/, (_m, name, head, rest) =>
      `${name ?? ""}${head}${rest.split("\n").filter((l: string) => l && !l.startsWith(" ")).join("\n")}`)
    .replace(/\}\n {18}\.\.\.\n/g, "} ...\n")
    .replace(JSON_WORDING, "JSONDecodeError: (parser's wording)")
    .replace(/(Details: chrome: ).*did not write a PDF.*/gs, "$1(the browser failed)")
    .replace(/<div class="board"><svg(?:\/>|[\s\S]*?<\/svg>)<\/div>/g, '<div class="board">(board)</div>')
    .replace(/("html": \{\n\s*"name": "paper\.html",\n\s*)"bytes": \d+,\n\s*"sha256": "[0-9a-f]{64}"/g, '$1(size and hash)');
}

const deep = (v: unknown, f: (s: string) => string): unknown => typeof v === "string" ? f(v) : Array.isArray(v) ? v.map((x) => deep(x, f))
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x, f)])) : v;

/** Even out what the header comment lists. */
function normal(c: CoreCase, o: Outcome): unknown {
  const out: any = deep({ ...o, files: sortedFiles(o.files) }, evenText);
  if (/sudoku|wordsearch/.test(c.files?.["home/.dayonpaper/config.toml"] ?? "")) {
    for (const [k, v] of Object.entries(out.files as Record<string, string>)) {
      if (k.endsWith(".html")) out.files[k] = "(html with the port's own sudoku and word search)";
      if (k.endsWith("edition.json")) out.files[k] = v.replace(/"(grid|answer_grid|words)": \[[\s\S]*?\n {6}\]/g, '"$1": (grid)')
        .replace(/("answer": "Row, column of first letter: )[^"]*/g, "$1(where)");
    }
  }
  if (out.error === "JSONDecodeError") out.msg = "(parser's wording)";
  if (out.error === "ValidationError") out.msg = evenText(`ValidationError: ${out.msg}`);
  // mood.json that isn't JSON: `mood` prints the parser's message
  if (c.fn === "cli" && (c.args![0] as string[])[0] === "mood" && out.ok?.code === 1 && !out.ok.out.startsWith("mood must be")) out.ok.out = "(parser's wording)";
  if (c.fn === "runner.run" && out.ok?.value) out.ok.value = sortKeys(out.ok.value);
  return out;
}

describe.skipIf(process.platform !== "linux")("Day on Paper on its own keeps its results", () => {
  const cases = standaloneCases();

  it("gives the same output, exit codes, files, requests and prompts", async () => {
    timing.retryDelay = () => 0;
    const golden = new Golden("standalone");
    const diffs: string[] = [];
    const counts: Record<string, number> = {};
    for (const [i, c] of cases.entries()) {
      const f = TS[c.fn];
      if (!f) throw new Error(`no TypeScript call for ${c.fn}`);
      const ts = await runCase(c, async (args) => {
        try {
          return await f(...args);
        } catch (e) {
          throw Object.assign(new Error("as Python"), { asPy: asPy(e) });
        }
      });
      counts[c.fn] = (counts[c.fn] ?? 0) + 1;
      const d = golden.check(i, `${c.fn}(${JSON.stringify(c.args ?? []).slice(0, 300)})`, normal(c, ts));
      if (d) diffs.push(d);
    }
    diffs.push(...golden.finish());
    expect(diffs.slice(0, 5)).toEqual([]);
    console.log(`standalone, ${cases.length} cases: ` + Object.entries(counts).map(([fn, n]) => `${fn} ${n}`).join(", "));
    for (const fn of Object.keys(TS)) expect(counts[fn], fn).toBeGreaterThan(0);
  }, 600_000);
});

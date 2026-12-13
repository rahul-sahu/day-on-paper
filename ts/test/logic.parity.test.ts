// Runs only when DOP_PARITY is set (the CI parity job pins the Python version), because
// other Python versions parse some malformed dates differently. DOP_PARITY=require also
// makes a missing Python a failure.
// Python is the reference: the same calls go through dayonpaper's occasions, finance, mood,
// quotes, writer and puzzles modules (ts/parity/logic_py.py) and through src/logic/, and the
// results must match, errors included. Runs wherever python3 can import pydantic, which CI sets
// up; set DOP_PARITY=require to make a missing Python a failure, not a skip.
//
// The sudoku and word search grids are not compared: the port draws its own random numbers
// (test/puzzles.test.ts checks their rules instead). Everything else is.
//
// DOP_PYTHON_REPO points the Python side at another copy of the repository, for instance one
// with a newer dayonpaper/puzzles.py.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { evaluate } from "../src/logic/finance.js";
import { logMood, logged, meetingHours, quoteFor, yesterday } from "../src/logic/mood.js";
import { fromCalendar, fromPeople, merge, next, ordinal, parse } from "../src/logic/occasions.js";
import { CHESS, chessAnswer, chessPuzzle, clean, dailySeed, riddle, stored, todaysPuzzles, wordList } from "../src/logic/puzzles.js";
import { pyCompare } from "../src/logic/py.js";
import { parseYahoo } from "../src/logic/quotes.js";
import { cap, isHaiku, syllables } from "../src/logic/writer.js";
import { PyError } from "../src/render/py.js";
import { logicCases, puzzleChoiceCases, type Case } from "../parity/logic_cases.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const PY_REPO = process.env.DOP_PYTHON_REPO ?? REPO;
const PY = process.env.DOP_PYTHON ?? "python3";
const havePython = spawnSync(PY, ["-c", "import pydantic"], { cwd: REPO }).status === 0;
if (!havePython && process.env.DOP_PARITY === "require") throw new Error(`${PY} with pydantic is required for parity tests`);

type Result = { ok: unknown } | { error: string };

function python(cases: Case[]): Result[] {
  const r = spawnSync(PY, [join(REPO, "ts/parity/logic_py.py")], {
    cwd: PY_REPO, input: JSON.stringify(cases), encoding: "utf-8", env: { ...process.env, PYTHONPATH: PY_REPO },
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

/** The inputs' spelling of inf, nan and -0.0, read back as numbers. */
function unplain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(unplain);
  if (v && typeof v === "object") {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === "nonfinite") return Number((v as { nonfinite: string }).nonfinite.replace("inf", "Infinity").replace("nan", "NaN"));
    if (keys.length === 1 && keys[0] === "negzero") return -0;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unplain(x)]));
  }
  return v;
}

/** Results spelled as the Python side spells them. */
function plain(v: unknown): unknown {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return { nonfinite: Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf" };
    if (Object.is(v, -0)) return { negzero: true };
    return v;
  }
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** Call f with a mood log holding `content`, or no log at all for null; return what it gave and the file after. */
function withLog<T>(content: string | null, f: (path: string) => T): { out: T; written: string | null } {
  const dir = mkdtempSync(join(tmpdir(), "dop-mood-"));
  try {
    const path = join(dir, "sub", "mood.json");
    if (content !== null) {
      mkdirSync(dirname(path));
      writeFileSync(path, content);
    }
    const out = f(path);
    return { out, written: existsSync(path) ? readFileSync(path, "utf-8") : null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What logic_py.py keeps of the day's puzzles: no grids, and the word search answer's lead-in. */
function choices(pz: Record<string, unknown>[]) {
  return pz.map((p) => {
    const q = { ...p };
    for (const k of ["svg", "grid", "answer_grid", "words"]) delete q[k];
    if (q.kind === "wordsearch") q.answer = String(q.answer).split(":")[0];
    return q;
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const TS: Record<string, (...a: any[]) => unknown> = {
  "occasions._parse": (s) => parse(s),
  "occasions._next": next,
  "occasions._ordinal": ordinal,
  "occasions.from_people": fromPeople,
  "occasions.from_calendar": fromCalendar,
  "occasions.merge": merge,
  "finance.evaluate": evaluate,
  "mood.meeting_hours": meetingHours,
  "mood.yesterday": (day, events, content) => withLog(content, (p) => yesterday(day, events, p)).out,
  "mood.logged": (day, content) => withLog(content, (p) => logged(day, p)).out ?? null,
  "mood.log_mood": (m, day, content) => { const r = withLog(content, (p) => logMood(m, day, p)); return { mood: r.out, file: r.written }; },
  "mood.quote_for": quoteFor,
  "quotes.parse_yahoo": parseYahoo,
  "writer.syllables": syllables,
  "writer.is_haiku": isHaiku,
  "writer._cap": cap,
  "puzzles.daily_seed": dailySeed,
  "puzzles.riddle": riddle,
  "puzzles.chess_puzzle": (day, mate) => { const { svg: _svg, ...rest } = chessPuzzle(day, mate); return rest; },
  "puzzles._chess_answer": chessAnswer,
  "puzzles._clean": clean,
  "puzzles.word_candidates": (w) => [...wordList(w)].sort(pyCompare),
  "puzzles.todays_puzzles": (day, prefs, words, source) => choices(todaysPuzzles(day, prefs, words, source) as unknown as Record<string, unknown>[]),
  "puzzles.stored": (pz) => stored(pz),
  "puzzles.has_format_2": () => true,
};

function ours(c: Case): Result {
  try {
    return { ok: plain(TS[c.fn]!(...(unplain(c.args) as unknown[]))) };
  } catch (e) {
    if (e instanceof PyError) return { error: e.pyType };
    throw new Error(`${c.fn}(${JSON.stringify(c.args)}) threw ${String(e)}`);
  }
}

describe.skipIf(!havePython || !process.env.DOP_PARITY)("logic matches Python", () => {
  const cases: Case[] = [
    ...logicCases(300),
    ...CHESS.map((p) => ({ fn: "puzzles._chess_answer", args: [p] })),
    ...puzzleChoiceCases(60),
  ];
  let py: Result[] = [];
  let format2 = true; // the Python side has edition format 2's puzzles.py (fen, orientation, stored)
  // A skipped describe still runs its body, so ask Python only once the tests really run.
  beforeAll(() => {
    py = python(cases);
    format2 = (py[cases.findIndex((c) => c.fn === "puzzles.has_format_2")] as { ok: boolean }).ok;
  }, 300_000);

  it("gives the same results and raises the same errors", () => {
    const diffs: string[] = [];
    const counts: Record<string, { cases: number; errors: number }> = {};
    cases.forEach((c, i) => {
      let p = py[i]!;
      let t = ours(c);
      if (!format2) {
        // Before edition format 2, Python's chess puzzle had no fen or orientation and there was no stored().
        if (c.fn === "puzzles.stored" || c.fn === "puzzles.has_format_2") return;
        const drop = (r: Result) => {
          if (!("ok" in r)) return r;
          const strip = (x: any) => { const { fen: _f, orientation: _o, ...rest } = x; return rest; };
          return { ok: c.fn === "puzzles.chess_puzzle" ? strip(r.ok) : c.fn === "puzzles.todays_puzzles" ? (r.ok as any[]).map(strip) : r.ok };
        };
        p = drop(p); t = drop(t);
      }
      const k = (counts[c.fn] ??= { cases: 0, errors: 0 });
      k.cases++;
      if ("error" in p) k.errors++;
      if (JSON.stringify(p) !== JSON.stringify(t)) diffs.push(`${c.fn}(${JSON.stringify(c.args).slice(0, 300)}): py=${JSON.stringify(p).slice(0, 400)} ts=${JSON.stringify(t).slice(0, 400)}`);
    });
    expect(diffs.slice(0, 15)).toEqual([]);
    console.log(`logic parity${format2 ? "" : " (Python's puzzles.py is from before edition format 2)"}: ` +
      Object.entries(counts).map(([fn, n]) => `${fn} ${n.cases}${n.errors ? ` (${n.errors} raise)` : ""}`).join(", "));
    // every function is exercised, and the ones that can fail are made to
    for (const fn of Object.keys(TS)) if (format2 || !["puzzles.stored", "puzzles.has_format_2"].includes(fn)) expect(counts[fn]?.cases, fn).toBeGreaterThan(0);
    for (const fn of ["occasions._parse", "quotes.parse_yahoo", "mood.meeting_hours", "mood.log_mood"]) expect(counts[fn]!.errors, fn).toBeGreaterThan(5);
  });
});

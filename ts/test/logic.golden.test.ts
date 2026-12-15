// The calendar-free logic in src/logic/ (occasions, finance, mood, quotes, writer, puzzles) on
// seeded cases (test/cases/logic_cases.ts), errors included. The results are kept in
// test/golden/logic.json (see test/golden.ts); before the Python version was removed every one
// matched what dayonpaper's own modules gave for the same call.
//
// The sudoku and word search grids are left out: the port draws its own random numbers
// (test/puzzles.test.ts checks their rules instead). Everything else is kept.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluate } from "../src/logic/finance.js";
import { logMood, logged, meetingHours, quoteFor, yesterday } from "../src/logic/mood.js";
import { fromCalendar, fromPeople, merge, next, ordinal, parse } from "../src/logic/occasions.js";
import { CHESS, chessAnswer, chessPuzzle, clean, dailySeed, riddle, stored, todaysPuzzles, wordList } from "../src/logic/puzzles.js";
import { pyCompare } from "../src/logic/py.js";
import { parseYahoo } from "../src/logic/quotes.js";
import { cap, isHaiku, syllables } from "../src/logic/writer.js";
import { PyError } from "../src/render/py.js";
import { logicCases, puzzleChoiceCases, type Case } from "./cases/logic_cases.js";
import { Golden } from "./golden.js";

type Result = { ok: unknown } | { error: string };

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

/** Results with inf, nan and -0 written out. */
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

/** What is kept of the day's puzzles: no grids, and the word search answer's lead-in. */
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
};

function ours(c: Case): Result {
  try {
    return { ok: plain(TS[c.fn]!(...(unplain(c.args) as unknown[]))) };
  } catch (e) {
    if (e instanceof PyError) return { error: e.pyType };
    throw new Error(`${c.fn}(${JSON.stringify(c.args)}) threw ${String(e)}`);
  }
}

describe("logic keeps its results", () => {
  const cases: Case[] = [
    ...logicCases(300),
    ...CHESS.map((p) => ({ fn: "puzzles._chess_answer", args: [p] })),
    ...puzzleChoiceCases(60),
  ];

  it("gives the same results and raises the same errors", () => {
    const golden = new Golden("logic");
    const diffs: string[] = [];
    const counts: Record<string, { cases: number; errors: number }> = {};
    cases.forEach((c, i) => {
      const t = ours(c);
      const k = (counts[c.fn] ??= { cases: 0, errors: 0 });
      k.cases++;
      if ("error" in t) k.errors++;
      const d = golden.check(i, `${c.fn}(${JSON.stringify(c.args).slice(0, 300)})`, t);
      if (d) diffs.push(d);
    });
    diffs.push(...golden.finish());
    expect(diffs.slice(0, 15)).toEqual([]);
    console.log("logic: " + Object.entries(counts).map(([fn, n]) => `${fn} ${n.cases}${n.errors ? ` (${n.errors} raise)` : ""}`).join(", "));
    // every function is exercised, and the ones that can fail are made to
    for (const fn of Object.keys(TS)) expect(counts[fn]?.cases, fn).toBeGreaterThan(0);
    for (const fn of ["occasions._parse", "quotes.parse_yahoo", "mood.meeting_hours", "mood.log_mood"]) expect(counts[fn]!.errors, fn).toBeGreaterThan(5);
  });
});

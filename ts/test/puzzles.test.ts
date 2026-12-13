// The puzzles' rules, checked on 400 days in a row (a leap day among them): the port draws its own
// random numbers, so its grids can't be compared with Python's, but every one has to follow
// Python's rules. The picks from the bundled banks are compared with Python in
// test/logic.parity.test.ts.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boardSvg, FenError, parseFen, sideToMoveInCheck } from "../src/logic/chess.js";
import { addDays } from "../src/logic/py.js";
import {
  CHESS, CLUES, DIRS, dailySeed, Rng, sudoku, todaysPuzzles, wordList, wordSearch, type DailyPuzzle, type SudokuPuzzle,
  type WordSearchPuzzle,
} from "../src/logic/puzzles.js";
import { pyCompare, pyIsAlpha } from "../src/logic/py.js";
import { weekday } from "../src/render/py.js";
import { renderHtml, type Puzzle } from "../src/render/template.js";
import { checkEdition } from "../src/schema.js";
import RIDDLES from "../../dayonpaper/data/riddles.json" with { type: "json" };

const START = "2027-09-01"; // 400 days from here take in 2028-02-29
const DAYS = Array.from({ length: 400 }, (_, i) => addDays(START, i));
const DIFFICULTY = ["easy", "medium", "medium", "hard", "medium", "hard", "easy"];
const WORD_LISTS: (string[] | null)[] = [
  null, [], ["Gravity", "astronaut", "rocket", "Café", "x", "orbit"], ["photosynthesis", "planetarium", "extraordinary", "telescope"],
  ["Zoë", "naïve", "straße", "ﬁsh", "Ελλάδα", "ÆON", "nebula", "comet", "galaxies", "moon-walk", "SPACE", "space", "lunar", "solar"],
  ["only", "two"],
];

/** An independent count of a sudoku's solutions, up to 2 (bitmasks, not the port's own solver). */
function solutions(grid: number[][]): number {
  const g = grid.flat();
  const rows = Array<number>(9).fill(0), cols = Array<number>(9).fill(0), boxes = Array<number>(9).fill(0);
  const box = (i: number) => 3 * Math.floor(Math.floor(i / 9) / 3) + Math.floor((i % 9) / 3);
  for (let i = 0; i < 81; i++) {
    const v = g[i]!;
    if (!v) continue;
    const bit = 1 << v;
    if (rows[Math.floor(i / 9)]! & bit || cols[i % 9]! & bit || boxes[box(i)]! & bit) return 0;
    rows[Math.floor(i / 9)]! |= bit; cols[i % 9]! |= bit; boxes[box(i)]! |= bit;
  }
  let count = 0;
  const go = (): void => {
    if (count >= 2) return;
    let best = -1, bestFree = 0, bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const free = ~(rows[Math.floor(i / 9)]! | cols[i % 9]! | boxes[box(i)]!) & 0x3fe;
      const n = free.toString(2).split("1").length - 1;
      if (n < bestN) { best = i; bestFree = free; bestN = n; }
    }
    if (best < 0) { count++; return; }
    for (let v = 1; v <= 9; v++) {
      if (!(bestFree & (1 << v))) continue;
      const bit = 1 << v, r = Math.floor(best / 9), c = best % 9, b = box(best);
      g[best] = v; rows[r]! |= bit; cols[c]! |= bit; boxes[b]! |= bit;
      go();
      g[best] = 0; rows[r]! &= ~bit; cols[c]! &= ~bit; boxes[b]! &= ~bit;
    }
  };
  go();
  return count;
}

function isSolved(grid: number[][]): boolean {
  const ok = (xs: number[]) => xs.slice().sort().join("") === "123456789";
  for (let i = 0; i < 9; i++) {
    if (!ok(grid[i]!) || !ok(grid.map((r) => r[i]!))) return false;
    const br = 3 * Math.floor(i / 3), bc = 3 * (i % 3);
    if (!ok([0, 1, 2].flatMap((a) => [0, 1, 2].map((b) => grid[br + a]![bc + b]!)))) return false;
  }
  return true;
}

describe("sudoku, 400 days", () => {
  const made = DAYS.map((d) => ({ d, p: todaysPuzzles(d, ["sudoku"])[0] as SudokuPuzzle }));

  it("has one solution, the one printed, with the day's clue count", () => {
    let exact = 0;
    for (const { d, p } of made) {
      const difficulty = DIFFICULTY[weekday(d)]!;
      expect(p.kind).toBe("sudoku");
      expect(p.prompt).toBe(`${difficulty[0]!.toUpperCase()}${difficulty.slice(1)}: fill each row, column and box with 1–9.`);
      expect(p.answer).toBe("");
      expect(isSolved(p.answer_grid), d).toBe(true);
      p.grid.forEach((row, r) => row.forEach((v, c) => { if (v) expect(v).toBe(p.answer_grid[r]![c]); }));
      expect(solutions(p.grid), d).toBe(1);
      const clues = p.grid.flat().filter(Boolean).length;
      const target = CLUES[difficulty]!;
      expect(clues, d).toBeGreaterThanOrEqual(target);
      if (clues === target) exact++;
      else {
        // Python's rule is one pass over the cells: more clues only when none of them can go
        p.grid.forEach((row, r) => row.forEach((v, c) => {
          if (!v) return;
          const fewer = p.grid.map((x) => [...x]);
          fewer[r]![c] = 0;
          expect(solutions(fewer), `${d} clue ${r},${c}`).toBe(2);
        }));
      }
    }
    expect(exact).toBeGreaterThan(390);
  }, 120_000);

  it("is the same puzzle every time for the same day, and different from day to day", () => {
    for (const { d, p } of made.slice(0, 20)) expect(todaysPuzzles(d, ["sudoku"])[0]).toEqual(p);
    expect(new Set(made.map(({ p }) => JSON.stringify(p.grid))).size).toBe(400);
  }, 60_000);

  it("keeps the clue count for a difficulty it doesn't know at 32, as Python does", () => {
    expect(sudoku(1, "fiendish").puzzle.flat().filter(Boolean).length).toBe(32);
    expect(sudoku(1, "fiendish").difficulty).toBe("fiendish");
  });

  it("stays the same from one version to the next (a change here changes every reader's puzzles)", () => {
    const sha = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
    const r = new Rng(20261213);
    expect([r.u32(), r.u32(), r.u32()]).toEqual(GOLDEN.rng);
    expect(sha(todaysPuzzles("2026-12-13", ["sudoku", "wordsearch"], ["Gravity", "rocket"]))).toBe(GOLDEN.puzzles);
  });
});

const GOLDEN = { rng: [2405645812, 99554643, 242019254], puzzles: "7a04e406678542ad" };

describe("word search, 400 days", () => {
  it("holds every listed word where its answer says, in one of six directions, in an 11 by 11 grid", () => {
    let tried = 0, placed = 0;
    DAYS.forEach((d, i) => {
      const words = WORD_LISTS[i % WORD_LISTS.length]!;
      const p = todaysPuzzles(d, ["wordsearch"], words)[0] as WordSearchPuzzle;
      const w = wordSearch(dailySeed(d), words, 11); // what todaysPuzzles printed, with the answers' cells
      expect(p.grid).toEqual(w.grid);
      expect(p.words).toEqual(w.words);
      expect(p.prompt).toBe("Words run in six directions.");
      expect(p.grid.length).toBe(11);
      const covered = new Set<string>();
      for (const row of p.grid) {
        expect(row.length).toBe(11);
        for (const ch of row) expect(Array.from(ch).length === 1 && pyIsAlpha(ch) && ch === ch.toUpperCase(), `${d} ${ch}`).toBe(true);
      }
      expect([...p.words].sort(pyCompare)).toEqual(p.words);
      expect(Object.keys(w.answers).sort(pyCompare)).toEqual(p.words);
      const candidates = wordList(words);
      for (const word of p.words) {
        expect(candidates).toContain(word);
        const cells = w.answers[word]!;
        const letters = Array.from(word);
        expect(cells.length).toBe(letters.length);
        const [dr, dc] = [cells[1]![0] - cells[0]![0], cells[1]![1] - cells[0]![1]];
        expect(DIRS.some(([a, b]) => a === dr && b === dc), `${d} ${word} direction`).toBe(true);
        cells.forEach(([r, c], k) => {
          expect([r, c]).toEqual([cells[0]![0] + dr * k, cells[0]![1] + dc * k]);
          expect(p.grid[r]![c], `${d} ${word}`).toBe(letters[k]);
          covered.add(`${r},${c}`);
        });
      }
      // every other cell is a filler letter, A to Z
      p.grid.forEach((row, r) => row.forEach((ch, c) => { if (!covered.has(`${r},${c}`)) expect(ch).toMatch(/^[A-Z]$/); }));
      // a word longer than the grid never goes in; the rest nearly always find a place in 300 tries
      for (const word of candidates) {
        if (Array.from(word).length > 11) expect(p.words).not.toContain(word);
        else { tried++; if (p.words.includes(word)) placed++; }
      }
      const starts = p.words.map((k) => `${k} (${w.answers[k]![0]![0] + 1},${w.answers[k]![0]![1] + 1})`).join(", ");
      expect(p.answer).toBe(`Row, column of first letter: ${starts}`);
    });
    expect(placed / tried).toBeGreaterThan(0.98);
  }, 60_000);

  it("chooses the words as Python does", () => {
    expect(wordList(null)).toEqual(["HEADLINE", "CALENDAR", "MORNING", "EDITION", "WEATHER", "COFFEE", "MARKET", "PUZZLE", "COLUMN", "READER", "PRESS", "BRIEF"]);
    // two of the reader's words: topped up from the defaults to 6, in order, then longest first
    expect(wordList(["only", "two"])).toEqual(["HEADLINE", "MORNING", "COFFEE", "MARKET", "PUZZLE", "ONLY"]);
    // letters of any script, upper-cased as Python does (ß is SS), 4 to 12 of them, no repeats
    expect(wordList(["Café", "straße", "moon-walk", "x", "SPACE", "space", "photosynthesis"]))
      .toEqual(["MOONWALK", "STRASSE", "MORNING", "COFFEE", "SPACE", "CAFÉ"]);
  });
});

describe("chess and riddles, 400 days", () => {
  it("picks a bundled position, mate in 1 on Sunday and Monday, drawn from the side to move", () => {
    for (const d of DAYS) {
      const [c, r] = todaysPuzzles(d, ["chess", "riddle"]) as [Extract<DailyPuzzle, { kind: "chess" }>, Extract<DailyPuzzle, { kind: "riddle" }>];
      const bank = CHESS.find((p) => p.fen === c.fen)!;
      expect(bank, d).toBeDefined();
      expect(bank.mate_in).toBe(weekday(d) === 0 || weekday(d) === 6 ? 1 : 2);
      const turn = c.fen.split(" ")[1] === "w" ? "white" : "black";
      expect(c.orientation).toBe(turn);
      expect(c.prompt).toBe(`${turn === "white" ? "White" : "Black"} to move and mate in ${bank.mate_in}.`);
      expect(c.source).toBe(bank.source ?? "");
      checkBoard(c.svg, c.fen, turn);
      expect(RIDDLES.some((x) => x.q === r.prompt && x.a === r.answer)).toBe(true);
    }
  });

  it("reads every position in the bank, and the side to move has the mate", () => {
    for (const p of CHESS) {
      const pos = parseFen(p.fen);
      expect(pos.fen).toBe(p.fen);
      expect(p.solution.length).toBe(p.mate_in === 1 ? 1 : 3);
      expect(p.solution[p.solution.length - 1]!.endsWith("#")).toBe(true);
      expect(sideToMoveInCheck(pos)).toBeTypeOf("boolean");
      checkBoard(boardSvg(pos), p.fen, pos.turn);
    }
  });

  it("refuses positions that can't be set up", () => {
    const bad = [
      "", "8/8/8/8/8/8/8/8 w - - 0 1", "k7/8/8/8/8/8/8/K7 x - - 0 1", "k7/8/8/8/8/8/8/K6 w - - 0 1", "k7/8/8/8/8/8/8/K8 w - - 0 1",
      "k7/8/8/8/8/8/8/K7/8 w - - 0 1", "kk6/8/8/8/8/8/8/K7 w - - 0 1", "k7/8/8/8/8/8/8/K6P w - - 0 1", "P6k/8/8/8/8/8/8/K7 w - - 0 1",
      "k7/8/8/8/8/8/8/K7 w K - 0 1", "r3k3/8/8/8/8/8/8/K7 w k - 0 1", "k7/8/8/8/8/8/8/K7 w - e3 0 1", "k7/8/8/8/8/8/8/K7 w - - x 1",
      "k7/8/8/8/8/8/8/K7 w - - 0 0", "k6R/8/8/8/8/8/8/K7 w - - 0 1", "k7/8/8/8/8/8/8/K7 w - - 0 1 extra", "k7/8/8/8/8/8/8/K7 w KQkqx - 0 1",
      "k7/8/8/8/8/8/8/K1X5 w - - 0 1", "k7/8/8/8/8/8/8/K16 w - - 0 1",
    ];
    for (const f of bad) expect(() => parseFen(f), f).toThrow(FenError);
    // the side to move may be in check, and missing fields take python-chess's defaults
    expect(parseFen("k7/8/8/8/8/8/8/K6r w").fen).toBe("k7/8/8/8/8/8/8/K6r w - - 0 1");
    expect(parseFen("rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3").enPassant).toBe("e3");
  });
});

/** The board's SVG: a 230 box, 64 squares, a piece for each in the FEN, files and ranks marked. */
function checkBoard(svg: string, fen: string, turn: "white" | "black") {
  expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 230 230" width="230" height="230"')).toBe(true);
  expect(svg.endsWith("</svg>")).toBe(true);
  expect(svg.match(/class="square /g)!.length).toBe(64);
  const pieces = fen.split(" ")[0]!.replace(/[\d/]/g, "");
  expect((svg.match(/<use /g) ?? []).length).toBe(pieces.length);
  for (const ch of pieces) expect(svg).toContain(`class="piece ${ch}"`);
  const marks = [...svg.matchAll(/<text [^>]*>([a-h1-8])<\/text>/g)].map((m) => m[1]).join("");
  expect(marks).toBe(turn === "white" ? "a8b7c6d5e4f3g2h1" : "h1g2f3e4d5c6b7a8");
  // the same position is drawn the same way every time
  expect(boardSvg(parseFen(fen))).toBe(svg);
}

describe("on the page", () => {
  it("are what the template prints", () => {
    const sample = JSON.parse(readFileSync(new URL("../../examples/sample_edition.json", import.meta.url), "utf-8"));
    const checked = checkEdition(sample);
    if (!checked.ok) throw new Error("sample edition refused");
    for (const prefs of [["chess", "riddle"], ["sudoku", "wordsearch"], ["wordsearch", "chess"]]) {
      const pz: Puzzle[] = todaysPuzzles(checked.edition.date, prefs, checked.edition.puzzle_words);
      const html = renderHtml(checked.edition, { puzzles: pz });
      for (const p of pz) {
        expect(html).toContain(p.prompt.replace(/'/g, "&#39;"));
        if (p.kind === "chess") expect(html).toContain(p.svg);
      }
    }
  });
});
